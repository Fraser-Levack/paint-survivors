import * as THREE from 'three';
import { PaintSurface, RibbonSurface, ShapeSurface, rollSplat } from './paint/surface.js';
import { updateMeshPaint } from './paint/meshPaint.js';
import { makePaintableMesh } from './assets.js';
import { baseTexture, lawnTexture, parkSky, spaceSky } from './level/textures.js';
import { BlockSolid, WallSolid, extent, inside, offset, pathLength } from './level/shapes.js';
import { sweepGeometry } from './level/sweep.js';
import { Slide } from './slide.js';
import { TEAM } from './constants.js';

// How each box face maps onto a PlaneGeometry (local x/y, normal +z).
// size: [width axis, height axis]; kind decides how paint behaves on it.
const FACES = {
  py: { axis: 1, sign: 1, size: [0, 2], rot: [-Math.PI / 2, 0], kind: 'floor' },
  ny: { axis: 1, sign: -1, size: [0, 2], rot: [Math.PI / 2, 0], kind: 'ceiling' },
  pz: { axis: 2, sign: 1, size: [0, 1], rot: [0, 0], kind: 'wall' },
  nz: { axis: 2, sign: -1, size: [0, 1], rot: [0, Math.PI], kind: 'wall' },
  px: { axis: 0, sign: 1, size: [2, 1], rot: [0, Math.PI / 2], kind: 'wall' },
  nx: { axis: 0, sign: -1, size: [2, 1], rot: [0, -Math.PI / 2], kind: 'wall' },
};

// Props that aren't one solid block to stand on or walk into: parts in the
// model's own space, as [min x, max x, min z, max z, top]. (Paintballs still
// hit the prop's whole bounding box.)
const PROP_PARTS = {
  bench: [
    [-0.26, 0.26, -1, 1, 0.49], // seat
    [-0.4, -0.26, -1, 1, 0.93], // back
  ],
  lounger: [
    [-0.2, 0.95, -0.36, 0.36, 0.47], // seat
    [-0.9, -0.2, -0.36, 0.36, 1.0], // back
  ],
};

PROP_PARTS.lounger_towel = PROP_PARTS.lounger;

const _v = new THREE.Vector3();
const _q = new THREE.Vector3();

/**
 * A level built from solid boxes (whose visible faces are paint surfaces) plus
 * IronSmith props. Provides collision for movement and paintballs, and routes
 * paint to whatever it lands on.
 */
export class World {
  constructor(scene, models, material, level) {
    this.level = level;
    this.surfaces = [];
    this.floors = [];
    this.props = [];
    this.floats = []; // props that bob on the water
    this.pendingPools = []; // wall drips due to reach the floor
    // Moving colliders (trains): { active, aabb: Box3, boxes: [{min, max}], meshes: [paintable] }.
    this.dynamic = [];
    this.boxes = level.boxes.map((b) => ({
      min: new THREE.Vector3(...b.min),
      max: new THREE.Vector3(...b.max),
    }));
    // Railings stop bodies, but paintballs fly between the bars.
    this.solids = this.boxes.filter((_, i) => !level.boxes[i].soft);
    this.rails = this.boxes.filter((_, i) => level.boxes[i].rail);
    this.bounds = new THREE.Box3(new THREE.Vector3(...level.bounds.min), new THREE.Vector3(...level.bounds.max));

    this.buildLighting(scene, level);
    level.boxes.forEach((b, i) => this.buildFaces(scene, this.boxes[i], b.faces));
    this.panels = (level.panels || []).map((p) => this.addPanel(scene, p));
    this.ramps = (level.ramps || []).map((r) => this.addRamp(scene, r));
    // Curved architecture (see level/shapes.js): tiled walls and floors, and
    // the solids behind them, which are separate.
    for (const r of level.ribbons || []) this.addRibbon(scene, r);
    for (const p of level.plates || []) this.addPlate(scene, p);
    this.walls = (level.walls || []).map((w) => new WallSolid(w));
    this.blocks = (level.blocks || []).map((b) => new BlockSolid(b));
    this.fittings = (level.fittings || []).map((parts) => this.addFittings(scene, material, parts));
    for (const p of level.props) this.addProp(scene, models, material, p);
    for (const group of level.instanced) this.addInstanced(scene, models, group, material);
    this.water = (level.water || []).map((w) => this.addWater(scene, w));
    this.falls = (level.falls || []).map((f) => this.addFalls(scene, f));
    this.slides = (level.slides || []).map((s) => new Slide(scene, material, s.path));
    if (level.dome) this.addDome(scene, level.dome);
    if (level.outside) this.addOutside(scene, level.outside);
  }

  /**
   * A glass dome roof: a blue, see-through spherical cap with white ribs,
   * set in a flat roof that covers the rest of `roof` (an outline). Not
   * paintable; paintballs pass through to a collision box above it.
   */
  addDome(scene, d) {
    const [cx, cz] = d.center;
    // The sphere whose cap has this base radius and height.
    const R = (d.radius * d.radius + d.height * d.height) / (2 * d.height);
    const theta = Math.asin(d.radius / R);
    const centreY = d.y + d.height - R;
    const glass = new THREE.Mesh(
      new THREE.SphereGeometry(R, 64, 18, 0, Math.PI * 2, 0, theta),
      new THREE.MeshStandardMaterial({
        color: '#3f9fe0',
        emissive: '#1d5f9a',
        emissiveIntensity: 0.6,
        roughness: 0.08,
        metalness: 0.2,
        transparent: true,
        opacity: 0.26,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      }),
    );
    glass.position.set(cx, centreY, cz);
    glass.renderOrder = 2;
    scene.add(glass);

    // Ribs: meridians from the rim to the top, and two rings round it.
    const ribMat = new THREE.MeshStandardMaterial({ color: '#f2f5f8', roughness: 0.4, metalness: 0.1 });
    const ribs = new THREE.Group();
    ribs.position.set(cx, centreY, cz);
    for (let k = 0; k < 16; k++) {
      // A torus arc sweeps from +X toward +Y through `theta`; turned about Z
      // it runs from the rim up to the top. The holder spins it round Y.
      const arc = new THREE.Mesh(new THREE.TorusGeometry(R, 0.09, 6, 40, theta), ribMat);
      arc.rotation.z = Math.PI / 2 - theta;
      const holder = new THREE.Group();
      holder.add(arc);
      holder.rotation.y = (k / 16) * Math.PI * 2;
      ribs.add(holder);
    }
    for (const f of [0.999, 0.6, 0.3]) {
      const a = theta * f;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(R * Math.sin(a), f > 0.99 ? 0.22 : 0.08, 6, 64), ribMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = R * Math.cos(a);
      ribs.add(ring);
    }
    // (They throw a web of shadows across the floor.)
    ribs.traverse((o) => (o.castShadow = true));
    scene.add(ribs);

    // The flat roof round it: the building's outline with a round hole, facing down.
    const shape = new THREE.Shape(d.roof.map(([x, z]) => new THREE.Vector2(x, z)));
    const hole = new THREE.Path();
    hole.absarc(cx, cz, d.radius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const geo = new THREE.ShapeGeometry(shape, 48);
    geo.rotateX(Math.PI / 2); // shape (x, y) -> world (x, z), facing down
    const roof = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#c9d2da', roughness: 0.9, side: THREE.DoubleSide }));
    roof.position.y = d.y;
    roof.castShadow = true;
    scene.add(roof);
  }

  /**
   * A body of water: { outline, y, floors: [{ outline, y }] }. Its rippling,
   * see-through surface isn't solid: you wade through it, and paint sinks
   * through it to the floor below, where light dances on `floors`.
   */
  addWater(scene, w) {
    this.waterTex ||= { ripples: rippleNormals(), light: causticTexture() };
    const maps = [];
    const layer = (outline, y, material, order) => {
      const mesh = new THREE.Mesh(flatGeometry(outline), material);
      mesh.position.y = y;
      mesh.renderOrder = order;
      scene.add(mesh);
      return mesh;
    };
    const texture = (source, size) => {
      const map = source.clone();
      map.needsUpdate = true;
      map.repeat.set(1 / size, 1 / size);
      maps.push(map);
      return map;
    };
    const mesh = layer(
      w.outline,
      w.y,
      new THREE.MeshStandardMaterial({
        color: '#2fb4d6',
        normalMap: texture(this.waterTex.ripples, 3.2),
        normalScale: new THREE.Vector2(0.55, 0.55),
        transparent: true,
        opacity: 0.46,
        roughness: 0.06,
        metalness: 0.25,
        envMapIntensity: 2.2,
        depthWrite: false,
      }),
      1, // after the (opaque) pool floor and its paint
    );
    for (const f of w.floors || []) {
      const light = new THREE.MeshBasicMaterial({
        map: texture(this.waterTex.light, 3),
        color: '#8fdcf0',
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        fog: false,
      });
      layer(f.outline, f.y, light, 0.5);
    }
    return { ...w, box: extent(w.outline), mesh, maps };
  }

  /** A curtain of falling water, round like the brim it pours off: { center: [x, z], r, y: [bottom, top] }. */
  addFalls(scene, { center, r, y }) {
    const map = streakTexture();
    map.repeat.set(5, 1);
    const material = new THREE.MeshBasicMaterial({ map, color: '#e4f8ff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.06, y[1] - y[0], 40, 1, true), material);
    mesh.position.set(center[0], (y[0] + y[1]) / 2, center[1]);
    mesh.renderOrder = 1.5; // after the pool's surface
    scene.add(mesh);
    const foam = new THREE.Mesh(new THREE.RingGeometry(r * 0.88, r * 1.25, 40), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.4, depthWrite: false }));
    foam.rotation.x = -Math.PI / 2;
    foam.position.set(center[0], y[0] + 0.02, center[1]);
    foam.renderOrder = 1.4;
    scene.add(foam);
    return { map, foam };
  }

  /** Is (x, z) over this water? */
  overWater(w, x, z) {
    const b = w.box;
    return x > b[0] && x < b[2] && z > b[1] && z < b[3] && inside(w.outline, x, z);
  }

  /** How deep a point is under water (metres), or 0 if it's not in any water. */
  waterDepth(p) {
    for (const w of this.water) if (p.y < w.y && this.overWater(w, p.x, p.z)) return w.y - p.y;
    return 0;
  }

  /** The water surface a segment a -> b passes down through, or null. */
  crossedWater(a, b) {
    for (const w of this.water) if (a.y >= w.y && b.y < w.y && this.overWater(w, b.x, b.z)) return w;
    return null;
  }

  /**
   * The grounds you see through the windows: paving round the building, then
   * lawn. { outline (the building's, facing in), height: (x, z) => y }.
   */
  addOutside(scene, o) {
    const rings = [0, 1.2, 3, 3.01, 6, 10, 16, 26, 45, 80];
    const n = o.outline.length;
    const position = [];
    const uv = [];
    const color = [];
    const index = [];
    const c = new THREE.Color();
    rings.forEach((d, j) => {
      const ring = offset(o.outline, -d, true);
      for (let i = 0; i <= n; i++) {
        const [x, z] = ring[i % n];
        position.push(x, o.height(x, z), z);
        uv.push(x / 6, z / 6);
        c.set(d <= 3 ? '#e2ddd0' : j % 2 ? '#7fb84e' : '#74ab47');
        color.push(c.r, c.g, c.b);
      }
    });
    for (let j = 0; j < rings.length - 1; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        index.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: lawnTexture(), vertexColors: true, roughness: 1, side: THREE.DoubleSide }));
    scene.add(mesh);
  }

  buildLighting(scene, level) {
    scene.background = level.sky === 'space' ? spaceSky() : level.sky === 'park' ? parkSky() : new THREE.Color(level.background);
    if (level.sky === 'park') {
      // Glass, water and wet tiles reflect the sky.
      scene.environment = scene.background;
      scene.environmentIntensity = level.reflections ?? 0.3;
    }
    scene.fog = new THREE.Fog(level.fog.color, level.fog.near, level.fog.far);
    const a = level.ambient;
    scene.add(new THREE.HemisphereLight(a.sky, a.ground, a.intensity));

    const s = level.sun;
    const sun = new THREE.DirectionalLight(s.color, s.intensity);
    sun.position.set(...s.pos);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -s.extent[0], right: s.extent[0], top: s.extent[1], bottom: -s.extent[1], near: 1, far: 60 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    scene.add(sun);

    for (const l of level.lights) {
      const light = new THREE.PointLight(l.color, l.intensity, l.distance, 2);
      light.position.set(...l.pos);
      scene.add(light);
    }
  }

  buildFaces(scene, box, faces) {
    const size = new THREE.Vector3().subVectors(box.max, box.min);
    const centre = new THREE.Vector3().addVectors(box.min, box.max).multiplyScalar(0.5);
    for (const [key, spec] of Object.entries(faces)) {
      const [style, opts = {}] = Array.isArray(spec) ? spec : [spec];
      const f = FACES[key];
      const w = size.getComponent(f.size[0]);
      const h = size.getComponent(f.size[1]);
      const pos = centre.clone().setComponent(f.axis, f.sign > 0 ? box.max.getComponent(f.axis) : box.min.getComponent(f.axis));
      const surface = this.addSurface(scene, style, { y0: box.min.y, ...opts }, f.kind, w, h, (mesh) => {
        mesh.position.copy(pos);
        mesh.rotation.set(f.rot[0], f.rot[1], 0);
      });
      surface.bottomY = opts.bottom ?? (f.kind === 'wall' ? box.min.y : pos.y);
    }
  }

  /** One flat paintable surface, w x h metres. `place` positions its mesh (a plane facing local +z). */
  addSurface(scene, style, opts, kind, w, h, place) {
    const surface = new PaintSurface({
      width: w,
      height: h,
      base: baseTexture(style, w, h, opts),
      kind,
      ppm: kind === 'ceiling' || style === 'tunnel' || style === 'void' ? 12 : 25.6,
    });
    surface.style = style;
    if (opts.shadow) {
      // Decks that hang in mid-air shade what's under them.
      surface.mesh.castShadow = true;
      surface.mesh.material.shadowSide = THREE.DoubleSide;
    }
    place(surface.mesh);
    surface.finalize();
    scene.add(surface.mesh);
    this.surfaces.push(surface);
    if (kind === 'floor') this.floors.push(surface);
    return surface;
  }

  /**
   * An upright wall panel at any angle (boxes only do square corners): a run
   * of them makes a curved wall. { from: [x, z], to: [x, z], y: [bottom, top],
   * face } with the visible side on your right as you go from `from` to `to`.
   * Returns its collider: a rotated box behind the panel.
   */
  addPanel(scene, { from, to, y, face }) {
    const THICK = 1;
    const dx = to[0] - from[0];
    const dz = to[1] - from[1];
    const len = Math.hypot(dx, dz);
    const [nx, nz] = [-dz / len, dx / len]; // the side it faces
    const rot = Math.atan2(nx, nz);
    const [mx, mz] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const [style, opts = {}] = Array.isArray(face) ? face : [face];
    const surface = this.addSurface(scene, style, { y0: y[0], ...opts }, 'wall', len, y[1] - y[0], (mesh) => {
      mesh.position.set(mx, (y[0] + y[1]) / 2, mz);
      mesh.rotation.y = rot;
    });
    surface.bottomY = y[0];
    return {
      type: 'box',
      x: mx - (nx * THICK) / 2,
      z: mz - (nz * THICK) / 2,
      cos: Math.cos(rot),
      sin: Math.sin(rot),
      y0: y[0],
      y1: y[1],
      hx: len / 2,
      hz: THICK / 2,
    };
  }

  /** Paint detail: ceilings and glass overhead don't need as much. */
  surfaceOptions(style, w, h, opts, kind) {
    const base = style === 'glass' ? { glass: { color: '#7cc4ee', opacity: 0.15, order: 3, ...opts }, roughness: 0.05 } : baseTexture(style, w, h, opts);
    return { base, kind, ppm: kind === 'ceiling' ? 12 : (opts.ppm ?? 25.6) };
  }

  registerSurface(scene, surface, style, opts) {
    surface.style = style;
    if (opts.shadow) {
      surface.mesh.castShadow = true;
      surface.mesh.material.shadowSide = THREE.DoubleSide;
    }
    surface.finalize();
    scene.add(surface.mesh);
    this.surfaces.push(surface);
    return surface;
  }

  /**
   * A wall face that bends along a path: { path: [[x, z], ...], y: [bottom,
   * top], face, closed }. You see it from the path's face side. The style
   * 'glass' is see-through.
   */
  addRibbon(scene, { path, y, face, closed = false }) {
    const [style, opts = {}] = Array.isArray(face) ? face : [face];
    const length = pathLength(path, closed);
    const o = this.surfaceOptions(style, length, y[1] - y[0], { y0: y[0], ...opts }, 'wall');
    // A whole number of tiles, so the pattern meets itself.
    if (o.base.map) o.base.map.repeat.x = Math.max(1, Math.round(o.base.map.repeat.x));
    const surface = this.registerSurface(scene, new RibbonSurface({ path, y, closed, ...o }), style, opts);
    surface.bottomY = y[0];
    return surface;
  }

  /** A flat floor with any outline: { outline, holes, y, face }, or with `down`, a ceiling. */
  addPlate(scene, { outline, holes, y, face, down = false }) {
    const [style, opts = {}] = Array.isArray(face) ? face : [face];
    const [x0, z0, x1, z1] = extent(outline);
    const o = this.surfaceOptions(style, x1 - x0, z1 - z0, opts, down ? 'ceiling' : 'floor');
    const { map } = o.base;
    if (map && !opts.fit) map.offset.set((x0 * map.repeat.x) / (x1 - x0), ((down ? z0 : -z1) * map.repeat.y) / (z1 - z0)); // tiles line up across floors
    const surface = this.registerSurface(scene, new ShapeSurface({ outline, holes, y, down, ...o }), style, opts);
    surface.bottomY = y;
    if (!down) this.floors.push(surface);
    return surface;
  }

  /** Bars and tubes (see level/sweep.js) as one paintable mesh. Only for show: their solids are in `walls`. */
  addFittings(scene, material, parts) {
    const mesh = makePaintableMesh(sweepGeometry(parts), material);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    return { mesh, box: mesh.geometry.boundingBox };
  }

  /**
   * A smooth ramp: { min: [x, z], max: [x, z], y: [height at min, height at
   * max], face, axis }. It slopes along z, or x if `axis` says so.
   */
  addRamp(scene, { min, max, y, face, axis = 'z' }) {
    const k = axis === 'x' ? 0 : 1; // the way it slopes
    const dz = max[k] - min[k];
    const dy = y[1] - y[0];
    const [style, opts = {}] = Array.isArray(face) ? face : [face];
    const ramp = {
      min,
      max,
      bottom: Math.min(...y) - 1,
      heightAt: (x, z) => y[0] + (dy * ((k ? z : x) - min[k])) / dz,
    };
    const tilt = Math.atan2(dy, dz);
    const surface = this.addSurface(scene, style, opts, 'floor', k ? max[0] - min[0] : Math.hypot(dz, dy), k ? Math.hypot(dz, dy) : max[1] - min[1], (mesh) => {
      mesh.position.set((min[0] + max[0]) / 2, (y[0] + y[1]) / 2, (min[1] + max[1]) / 2);
      if (k) mesh.rotation.x = -Math.PI / 2 - tilt;
      else mesh.rotation.set(-Math.PI / 2, 0, tilt, 'ZXY');
    });
    surface.ramp = ramp;
    surface.bottomY = Math.min(...y);
    return ramp;
  }

  /** Height of the ramp at (x, z), or -Infinity if there isn't one there. */
  rampHeight(x, z) {
    for (const r of this.ramps) {
      if (x >= r.min[0] && x <= r.max[0] && z >= r.min[1] && z <= r.max[1]) return r.heightAt(x, z);
    }
    return -Infinity;
  }

  addProp(scene, models, material, p) {
    const geo = models[p.model];
    const mesh = makePaintableMesh(geo, material);
    const s = p.scale ?? 1;
    mesh.scale.setScalar(s);
    mesh.position.set(...p.pos);
    mesh.rotation.y = p.rot;
    mesh.castShadow = p.shadow ?? true;
    mesh.receiveShadow = true;
    mesh.updateMatrixWorld();
    scene.add(mesh);
    // Drips that run down to the bottom pool on the floor below.
    mesh.userData.paint.onPool = (pt, team, amount) => {
      pt.y = this.floorBelow(pt.x, pt.y + 0.2, pt.z);
      this.splatSurfaces(pt, 0.12 + Math.min(amount, 1.5) * 0.12, team, null, 0.9);
    };

    const bb = geo.boundingBox;
    const cos = Math.cos(p.rot);
    const sin = Math.sin(p.rot);
    // Footprint centre (models aren't always centred on their origin).
    const ox = ((bb.min.x + bb.max.x) / 2) * s;
    const oz = ((bb.min.z + bb.max.z) / 2) * s;
    const prop = {
      mesh,
      type: p.collide,
      x: p.pos[0] + ox * cos + oz * sin,
      z: p.pos[2] - ox * sin + oz * cos,
      cos,
      sin,
      y0: p.pos[1] + bb.min.y * s,
      y1: p.pos[1] + (p.top ?? bb.max.y) * s,
      hx: ((bb.max.x - bb.min.x) / 2) * s,
      hz: ((bb.max.z - bb.min.z) / 2) * s,
      r: p.r ?? (Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2) * s,
      sphere: geo.boundingSphere.clone().applyMatrix4(mesh.matrixWorld),
    };
    // What bodies collide with and stand on: the prop itself, or its parts.
    prop.parts = (PROP_PARTS[p.model] || []).map(([x0, x1, z0, z1, top]) => {
      const lx = ((x0 + x1) / 2) * s;
      const lz = ((z0 + z1) / 2) * s;
      return {
        type: 'box',
        x: p.pos[0] + lx * cos + lz * sin,
        z: p.pos[2] - lx * sin + lz * cos,
        cos,
        sin,
        y0: prop.y0,
        y1: p.pos[1] + top * s,
        hx: ((x1 - x0) / 2) * s,
        hz: ((z1 - z0) / 2) * s,
      };
    });
    if (!prop.parts.length) prop.parts.push(prop);
    for (const c of prop.parts) c.room = this.headroom(c.x, c.y1, c.z);
    if (p.r) [prop.x, prop.z] = [p.pos[0], p.pos[2]]; // a trunk stands at the model's origin, under a lopsided crown
    this.props.push(prop);
    if (p.float) this.floats.push({ mesh, y: p.pos[1], rot: p.rot, phase: p.pos[0] * 2 + p.pos[2] });
  }

  addInstanced(scene, models, group, modelMaterial) {
    const material =
      group.material === 'model'
        ? modelMaterial // the same look (and glow) as props
        : group.material === 'glow'
          ? new THREE.MeshBasicMaterial({ vertexColors: true, fog: true })
          : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
    // Split into chunks of nearby instances, so chunks out of view (e.g. track
    // deep in the tunnels) are culled instead of drawing the whole set.
    const CHUNK = 8;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const at = [...group.at].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
    for (let start = 0; start < at.length; start += CHUNK) {
      const part = at.slice(start, start + CHUNK);
      const mesh = new THREE.InstancedMesh(models[group.model], material, part.length);
      part.forEach(([x, y, z, rot], i) => {
        q.setFromAxisAngle(_v.set(0, 1, 0), rot);
        mesh.setMatrixAt(i, m.compose(_q.set(x, y, z), q, one));
      });
      mesh.computeBoundingSphere();
      mesh.receiveShadow = group.material !== 'glow';
      scene.add(mesh);
    }
  }

  // ---------------------------------------------------------------- collision

  /** Registers a set of moving boxes (see `this.dynamic`). */
  addDynamic(set) {
    this.dynamic.push(set);
    return set;
  }

  /**
   * How high your head can go at (x, z) under a dome: the glass, or the flat
   * roof around it. Infinity on levels without one (their ceilings are boxes).
   * Only players need it: paintballs fly out through the glass.
   */
  domeCeiling(x, z) {
    const d = this.level.dome;
    if (!d) return Infinity;
    const r2 = (x - d.center[0]) ** 2 + (z - d.center[1]) ** 2;
    if (r2 >= d.radius * d.radius) return d.y;
    const R = (d.radius * d.radius + d.height * d.height) / (2 * d.height);
    return d.y + d.height - R + Math.sqrt(R * R - r2);
  }

  /**
   * True if a point is inside level geometry, a solid prop or a train. For
   * `bodies` railings count too, with a little room round curved walls.
   */
  isSolid(p, bodies = false) {
    if (!this.bounds.containsPoint(p)) return true;
    if (inBoxes(bodies ? this.boxes : this.solids, p)) return true;
    for (const w of this.panels) if (p.y > w.y0 && p.y < w.y1 && overFootprint(w, p.x, p.z)) return true;
    for (const w of this.walls) if ((bodies || !w.soft) && w.contains(p, bodies ? 0.06 : 0)) return true;
    for (const b of this.blocks) if (b.contains(p)) return true;
    for (const r of this.ramps) {
      if (p.x > r.min[0] && p.x < r.max[0] && p.z > r.min[1] && p.z < r.max[1] && p.y > r.bottom && p.y < r.heightAt(p.x, p.z)) return true;
    }
    for (const d of this.dynamic) {
      if (d.active && d.aabb.containsPoint(p) && inBoxes(d.boxes, p)) return true;
    }
    for (const s of this.slides) if (s.isSolid(p)) return true;
    return this.insideProp(p) !== null;
  }

  /** Does a straight walk from a to b, with feet at y, pass within `pad` of a railing? */
  railBetween(ax, az, bx, bz, y, pad = 0) {
    for (const { min, max } of this.rails) {
      if (y + 0.1 >= max.y || y + 0.5 <= min.y) continue;
      // Clip the line to the railing's footprint.
      let t0 = 0;
      let t1 = 1;
      for (const [a, d, lo, hi] of [[ax, bx - ax, min.x - pad, max.x + pad], [az, bz - az, min.z - pad, max.z + pad]]) {
        if (Math.abs(d) < 1e-9) {
          if (a < lo || a > hi) t1 = -1;
          continue;
        }
        t0 = Math.max(t0, Math.min((lo - a) / d, (hi - a) / d));
        t1 = Math.min(t1, Math.max((lo - a) / d, (hi - a) / d));
      }
      if (t0 <= t1) return true;
    }
    return false;
  }

  insideProp(p) {
    for (const c of this.props) {
      if (c.type === 'none' || p.y < c.y0 || p.y > c.y1) continue;
      if (overFootprint(c, p.x, p.z)) return c;
    }
    return null;
  }

  /**
   * Height of the ground under (x, z) for something whose feet are at `y`:
   * the highest box top it could stand on (no more than `step` above its feet).
   */
  groundHeight(x, z, y, step) {
    let best = topBelow(this.boxes, x, z, y + step, -Infinity);
    const ramp = this.rampHeight(x, z);
    if (ramp > best && ramp <= y + step) best = ramp;
    for (const b of this.blocks) if (b.y1 > best && b.y1 <= y + step && b.over(x, z)) best = b.y1;
    for (const d of this.dynamic) {
      const a = d.aabb;
      if (d.active && x >= a.min.x && x <= a.max.x && z >= a.min.z && z <= a.max.z) best = topBelow(d.boxes, x, z, y + step, best);
    }
    return best;
  }

  /** Clear height above a point, up to the underside of the next level box. */
  headroom(x, y, z) {
    let room = Infinity;
    for (const b of this.boxes) {
      if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z || b.max.y <= y) continue;
      room = Math.min(room, Math.max(0, b.min.y - y));
    }
    for (const b of this.blocks) if (b.y1 > y && b.over(x, z)) room = Math.min(room, Math.max(0, b.y0 - y));
    return room;
  }

  /**
   * Like groundHeight, but counting the tops of solid props too (benches,
   * bins), so the player can stand on them. Not where something `height` tall
   * wouldn't fit under the ceiling: moveCircle keeps you off those.
   */
  standHeight(x, z, y, step, height) {
    let best = this.groundHeight(x, z, y, step);
    for (const prop of this.props) {
      if (prop.type === 'none') continue;
      for (const c of prop.parts) {
        if (c.y1 > best && c.y1 <= y + step && c.room >= height && overFootprint(c, x, z)) best = c.y1;
      }
    }
    return best;
  }

  /** The floor height directly below a point (for droplets and drips). */
  floorBelow(x, y, z) {
    const g = this.groundHeight(x, z, y, 0.05);
    return g === -Infinity ? y : g;
  }

  /**
   * Pushes a vertical cylinder (feet at pos.y) out of anything taller than it
   * can step onto: level boxes, slides and props. Unless it `vaults`, railings
   * stop it however high it can step.
   */
  moveCircle(pos, radius, height, step, hitSlides = true, vaults = true) {
    const top = pos.y + height;
    pushOutOfBoxes(this.boxes, pos, radius, pos.y + step, top);
    if (!vaults) pushOutOfBoxes(this.rails, pos, radius, pos.y + 0.1, top);
    for (const w of this.panels) {
      if (w.y1 > pos.y + step && w.y0 < top) pushOutOfRect(pos, radius, w.x, w.z, w.hx, w.hz, w.cos, w.sin);
    }
    for (const d of this.dynamic) {
      const a = d.aabb;
      if (!d.active || pos.x < a.min.x - radius || pos.x > a.max.x + radius || pos.z < a.min.z - radius || pos.z > a.max.z + radius) continue;
      pushOutOfBoxes(d.boxes, pos, radius, pos.y + step, top);
    }
    this.pushOffWalls(pos, radius, pos.y + step, top);
    const { x, z } = pos; // clear of the walls
    if (hitSlides) for (const s of this.slides) s.pushOut(pos, radius, pos.y + step, top);
    for (const prop of this.props) {
      if (prop.type === 'none') continue;
      for (const c of prop.parts) {
        if ((c.y1 <= pos.y + step && c.room >= height) || c.y1 <= pos.y || c.y0 >= top) continue;
        if (c.type === 'circle') {
          const dx = pos.x - c.x;
          const dz = pos.z - c.z;
          const min = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < min * min && d2 > 1e-8) {
            const d = Math.sqrt(d2);
            pos.x += (dx / d) * (min - d);
            pos.z += (dz / d) * (min - d);
          }
        } else {
          pushOutOfRect(pos, radius, c.x, c.z, c.hx, c.hz, c.cos, c.sin);
        }
      }
    }
    // A prop can push you into a wall, or (if you fall deep into it) right
    // through one. Overlapping the prop is the lesser evil: you can walk out.
    _v.set(pos.x, pos.y + height / 2, pos.z);
    const pushed = Math.hypot(pos.x - x, pos.z - z);
    if (pushed > 0.6 || (pushed > 0 && (inBoxes(this.boxes, _v) || this.walls.some((w) => w.contains(_v))))) {
      pos.x = x;
      pos.z = z;
    } else if (pushed > 0) {
      // Walls win: otherwise a prop can press you flat against one, with the
      // camera poking through to the outside.
      pushOutOfBoxes(this.boxes, pos, radius, pos.y + step, top);
      if (!vaults) pushOutOfBoxes(this.rails, pos, radius, pos.y + 0.1, top);
      this.pushOffWalls(pos, radius, pos.y + step, top);
    }
    pos.x = THREE.MathUtils.clamp(pos.x, this.bounds.min.x + radius, this.bounds.max.x - radius);
    pos.z = THREE.MathUtils.clamp(pos.z, this.bounds.min.z + radius, this.bounds.max.z - radius);
  }

  /** moveCircle for the curved walls and blocks. */
  pushOffWalls(pos, radius, stepTop, top) {
    for (const b of this.blocks) if (b.y1 > stepTop && b.y0 < top) b.push(pos, radius);
    for (const w of this.walls) if (w.y1 > stepTop && w.y0 < top) w.push(pos, radius);
  }

  // -------------------------------------------------------------------- paint

  /**
   * Splats paint at a world point onto every nearby surface and prop, so a hit
   * near a corner or the base of a prop paints both. `vel` is the ball's
   * velocity (optional), used to smear glancing hits.
   */
  splat(p, radius, team, vel = null, amount = 1.1) {
    this.splatSurfaces(p, radius, team, vel, amount, true);
    for (const c of this.props) {
      if (c.sphere.distanceToPoint(p) < radius) c.mesh.userData.paint.splat(p, radius, team, amount);
    }
    for (const s of this.slides) s.splat(p, radius, team, amount);
    for (const f of this.fittings) if (f.box.distanceToPoint(p) < radius) f.mesh.userData.paint.splat(p, radius, team, amount);
    for (const d of this.dynamic) {
      if (!d.active || d.aabb.distanceToPoint(p) > radius) continue;
      for (const m of d.meshes) {
        const bs = m.geometry.boundingSphere;
        _v.copy(bs.center).applyMatrix4(m.matrixWorld);
        if (_v.distanceTo(p) < bs.radius + radius) m.userData.paint.splat(p, radius, team, amount);
      }
    }
  }

  splatSurfaces(p, radius, team, vel = null, amount = 1.1, pools = false) {
    let wall = null;
    let wallDist = 0.15;
    const roll = rollSplat();
    for (const s of this.surfaces) {
      const d = s.splat(p, radius, team, vel, amount, roll);
      if (d !== null && s.kind === 'wall' && d < wallDist) {
        wall = s;
        wallDist = d;
      }
    }
    // Paint running down a wall gathers at its foot. The drips live on the
    // GPU, so rather than read them back, schedule a puddle for roughly when
    // they'd arrive.
    if (pools && wall && amount >= 1 && p.y - wall.bottomY < 2.5) {
      const n = wall.normal;
      this.pendingPools.push({
        t: 0.4 + (p.y - wall.bottomY) / 0.6,
        point: new THREE.Vector3(p.x + n.x * 0.12, wall.bottomY, p.z + n.z * 0.12),
        r: radius * (0.35 + Math.random() * 0.25),
        team,
      });
    }
  }

  /** Which team's paint is underfoot at pos (feet), or TEAM.NONE. */
  ownerAt(pos) {
    // The floor nearest your feet (a step can overlap the deck it's set into).
    let owner = TEAM.NONE;
    let best = 0.35;
    for (const s of this.floors) {
      const d = Math.abs((s.ramp ? s.ramp.heightAt(pos.x, pos.z) : s.mesh.position.y) - pos.y);
      if (d > best || (d === best && owner !== TEAM.NONE)) continue;
      const o = s.ownerAt(pos);
      if (o < 0) continue;
      owner = o;
      best = d;
    }
    return owner;
  }

  /** Share of floor and wall area painted by each team (0..1). */
  coverage() {
    let total = 0;
    let player = 0;
    let enemy = 0;
    for (const s of this.surfaces) {
      if (s.kind === 'ceiling' || s.style === 'void') continue;
      const area = s.area;
      const cells = Math.max(1, s.cellCount);
      total += area;
      player += (s.counts[TEAM.PLAYER] / cells) * area;
      enemy += (s.counts[TEAM.ENEMY] / cells) * area;
    }
    return { player: player / total, enemy: enemy / total };
  }

  /** Cleans off every bit of paint. */
  reset() {
    this.pendingPools.length = 0;
    for (const s of this.surfaces) s.reset();
    const meshes = [...this.props, ...this.slides, ...this.fittings].map((x) => x.mesh);
    for (const m of [...meshes, ...this.dynamic.flatMap((d) => d.meshes)]) m.userData.paint.reset();
  }

  /** Advances the paint fluid on every surface (GPU) and mesh (CPU). */
  update(dt, renderer) {
    for (let i = this.pendingPools.length - 1; i >= 0; i--) {
      const pool = this.pendingPools[i];
      pool.t -= dt;
      if (pool.t > 0) continue;
      this.splatSurfaces(pool.point, pool.r, pool.team, null, 0.9);
      this.pendingPools.splice(i, 1);
    }
    for (const s of this.surfaces) s.update(dt, renderer);
    updateMeshPaint(dt);
    this.time = (this.time || 0) + dt;
    for (const f of this.floats) {
      f.mesh.position.y = f.y + Math.sin(this.time * 1.3 + f.phase) * 0.04;
      f.mesh.rotation.set(Math.sin(this.time * 1.1 + f.phase) * 0.05, f.rot + Math.sin(this.time * 0.17 + f.phase) * 0.6, Math.cos(this.time * 0.9 + f.phase) * 0.05);
    }
    for (const f of this.falls) {
      f.map.offset.y += dt * 1.1;
      f.foam.scale.setScalar(1 + Math.sin(this.time * 7) * 0.03);
    }
    // Drift the water's ripples.
    for (const w of this.water) {
      w.maps.forEach((m, i) => {
        m.offset.x += dt * (i % 2 ? -0.02 : 0.03);
        m.offset.y += dt * (i % 2 ? 0.024 : 0.017);
      });
    }
  }
}

/** A level outline as flat geometry facing up, with texture coordinates in metres. */
function flatGeometry(outline) {
  const geo = new THREE.ShapeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z))));
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// Waves that repeat across a tile: [waves across, waves down, height, phase].
const WAVES = [[1, 2, 1, 0.3], [2, -1, 1, 1.7], [3, 2, 0.6, 4.1], [-2, 4, 0.5, 2.2], [5, 1, 0.35, 5.2], [4, -5, 0.3, 0.9], [7, 3, 0.18, 3.3]];

/** A tileable normal map of gentle ripples. */
function rippleNormals() {
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let dx = 0;
      let dy = 0;
      for (const [a, b, h, p] of WAVES) {
        const k = Math.cos(((a * x + b * y) / n) * Math.PI * 2 + p) * h * 0.16;
        dx += a * k;
        dy += b * k;
      }
      const l = Math.hypot(dx, dy, 2.4);
      img.data.set([128 - (dx / l) * 127, 128 - (dy / l) * 127, 128 + (2.4 / l) * 127, 255], (y * n + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** White streaks running down, for falling water (tileable). */
function streakTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  ctx.fillStyle = 'rgba(190,232,246,0.35)';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 90; i++) {
    const [x, y, h] = [rnd() * 128, rnd() * 256, 40 + rnd() * 120];
    ctx.fillStyle = `rgba(255,255,255,${0.2 + rnd() * 0.5})`;
    for (const o of [0, -256]) ctx.fillRect(x, y + o, 1 + rnd() * 2, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** The net of light that ripples throw on a pool floor (tileable): edges between scattered points. */
function causticTexture() {
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(n, n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const G = 6; // one point in each square of a 6 x 6 grid
  const pts = Array.from({ length: G * G }, () => [rnd(), rnd()]);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      // Bend the cells so the lines curve.
      const u = (x / n) * G + Math.sin((y / n) * Math.PI * 4) * 0.22;
      const v = (y / n) * G + Math.sin((x / n) * Math.PI * 4 + 1) * 0.22;
      let a = 9;
      let b = 9;
      for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
        for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
          const p = pts[((j + G) % G) * G + ((i + G) % G)];
          const d = Math.hypot(i + p[0] - u, j + p[1] - v);
          if (d < a) [a, b] = [d, a];
          else if (d < b) b = d;
        }
      }
      const g = 255 * Math.max(0, 1 - (b - a) * 3.4) ** 2.2;
      img.data.set([g, g, g, 255], (y * n + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function inBoxes(boxes, p) {
  for (const b of boxes) {
    if (p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z) return true;
  }
  return false;
}

/** True if (x, z) is over a prop's (or prop part's) footprint. */
function overFootprint(c, x, z) {
  const dx = x - c.x;
  const dz = z - c.z;
  if (c.type === 'circle') return dx * dx + dz * dz < c.r * c.r;
  return Math.abs(dx * c.cos - dz * c.sin) < c.hx && Math.abs(dx * c.sin + dz * c.cos) < c.hz;
}

/** The highest box top under (x, z) that is no higher than `maxY`. */
function topBelow(boxes, x, z, maxY, best) {
  for (const b of boxes) {
    if (x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z) continue;
    const top = b.max.y;
    if (top <= maxY && top > best) best = top;
  }
  return best;
}

/** Pushes a cylinder out of every box it overlaps that it can't step onto. */
function pushOutOfBoxes(boxes, pos, radius, stepTop, top) {
  for (const b of boxes) {
    if (b.max.y <= stepTop || b.min.y >= top) continue;
    pushOutOfRect(pos, radius, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, (b.max.x - b.min.x) / 2, (b.max.z - b.min.z) / 2, 1, 0);
  }
}

/** Pushes a circle out of a (possibly rotated) rectangle on the XZ plane. */
function pushOutOfRect(pos, radius, cx, cz, hx, hz, cos, sin) {
  const dx = pos.x - cx;
  const dz = pos.z - cz;
  let lx = dx * cos - dz * sin;
  let lz = dx * sin + dz * cos;
  const ex = lx - THREE.MathUtils.clamp(lx, -hx, hx);
  const ez = lz - THREE.MathUtils.clamp(lz, -hz, hz);
  const d2 = ex * ex + ez * ez;
  if (d2 >= radius * radius) return;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    lx += (ex / d) * (radius - d);
    lz += (ez / d) * (radius - d);
  } else if (hx - Math.abs(lx) < hz - Math.abs(lz)) {
    lx = Math.sign(lx || 1) * (hx + radius);
  } else {
    lz = Math.sign(lz || 1) * (hz + radius);
  }
  pos.x = cx + lx * cos + lz * sin;
  pos.z = cz - lx * sin + lz * cos;
}
