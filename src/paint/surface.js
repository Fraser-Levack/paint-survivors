import * as THREE from 'three';
import { TEAM } from '../constants.js';
import { getSplatMask } from './splatMask.js';
import { applySurfacePaint } from './materials.js';
import { extent, inside, pieces } from '../level/shapes.js';

const MAX_SPLATS = 24; // splats injected per sim pass; extras wait a frame
const ACTIVE_TIME = 12; // seconds a surface keeps simulating after its last splat (until dry)

// ---- One shared GPU pass: flow + spread + dry + inject splats. ----

const SIM_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SIM_FRAG = /* glsl */ `
#define MAX_SPLATS ${MAX_SPLATS}
uniform sampler2D uPrev;
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform vec2 uSize;
uniform float uDt;
uniform float uFlow;
uniform float uStick;
uniform float uSpread;
uniform float uDry;
uniform int uGravity;
uniform int uCount;
uniform vec4 uSplatA[MAX_SPLATS]; // centre x, y (metres, plane-local), radius, angle
uniform vec4 uSplatB[MAX_SPLATS]; // team, amount, stretch, atlas cell
varying vec2 vUv;

float hash1(float n) { return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
float excess(float w, float s) { return max(0.0, w - s); }

void main() {
  vec4 c = texture2D(uPrev, vUv);
  vec4 l = texture2D(uPrev, vUv - vec2(uTexel.x, 0.0));
  vec4 r = texture2D(uPrev, vUv + vec2(uTexel.x, 0.0));
  vec4 d = texture2D(uPrev, vUv - vec2(0.0, uTexel.y));
  vec4 u = texture2D(uPrev, vUv + vec2(0.0, uTexel.y));
  float wet = c.r, dry = c.g, wetT = c.b, dryT = c.a;

  // Gravity (walls): wet paint above a per-column "stickiness" runs one texel
  // down per step. Varying stickiness by column splits sheets into drips, and
  // each texel a drip passes keeps a little paint, leaving a trail.
  if (uGravity == 1) {
    // Smooth noise across ~6 texels so neighbouring columns drip together as one rivulet.
    float cx = vUv.x / uTexel.x / 6.0;
    float fx = fract(cx);
    float stick = uStick * (0.45 + 1.1 * mix(hash1(floor(cx)), hash1(floor(cx) + 1.0), fx * fx * (3.0 - 2.0 * fx)));
    float k = min(1.0, uFlow * uDt);
    float outSelf = excess(wet, stick) * k;
    float inUp = vUv.y + uTexel.y < 1.0 ? excess(u.r, stick) * k : 0.0;
    float kept = wet - outSelf;
    float nw = kept + inUp;
    if (nw > 1e-5) wetT = (kept * wetT + inUp * u.b) / nw;
    wet = nw;
  }

  // Spread: excess wet paint relaxes into its neighbours (puddles round out).
  float eS = excess(c.r, uStick);
  float eL = excess(l.r, uStick), eR = excess(r.r, uStick);
  float eD = excess(d.r, uStick), eU = excess(u.r, uStick);
  float delta = min(0.25, uSpread * uDt) * ((eL + eR + eD + eU) - 4.0 * eS);
  if (delta > 0.0) {
    float tIn = (eL * l.b + eR * r.b + eD * d.b + eU * u.b) / (eL + eR + eD + eU + 1e-5);
    wetT = mix(wetT, tIn, delta / (wet + delta));
  }
  wet = max(0.0, wet + delta);

  // Drying: wet paint sets into the dry layer, taking over its colour.
  float amt = min(wet, uDry * uDt * (0.5 + wet));
  wet -= amt;
  if (dry < 0.02) dryT = wetT;
  else if (c.r > 0.01) dryT = mix(dryT, wetT, min(1.0, uDt * 4.0 + amt * 20.0));
  dry = min(2.0, dry + amt);
  if (wet < 0.002) { dry = min(2.0, dry + wet); wet = 0.0; }

  // New splats this frame.
  vec2 p = (vUv - 0.5) * uSize;
  for (int i = 0; i < MAX_SPLATS; i++) {
    if (i >= uCount) break;
    vec4 A = uSplatA[i];
    vec4 B = uSplatB[i];
    vec2 dd = p - A.xy;
    float ext = A.z * 1.8 * B.z;
    if (abs(dd.x) > ext || abs(dd.y) > ext) continue;
    float ca = cos(A.w), sa = sin(A.w);
    vec2 q = vec2(ca * dd.x + sa * dd.y, -sa * dd.x + ca * dd.y);
    q.x /= B.z;
    vec2 m = q / (A.z * 3.6) + 0.5;
    if (m.x < 0.0 || m.y < 0.0 || m.x > 1.0 || m.y > 1.0) continue;
    vec2 cell = vec2(mod(B.w, 2.0), floor(B.w * 0.5)) * 0.5;
    float add = texture2D(uMask, cell + m * 0.5).r * B.y;
    if (add > 0.001) {
      wetT = mix(wetT, B.x, add / (add + wet * 0.35 + 1e-4));
      wet = min(2.0, wet + add);
      if (dry < 0.02) dryT = wetT;
    }
  }

  gl_FragColor = vec4(wet, dry, wetT, dryT);
}`;

let sim = null;
function getSim() {
  if (sim) return sim;
  const material = new THREE.ShaderMaterial({
    vertexShader: SIM_VERT,
    fragmentShader: SIM_FRAG,
    uniforms: {
      uPrev: { value: null },
      uMask: { value: getSplatMask() },
      uTexel: { value: new THREE.Vector2() },
      uSize: { value: new THREE.Vector2() },
      uDt: { value: 0 },
      uFlow: { value: 0 },
      uStick: { value: 0 },
      uSpread: { value: 0 },
      uDry: { value: 0 },
      uGravity: { value: 0 },
      uCount: { value: 0 },
      uSplatA: { value: Array.from({ length: MAX_SPLATS }, () => new THREE.Vector4()) },
      uSplatB: { value: Array.from({ length: MAX_SPLATS }, () => new THREE.Vector4()) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  scene.add(quad);
  sim = { material, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  return sim;
}

const PARAMS = {
  floor: { gravity: 0, flow: 0, stick: 0.5, spread: 5, dry: 0.1 },
  wall: { gravity: 1, flow: 10, stick: 0.5, spread: 3, dry: 0.1 },
  ceiling: { gravity: 0, flow: 0, stick: 0.8, spread: 1, dry: 0.12 },
};

const _v = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _clear = new THREE.Color();

/** A random splat shape: which way round it goes, and which of the four stamps. */
export const rollSplat = () => ({ angle: Math.random() * Math.PI * 2, cell: (Math.random() * 4) | 0 });

/**
 * A flat surface (floor or wall) whose paint is a fluid simulated on the GPU.
 * A coarse CPU grid also records which team owns each cell, for the turf score
 * and for the paint under the player's and enemies' feet.
 */
export class PaintSurface {
  /**
   * width/height in metres. base: { map, roughness } from level/textures.js.
   * kind: 'floor' | 'wall' | 'ceiling' (walls drip, floors puddle).
   */
  constructor({ width, height, ppm = 25.6, cell = 0.5, base, kind = 'floor', geometry = null }) {
    this.width = width;
    this.height = height;
    this.kind = kind;
    this.params = PARAMS[kind];
    this.normal = new THREE.Vector3();

    // Ping-pong paint state.
    const w = Math.max(4, Math.min(2048, Math.round(width * ppm)));
    const h = Math.max(4, Math.min(2048, Math.round(height * ppm)));
    const rt = () =>
      new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        generateMipmaps: false,
      });
    this.targets = [rt(), rt()];
    this.read = 0;
    this.texel = new THREE.Vector2(1 / w, 1 / h);
    this.needsClear = true;
    this.queue = [];
    this.activeTime = 0;

    this.uniforms = {
      uPaint: { value: this.targets[0].texture },
      uPaintTexel: { value: this.texel },
      uPaintSize: { value: new THREE.Vector2(width, height) },
      uPaintAxisV: { value: new THREE.Vector3(0, 1, 0) },
    };
    const material = new THREE.MeshStandardMaterial({ map: base.map || null, roughness: base.roughness ?? 0.85 });
    if (base.glass) {
      // See-through, except where it's painted (and the paint shows from both sides).
      Object.assign(material, { color: new THREE.Color(base.glass.color), transparent: true, opacity: base.glass.opacity, side: THREE.DoubleSide, depthWrite: false });
      material.defines = { ...material.defines, PAINT_GLASS: '' };
    }
    applySurfacePaint(material, this.uniforms);
    this.mesh = new THREE.Mesh(geometry || new THREE.PlaneGeometry(width, height), material);
    this.mesh.receiveShadow = !base.glass;
    if (base.glass) this.mesh.renderOrder = base.glass.order;

    this.cell = cell;
    this.cols = Math.ceil(width / cell);
    this.rows = Math.ceil(height / cell);
    this.owner = new Uint8Array(this.cols * this.rows);
    this.counts = [this.cols * this.rows, 0, 0];
    this.cellCount = this.cols * this.rows; // cells that count toward the score
    this.area = width * height;
  }

  /** A world point in the surface's own flat space: x and y across it, z out from it. */
  toLocal(worldPoint, out) {
    return out.copy(worldPoint).applyMatrix4(this.inverse);
  }

  /** A world direction in that space (at the last point given to toLocal). */
  toLocalDirection(dir, out) {
    return out.copy(dir).transformDirection(this.inverse);
  }

  /** Call once the mesh is placed. */
  finalize() {
    this.mesh.updateMatrixWorld();
    this.uniforms.uPaintAxisV.value.setFromMatrixColumn(this.mesh.matrixWorld, 1).normalize();
    this.normal.setFromMatrixColumn(this.mesh.matrixWorld, 2).normalize();
    this.inverse = _inv.copy(this.mesh.matrixWorld).invert().clone();
  }

  /**
   * Queues a splat at a world point. `vel` (optional) is the ball's velocity:
   * glancing hits stretch the splat along the direction of travel.
   */
  /**
   * Paints a splat. `roll` ({ angle, cell }) picks its shape: one hit passes the
   * same to every surface, so it matches up across joins and poster edges.
   */
  splat(worldPoint, radius, team, vel = null, amount = 1.1, roll = rollSplat()) {
    const l = this.toLocal(worldPoint, _v);
    // Only the front side, and only close to the plane.
    if (l.z >= radius || l.z < -0.05) return null;
    const dist = Math.abs(l.z);
    const r = Math.sqrt(radius * radius - l.z * l.z);
    const hw = this.width / 2;
    const hh = this.height / 2;
    if (l.x < -hw - r || l.x > hw + r || l.y < -hh - r || l.y > hh + r) return null;

    let { angle } = roll;
    let stretch = 1;
    let cx = l.x;
    let cy = l.y;
    if (vel) {
      this.toLocalDirection(vel, _d);
      const along = Math.hypot(_d.x, _d.y);
      if (along > 0.05) {
        angle = Math.atan2(_d.y, _d.x);
        stretch = Math.min(2.4, 1 / Math.max(Math.abs(_d.z), 0.42));
        // Momentum carries the paint forward a little.
        cx += (_d.x / along) * r * 0.35 * (stretch - 1);
        cy += (_d.y / along) * r * 0.35 * (stretch - 1);
      }
    }
    this.enqueue({ x: cx, y: cy, r, angle, team: team === TEAM.ENEMY ? 1 : 0, amount, stretch, cell: roll.cell });
    this.activeTime = ACTIVE_TIME;
    this.claim(l.x, l.y, r * 0.85, team);
    return dist;
  }

  enqueue(splat) {
    this.queue.push(splat);
  }

  claim(x, y, core, team) {
    const hw = this.width / 2;
    const hh = this.height / 2;
    const c0 = Math.max(0, Math.floor((x - core + hw) / this.cell));
    const c1 = Math.min(this.cols - 1, Math.floor((x + core + hw) / this.cell));
    const r0 = Math.max(0, Math.floor((y - core + hh) / this.cell));
    const r1 = Math.min(this.rows - 1, Math.floor((y + core + hh) / this.cell));
    for (let row = r0; row <= r1; row++) {
      const cy = (row + 0.5) * this.cell - hh;
      for (let col = c0; col <= c1; col++) {
        const cx = (col + 0.5) * this.cell - hw;
        if ((cx - x) ** 2 + (cy - y) ** 2 > core * core) continue;
        const i = row * this.cols + col;
        if (this.off?.[i]) continue;
        this.counts[this.owner[i]]--;
        this.owner[i] = team;
        this.counts[team]++;
      }
    }
  }

  /** Back to bare: no paint, and none on its way. (The GPU's side is wiped on the next update.) */
  reset() {
    this.needsClear = true;
    this.queue.length = 0;
    this.activeTime = 0;
    this.owner.fill(TEAM.NONE);
    this.counts = [this.cellCount, 0, 0];
  }

  /** Which team's paint is at this world point: TEAM.NONE if unpainted, -1 if off the surface. */
  ownerAt(worldPoint) {
    const l = this.toLocal(worldPoint, _v);
    const col = Math.floor((l.x + this.width / 2) / this.cell);
    const row = Math.floor((l.y + this.height / 2) / this.cell);
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return -1;
    const i = row * this.cols + col;
    return this.off?.[i] ? -1 : this.owner[i];
  }

  /** Runs one sim step on the GPU if this surface has wet paint or new splats. */
  update(dt, renderer) {
    if (this.needsClear) {
      const prevAlpha = renderer.getClearAlpha();
      renderer.getClearColor(_clear);
      renderer.setClearColor(0x000000, 0);
      for (const t of this.targets) {
        renderer.setRenderTarget(t);
        renderer.clear(true, false, false);
      }
      renderer.setRenderTarget(null);
      renderer.setClearColor(_clear, prevAlpha);
      this.needsClear = false;
    }
    if (this.activeTime <= 0 && this.queue.length === 0) return;
    this.activeTime -= dt;

    const { material, scene, camera } = getSim();
    const u = material.uniforms;
    const p = this.params;
    u.uPrev.value = this.targets[this.read].texture;
    u.uTexel.value.copy(this.texel);
    u.uSize.value.set(this.width, this.height);
    u.uDt.value = dt;
    u.uFlow.value = p.flow;
    u.uStick.value = p.stick;
    u.uSpread.value = p.spread;
    u.uDry.value = p.dry;
    u.uGravity.value = p.gravity;

    const n = Math.min(MAX_SPLATS, this.queue.length);
    for (let i = 0; i < n; i++) {
      const s = this.queue[i];
      u.uSplatA.value[i].set(s.x, s.y, s.r, s.angle);
      u.uSplatB.value[i].set(s.team, s.amount, s.stretch, s.cell);
    }
    u.uCount.value = n;
    this.queue.splice(0, n);

    const write = 1 - this.read;
    renderer.setRenderTarget(this.targets[write]);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.read = write;
    this.uniforms.uPaint.value = this.targets[write].texture;
  }
}

/**
 * A flat floor (or, with `down`, ceiling) with any outline, and holes in it.
 * Its paint covers the rectangle round the outline; the parts outside it
 * aren't drawn, and don't count toward the score.
 */
export class ShapeSurface extends PaintSurface {
  constructor({ outline, holes = [], y, down = false, ...rest }) {
    const [x0, z0, x1, z1] = extent(outline);
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const flip = down ? 1 : -1; // which way the plane's y runs along world z
    const to2 = ([x, z]) => new THREE.Vector2(x - cx, (z - cz) * flip);
    const shape = new THREE.Shape(outline.map(to2));
    for (const h of holes) shape.holes.push(new THREE.Path(h.map(to2)));
    const geometry = new THREE.ShapeGeometry(shape);
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (x1 - x0) + 0.5, pos.getY(i) / (z1 - z0) + 0.5);
    super({ ...rest, width: x1 - x0, height: z1 - z0, geometry });
    this.mesh.position.set(cx, y, cz);
    this.mesh.rotation.x = (flip * Math.PI) / 2;

    const on = (x, z) => inside(outline, x, z) && !holes.some((h) => inside(h, x, z));
    this.off = new Uint8Array(this.owner.length).fill(1);
    this.cellCount = 0;
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const x = x0 + (col + 0.5) * this.cell;
        const z = cz + ((row + 0.5) * this.cell - this.height / 2) * flip;
        const h = this.cell * 0.4;
        if (![[0, 0], [-h, -h], [h, -h], [-h, h], [h, h]].some(([a, b]) => on(x + a, z + b))) continue;
        this.off[row * this.cols + col] = 0;
        this.cellCount++;
      }
    }
    this.counts = [this.cellCount, 0, 0];
    this.area = this.cellCount * this.cell * this.cell;
  }
}

const SHARP = Math.cos((35 * Math.PI) / 180); // corners sharper than this stay creased

/**
 * An upright wall that bends along a path of [x, z] points, visible from the
 * path's face side (see level/shapes.js). It's one surface all the way along,
 * so paint wraps round its curves. `closed` joins the ends.
 */
export class RibbonSurface extends PaintSurface {
  constructor({ path, y, closed = false, ...rest }) {
    const all = pieces(path, closed);
    const length = all[all.length - 1].s + all[all.length - 1].len;
    const position = [];
    const normal = [];
    const uv = [];
    const index = [];
    all.forEach((k, i) => {
      const n = [-k.dz, k.dx];
      // Shade smoothly across gentle bends.
      const blend = (o) => {
        if (!o) return n;
        const m = [-o.dz, o.dx];
        if (m[0] * n[0] + m[1] * n[1] < SHARP) return n;
        const l = Math.hypot(m[0] + n[0], m[1] + n[1]);
        return [(m[0] + n[0]) / l, (m[1] + n[1]) / l];
      };
      const ends = [
        [0, blend(all[i - 1] || (closed && all[all.length - 1]))],
        [k.len, blend(all[i + 1] || (closed && all[0]))],
      ];
      const base = position.length / 3;
      for (const [t, m] of ends) {
        for (const v of [0, 1]) {
          position.push(k.x + k.dx * t, y[v], k.z + k.dz * t);
          normal.push(m[0], 0, m[1]);
          uv.push((k.s + t) / length, v);
        }
      }
      index.push(base, base + 2, base + 1, base + 2, base + 3, base + 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    super({ ...rest, width: length, height: y[1] - y[0], geometry, kind: 'wall' });
    this.pieces = all;
    this.closed = closed;
    this.midY = (y[0] + y[1]) / 2;
    this.box = extent(path);
    this.at = all[0]; // the piece nearest the last point asked about
  }

  toLocal(p, out) {
    let min = Infinity;
    let along = 0;
    for (const k of this.pieces) {
      const t = (p.x - k.x) * k.dx + (p.z - k.z) * k.dz;
      const c = Math.min(k.len, Math.max(0, t));
      const d = (k.x + k.dx * c - p.x) ** 2 + (k.z + k.dz * c - p.z) ** 2;
      if (d >= min) continue;
      min = d;
      this.at = k;
      // Past the end of an open wall, keep counting.
      const past = !this.closed && ((k === this.pieces[0] && t < 0) || (k === this.pieces[this.pieces.length - 1] && t > k.len));
      along = k.s + (past ? t : c);
    }
    const { x, z, dx, dz } = this.at;
    const side = (p.z - z) * dx - (p.x - x) * dz;
    return out.set(along - this.width / 2, p.y - this.midY, Math.sign(side || 1) * Math.max(Math.abs(side), 0));
  }

  toLocalDirection(dir, out) {
    const { dx, dz } = this.at;
    return out.set(dir.x * dx + dir.z * dz, dir.y, dir.z * dx - dir.x * dz).normalize();
  }

  splat(p, radius, team, vel, amount, roll) {
    const b = this.box;
    if (p.x < b[0] - radius || p.x > b[2] + radius || p.z < b[1] - radius || p.z > b[3] + radius) return null;
    const d = super.splat(p, radius, team, vel, amount, roll);
    if (d !== null) this.normal.set(-this.at.dz, 0, this.at.dx);
    return d;
  }

  /** On a closed wall, a splat near the join is drawn at both ends. */
  enqueue(splat) {
    super.enqueue(splat);
    if (!this.closed) return;
    const reach = splat.r * 2 * splat.stretch;
    if (splat.x < reach - this.width / 2) super.enqueue({ ...splat, x: splat.x + this.width });
    else if (splat.x > this.width / 2 - reach) super.enqueue({ ...splat, x: splat.x - this.width });
  }
}
