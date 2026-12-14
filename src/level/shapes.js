// Curves for levels: rounded outlines, walls that bend, and the collision to
// match. Everything is in plan view: a path is a list of [x, z] points, and
// angles are in degrees with 0 along +X and 90 along +Z.
//
// A path has a face side, on your right as you walk along it (so a path along
// +X faces +Z). `offset` moves it that way, and walls show their tiles there.

const RAD = Math.PI / 180;
const STEP = 6; // degrees per straight piece of a curve

/** Points along an arc from angle a0 to a1. */
export function arc(cx, cz, r, a0, a1, step = STEP) {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / n) * RAD;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
}

/** A closed circle, facing inward (or outward). */
export const circle = (cx, cz, r, outward = false, step = STEP) => arc(cx, cz, r, outward ? 360 : 0, outward ? 0 : 360, step).slice(0, -1);

/** A slice of a ring: between two radii and two angles. */
export const sector = (cx, cz, r0, r1, a0, a1) => [...arc(cx, cz, r0, a0, a1), ...arc(cx, cz, r1, a1, a0)];

/** A path through corners [x, z, radius], each rounded off by its radius (0 or missing: sharp). */
export function rounded(corners, closed = true) {
  const out = [];
  const n = corners.length;
  corners.forEach(([x, z, r], i) => {
    if (!r || (!closed && (i === 0 || i === n - 1))) return out.push([x, z]);
    const a = corners[(i + n - 1) % n];
    const b = corners[(i + 1) % n];
    const la = Math.hypot(a[0] - x, a[1] - z);
    const lb = Math.hypot(b[0] - x, b[1] - z);
    const [ax, az] = [(a[0] - x) / la, (a[1] - z) / la];
    const [bx, bz] = [(b[0] - x) / lb, (b[1] - z) / lb];
    const half = Math.acos(ax * bx + az * bz) / 2;
    const back = r / Math.tan(half); // from the corner to where the curve starts
    const l = Math.hypot(ax + bx, az + bz);
    const c = r / Math.sin(half);
    const cx = x + ((ax + bx) / l) * c;
    const cz = z + ((az + bz) / l) * c;
    const a0 = Math.atan2(z + az * back - cz, x + ax * back - cx);
    let turn = Math.atan2(z + bz * back - cz, x + bx * back - cx) - a0;
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    out.push(...arc(cx, cz, r, a0 / RAD, (a0 + turn) / RAD));
  });
  return out.filter((p, i) => !i || Math.hypot(p[0] - out[i - 1][0], p[1] - out[i - 1][1]) > 1e-4);
}

/** The straight pieces of a path: { x, z, dx, dz, len, s } (dx, dz is the direction, s the distance so far). */
export function pieces(path, closed = false) {
  const out = [];
  let s = 0;
  const n = closed ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const [x, z] = path[i];
    const b = path[(i + 1) % path.length];
    const len = Math.hypot(b[0] - x, b[1] - z);
    if (len < 1e-6) continue;
    out.push({ x, z, dx: (b[0] - x) / len, dz: (b[1] - z) / len, len, s });
    s += len;
  }
  return out;
}

export const pathLength = (path, closed = false) => pieces(path, closed).reduce((s, p) => s + p.len, 0);

/** Moves a path `d` metres toward its face side (negative: away). */
export function offset(path, d, closed = false) {
  const n = path.length;
  const normal = (i) => {
    const a = path[(i + n) % n];
    const b = path[(i + 1 + n) % n];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  return path.map(([x, z], i) => {
    const before = closed || i > 0 ? normal(i - 1) : normal(i);
    const after = closed || i < n - 1 ? normal(i) : normal(i - 1);
    const k = d / (1 + before[0] * after[0] + before[1] * after[1]);
    return [x + (before[0] + after[0]) * k, z + (before[1] + after[1]) * k];
  });
}

/** The point `s` metres along a path, and the direction there: { p, t }. */
export function along(path, s, closed = false) {
  const all = pieces(path, closed);
  let q = all[0];
  for (const k of all) if (k.s <= s) q = k;
  const d = s - q.s;
  return { p: [q.x + q.dx * d, q.z + q.dz * d], t: [q.dx, q.dz] };
}

/** How far along a path its nearest point to (x, z) is. */
export function project(path, x, z, closed = false) {
  let best = 0;
  let min = Infinity;
  for (const k of pieces(path, closed)) {
    const t = Math.min(k.len, Math.max(0, (x - k.x) * k.dx + (z - k.z) * k.dz));
    const d = Math.hypot(k.x + k.dx * t - x, k.z + k.dz * t - z);
    if (d < min - 1e-9) {
      min = d;
      best = k.s + t;
    }
  }
  return best;
}

/** The part of a path from s0 to s1 metres along it (a closed path wraps if s1 < s0). */
export function slice(path, s0, s1, closed = false) {
  if (closed && s1 < s0) {
    const L = pathLength(path, true);
    return [...slice(path, s0, L, true), ...slice(path, 0, s1, true).slice(1)];
  }
  const out = [along(path, s0, closed).p];
  for (const k of pieces(path, closed)) if (k.s > s0 + 1e-3 && k.s < s1 - 1e-3) out.push([k.x, k.z]);
  out.push(along(path, s1, closed).p);
  return out;
}

/** Is (x, z) inside a closed outline? */
export function inside(outline, x, z) {
  let odd = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, zi] = outline[i];
    const [xj, zj] = outline[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) odd = !odd;
  }
  return odd;
}

/** The part of an outline with x (axis 0) or z (axis 1) at least `min` and at most `max`. */
export function clip(outline, axis, min, max) {
  const cut = (poly, sign, at) => {
    const keep = (p) => (p[axis] - at) * sign >= 0;
    const out = [];
    poly.forEach((b, i) => {
      const a = poly[(i + poly.length - 1) % poly.length];
      if (keep(a) !== keep(b)) {
        const t = (at - a[axis]) / (b[axis] - a[axis]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      if (keep(b)) out.push(b);
    });
    return out;
  };
  return cut(cut(outline, 1, min), -1, max);
}

/** Bounds of some points, grown by `pad`: [x0, z0, x1, z1]. */
export function extent(points, pad = 0) {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[1]);
  return [Math.min(...xs) - pad, Math.min(...zs) - pad, Math.max(...xs) + pad, Math.max(...zs) + pad];
}

// ------------------------------------------------------------------ collision

/** The nearest point to (x, z) on some pieces, written to `out`; returns the squared distance. */
function nearest(all, x, z, out) {
  let min = Infinity;
  for (const k of all) {
    const t = Math.min(k.len, Math.max(0, (x - k.x) * k.dx + (z - k.z) * k.dz));
    const px = k.x + k.dx * t;
    const pz = k.z + k.dz * t;
    const d = (px - x) ** 2 + (pz - z) ** 2;
    if (d < min) {
      min = d;
      out.x = px;
      out.z = pz;
    }
  }
  return min;
}
const _n = { x: 0, z: 0 };

/**
 * An upright wall of even thickness that follows a path (or, from a single
 * point, a round post). `soft` ones are railings: they stop bodies, but
 * paintballs fly between the bars.
 */
export class WallSolid {
  constructor({ path, t, y, closed = false, soft = false }) {
    this.pieces = path.length > 1 ? pieces(path, closed) : [{ x: path[0][0], z: path[0][1], dx: 1, dz: 0, len: 0, s: 0 }];
    this.half = t / 2;
    [this.y0, this.y1] = y;
    this.soft = soft;
    this.box = extent(path, this.half);
  }

  near(x, z, r) {
    const b = this.box;
    return x > b[0] - r && x < b[2] + r && z > b[1] - r && z < b[3] + r;
  }

  /** `pad` thickens it (the navigation grid looks for walls in strides, and mustn't miss a thin one). */
  contains(p, pad = 0) {
    if (p.y <= this.y0 || p.y >= this.y1 || !this.near(p.x, p.z, pad)) return false;
    return nearest(this.pieces, p.x, p.z, _n) < (this.half + pad) ** 2;
  }

  push(pos, radius) {
    if (!this.near(pos.x, pos.z, radius)) return;
    const reach = this.half + radius;
    // A few goes, for inside corners (pushed off one side into the other).
    for (let i = 0; i < 4; i++) {
      const d2 = nearest(this.pieces, pos.x, pos.z, _n);
      if (d2 >= reach * reach - 1e-9 || d2 < 1e-10) return;
      const k = reach / Math.sqrt(d2);
      pos.x = _n.x + (pos.x - _n.x) * k;
      pos.z = _n.z + (pos.z - _n.z) * k;
    }
  }
}

/** A solid with a flat top and any outline (with holes): a floor slab, a stair, a pool deck. */
export class BlockSolid {
  constructor({ outline, holes = [], y }) {
    this.rings = [outline, ...holes];
    this.pieces = this.rings.flatMap((r) => pieces(r, true));
    [this.y0, this.y1] = y;
    this.box = extent(outline);
  }

  over(x, z) {
    const b = this.box;
    if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) return false;
    let odd = false;
    for (const r of this.rings) if (inside(r, x, z)) odd = !odd;
    return odd;
  }

  contains(p) {
    return p.y > this.y0 && p.y < this.y1 && this.over(p.x, p.z);
  }

  push(pos, radius) {
    const b = this.box;
    if (pos.x < b[0] - radius || pos.x > b[2] + radius || pos.z < b[1] - radius || pos.z > b[3] + radius) return;
    for (let i = 0; i < 4; i++) {
      const d2 = nearest(this.pieces, pos.x, pos.z, _n);
      const within = this.over(pos.x, pos.z);
      if ((!within && d2 >= radius * radius - 1e-9) || d2 < 1e-10) return;
      const k = ((within ? -1 : 1) * radius) / Math.sqrt(d2);
      pos.x = _n.x + (pos.x - _n.x) * k;
      pos.z = _n.z + (pos.z - _n.z) * k;
    }
  }
}
