import * as THREE from 'three';

// Bars and tubes bent along 3D paths: handrails, window frames, pool coping,
// stair stringers. Several are merged into one paintable mesh (see
// World.addFittings), with enough vertices along them for paint to stick to.

// Level colours are written the way IronSmith's are (not converted from sRGB).
const colour = (hex) => new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);

const _t = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const EAST = new THREE.Vector3(1, 0, 0);

/**
 * Merges parts into one geometry. Each part: { path: [[x, y, z], ...], color,
 * r (a round tube) or size: [width, height] (a bar, width across the path),
 * closed, cell (spacing of vertices along it) }.
 */
export function sweepGeometry(parts) {
  const out = { position: [], normal: [], color: [], index: [] };
  for (const p of parts) sweep(out, p);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(out.color, 3));
  geo.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array((out.position.length / 3) * 4), 4, true));
  geo.setIndex(out.index);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.userData.grain = 1;
  return geo;
}

/** The outline of a part's cross-section, as edges of [side, up, normal side, normal up] pairs. */
function section({ r, size, sides }) {
  if (r) {
    const n = sides ?? (r < 0.06 ? 6 : r < 0.15 ? 10 : 14);
    const ring = Array.from({ length: n + 1 }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return [Math.cos(a) * r, Math.sin(a) * r, Math.cos(a), Math.sin(a)];
    });
    return [ring];
  }
  const [w, h] = [size[0] / 2, size[1] / 2];
  return [
    [[w, -h, 1, 0], [w, h, 1, 0]],
    [[w, h, 0, 1], [-w, h, 0, 1]],
    [[-w, h, -1, 0], [-w, -h, -1, 0]],
    [[-w, -h, 0, -1], [w, -h, 0, -1]],
  ];
}

function sweep(out, part) {
  const { path, closed = false, cell = 0.12 } = part;
  const c = colour(part.color);
  const pts = path.map((p) => new THREE.Vector3(...p));
  if (closed) pts.push(pts[0].clone());

  // Points every `cell` along it, keeping the corners.
  const spots = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const n = Math.max(1, Math.round(pts[i].distanceTo(pts[i + 1]) / cell));
    for (let k = 0; k < n; k++) spots.push(pts[i].clone().lerp(pts[i + 1], k / n));
  }
  spots.push(pts[pts.length - 1].clone());

  const frames = spots.map((p, i) => {
    const last = spots.length - 1;
    const a = closed && i === 0 ? spots[last - 1] : spots[Math.max(0, i - 1)];
    const b = closed && i === last ? spots[1] : spots[Math.min(last, i + 1)];
    const t = _t.subVectors(b, a).normalize().clone();
    const side = new THREE.Vector3().crossVectors(t, Math.abs(t.y) > 0.95 ? EAST : UP).normalize();
    // Wider at a bend, so the bar keeps its thickness round it.
    const seg = i > 0 ? _t.subVectors(p, spots[i - 1]).normalize() : _t.copy(t);
    return { p, t, side, up: new THREE.Vector3().crossVectors(side, t), k: 1 / Math.max(0.5, seg.dot(t)) };
  });
  const vertex = (f, s, u, ns, nu, nt = 0) => {
    for (const k of ['x', 'y', 'z']) {
      out.position.push(f.p[k] + f.side[k] * s * f.k + f.up[k] * u);
      out.normal.push(f.side[k] * ns + f.up[k] * nu + f.t[k] * nt);
    }
    out.color.push(c.r, c.g, c.b);
    return out.position.length / 3 - 1;
  };

  const strips = section(part);
  for (const strip of strips) {
    const base = out.position.length / 3;
    const w = strip.length;
    for (const f of frames) for (const v of strip) vertex(f, ...v);
    for (let i = 0; i < frames.length - 1; i++) {
      for (let j = 0; j < w - 1; j++) {
        const a = base + i * w + j;
        out.index.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
  }
  if (closed) return;
  for (const [f, nt] of [[frames[0], -1], [frames[frames.length - 1], 1]]) {
    const mid = vertex(f, 0, 0, 0, 0, nt);
    const rim = strips.flatMap((s) => s.map(([a, b]) => vertex(f, a, b, 0, 0, nt)));
    for (let i = 0; i < rim.length - 1; i++) nt > 0 ? out.index.push(mid, rim[i], rim[i + 1]) : out.index.push(mid, rim[i + 1], rim[i]);
  }
}
