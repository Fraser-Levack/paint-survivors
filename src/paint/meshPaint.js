import * as THREE from 'three';
import { TEAM } from '../constants.js';
import { PAINT_MAX } from './materials.js';

// Fluid paint on meshes, simulated per vertex on the CPU.
//
// IronSmith exports are evenly tessellated, so the vertices make a good fluid
// grid. Wet paint above a per-vertex "stickiness" flows to lower neighbours,
// which makes drips run down and around a shape. Everything slowly dries.
// Only vertices holding wet paint are simulated, and only the touched range of
// the (4-byte-per-vertex) attribute is re-uploaded.

const STICK = 0.32;
const FLOW = 9; // fraction of excess moved per second
const DRY = 0.1;
const SPREAD = 0.3; // share of flowing paint that spreads sideways
const SET = 1.4; // per second: how fast excess (flowing) paint sets into the coat
const STEP = 1 / 24; // fixed sim rate
const FLOW_BUDGET = 6000; // flowing cells simulated per step, across all meshes
const BLOCK = 512; // vertices per upload block
const POOL_HEIGHT = 0.06; // metres: drips reaching this low pool onto the floor

const DRY_EVERY = 6; // drying pass runs every 6th step (~4 Hz)

const registry = new Set();
let accumulator = 0;
let stepCount = 0;

const _p = new THREE.Vector3();
const _inv = new THREE.Matrix4();

function hash3(x, y, z) {
  const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return h - Math.floor(h);
}

/** Smooth 3D value noise in [0, 1]. */
function valueNoise(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const s = (t) => t * t * (3 - 2 * t);
  const fx = s(x - ix);
  const fy = s(y - iy);
  const fz = s(z - iz);
  const lerp = (a, b, t) => a + (b - a) * t;
  const plane = (zz) =>
    lerp(
      lerp(hash3(ix, iy, zz), hash3(ix + 1, iy, zz), fx),
      lerp(hash3(ix, iy + 1, zz), hash3(ix + 1, iy + 1, zz), fx),
      fy,
    );
  return lerp(plane(iz), plane(iz + 1), fz);
}

/**
 * Welded topology for a geometry: vertices at the same position (split where
 * IronSmith paint regions meet) share one fluid cell, so paint flows across seams.
 */
export function getTopology(geo) {
  if (geo.userData.topo) return geo.userData.topo;
  const pos = geo.attributes.position.array;
  const n = pos.length / 3;
  const v2c = new Uint32Array(n);
  const keys = new Map();
  const cpos = [];
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3];
    const y = pos[v * 3 + 1];
    const z = pos[v * 3 + 2];
    const key = `${Math.round(x * 2000)},${Math.round(y * 2000)},${Math.round(z * 2000)}`;
    let c = keys.get(key);
    if (c === undefined) {
      c = cpos.length / 3;
      keys.set(key, c);
      cpos.push(x, y, z);
    }
    v2c[v] = c;
  }
  const C = cpos.length / 3;

  // cell -> vertices (CSR)
  const vStart = new Uint32Array(C + 1);
  for (let v = 0; v < n; v++) vStart[v2c[v] + 1]++;
  for (let c = 0; c < C; c++) vStart[c + 1] += vStart[c];
  const vList = new Uint32Array(n);
  const fill = vStart.slice(0, C);
  for (let v = 0; v < n; v++) vList[fill[v2c[v]]++] = v;

  // cell -> neighbouring cells (CSR), from triangle edges
  const adj = Array.from({ length: C }, () => []);
  const link = (a, b) => {
    if (a !== b && !adj[a].includes(b)) {
      adj[a].push(b);
      adj[b].push(a);
    }
  };
  const idx = geo.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const a = v2c[idx[t]];
    const b = v2c[idx[t + 1]];
    const c = v2c[idx[t + 2]];
    link(a, b);
    link(b, c);
    link(c, a);
  }
  const adjStart = new Uint32Array(C + 1);
  for (let c = 0; c < C; c++) adjStart[c + 1] = adjStart[c] + adj[c].length;
  const adjList = new Uint32Array(adjStart[C]);
  for (let c = 0; c < C; c++) adjList.set(adj[c], adjStart[c]);

  // Stickiness varies smoothly over the surface (in x/z, stretched along y),
  // so sheets of paint break up into a few rivulets rather than per-vertex streaks.
  const stick = new Float32Array(C);
  const size = geo.userData.grain ?? geo.boundingSphere.radius; // (long shapes set their own scale)
  const fxz = 7 / size;
  for (let c = 0; c < C; c++) {
    const nz = valueNoise(cpos[c * 3] * fxz, cpos[c * 3 + 1] * fxz * 0.25, cpos[c * 3 + 2] * fxz);
    stick[c] = STICK * (0.4 + 1.2 * nz);
  }

  const topo = { C, cpos: new Float32Array(cpos), vStart, vList, adjStart, adjList, stick };
  geo.userData.topo = topo;
  return topo;
}

export class MeshPaint {
  constructor(mesh) {
    this.mesh = mesh;
    this.topo = getTopology(mesh.geometry);
    this.attr = mesh.geometry.attributes.paint;
    this.data = null; // allocated on first hit: [wet, dry, wetTeam, dryTeam] per cell
    this.active = []; // flowing cells (wet above their stickiness), stepped at 30 Hz
    this.drying = []; // thin wet films that only need drying, stepped at ~4 Hz
    this.dirty = [];
    this.onPool = null; // (worldPos, team, amount) => void
    this.poolAmount = 0;
    this.poolCell = -1;
  }

  ensure() {
    if (this.data) return;
    const C = this.topo.C;
    this.data = new Float32Array(C * 4);
    this.state = new Uint8Array(C); // 0 dry, 1 flowing, 2 drying
    this.inDryList = new Uint8Array(C);
    this.isDirty = new Uint8Array(C);
  }

  /** Adds a ball's worth of paint around a world point. Paint wraps around the shape. */
  splat(worldPoint, radius, team, amount = 1.1) {
    this.ensure();
    const { C, cpos, stick } = this.topo;
    this.mesh.updateMatrixWorld();
    _inv.copy(this.mesh.matrixWorld).invert();
    _p.copy(worldPoint).applyMatrix4(_inv);
    const r = radius / this.mesh.matrixWorld.getMaxScaleOnAxis();
    const r2 = r * r;
    const t = team === TEAM.ENEMY ? 1 : 0;
    for (let c = 0; c < C; c++) {
      const dx = cpos[c * 3] - _p.x;
      const dy = cpos[c * 3 + 1] - _p.y;
      const dz = cpos[c * 3 + 2] - _p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r2) continue;
      // Smooth falloff with a little per-vertex variation for a lumpy surface.
      const f = 1 - d2 / r2;
      // Thick paint takes less: new paint mostly replaces the top layer.
      const room = Math.max(0.15, 1 - (this.data[c * 4] + this.data[c * 4 + 1]) / PAINT_MAX);
      this.add(c, amount * f * (0.6 + stick[c]) * room, t);
    }
    registry.add(this);
  }

  add(c, amount, team) {
    const d = this.data;
    const i = c * 4;
    const wet = d[i];
    d[i + 2] += (team - d[i + 2]) * (amount / (amount + wet * 0.35 + 1e-4));
    d[i] = Math.min(PAINT_MAX, wet + amount);
    if (d[i + 1] < 0.02) d[i + 3] = d[i + 2];
    if (this.state[c] !== 1) {
      if (d[i] > this.topo.stick[c]) {
        this.state[c] = 1;
        this.active.push(c);
      } else if (this.state[c] === 0) {
        this.toDrying(c);
      }
    }
    if (!this.isDirty[c]) {
      this.isDirty[c] = 1;
      this.dirty.push(c);
    }
  }

  step(dt) {
    const { cpos, adjStart, adjList, stick } = this.topo;
    const d = this.data;
    const active = this.active;
    const n = active.length;
    const k = Math.min(1, FLOW * dt);
    const scale = this.mesh.matrixWorld.getMaxScaleOnAxis();
    let keep = 0;

    for (let a = 0; a < n; a++) {
      const c = active[a];
      const i = c * 4;
      let wet = d[i];

      if (wet > stick[c]) {
        const y = cpos[c * 3 + 1];
        // Flow downhill, favouring the steepest neighbours so drips stay narrow.
        let sum = 0;
        for (let j = adjStart[c]; j < adjStart[c + 1]; j++) {
          const dy = y - cpos[adjList[j] * 3 + 1];
          if (dy > 0) sum += dy * dy * dy;
        }
        const out = (wet - stick[c]) * k;
        if (sum > 0) {
          // Most goes downhill; a share spreads to every neighbour, which
          // smooths the film so it doesn't follow the mesh's vertex columns.
          const team = d[i + 2];
          const j0 = adjStart[c];
          const j1 = adjStart[c + 1];
          const down = out * (1 - SPREAD);
          const side = (out * SPREAD) / (j1 - j0);
          for (let j = j0; j < j1; j++) {
            const nb = adjList[j];
            const dy = y - cpos[nb * 3 + 1];
            this.add(nb, side + (dy > 0 ? (down * dy * dy * dy) / sum : 0), team);
          }
          wet -= out;
          // Running paint leaves a coat behind, so drips thin out and stop.
          const set = Math.min(wet - stick[c], (wet - stick[c]) * SET * dt + 0.002);
          if (set > 0) {
            wet -= set;
            d[i + 1] = Math.min(PAINT_MAX, d[i + 1] + set);
          }
        } else if (this.onPool && y * scale < POOL_HEIGHT) {
          // Reached the ground: leak into a puddle on the floor.
          this.poolAmount += out;
          this.poolCell = c;
          this.poolTeam = d[i + 2];
          wet -= out;
        }
      }

      wet = this.dry(i, wet, dt);
      if (wet > stick[c]) {
        active[keep++] = c;
      } else {
        // Settled into a film: hand over to the slow drying pass.
        this.state[c] = 0;
        if (wet > 0) this.toDrying(c);
      }
      if (!this.isDirty[c]) {
        this.isDirty[c] = 1;
        this.dirty.push(c);
      }
    }
    // Keep cells that started flowing during this step.
    for (let a = n; a < active.length; a++) if (this.state[active[a]] === 1) active[keep++] = active[a];
    active.length = keep;

    if (this.poolAmount > 0.25 && this.onPool) {
      const c = this.poolCell;
      _p.fromArray(cpos, c * 3).applyMatrix4(this.mesh.matrixWorld);
      _p.y = 0;
      this.onPool(_p, this.poolTeam > 0.5 ? TEAM.ENEMY : TEAM.PLAYER, this.poolAmount);
      this.poolAmount = 0;
    }
  }

  toDrying(c) {
    this.state[c] = 2;
    if (!this.inDryList[c]) {
      this.inDryList[c] = 1;
      this.drying.push(c);
    }
  }

  /** Dries cell data at index i holding `wet`; returns the remaining wet volume. */
  dry(i, wet, dt) {
    const d = this.data;
    const amt = Math.min(wet, DRY * dt * (0.5 + wet));
    wet -= amt;
    if (wet > 0.02) d[i + 3] += (d[i + 2] - d[i + 3]) * Math.min(1, dt * 4 + amt * 20);
    d[i + 1] = Math.min(PAINT_MAX, d[i + 1] + amt);
    if (wet < 0.004) {
      d[i + 3] = d[i + 2];
      d[i + 1] = Math.min(PAINT_MAX, d[i + 1] + wet);
      wet = 0;
    }
    d[i] = wet;
    return wet;
  }

  /** The slow pass: films that no longer flow just dry (and lose their gloss). */
  dryStep(dt) {
    const list = this.drying;
    let keep = 0;
    for (let a = 0; a < list.length; a++) {
      const c = list[a];
      if (this.state[c] !== 2) {
        this.inDryList[c] = 0; // started flowing again; it'll come back when it settles
        continue;
      }
      if (this.dry(c * 4, this.data[c * 4], dt) > 0) list[keep++] = c;
      else {
        this.state[c] = 0;
        this.inDryList[c] = 0;
      }
      if (!this.isDirty[c]) {
        this.isDirty[c] = 1;
        this.dirty.push(c);
      }
    }
    list.length = keep;
  }

  get idle() {
    return !this.active.length && !this.drying.length && !this.dirty.length;
  }

  /** Writes changed cells to the GPU attribute, uploading only the touched blocks. */
  upload() {
    const dirty = this.dirty;
    if (!dirty.length) return;
    const { vStart, vList } = this.topo;
    const d = this.data;
    const arr = this.attr.array;
    const blocks = this.blocks || (this.blocks = new Uint8Array(Math.ceil(arr.length / 4 / BLOCK)));
    const s = 255 / PAINT_MAX;
    for (const c of dirty) {
      this.isDirty[c] = 0;
      const i = c * 4;
      const q0 = Math.min(255, d[i] * s + 0.5) | 0;
      const q1 = Math.min(255, d[i + 1] * s + 0.5) | 0;
      const q2 = (d[i + 2] * 255 + 0.5) | 0;
      const q3 = (d[i + 3] * 255 + 0.5) | 0;
      for (let k = vStart[c]; k < vStart[c + 1]; k++) {
        const v = vList[k];
        const o = v * 4;
        arr[o] = q0;
        arr[o + 1] = q1;
        arr[o + 2] = q2;
        arr[o + 3] = q3;
        blocks[(v / BLOCK) | 0] = 1;
      }
    }
    dirty.length = 0;
    // One update range per run of consecutive dirty blocks.
    this.attr.clearUpdateRanges();
    const total = arr.length;
    for (let b = 0; b < blocks.length; b++) {
      if (!blocks[b]) continue;
      let e = b;
      while (e + 1 < blocks.length && blocks[e + 1]) e++;
      const start = b * BLOCK * 4;
      this.attr.addUpdateRange(start, Math.min(total, (e + 1) * BLOCK * 4) - start);
      blocks.fill(0, b, e + 1);
      b = e;
    }
    this.attr.needsUpdate = true;
  }

  /** Clears all paint (for pooled meshes). */
  reset() {
    registry.delete(this);
    if (!this.data) return;
    this.data.fill(0);
    this.state.fill(0);
    this.inDryList.fill(0);
    this.isDirty.fill(0);
    this.active.length = 0;
    this.drying.length = 0;
    this.dirty.length = 0;
    this.poolAmount = 0;
    this.attr.array.fill(0);
    this.attr.clearUpdateRanges();
    this.attr.needsUpdate = true;
  }

  dispose() {
    registry.delete(this);
  }
}

/** Steps every mesh with wet paint at a fixed rate, then uploads changes. */
export function updateMeshPaint(dt) {
  accumulator = Math.min(accumulator + dt, STEP * 3);
  while (accumulator >= STEP) {
    accumulator -= STEP;
    stepCount++;
    const dryNow = stepCount % DRY_EVERY === 0;
    // Over budget? Meshes take turns, each stepping with a longer dt, so the
    // cost per step stays bounded and flow just slows a little under load.
    let flowing = 0;
    for (const mp of registry) flowing += mp.active.length;
    const stride = Math.max(1, Math.ceil(flowing / FLOW_BUDGET));
    let m = 0;
    for (const mp of registry) {
      if (mp.active.length && (stepCount + m++) % stride === 0) mp.step(STEP * stride);
      if (dryNow && mp.drying.length) mp.dryStep(STEP * DRY_EVERY);
    }
  }
  for (const mp of registry) {
    mp.upload();
    if (mp.idle) registry.delete(mp);
  }
}
