import * as THREE from 'three';
import { getTopology } from './paint/meshPaint.js';

// Levels of detail for painted meshes.
//
// Enemy models are ~100k triangles so that paint can run down them, which is
// far more than you can see on one across the room (or in its shadow). Each
// model gets two simpler versions that reuse its own vertices: only the list of
// triangles changes. So the paint on an enemy is right at every distance, and
// there's nothing extra to simulate or upload.
//
// All the versions live in one index buffer, and the draw range picks one just
// before each draw. That goes by size on screen, so an enemy seen through a
// scope is as detailed as one close by.

const GRIDS = [1.7, 4]; // how coarse the simpler versions are, in edge lengths of the full one
const FULL_ABOVE = 0.15; // share of the view's height (roughly) a mesh fills before it's drawn in full...
const MID_ABOVE = 0.065; // ...and before it's drawn with the middle version

/**
 * Adds simpler versions to a model (once: instances share it). Vertices are
 * gathered into a grid, and every triangle corner moves to the one vertex kept
 * from its square.
 */
export function buildLods(geo) {
  if (geo.userData.lods) return;
  const { C, cpos, vStart, vList } = getTopology(geo); // (a cell is all the vertices at one point)
  const idx = geo.index.array;
  const nor = geo.attributes.normal.array;
  const col = geo.attributes.color.array;
  const n = geo.attributes.position.count;

  const cellOf = new Uint32Array(n);
  for (let c = 0; c < C; c++) for (let k = vStart[c]; k < vStart[c + 1]; k++) cellOf[vList[k]] = c;
  const colour = new Uint32Array(n);
  for (let v = 0; v < n; v++) colour[v] = ((col[v * 3] * 255) << 16) | ((col[v * 3 + 1] * 255) << 8) | (col[v * 3 + 2] * 255);

  let edges = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = cellOf[idx[t]] * 3;
    const b = cellOf[idx[t + 1]] * 3;
    edges += Math.hypot(cpos[a] - cpos[b], cpos[a + 1] - cpos[b + 1], cpos[a + 2] - cpos[b + 2]);
  }
  const edge = edges / (idx.length / 3);

  const lists = [idx];
  for (const coarse of GRIDS) {
    const size = edge * coarse;
    const grid = new Map();
    const groups = [];
    const groupOf = new Uint32Array(C);
    for (let c = 0; c < C; c++) {
      const key = `${Math.floor(cpos[c * 3] / size)},${Math.floor(cpos[c * 3 + 1] / size)},${Math.floor(cpos[c * 3 + 2] / size)}`;
      const v = vList[vStart[c]] * 3;
      // Two sides of something thin (an ear, a fin, a dustbin lid) stay apart.
      let here = grid.get(key);
      if (!here) grid.set(key, (here = []));
      let g = here.find((x) => x.nx * nor[v] + x.ny * nor[v + 1] + x.nz * nor[v + 2] > -0.1);
      if (!g) {
        g = { id: groups.length, nx: nor[v], ny: nor[v + 1], nz: nor[v + 2], x: 0, y: 0, z: 0, cells: [] };
        here.push(g);
        groups.push(g);
      }
      g.x += cpos[c * 3];
      g.y += cpos[c * 3 + 1];
      g.z += cpos[c * 3 + 2];
      g.cells.push(c);
      groupOf[c] = g.id;
    }
    // Keep the point nearest the middle of each group, but one where colours
    // meet if there is one, so both sides of the join still touch.
    const keep = groups.map((g) => {
      const m = g.cells.length;
      let best = -1;
      let bestScore = -Infinity;
      for (const c of g.cells) {
        const d = Math.hypot(cpos[c * 3] - g.x / m, cpos[c * 3 + 1] - g.y / m, cpos[c * 3 + 2] - g.z / m);
        const score = (vStart[c + 1] - vStart[c]) * 10 - d / size;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      const byColour = new Map();
      for (const c of [best, ...g.cells]) {
        for (let k = vStart[c]; k < vStart[c + 1]; k++) if (!byColour.has(colour[vList[k]])) byColour.set(colour[vList[k]], vList[k]);
      }
      return byColour;
    });
    const out = [];
    const seen = new Set();
    for (let t = 0; t < idx.length; t += 3) {
      const g0 = groupOf[cellOf[idx[t]]];
      const g1 = groupOf[cellOf[idx[t + 1]]];
      const g2 = groupOf[cellOf[idx[t + 2]]];
      if (g0 === g1 || g1 === g2 || g2 === g0) continue;
      const a = keep[g0].get(colour[idx[t]]);
      const b = keep[g1].get(colour[idx[t + 1]]);
      const c = keep[g2].get(colour[idx[t + 2]]);
      // The same triangle can come from several originals. Once is enough.
      const key = a < b && a < c ? `${a},${b},${c}` : b < c ? `${b},${c},${a}` : `${c},${a},${b}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(a, b, c);
    }
    lists.push(out);
  }

  const all = new Uint32Array(lists.reduce((sum, l) => sum + l.length, 0));
  let at = 0;
  geo.userData.lods = lists.map((l) => {
    all.set(l, at);
    const range = { start: at, count: l.length };
    at += l.length;
    return range;
  });
  geo.setIndex(new THREE.BufferAttribute(all, 1));
}

/** Has a mesh (made from a model with LODs) pick its version each time it's drawn. */
export function useLods(mesh, baseGeo) {
  const [full, mid, low] = baseGeo.userData.lods;
  const { geometry } = mesh;
  const pick = (r) => geometry.setDrawRange(r.start, r.count);
  pick(full);
  const radius = baseGeo.boundingSphere.radius;
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const m = mesh.matrixWorld.elements;
    const c = camera.matrixWorld.elements;
    const dist = Math.hypot(m[12] - c[12], m[13] - c[13], m[14] - c[14]);
    const size = (radius * mesh.matrixWorld.getMaxScaleOnAxis() * camera.projectionMatrix.elements[5]) / Math.max(0.1, dist);
    // Small parts (legs, tails) go by the size of the whole enemy, or they'd change before it does.
    const s = size * (mesh.userData.lodScale ?? 1);
    pick(s > FULL_ABOVE ? full : s > MID_ABOVE ? mid : low);
  };
  mesh.onBeforeShadow = () => pick(low);
}
