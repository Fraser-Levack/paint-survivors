import * as THREE from 'three';
import { makePaintableMesh } from './assets.js';

// A water slide: an open trough swept along a smooth curve. It's one seamless
// paintable mesh (so paint runs all the way down it), solid to paintballs and
// to anyone walking into it. The player rides it (see Player).
//
// Cross-section, in the curve's local frame: the rider's seat (the bottom of
// the trough) is at the origin, and the pipe's centre is CENTRE above it.

const CENTRE = 0.5;
const INNER = 0.5; // radius of the trough's inside
const OUTER = 0.6;
const EDGE = 0.7; // the pipe is cut open above this height
const RIM_R = 0.05; // the round handrail along each edge
const RIM_Y = 0.68;
const RIM_Z = 0.55;
const CELL = 0.045; // mesh (and so paint) resolution, metres
const FRAME = 0.1; // spacing of the collision frames along the curve
// Paintballs move up to 0.2 m between checks (and beams 0.25), so the shell is
// thicker on the inside than it looks: none slip through.
const SOLID_INNER = 0.35;
const MOUTH = 1; // the first metre, at the platform, never blocks your way in

// IronSmith exports its colours without converting them from sRGB, so do the
// same here to match the other models.
const ironSmith = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
const YELLOW = ironSmith('#FFB627');
const RED = ironSmith('#E8473C');
const WHITE = ironSmith('#F4F7FA');

const _d = new THREE.Vector3();

export class Slide {
  constructor(scene, material, path) {
    this.curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    this.curve.arcLengthDivisions = 600;
    this.length = this.curve.getLength();
    this.start = this.curve.getPointAt(0);

    const n = Math.ceil(this.length / FRAME);
    this.frames = Array.from({ length: n + 1 }, (_, i) => this.frameAt(i / n));
    this.box = new THREE.Box3().setFromPoints(this.frames.map((f) => f.p)).expandByScalar(1);

    this.mesh = makePaintableMesh(this.buildGeometry(), material);
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  /** Position and axes at u (0..1): t along the slide, up square to it, side = t x up. */
  frameAt(u) {
    const p = this.curve.getPointAt(u);
    const t = this.curve.getTangentAt(u);
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(t, -t.y).normalize();
    return { s: u * this.length, p, t, up, side: new THREE.Vector3().crossVectors(t, up) };
  }

  buildGeometry() {
    const rings = Math.ceil(this.length / CELL);
    const frames = Array.from({ length: rings + 1 }, (_, i) => this.frameAt(i / rings));
    const position = [];
    const normal = [];
    const color = [];
    const index = [];
    const vertex = (f, y, z, nx, ny, nz, c) => {
      for (const k of ['x', 'y', 'z']) {
        position.push(f.p[k] + f.up[k] * y + f.side[k] * z);
        normal.push(f.t[k] * nx + f.up[k] * ny + f.side[k] * nz);
      }
      color.push(c.r, c.g, c.b);
      return position.length / 3 - 1;
    };

    const strips = profile();
    for (const strip of strips) {
      const base = position.length / 3;
      const w = strip.points.length;
      for (const f of frames) for (const [y, z, ny, nz] of strip.points) vertex(f, y, z, 0, ny, nz, strip.color);
      for (let i = 0; i < rings; i++) {
        for (let j = 0; j < w - 1; j++) {
          const a = base + i * w + j;
          index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
        }
      }
    }

    // Close the two ends: the shell's thickness, and the handrails' tips.
    for (const [f, nx] of [[frames[0], -1], [frames[rings], 1]]) {
      const tri = (a, b, c) => (nx > 0 ? index.push(a, b, c) : index.push(a, c, b));
      const cut = Math.asin((EDGE - CENTRE) / OUTER);
      const steps = 48;
      let prev = null;
      for (let i = 0; i <= steps; i++) {
        const a = -Math.PI - cut + ((Math.PI + 2 * cut) * i) / steps;
        const at = (r) => vertex(f, CENTRE + Math.sin(a) * r, Math.cos(a) * r, nx, 0, 0, YELLOW);
        const pair = [at(INNER), at(OUTER)];
        if (prev) {
          tri(prev[0], pair[0], prev[1]);
          tri(prev[1], pair[0], pair[1]);
        }
        prev = pair;
      }
      for (const side of [-1, 1]) {
        const mid = vertex(f, RIM_Y, side * RIM_Z, nx, 0, 0, WHITE);
        let last = -1;
        for (let i = 0; i <= 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const v = vertex(f, RIM_Y + Math.sin(a) * RIM_R, side * RIM_Z + Math.cos(a) * RIM_R, nx, 0, 0, WHITE);
          if (last >= 0) tri(mid, v, last);
          last = v;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geo.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array((position.length / 3) * 4), 4, true));
    geo.setIndex(index);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    geo.userData.grain = 1; // drips as fine as on a 1 m prop, not scaled up to the whole slide
    return geo;
  }

  /** The collision frame nearest a point. */
  nearest(p) {
    let best = null;
    let min = Infinity;
    for (const f of this.frames) {
      const d = f.p.distanceToSquared(p);
      if (d < min) {
        min = d;
        best = f;
      }
    }
    return best;
  }

  /** True if a point is inside the trough's shell or handrails. */
  isSolid(p) {
    if (!this.box.containsPoint(p)) return false;
    const f = this.nearest(p);
    _d.subVectors(p, f.p);
    if (Math.abs(_d.dot(f.t)) > FRAME * 1.5) return false; // past either end (or far off)
    const y = _d.dot(f.up);
    const z = _d.dot(f.side);
    if (Math.hypot(y - RIM_Y, Math.abs(z) - RIM_Z) < RIM_R) return true;
    const r = Math.hypot(y - CENTRE, z);
    return y < EDGE && r > SOLID_INNER && r < OUTER;
  }

  /** Pushes an upright body sideways out of any stretch of slide it can't step over or pass under. */
  pushOut(pos, radius, stepTop, top) {
    const { min, max } = this.box;
    if (pos.x < min.x || pos.x > max.x || pos.z < min.z || pos.z > max.z) return;
    let best = null;
    let d2 = (OUTER + radius) ** 2;
    for (const f of this.frames) {
      if (f.s < MOUTH || f.p.y + EDGE <= stepTop || f.p.y + CENTRE - OUTER >= top) continue;
      const d = (pos.x - f.p.x) ** 2 + (pos.z - f.p.z) ** 2;
      if (d < d2) {
        d2 = d;
        best = f;
      }
    }
    if (!best || d2 < 1e-8) return;
    const k = (OUTER + radius) / Math.sqrt(d2);
    pos.x = best.p.x + (pos.x - best.p.x) * k;
    pos.z = best.p.z + (pos.z - best.p.z) * k;
  }

  /**
   * Has someone falling (by `fall` metres this frame) dropped into the trough?
   * Returns how far along the slide they landed, or -1.
   */
  landing(pos, fall) {
    if (!this.box.containsPoint(pos)) return -1;
    let best = null;
    let d2 = INNER * INNER;
    for (const f of this.frames) {
      const d = (pos.x - f.p.x) ** 2 + (pos.z - f.p.z) ** 2;
      if (d < d2) {
        d2 = d;
        best = f;
      }
    }
    if (!best || best.s > this.length - 1) return -1;
    const above = pos.y - best.p.y;
    return above < 0.2 && above > -0.3 - fall ? best.s : -1;
  }

  splat(p, radius, team, amount) {
    const reach = radius + 1; // everything on the shell is within 1 m of the curve
    if (this.box.distanceToPoint(p) > radius || this.nearest(p).p.distanceToSquared(p) > reach * reach) return;
    this.mesh.userData.paint.splat(p, radius, team, amount);
  }
}

/**
 * The cross-section as strips of [y, z, normal y, normal z], each running so
 * that its faces point outward. Strips meet at shared positions, where the
 * paint sim welds them together.
 */
function profile() {
  const arc = (cy, cz, r, a0, a1, sign, color) => {
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / CELL));
    const points = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const y = Math.sin(a);
      const z = Math.cos(a);
      points.push([cy + y * r, cz + z * r, y * sign, z * sign]);
    }
    return { points, color };
  };
  const bottom = -Math.PI / 2;
  const outCut = Math.asin((EDGE - CENTRE) / OUTER);
  const inCut = Math.asin((EDGE - CENTRE) / INNER);
  const stripe = Math.acos((CENTRE + 0.02) / OUTER); // the red stripe along the underside
  const zOut = Math.cos(outCut) * OUTER;
  const zIn = Math.cos(inCut) * INNER;
  return [
    arc(CENTRE, 0, OUTER, outCut, bottom + stripe, 1, YELLOW),
    arc(CENTRE, 0, OUTER, bottom + stripe, bottom - stripe, 1, RED),
    arc(CENTRE, 0, OUTER, bottom - stripe, -Math.PI - outCut, 1, YELLOW),
    arc(CENTRE, 0, INNER, -Math.PI - inCut, inCut, -1, YELLOW),
    { color: YELLOW, points: [[EDGE, zIn, 1, 0], [EDGE, zOut, 1, 0]] },
    { color: YELLOW, points: [[EDGE, -zOut, 1, 0], [EDGE, -zIn, 1, 0]] },
    arc(RIM_Y, RIM_Z, RIM_R, Math.PI * 2, 0, 1, WHITE),
    arc(RIM_Y, -RIM_Z, RIM_R, Math.PI * 2, 0, 1, WHITE),
  ];
}
