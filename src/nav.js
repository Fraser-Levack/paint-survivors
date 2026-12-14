// A coarse navigation grid for levels with rooms and floors (levels opt in
// with `nav: true`). The level is cut into 1 m cells; each cell can hold a few
// floors stacked above each other (a changing room, the floor above it, a
// tower on top of that). A node is one floor of one cell. Nodes link to
// neighbouring nodes an enemy can walk to: a step up no higher than it can
// climb, any drop down, and nothing solid in between.
//
// A flow field toward the player is rebuilt whenever the player moves to a
// new node, so enemies route through doorways and up and down stairs instead
// of pressing against walls.

const CELL = 1;
const LAYERS = 4; // most floors stacked in one cell
const MAX_DROP = 7;
const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

export class NavGrid {
  constructor(world, climb) {
    this.world = world;
    this.climb = climb;
    const b = world.bounds;
    this.x0 = b.min.x;
    this.z0 = b.min.z;
    this.w = Math.ceil((b.max.x - b.min.x) / CELL);
    this.h = Math.ceil((b.max.z - b.min.z) / CELL);
    const cells = this.w * this.h;
    const nodes = cells * LAYERS;
    this.floor = new Float32Array(nodes).fill(NaN);
    this.count = new Uint8Array(cells);
    this.dist = new Float32Array(nodes);
    this.next = new Int32Array(nodes);
    this.heap = new MinHeap(nodes * 8);
    this.target = -1;
    this._p = { x: 0, y: 0, z: 0 };

    // Floors: the top of any box under the cell's centre with room to stand
    // on it (also checked off-centre, so the seam between two props, like
    // back-to-back lockers, isn't taken for a gap).
    const ceiling = b.max.y - 1.2;
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const c = j * this.w + i;
        const x = this.x0 + (i + 0.5) * CELL;
        const z = this.z0 + (j + 0.5) * CELL;
        const tops = [];
        if (world.level.noNav?.some(([x0, z0, x1, z1]) => x > x0 && x < x1 && z > z0 && z < z1)) continue;
        const ramp = world.rampHeight(x, z);
        if (ramp !== -Infinity) tops.push(ramp);
        const add = (t) => t < ceiling && !tops.some((u) => Math.abs(u - t) < 0.05) && tops.push(t);
        for (const bx of world.boxes) if (x >= bx.min.x && x <= bx.max.x && z >= bx.min.z && z <= bx.max.z) add(bx.max.y);
        for (const b of world.blocks) if (b.over(x, z)) add(b.y1);
        tops.sort((p, q) => p - q);
        for (const t of tops) {
          if (this.count[c] >= LAYERS) break;
          if (this.solid(x, t + 0.4, z) || this.solid(x, t + 1.1, z)) continue;
          if (this.solid(x - 0.3, t + 0.6, z - 0.3) || this.solid(x + 0.3, t + 0.6, z - 0.3)) continue;
          if (this.solid(x - 0.3, t + 0.6, z + 0.3) || this.solid(x + 0.3, t + 0.6, z + 0.3)) continue;
          this.floor[c * LAYERS + this.count[c]++] = t;
        }
      }
    }

    // Links, then the same links reversed (the flow field is built backwards
    // from the player).
    const link = new Int32Array(nodes * 8).fill(-1);
    const incoming = new Int32Array(nodes + 1);
    for (let c = 0; c < cells; c++) {
      const i = c % this.w;
      const j = (c - i) / this.w;
      for (let l = 0; l < this.count[c]; l++) {
        const a = c * LAYERS + l;
        const fa = this.floor[a];
        for (let d = 0; d < 8; d++) {
          const [di, dj] = DIRS[d];
          const nc = this.index(i + di, j + dj);
          if (nc < 0) continue;
          const b2 = this.stepTo(nc, fa);
          if (b2 < 0) continue;
          // Diagonals only where both straight neighbours are open too.
          if (di && dj && (this.stepTo(this.index(i + di, j), fa) < 0 || this.stepTo(this.index(i, j + dj), fa) < 0)) continue;
          // Nothing solid between the two cells (thin walls, parapets).
          const fb = this.floor[b2];
          const top = Math.max(fa, fb);
          const cx = this.x0 + (i + 0.5) * CELL;
          const cz = this.z0 + (j + 0.5) * CELL;
          // A drop (or climb) needs open air over the lower floor up to the
          // higher one: off a balcony edge, yes; through a floor slab, no.
          if (fa - fb > 0.5 && !this.open(cx + di * CELL, fb, fa, cz + dj * CELL)) continue;
          if (fb - fa > 0.5 && !this.open(cx, fa, fb, cz)) continue;
          let blocked = world.rails.length > 0 && world.railBetween(cx, cz, cx + di * CELL, cz + dj * CELL, top, 0.3);
          for (let t = 0.1; t < 0.95; t += 0.1) {
            const px = cx + di * CELL * t;
            const pz = cz + dj * CELL * t;
            if (this.solid(px, top + 0.4, pz) || this.solid(px, top + 1.1, pz)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
          link[a * 8 + d] = b2;
          incoming[b2 + 1]++;
        }
      }
    }
    for (let k = 0; k < nodes; k++) incoming[k + 1] += incoming[k];
    this.inStart = incoming;
    this.inFrom = new Int32Array(incoming[nodes]);
    this.inCost = new Float32Array(incoming[nodes]);
    const fill = incoming.slice(0, nodes);
    for (let a = 0; a < nodes; a++) {
      for (let d = 0; d < 8; d++) {
        const b2 = link[a * 8 + d];
        if (b2 < 0) continue;
        const k = fill[b2]++;
        this.inFrom[k] = a;
        // Climbing costs a little extra, so flat routes win ties.
        this.inCost[k] = DIRS[d][2] + Math.max(0, this.floor[b2] - this.floor[a]) * 0.5;
      }
    }
  }

  solid(x, y, z) {
    const p = this._p;
    p.x = x;
    p.y = y;
    p.z = z;
    return this.world.isSolid(p, true);
  }

  /** Is it open air over (x, z), from a floor at y0 up to a ledge at y1? (Ignoring the bottom 0.4 m: a low step isn't in the way.) */
  open(x, y0, y1, z) {
    for (let y = y1 - 0.2; y > y0 + 0.39; y -= 0.15) if (this.solid(x, y, z)) return false;
    return true;
  }

  index(i, j) {
    return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i;
  }

  cellAt(x, z) {
    return this.index(Math.floor((x - this.x0) / CELL), Math.floor((z - this.z0) / CELL));
  }

  /** The node in cell `c` reachable from a floor at `from`: the nearest step, -1 if none. */
  stepTo(c, from) {
    if (c < 0) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let l = 0; l < this.count[c]; l++) {
      const f = this.floor[c * LAYERS + l];
      if (f - from > this.climb || from - f > MAX_DROP) continue;
      const d = Math.abs(f - from);
      if (d < bestD) {
        bestD = d;
        best = c * LAYERS + l;
      }
    }
    return best;
  }

  /** The node something with its feet at y is standing on (the floor just below it). */
  nodeAt(x, y, z) {
    const c = this.cellAt(x, z);
    if (c < 0 || !this.count[c]) return -1;
    let best = -1;
    for (let l = 0; l < this.count[c]; l++) {
      const f = this.floor[c * LAYERS + l];
      if (f <= y + 0.6 && (best < 0 || f > this.floor[best])) best = c * LAYERS + l;
    }
    // -1 if every floor here is above it (e.g. beside a tower), or it's standing
    // on a floor that's blocked here (beside a crate, say) with a room below.
    if (best >= 0 && y - this.floor[best] > 1 && this.solid(x, y - 0.2, z)) return -1;
    return best;
  }

  /** stepTo, but not down through the floor you're standing on into a room below. */
  openFrom(c, y) {
    const n = this.stepTo(c, y);
    if (n < 0 || y - this.floor[n] < 1) return n;
    const i = c % this.w;
    return this.solid(this.x0 + (i + 0.5) * CELL, y - 0.2, this.z0 + ((c - i) / this.w + 0.5) * CELL) ? -1 : n;
  }

  /** nodeAt, or the nearest open node next to it on about the same level. */
  nodeNear(x, y, z) {
    const a = this.nodeAt(x, y, z);
    if (a >= 0) return a;
    let best = -1;
    let bestD = Infinity;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const n = this.openFrom(this.cellAt(x + di * CELL, z + dj * CELL), y);
        if (n < 0) continue;
        const d = Math.hypot(di, dj) + Math.abs(this.floor[n] - y);
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
    }
    return best;
  }

  /** Rebuilds the flow field toward a point, if it's on a new node. */
  update(x, y, z) {
    const t = this.nodeNear(x, y, z);
    if (t < 0 || t === this.target) return;
    this.target = t;
    const { dist, next, heap, inStart, inFrom, inCost } = this;
    dist.fill(Infinity);
    next.fill(-1);
    dist[t] = 0;
    heap.clear();
    heap.push(t, 0);
    while (heap.size) {
      const cd = heap.topKey();
      const c = heap.pop();
      if (cd > dist[c]) continue;
      for (let k = inStart[c]; k < inStart[c + 1]; k++) {
        const n = inFrom[k];
        const nd = cd + inCost[k];
        if (nd < dist[n]) {
          dist[n] = nd;
          next[n] = c;
          heap.push(n, nd);
        }
      }
    }
  }

  /**
   * Walking distance from a point (feet at y) to the target, and the point to
   * head for (written to `out`), two nodes ahead so paths round corners
   * smoothly. Infinity if there's no way there.
   */
  route(x, y, z, out) {
    let a = this.nodeAt(x, y, z);
    let n;
    if (a >= 0 && this.dist[a] !== Infinity && this.next[a] >= 0) {
      n = this.next[a];
      // Look two nodes ahead on straight runs (smoother), but not round a
      // corner, where heading for the far node would cut into the wall end.
      const n2 = this.next[n];
      const ca = (a / LAYERS) | 0;
      const c1 = (n / LAYERS) | 0;
      if (n2 >= 0 && ((n2 / LAYERS) | 0) - c1 === c1 - ca) n = n2;
    } else {
      // Standing somewhere the grid calls blocked (squeezed into a shower
      // stall, against a prop): head for the best open neighbouring cell.
      const c = this.cellAt(x, z);
      if (c < 0) return Infinity;
      const ci = c % this.w;
      const cj = (c - ci) / this.w;
      n = -1;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const b2 = this.openFrom(this.index(ci + di, cj + dj), y);
          if (b2 >= 0 && this.dist[b2] !== Infinity && (n < 0 || this.dist[b2] < this.dist[n])) n = b2;
        }
      }
      if (n < 0) return Infinity;
      a = n;
    }
    const c = (n / LAYERS) | 0;
    const i = c % this.w;
    out.x = this.x0 + (i + 0.5) * CELL;
    out.z = this.z0 + ((c - i) / this.w + 0.5) * CELL;
    out.y = this.floor[n];
    return this.dist[a] * CELL;
  }

  /**
   * Whether something at a (feet at ay) could walk straight to b: every cell
   * on the line has a floor it can step or drop to, with nothing solid in the
   * way, and it ends up on b's floor. `railed` is set if only a railing stops it.
   */
  clearLine(ax, ay, az, bx, by, bz) {
    this.railed = false;
    const start = this.nodeAt(ax, ay, az);
    const end = this.nodeAt(bx, by, bz);
    if (start < 0 || end < 0) return false;
    let h = this.floor[start];
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.floor(len / 0.5);
    const rails = this.world.rails.length > 0;
    let railed = false;
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      const x = ax + (bx - ax) * t;
      const z = az + (bz - az) * t;
      if (rails && !railed) railed = this.world.railBetween(ax + ((bx - ax) * (k - 1)) / steps, az + ((bz - az) * (k - 1)) / steps, x, z, h);
      const n = this.stepTo(this.cellAt(x, z), h);
      if (n < 0) return false;
      if (h - this.floor[n] > 1 && this.solid(x, h - 0.2, z)) return false; // that's under the floor, not off its edge
      h = this.floor[n];
      // (In thirds of a step, so as not to skip over a thin wall.)
      for (let s = 0; s < 3; s++) {
        const u = t - s / (3 * steps);
        if (this.solid(ax + (bx - ax) * u, h + 0.9, az + (bz - az) * u)) return false;
      }
    }
    const clear = Math.abs(h - this.floor[end]) < 0.7;
    this.railed = clear && railed;
    return clear && !railed;
  }
}

/** A binary min-heap of node indices keyed by distance, in typed arrays. */
class MinHeap {
  constructor(capacity) {
    this.vals = new Int32Array(capacity);
    this.keys = new Float32Array(capacity);
    this.size = 0;
  }
  clear() {
    this.size = 0;
  }
  topKey() {
    return this.keys[0];
  }
  push(v, k) {
    const { vals, keys } = this;
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= k) break;
      vals[i] = vals[p];
      keys[i] = keys[p];
      i = p;
    }
    vals[i] = v;
    keys[i] = k;
  }
  pop() {
    const { vals, keys } = this;
    const top = vals[0];
    const n = --this.size;
    const v = vals[n];
    const k = keys[n];
    let i = 0;
    for (;;) {
      let m = i * 2 + 1;
      if (m >= n) break;
      if (m + 1 < n && keys[m + 1] < keys[m]) m++;
      if (keys[m] >= k) break;
      vals[i] = vals[m];
      keys[i] = keys[m];
      i = m;
    }
    vals[i] = v;
    keys[i] = k;
    return top;
  }
}
