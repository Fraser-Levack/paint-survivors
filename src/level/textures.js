import * as THREE from 'three';
import { dirtyFloor, dirtyWall, drawPoster } from './streetart.js';

// Procedural base textures for level surfaces. Each style draws one tile of
// `tw` x `th` metres, repeated across the face. Features tied to an edge or a
// height (platform edge strips, the wall band) use a tile that spans the whole
// face on that axis.

const MAX_PX = 2048;

function rand(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function canvasFor(tw, th, ppm) {
  const c = document.createElement('canvas');
  c.width = Math.max(4, Math.min(MAX_PX, Math.round(tw * ppm)));
  c.height = Math.max(4, Math.min(MAX_PX, Math.round(th * ppm)));
  return c;
}

function speckle(ctx, w, h, count, colors, size, r) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[(r() * colors.length) | 0];
    const s = size * (0.5 + r());
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

/** Fills a canvas with square steel plates `t` pixels wide, with seams and rivets. */
function plates(ctx, c, r, t, [R, G, B], vary) {
  for (let y = 0; y < c.height; y += t) {
    for (let x = 0; x < c.width; x += t) {
      const v = ((r() - 0.5) * 2 * vary) | 0;
      ctx.fillStyle = `rgb(${R + v},${G + v},${B + v})`;
      ctx.fillRect(x, y, t, t);
      ctx.fillStyle = 'rgba(10,13,18,0.6)';
      ctx.fillRect(x, y, t, 3);
      ctx.fillRect(x, y, 3, t);
      ctx.fillStyle = 'rgba(200,210,220,0.12)';
      ctx.fillRect(x + 3, y + 3, t - 3, 2);
      ctx.fillRect(x + 3, y + 3, 2, t - 3);
      ctx.fillStyle = 'rgba(10,13,18,0.4)';
      for (const dx of [0.1, 0.9]) for (const dy of [0.1, 0.9]) ctx.fillRect(x + dx * t - 2, y + dy * t - 2, 5, 5);
    }
  }
}

/** Faint scratches and skid marks. */
function scuffs(ctx, c, r, n) {
  for (let i = 0; i < n; i++) {
    ctx.strokeStyle = r() < 0.6 ? `rgba(12,14,18,${0.1 + r() * 0.18})` : `rgba(190,200,210,${0.06 + r() * 0.1})`;
    ctx.lineWidth = 1 + r() * 4;
    const x = r() * c.width;
    const y = r() * c.height;
    const a = r() * Math.PI * 2;
    const l = 20 + r() * 90;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 10, y + Math.sin(a) * l * 0.5, x + Math.cos(a + 0.3) * l, y + Math.sin(a + 0.3) * l);
    ctx.stroke();
  }
}

/** A rectangle of black and yellow diagonal stripes, `s` pixels wide. Tiles where w or h is a multiple of 2s. */
function hazard(ctx, x0, y0, w, h, s) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.fillStyle = '#1a1c20';
  ctx.fillRect(x0, y0, w, h);
  ctx.fillStyle = '#d9a81c';
  for (let k = -Math.ceil(h / (2 * s)) - 1; k * 2 * s < w + h; k++) {
    const x = x0 + k * 2 * s;
    ctx.beginPath();
    ctx.moveTo(x, y0 + h);
    ctx.lineTo(x + s, y0 + h);
    ctx.lineTo(x + s + h, y0);
    ctx.lineTo(x + h, y0);
    ctx.fill();
  }
  ctx.restore();
}

const STYLES = {
  // Terrazzo platform. opts.edges: which local-x edges ('min' / 'max') get the
  // yellow tactile strip and white safety line (the sides facing a track).
  platform(w, h, opts) {
    const ppm = 64;
    const th = opts.dirt ? 16 : 2; // a longer tile, so the stains don't repeat so often
    const c = canvasFor(w, th, ppm);
    const ctx = c.getContext('2d');
    const r = rand(11);
    ctx.fillStyle = '#9c988f';
    ctx.fillRect(0, 0, c.width, c.height);
    speckle(ctx, c.width, c.height, c.width * c.height * 0.02, ['#8d8980', '#aaa69c', '#b8b3a8', '#7c786f'], 2, r);
    // Slab joints every 2 m.
    ctx.fillStyle = 'rgba(60,56,50,0.35)';
    for (let y = 0; y < c.height; y += 2 * ppm) ctx.fillRect(0, y, c.width, 2);
    for (const edge of opts.edges || []) {
      const x0 = edge === 'min' ? 0 : c.width - 0.6 * ppm;
      ctx.fillStyle = '#d9ad1f';
      ctx.fillRect(x0, 0, 0.6 * ppm, c.height);
      ctx.fillStyle = '#b8901a';
      for (let y = 6; y < c.height; y += 12) for (let x = x0 + 6; x < x0 + 0.6 * ppm; x += 12) ctx.fillRect(x - 2, y - 2, 5, 5);
      const lx = edge === 'min' ? 0.75 * ppm : c.width - 0.85 * ppm;
      ctx.fillStyle = '#e8e4da';
      ctx.fillRect(lx, 0, 0.1 * ppm, c.height);
    }
    if (opts.dirt) dirtyFloor(ctx, ppm, c.width, c.height, opts.dirt);
    return { canvas: c, tw: w, th };
  },

  // Concrete step: yellow nosing on the front edge (local +y = the step's front).
  step(w, h) {
    const ppm = 64;
    const c = canvasFor(w, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(5);
    ctx.fillStyle = '#8f8b84';
    ctx.fillRect(0, 0, c.width, c.height);
    speckle(ctx, c.width, c.height, c.width * c.height * 0.01, ['#85817a', '#9a968e'], 2, r);
    ctx.fillStyle = '#d9ad1f';
    ctx.fillRect(0, 0, c.width, 0.06 * ppm);
    return { canvas: c, tw: w, th: h };
  },

  // Cream subway tiles with a coloured band and a dark skirting.
  // opts.y0: world height of the face's bottom edge (to place the band).
  // opts.dirt: { seed, u0, len, top, floor, art } makes the face one big unique
  // picture with grime and graffiti on it (see level/streetart.js).
  tile(w, h, opts) {
    const ppm = 128;
    const { dirt } = opts;
    const c = canvasFor(dirt ? w : 1.2, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(7);
    const y0 = opts.y0 ?? 0;
    const H = c.height;
    const yPx = (worldY) => H - (worldY - y0) * ppm; // canvas y for a world height
    ctx.fillStyle = '#cfc8b6';
    ctx.fillRect(0, 0, c.width, H);
    const tw = 0.15 * ppm;
    const th = 0.075 * ppm;
    for (let row = 0; row * th < H; row++) {
      const off = (row % 2 ? tw / 2 : 0) - (dirt ? ((dirt.u0 ?? 0) * ppm) % tw : 0);
      for (let x = -tw; x < c.width + tw * 2; x += tw) {
        const shade = 228 + ((r() * 14) | 0);
        ctx.fillStyle = `rgb(${shade},${shade - 6},${shade - 18})`;
        ctx.fillRect(x + off + 1, H - (row + 1) * th + 1, tw - 2, th - 2);
      }
    }
    const band = (a, b, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, yPx(b), c.width, yPx(a) - yPx(b));
    };
    band(1.55, 1.85, '#1f6f78');
    band(1.88, 1.94, '#14444a');
    band(0, 0.22, '#3b3d40');
    // Grime near the floor.
    const g = ctx.createLinearGradient(0, yPx(0.9), 0, yPx(0));
    g.addColorStop(0, 'rgba(40,36,30,0)');
    g.addColorStop(1, 'rgba(40,36,30,0.35)');
    ctx.fillStyle = g;
    ctx.fillRect(0, yPx(0.9), c.width, yPx(0) - yPx(0.9));
    if (dirt) dirtyWall(ctx, ppm, yPx, { len: w, top: y0 + h, floor: y0, ...dirt });
    return { canvas: c, tw: dirt ? w : 1.2, th: h, once: !!dirt };
  },

  // A poster stuck to a wall. opts: see drawPoster in level/streetart.js.
  poster(w, h, opts) {
    const c = canvasFor(w, h, 440);
    drawPoster(c.getContext('2d'), c.width, c.height, opts);
    return { canvas: c, tw: w, th: h, once: true };
  },

  // The vertical concrete face of a platform edge.
  edge(w, h) {
    const ppm = 64;
    const c = canvasFor(2, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(3);
    ctx.fillStyle = '#5c5a55';
    ctx.fillRect(0, 0, c.width, c.height);
    speckle(ctx, c.width, c.height, c.width * c.height * 0.02, ['#53514c', '#66645e', '#4a4844'], 2, r);
    // Vertical water stains.
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(30,28,25,${0.1 + r() * 0.15})`;
      ctx.fillRect(r() * c.width, 0, 2 + r() * 6, c.height * (0.4 + r() * 0.6));
    }
    ctx.fillStyle = '#d9ad1f'; // lip
    ctx.fillRect(0, 0, c.width, 0.05 * ppm);
    return { canvas: c, tw: 2, th: h };
  },

  ballast(w, h) {
    const ppm = 64;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    const r = rand(9);
    ctx.fillStyle = '#34312d';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 1400; i++) {
      const v = 40 + ((r() * 50) | 0);
      ctx.fillStyle = `rgb(${v + 6},${v + 2},${v - 4})`;
      ctx.beginPath();
      ctx.arc(r() * c.width, r() * c.height, 1 + r() * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    return { canvas: c, tw: 2, th: 2 };
  },

  tunnel(w, h) {
    const ppm = 48;
    const c = canvasFor(3, 3, ppm);
    const ctx = c.getContext('2d');
    const r = rand(13);
    ctx.fillStyle = '#2b2a28';
    ctx.fillRect(0, 0, c.width, c.height);
    speckle(ctx, c.width, c.height, c.width * c.height * 0.03, ['#252422', '#33312e', '#1f1e1c'], 2, r);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 0, c.width, 2);
    ctx.fillRect(0, 0, 2, c.height);
    return { canvas: c, tw: 3, th: 3 };
  },

  ceiling(w, h) {
    const ppm = 32;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    const r = rand(17);
    ctx.fillStyle = '#3c3f44';
    ctx.fillRect(0, 0, c.width, c.height);
    speckle(ctx, c.width, c.height, 600, ['#363940', '#44474d'], 2, r);
    ctx.fillStyle = '#2a2c30';
    ctx.fillRect(0, 0, c.width, 3);
    ctx.fillRect(0, 0, 3, c.height);
    return { canvas: c, tw: 2, th: 2 };
  },

  // ---------------------------------------------------------------- swimming pool

  // Pool floor: small pale-blue tiles. opts.lanes: x offsets (from the face's
  // min-x edge) of dark lane lines, which run the face's full length.
  pooltile(w, h, opts) {
    const ppm = 64;
    const c = canvasFor(w, 2, ppm);
    const ctx = c.getContext('2d');
    const r = rand(21);
    ctx.fillStyle = '#7fc4d6';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = 0.25 * ppm;
    for (let y = 0; y < c.height; y += t) {
      for (let x = 0; x < c.width; x += t) {
        const v = (r() * 18) | 0;
        ctx.fillStyle = `rgb(${150 + v},${214 + v / 2},${228 + v / 3})`;
        ctx.fillRect(x + 1, y + 1, t - 2, t - 2);
      }
    }
    ctx.fillStyle = '#1d3f8f';
    for (const lx of opts.lanes || []) ctx.fillRect((lx - 0.15) * ppm, 0, 0.3 * ppm, c.height);
    return { canvas: c, tw: w, th: 2 };
  },

  // Pool wall: aqua tiles, a dark-blue band under the lip, white lip on top.
  // opts.y0: world height of the face's bottom; opts.top: world height of the lip.
  poolwall(w, h, opts) {
    const ppm = 96;
    const c = canvasFor(1, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(23);
    const y0 = opts.y0 ?? 0;
    const top = opts.top ?? 0;
    const H = c.height;
    const yPx = (worldY) => H - (worldY - y0) * ppm;
    ctx.fillStyle = '#5fb0c4';
    ctx.fillRect(0, 0, c.width, H);
    const t = 0.2 * ppm;
    for (let y = H; y > -t; y -= t) {
      for (let x = 0; x < c.width; x += t) {
        const v = (r() * 16) | 0;
        ctx.fillStyle = `rgb(${120 + v},${200 + v / 2},${218 + v / 3})`;
        ctx.fillRect(x + 1, y - t + 1, t - 2, t - 2);
      }
    }
    ctx.fillStyle = '#1d3f8f';
    ctx.fillRect(0, yPx(top - 0.12), c.width, yPx(top - 0.32) - yPx(top - 0.12));
    ctx.fillStyle = '#f2f4f5';
    ctx.fillRect(0, yPx(top), c.width, yPx(top - 0.1) - yPx(top));
    return { canvas: c, tw: 1, th: h };
  },

  // Pool deck: beige non-slip tiles.
  deck(w, h) {
    const ppm = 64;
    const c = canvasFor(1.2, 1.2, ppm);
    const ctx = c.getContext('2d');
    const r = rand(27);
    ctx.fillStyle = '#9d968a';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = 0.3 * ppm;
    for (let y = 0; y < c.height; y += t) {
      for (let x = 0; x < c.width; x += t) {
        const v = (r() * 12) | 0;
        ctx.fillStyle = `rgb(${206 + v},${196 + v},${176 + v})`;
        ctx.fillRect(x + 1, y + 1, t - 2, t - 2);
      }
    }
    speckle(ctx, c.width, c.height, 900, ['rgba(120,110,95,0.35)', 'rgba(255,255,255,0.25)'], 1.5, r);
    return { canvas: c, tw: 1.2, th: 1.2 };
  },

  // Changing-room floor: blue and white mosaic.
  mosaic(w, h) {
    const ppm = 96;
    const c = canvasFor(1, 1, ppm);
    const ctx = c.getContext('2d');
    const r = rand(29);
    ctx.fillStyle = '#c9d3dc';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = 0.05 * ppm;
    for (let y = 0; y < c.height; y += t) {
      for (let x = 0; x < c.width; x += t) {
        const k = r();
        ctx.fillStyle = k < 0.18 ? '#2b6ccb' : k < 0.3 ? '#5f95dd' : k < 0.36 ? '#9ec3ec' : '#eef2f5';
        ctx.fillRect(x + 0.5, y + 0.5, t - 1, t - 1);
      }
    }
    return { canvas: c, tw: 1, th: 1 };
  },

  // Changing-room / hall wall: white square tiles with a blue stripe.
  // opts.y0: world height of the face's bottom.
  roomwall(w, h, opts) {
    const ppm = 96;
    const c = canvasFor(1.2, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(31);
    const y0 = opts.y0 ?? 0;
    const H = c.height;
    const yPx = (worldY) => H - (worldY - y0) * ppm;
    ctx.fillStyle = '#b9c2c8';
    ctx.fillRect(0, 0, c.width, H);
    const t = 0.2 * ppm;
    for (let y = H; y > -t; y -= t) {
      for (let x = 0; x < c.width; x += t) {
        const v = 232 + ((r() * 12) | 0);
        ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
        ctx.fillRect(x + 1, y - t + 1, t - 2, t - 2);
      }
    }
    const band = (a, b, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, yPx(b), c.width, yPx(a) - yPx(b));
    };
    band(1.2, 1.4, '#2b6ccb');
    band(0, 0.15, '#1e3f6e');
    return { canvas: c, tw: 1.2, th: h };
  },

  // Pool hall ceiling: white slats with dark gaps.
  poolceiling(w, h) {
    const ppm = 32;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d6dbe0';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#7d858e';
    for (let x = 0; x < c.width; x += 0.25 * ppm) ctx.fillRect(x, 0, 2, c.height);
    return { canvas: c, tw: 2, th: 2 };
  },

  // ---------------------------------------------------------------- spaceship hangar

  // Hangar deck: dark steel plates. opts.edges: local-x edges ('min' / 'max')
  // that border a landing channel, marked with hazard stripes.
  hangarfloor(w, h, opts) {
    const ppm = 64;
    const c = canvasFor(opts.edges ? w : 4, 4, ppm);
    const ctx = c.getContext('2d');
    const r = rand(41);
    plates(ctx, c, r, 2 * ppm, [74, 82, 92], 10);
    speckle(ctx, c.width, c.height, c.width * c.height * 0.006, ['rgba(20,24,30,0.35)', 'rgba(170,180,190,0.16)'], 2, r);
    scuffs(ctx, c, r, 26);
    for (const edge of opts.edges || []) {
      const W = 0.5 * ppm;
      const x0 = edge === 'min' ? 0 : c.width - W;
      hazard(ctx, x0, 0, W, c.height, 0.25 * ppm);
      ctx.fillStyle = '#d8dde2';
      ctx.fillRect(edge === 'min' ? W + 5 : x0 - 11, 0, 6, c.height);
    }
    return { canvas: c, tw: opts.edges ? w : 4, th: 4 };
  },

  // Landing channel: one big tile, with a target circle where the saucer sets
  // down. opts.n: bay number. opts.at: the circle's distance from the door end.
  bay(w, h, opts) {
    const ppm = 64;
    const c = canvasFor(w, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(43);
    plates(ctx, c, r, 2 * ppm, [52, 58, 68], 8);
    scuffs(ctx, c, r, 40);
    const cx = c.width / 2;
    const cy = opts.at * ppm; // canvas top = the door end
    ctx.lineWidth = 0.14 * ppm;
    ctx.strokeStyle = '#d9a81c';
    for (const rr of [3.1, 1.5]) {
      ctx.beginPath();
      ctx.arc(cx, cy, rr * ppm, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 1.8 * ppm, cy + Math.sin(a) * 1.8 * ppm);
      ctx.lineTo(cx + Math.cos(a) * 2.8 * ppm, cy + Math.sin(a) * 2.8 * ppm);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(224,230,236,0.85)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${1.7 * ppm}px Arial, sans-serif`;
    ctx.fillText(`0${opts.n}`, cx, (opts.at + 5.6) * ppm);
    // Guide dashes from the door to the circle, and a striped threshold.
    for (let y = 1.1; y < opts.at - 3.5; y += 0.9) ctx.fillRect(cx - 0.07 * ppm, y * ppm, 0.14 * ppm, 0.5 * ppm);
    hazard(ctx, 0, 0, c.width, 0.5 * ppm, 0.4 * ppm);
    return { canvas: c, tw: w, th: h };
  },

  // Ramp: ribbed steel with yellow kerbs and arrows pointing up the slope.
  // (Canvas bottom = the end with the larger z.)
  ramp(w, h) {
    const ppm = 64;
    const c = canvasFor(w, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(45);
    ctx.fillStyle = '#4a525d';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let y = 0; y < c.height; y += 0.25 * ppm) {
      ctx.fillStyle = 'rgba(10,12,16,0.55)';
      ctx.fillRect(0, y, c.width, 4);
      ctx.fillStyle = 'rgba(180,190,200,0.35)';
      ctx.fillRect(0, y + 4, c.width, 2);
    }
    scuffs(ctx, c, r, 12);
    ctx.strokeStyle = '#d9a81c';
    ctx.lineWidth = 0.16 * ppm;
    for (const x of [0.25, 0.5, 0.75]) {
      for (const y of [0.35, 0.65]) {
        ctx.beginPath();
        ctx.moveTo((x - 0.06) * c.width, (y - 0.08) * c.height);
        ctx.lineTo(x * c.width, (y + 0.06) * c.height);
        ctx.lineTo((x + 0.06) * c.width, (y - 0.08) * c.height);
        ctx.stroke();
      }
    }
    hazard(ctx, 0, 0, 0.3 * ppm, c.height, 0.25 * ppm);
    hazard(ctx, c.width - 0.3 * ppm, 0, 0.3 * ppm, c.height, 0.25 * ppm);
    return { canvas: c, tw: w, th: h };
  },

  // Hangar wall: tall steel panels with a teal band at each floor.
  // opts.tw: panel width. opts.y0: world height of the face's bottom.
  hull(w, h, opts) {
    const ppm = 64;
    const tw = opts.tw ?? 2;
    const c = canvasFor(tw, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(47);
    const y0 = opts.y0 ?? 0;
    const H = c.height;
    const yPx = (worldY) => H - (worldY - y0) * ppm;
    ctx.fillStyle = '#7d8792';
    ctx.fillRect(0, 0, c.width, H);
    // Panel rows, alternating shades, with a lit top edge and a dark seam.
    let k = 0;
    for (let y = 0; y < 12; y += 1.4, k++) {
      const top = yPx(y + 1.4);
      const v = k % 2 ? 132 : 120;
      ctx.fillStyle = `rgb(${v},${v + 9},${v + 19})`;
      ctx.fillRect(0, top, c.width, 1.4 * ppm);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(0, top, c.width, 3);
      ctx.fillStyle = 'rgba(12,16,22,0.6)';
      ctx.fillRect(0, top + 1.4 * ppm - 4, c.width, 4);
      ctx.fillStyle = 'rgba(20,24,30,0.5)';
      for (const x of [0.12, tw - 0.12]) for (const dy of [0.14, 1.22]) ctx.fillRect(x * ppm - 3, top + dy * ppm, 6, 6);
    }
    ctx.fillStyle = 'rgba(12,16,22,0.65)';
    ctx.fillRect(0, 0, 4, H);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(4, 0, 2, H);
    const band = (a, b, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, yPx(b), c.width, yPx(a) - yPx(b));
    };
    for (const f of [0, 4.2]) {
      band(f, f + 0.3, '#262c35');
      band(f + 1.15, f + 1.4, '#1c7f8c');
      band(f + 1.42, f + 1.46, '#c9d2da');
    }
    // Streaks running down from the seams.
    for (let i = 0; i < 7; i++) {
      ctx.fillStyle = `rgba(20,22,26,${0.05 + r() * 0.1})`;
      ctx.fillRect(r() * c.width, r() * H * 0.7, 2 + r() * 8, H * (0.1 + r() * 0.3));
    }
    return { canvas: c, tw, th: h };
  },

  // Crew-room wall: pale panels over a dark dado. opts.band: accent colour.
  crewwall(w, h, opts) {
    const ppm = 96;
    const c = canvasFor(1.5, h, ppm);
    const ctx = c.getContext('2d');
    const y0 = opts.y0 ?? 0;
    const floor = opts.floor ?? 0; // the room's floor height
    const H = c.height;
    const yPx = (worldY) => H - (worldY - y0) * ppm;
    ctx.fillStyle = '#aeb9c2';
    ctx.fillRect(0, 0, c.width, H);
    const band = (a, b, col) => {
      ctx.fillStyle = col;
      ctx.fillRect(0, yPx(floor + b), c.width, yPx(floor + a) - yPx(floor + b));
    };
    band(-1, 1.0, '#5d6a76');
    band(0, 0.18, '#232932');
    band(1.0, 1.12, opts.band ?? '#1c7f8c');
    band(2.5, 2.54, 'rgba(40,50,60,0.5)');
    ctx.fillStyle = 'rgba(40,50,60,0.6)';
    ctx.fillRect(0, 0, 3, H);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(3, 0, 2, H);
    return { canvas: c, tw: 1.5, th: h };
  },

  // Crew-room floor: studded rubber tiles. opts.tint: [r, g, b].
  crewfloor(w, h, opts) {
    const ppm = 64;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    const r = rand(51);
    const [R, G, B] = opts.tint ?? [84, 100, 114];
    const t = ppm;
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        const v = (x + y) % 2 ? 0 : 12;
        ctx.fillStyle = `rgb(${R + v},${G + v},${B + v})`;
        ctx.fillRect(x * t, y * t, t, t);
        ctx.fillStyle = 'rgba(15,20,26,0.5)';
        ctx.fillRect(x * t, y * t, t, 2);
        ctx.fillRect(x * t, y * t, 2, t);
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 8; y < c.height; y += 16) for (let x = 8; x < c.width; x += 16) ctx.fillRect(x - 2, y - 2, 5, 5);
    speckle(ctx, c.width, c.height, 160, ['rgba(15,20,26,0.12)'], 2, r);
    return { canvas: c, tw: 2, th: 2 };
  },

  // Gantry walkway: raised tread plate, with a yellow line down each long edge.
  gantry(w, h) {
    const ppm = 64;
    const c = canvasFor(1, 1, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#59636f';
    ctx.fillRect(0, 0, c.width, c.height);
    const t = ppm / 8;
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        ctx.save();
        ctx.translate((x + 0.5) * t, (y + 0.5) * t);
        ctx.rotate((x + y) % 2 ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillStyle = 'rgba(18,22,28,0.3)';
        ctx.fillRect(-3.5, -0.5, 7, 3);
        ctx.fillStyle = 'rgba(200,210,220,0.22)';
        ctx.fillRect(-3.5, -1.5, 7, 2);
        ctx.restore();
      }
    }
    ctx.fillStyle = 'rgba(12,16,22,0.5)';
    ctx.fillRect(0, 0, c.width, 2);
    ctx.fillRect(0, 0, 2, c.height);
    return { canvas: c, tw: 1, th: 1 };
  },

  // The edge of the gantry's deck: black with a yellow lip.
  gantryedge(w, h) {
    const ppm = 64;
    const c = canvasFor(2, h, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2a313b';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#59636f';
    for (const x of [0, 1]) ctx.fillRect(x * ppm, 0, 8, c.height);
    ctx.fillStyle = '#d9a81c';
    ctx.fillRect(0, 0, c.width, Math.max(3, 0.1 * ppm));
    return { canvas: c, tw: 2, th: h };
  },

  // The underside of the gantry: joists over dark decking.
  underdeck() {
    const ppm = 32;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2e353f';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#4a535f';
    ctx.fillRect(0, 0, 10, c.height);
    ctx.fillRect(0, 0, c.width, 6);
    ctx.fillStyle = '#14181e';
    ctx.fillRect(10, 0, 2, c.height);
    ctx.fillRect(0, 6, c.width, 2);
    return { canvas: c, tw: 2, th: 2 };
  },

  // Hangar roof: dark ribbed steel.
  hullceiling() {
    const ppm = 32;
    const c = canvasFor(3.5, 3.5, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#39414d';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#303742';
    for (let x = 0; x < c.width; x += 14) ctx.fillRect(x, 0, 6, c.height);
    ctx.fillStyle = '#1d2229';
    ctx.fillRect(0, 0, c.width, 4);
    ctx.fillRect(0, 0, 4, c.height);
    return { canvas: c, tw: 3.5, th: 3.5 };
  },

  // Crew-room ceiling: pale panels.
  crewceiling() {
    const ppm = 32;
    const c = canvasFor(2, 2, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#8e99a3';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#4c5762';
    ctx.fillRect(0, 0, c.width, 2);
    ctx.fillRect(0, 0, 2, c.height);
    return { canvas: c, tw: 2, th: 2 };
  },

  // The side of a landing channel: ribbed steel under a yellow lip.
  channelwall(w, h) {
    const ppm = 64;
    const c = canvasFor(1, h, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3c444f';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#4d5763';
    ctx.fillRect(0, 0, 0.5 * ppm, c.height);
    ctx.fillStyle = '#1a1f26';
    ctx.fillRect(0, 0, 3, c.height);
    ctx.fillRect(0.5 * ppm, 0, 3, c.height);
    ctx.fillStyle = '#2aa9bd';
    ctx.fillRect(0.12 * ppm, 0.5 * ppm, 0.26 * ppm, 0.07 * ppm);
    ctx.fillStyle = '#d9a81c';
    ctx.fillRect(0, 0, c.width, 0.1 * ppm);
    return { canvas: c, tw: 1, th: h };
  },

  // Solid hazard stripes (door jambs).
  hazard(w, h) {
    const ppm = 48;
    const c = canvasFor(1, 1, ppm);
    hazard(c.getContext('2d'), 0, 0, c.width, c.height, c.width / 2);
    return { canvas: c, tw: 1, th: 1 };
  },

  // Metal stair tread. opts.nose: which local-x edge has the yellow nosing.
  tread(w, h, opts) {
    const ppm = 64;
    const c = canvasFor(w, 1, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#66717d';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(20,24,30,0.45)';
    for (let y = 2; y < c.height; y += 8) for (let x = 2; x < c.width; x += 8) ctx.fillRect(x, y, 4, 3);
    ctx.fillStyle = '#d9a81c';
    if (opts.nose) ctx.fillRect(opts.nose === 'min' ? 0 : c.width - 5, 0, 5, c.height);
    return { canvas: c, tw: w, th: 1 };
  },

  void() {
    const c = canvasFor(1, 1, 8);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#030303';
    ctx.fillRect(0, 0, c.width, c.height);
    return { canvas: c, tw: 1, th: 1 };
  },
  // ---- The water park.

  /** Pale travertine slabs round the pool. */
  travertine() {
    const ppm = 128;
    const c = canvasFor(2.4, 2.4, ppm);
    const ctx = c.getContext('2d');
    const r = rand(41);
    ctx.fillStyle = '#a89f8d';
    ctx.fillRect(0, 0, c.width, c.height);
    const s = 0.6 * ppm;
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 2; col++) {
        // Long slabs, each row shifted along (and wrapped round the edge).
        const x0 = (col * 2 + (row % 2)) * s;
        const v = (r() * 16 - 8) | 0;
        const veins = Array.from({ length: 9 }, () => [r() * s, r() * 1.6, r()]);
        for (const x of [x0, x0 - c.width]) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(x + 1.5, row * s + 1.5, s * 2 - 3, s - 3);
          ctx.clip();
          ctx.fillStyle = `rgb(${218 + v},${207 + v},${186 + v})`;
          ctx.fillRect(x, row * s, s * 2, s);
          for (const [y, w, k] of veins) {
            ctx.strokeStyle = k < 0.5 ? 'rgba(160,140,110,0.22)' : 'rgba(255,250,238,0.3)';
            ctx.lineWidth = 1 + w * 2.4;
            ctx.beginPath();
            for (let q = 0; q <= 8; q++) ctx.lineTo(x + (q / 8) * s * 2, row * s + y + Math.sin(q * 0.9 + k * 9) * 3);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }
    speckle(ctx, c.width, c.height, 900, ['rgba(120,100,75,0.22)', 'rgba(255,255,255,0.2)'], 1.6, r);
    return { canvas: c, tw: 2.4, th: 2.4 };
  },

  /** Polished terrazzo in big squares with brass strips between. */
  terrazzo() {
    const ppm = 128;
    const c = canvasFor(2.4, 2.4, ppm);
    const ctx = c.getContext('2d');
    const r = rand(43);
    ctx.fillStyle = '#dcd7cc';
    ctx.fillRect(0, 0, c.width, c.height);
    const chips = ['#c3cccd', '#a9c0c5', '#d9c3ab', '#cfc8ba', '#94aeb8', '#f7f5f0', '#b5afa4'];
    for (let i = 0; i < 2600; i++) {
      const [x, y, s, a] = [r() * c.width, r() * c.height, 0.8 + r() * r() * 3.2, r() * 3];
      ctx.fillStyle = chips[(r() * chips.length) | 0];
      ctx.beginPath();
      for (let k = 0; k < 5; k++) {
        const q = a + (k / 5) * Math.PI * 2;
        ctx.lineTo(x + Math.cos(q) * s * (0.7 + ((k * 7 + i) % 5) * 0.12), y + Math.sin(q) * s * 0.8);
      }
      ctx.fill();
    }
    ctx.fillStyle = '#b59a62';
    for (const k of [0, 1.2]) {
      ctx.fillRect(k * ppm, 0, 2, c.height);
      ctx.fillRect(0, k * ppm, c.width, 2);
    }
    return { canvas: c, tw: 2.4, th: 2.4 };
  },

  /** Slim white tiles with a mosaic wave rolling along them. opts: wave (height above the floor, or null). */
  wavetile(w, h, opts) {
    const ppm = 110;
    const tw = 3.2;
    const c = canvasFor(tw, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(45);
    const y0 = opts.y0 ?? 0;
    const H = c.height;
    const up = (y) => H - (y - y0) * ppm;
    ctx.fillStyle = '#c3cdd2';
    ctx.fillRect(0, 0, c.width, H);
    const [tx, ty] = [c.width / 32, 0.3 * ppm];
    for (let j = 0, y = H; y > -ty; y -= ty, j++) {
      for (let i = 0; i < 32; i++) {
        const v = (r() * 11) | 0;
        ctx.fillStyle = `rgb(${236 + v},${241 + v},${243 + v})`;
        ctx.fillRect(i * tx + 1, y - ty + 1, tx - 2, ty - 2);
      }
    }
    // The wave: a sea of little square tiles up to about `wave`, in three swells.
    const at = opts.wave === undefined ? 1.25 : opts.wave;
    if (at !== null) {
      const n = 80;
      const t = tw / n;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const tops = [at + 0.2 * Math.sin(a * 2), at - 0.3 + 0.16 * Math.sin(a * 2 + 2), at - 0.66 + 0.14 * Math.sin(a * 3 + 4)];
        for (let y = 0; y0 + y * t < tops[0]; y++) {
          const yy = y0 + y * t;
          const k = yy < tops[2] ? 2 : yy < tops[1] ? 1 : 0;
          const foam = tops[k] - yy < t * 1.6;
          const v = r() * 20 - 10;
          const [R, G, B] = foam ? [226, 244, 248] : [[96, 190, 214], [38, 146, 186], [20, 98, 146]][k];
          ctx.fillStyle = '#dfe9ec';
          ctx.fillRect(i * t * ppm, up(yy + t), t * ppm, t * ppm);
          ctx.fillStyle = `rgb(${R + v},${G + v},${B + v})`;
          ctx.fillRect(i * t * ppm + 0.6, up(yy + t) + 0.6, t * ppm - 1.2, t * ppm - 1.2);
        }
      }
    }
    if (opts.skirting !== false) {
      ctx.fillStyle = '#124a70';
      ctx.fillRect(0, up(y0 + 0.14), c.width, 0.14 * ppm);
    }
    return { canvas: c, tw, th: h };
  },

  /** Fish-scale tiles up to head height, deep teal fading up into white. */
  scales(w, h, opts) {
    const ppm = 110;
    const tw = 2.4;
    const c = canvasFor(tw, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(47);
    const H = c.height;
    const n = 12;
    const s = c.width / n; // one scale
    ctx.fillStyle = '#dfe8ea';
    ctx.fillRect(0, 0, c.width, H);
    const rows = Math.ceil(H / (s * 0.5)) + 1;
    const fade = (opts.fade ?? 2.1) * ppm;
    for (let j = rows; j >= 0; j--) {
      const y = H - j * s * 0.5;
      const k = Math.min(1, Math.max(0, (H - y) / fade));
      for (let i = -1; i <= n; i++) {
        const v = (r() * 18 - 9) | 0;
        const mix = (a, b) => ((a + (b - a) * k * k) | 0) + v * (1 - k * 0.6);
        const x = (i + (j % 2 ? 0.5 : 0)) * s + s / 2;
        ctx.beginPath();
        ctx.arc(x, y, s / 2 - 1, 0, Math.PI * 2);
        ctx.fillStyle = `rgb(${mix(16, 240)},${mix(122, 245)},${mix(140, 246)})`;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    return { canvas: c, tw, th: h };
  },

  /** Little hexagons in sea colours. */
  hexfloor() {
    const ppm = 128;
    const W = 18;
    const R = 20;
    const s = (1.6 * ppm) / W;
    const c = document.createElement('canvas');
    c.width = Math.round(W * s);
    c.height = Math.round(R * s * 0.866);
    const ctx = c.getContext('2d');
    const r = rand(49);
    ctx.fillStyle = '#b9c8cc';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let j = 0; j <= R; j++) {
      for (let i = 0; i <= W; i++) {
        const q = ((j % R) * 31 + (i % W) * 17) % 23;
        const v = (r() * 8) | 0;
        ctx.fillStyle = q < 3 ? '#3f9db5' : q < 5 ? '#86c9d4' : q === 7 ? '#1f7391' : `rgb(${233 + v},${239 + v},${239 + v})`;
        const x = (i + (j % 2 ? 0.5 : 0)) * s;
        const y = j * s * 0.866;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.sin((k * Math.PI) / 3) * s * 0.53, y + Math.cos((k * Math.PI) / 3) * s * 0.53);
        ctx.fill();
      }
    }
    return { canvas: c, tw: 1.6, th: 1.6 * ((R * 0.866) / W) };
  },

  /** Cedar slats, upright on walls. opts.flat lays them along a ceiling. */
  cedar(w, h, opts) {
    const ppm = 110;
    const tw = 1.2;
    const th = opts.flat ? 2.4 : h;
    const c = canvasFor(tw, th, ppm);
    const ctx = c.getContext('2d');
    const r = rand(51);
    ctx.fillStyle = '#6b4a30';
    ctx.fillRect(0, 0, c.width, c.height);
    const n = 12;
    const s = c.width / n;
    for (let i = 0; i < n; i++) {
      const v = (r() * 26) | 0;
      ctx.fillStyle = `rgb(${206 + v},${154 + v * 0.8},${102 + v * 0.6})`;
      ctx.fillRect(i * s + 2, 0, s - 4, c.height);
      ctx.fillStyle = 'rgba(255,225,180,0.25)';
      ctx.fillRect(i * s + 2, 0, 1.5, c.height);
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = 'rgba(90,50,20,0.22)';
        ctx.fillRect(i * s + 3 + r() * (s - 7), 0, 1, c.height);
      }
    }
    return { canvas: c, tw, th };
  },

  /** Smooth white cladding with a seam every 1.6 m. */
  cladding(w, h) {
    const ppm = 64;
    const c = canvasFor(1.6, h, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#f1f4f5';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(120,135,145,0.5)';
    ctx.fillRect(0, 0, 1.5, c.height);
    return { canvas: c, tw: 1.6, th: h };
  },

  /** Pool walls: small turquoise tiles, deeper blue further down, a patterned waterline. opts.top: the pool's edge. */
  poolmosaic(w, h, opts) {
    const ppm = 110;
    const tw = 1.6;
    const c = canvasFor(tw, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(53);
    const y0 = opts.y0 ?? 0;
    const top = opts.top ?? 0;
    ctx.fillStyle = '#d4ebf0';
    ctx.fillRect(0, 0, c.width, c.height);
    const n = 32;
    const t = c.width / n;
    for (let j = 0; j * t < c.height; j++) {
      const y = y0 + (j * t) / ppm; // world height of the row
      const below = top - y;
      for (let i = 0; i < n; i++) {
        const k = Math.min(1, Math.max(0, below / 1.8));
        const v = r() * 26;
        ctx.fillStyle = `rgb(${96 - k * 60 + v},${196 - k * 40 + v * 0.6},${214 - k * 22 + v * 0.4})`;
        if (below < 0.42 && below > 0.1) {
          const b = Math.round((below - 0.1) * 20);
          const zig = Math.abs((i % 8) - 4);
          ctx.fillStyle = b === 0 || b === 6 ? '#124a70' : Math.abs(b - 1 - zig) < 1.2 ? '#1b86b4' : '#eef6f7';
        }
        ctx.fillRect(i * t + 0.7, c.height - (j + 1) * t + 0.7, t - 1.4, t - 1.4);
      }
    }
    return { canvas: c, tw, th: h };
  },

  /** Pool floor: turquoise mosaic. */
  poolbed() {
    const ppm = 96;
    const c = canvasFor(2.4, 2.4, ppm);
    const ctx = c.getContext('2d');
    const r = rand(55);
    ctx.fillStyle = '#bfe3ea';
    ctx.fillRect(0, 0, c.width, c.height);
    const n = 32;
    const t = c.width / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const v = r();
        ctx.fillStyle = v < 0.08 ? '#2f93b5' : v < 0.2 ? '#57b3cd' : `rgb(${112 + v * 34},${198 + v * 20},${214 + v * 14})`;
        ctx.fillRect(i * t + 0.7, j * t + 0.7, t - 1.4, t - 1.4);
      }
    }
    return { canvas: c, tw: 2.4, th: 2.4 };
  },

  /** The mosaic picture in the deep end: an angelfish among rolling waves. Fills the whole floor once. */
  poolmural(w, h) {
    const t = 0.1; // one tile
    const W = Math.round(w / t);
    const H = Math.round(h / t);
    // Draw it small, then lay it out in tiles.
    const art = document.createElement('canvas');
    art.width = W;
    art.height = H;
    const a = art.getContext('2d', { willReadFrequently: true });
    a.fillStyle = '#7fcfdf';
    a.fillRect(0, 0, W, H);
    for (let k = 0; k < 9; k++) {
      a.strokeStyle = ['#4fb2cd', '#a7e0ea', '#2c8db0'][k % 3];
      a.lineWidth = 3;
      a.beginPath();
      for (let x = 0; x <= W; x += 2) a.lineTo(x, H * (0.06 + k * 0.115) + Math.sin(x * 0.11 + k * 1.3) * 4);
      a.stroke();
    }
    const fish = (x, y, s, body, stripe, turn) => {
      a.save();
      a.translate(x, y);
      a.rotate(turn);
      a.scale(s, s);
      a.fillStyle = body;
      a.beginPath();
      a.ellipse(0, 0, 13, 9, 0, 0, 7);
      a.fill();
      a.beginPath(); // fins and tail
      a.moveTo(-4, -7);
      a.quadraticCurveTo(-12, -22, -15, -19);
      a.lineTo(6, -7);
      a.moveTo(-4, 7);
      a.quadraticCurveTo(-12, 22, -15, 19);
      a.lineTo(6, 7);
      a.moveTo(-10, 0);
      a.lineTo(-22, -9);
      a.quadraticCurveTo(-18, 0, -22, 9);
      a.fill();
      a.fillStyle = stripe;
      for (const q of [-5, 2]) a.fillRect(q, -9, 3, 18);
      a.fillStyle = '#fff';
      a.beginPath();
      a.arc(9, -2, 2.6, 0, 7);
      a.fill();
      a.fillStyle = '#0d2c44';
      a.beginPath();
      a.arc(9.5, -2, 1.4, 0, 7);
      a.fill();
      a.restore();
    };
    fish(W * 0.72, H * 0.36, 1.35, '#ffb52e', '#e8602c', -1.2);
    fish(W * 0.36, H * 0.74, 1.1, '#ff7f5c', '#fff1dc', 0.2);
    fish(W * 0.78, H * 0.8, 0.7, '#ffd55e', '#1b86b4', 2.8);
    const px = a.getImageData(0, 0, W, H).data;
    const q = 9; // pixels a tile
    const c = document.createElement('canvas');
    c.width = W * q;
    c.height = H * q;
    const ctx = c.getContext('2d');
    const r = rand(57);
    ctx.fillStyle = '#d4ebf0';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = (j * W + i) * 4;
        const v = r() * 22 - 11;
        ctx.fillStyle = `rgb(${px[k] + v},${px[k + 1] + v},${px[k + 2] + v})`;
        ctx.fillRect(i * q + 0.6, j * q + 0.6, q - 1.2, q - 1.2);
      }
    }
    return { canvas: c, tw: w, th: h };
  },

  /** A round floor mosaic: rings of waves about a leaping fish. Fills its disc once. */
  medallion(w, h) {
    const n = 768;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const ctx = c.getContext('2d');
    const m = n / 2;
    ctx.fillStyle = '#124a70';
    ctx.fillRect(0, 0, n, n);
    const ring = (r, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(m, m, r * m, 0, 7);
      ctx.fill();
    };
    ring(0.95, '#eef6f7');
    for (const [base, amp, waves, col] of [[0.84, 0.05, 14, '#1b86b4'], [0.72, 0.05, 11, '#37a9cf'], [0.6, 0.045, 9, '#9fdbe8']]) {
      ctx.fillStyle = col;
      ctx.beginPath();
      for (let k = 0; k <= 360; k++) {
        const a = (k / 180) * Math.PI;
        const q = (base + amp * Math.sin(a * waves)) * m;
        ctx.lineTo(m + Math.cos(a) * q, m + Math.sin(a) * q);
      }
      ctx.fill();
    }
    ring(0.48, '#eef6f7');
    ctx.save();
    ctx.translate(m, m);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#ff8a3c';
    ctx.beginPath();
    ctx.ellipse(8, 0, 104, 60, 0, 0, 7);
    ctx.moveTo(-70, 0);
    ctx.lineTo(-156, -66);
    ctx.quadraticCurveTo(-120, 0, -156, 66);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-34, -48);
    ctx.quadraticCurveTo(0, -112, 52, -44);
    ctx.fill();
    ctx.strokeStyle = '#fff1dc';
    ctx.lineWidth = 13;
    for (const x of [-34, 12]) {
      ctx.beginPath();
      ctx.arc(x - 60, 0, 76, -0.62, 0.62);
      ctx.stroke();
    }
    ctx.fillStyle = '#0d2c44';
    ctx.beginPath();
    ctx.arc(72, -14, 11, 0, 7);
    ctx.fill();
    ctx.restore();
    // Grout: rings and spokes.
    ctx.strokeStyle = 'rgba(235,240,240,0.5)';
    ctx.lineWidth = 1.2;
    for (let q = 0.06; q < 1; q += 0.045) {
      ctx.beginPath();
      ctx.arc(m, m, q * m, 0, 7);
      ctx.stroke();
      const spokes = Math.round((q * Math.PI * 2) / 0.05);
      for (let k = 0; k < spokes; k++) {
        const a = (k / spokes) * Math.PI * 2 + q * 9;
        ctx.beginPath();
        ctx.moveTo(m + Math.cos(a) * q * m, m + Math.sin(a) * q * m);
        ctx.lineTo(m + Math.cos(a) * (q + 0.045) * m, m + Math.sin(a) * (q + 0.045) * m);
        ctx.stroke();
      }
    }
    return { canvas: c, tw: w, th: h };
  },

  /** Ribbed non-slip stair treads. */
  wettread() {
    const ppm = 128;
    const c = canvasFor(0.6, 0.6, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d9d3c6';
    ctx.fillRect(0, 0, c.width, c.height);
    const n = 12;
    const s = c.width / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = 'rgba(95,85,70,0.4)';
        ctx.beginPath();
        ctx.arc((i + 0.55) * s, (j + 0.6) * s, s * 0.27, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#e9e4d9';
        ctx.beginPath();
        ctx.arc((i + 0.5) * s, (j + 0.5) * s, s * 0.25, 0, 7);
        ctx.fill();
      }
    }
    return { canvas: c, tw: 0.6, th: 0.6 };
  },

  /** Glossy blue stair fronts. */
  bluetile(w, h) {
    const ppm = 110;
    const tw = 0.8;
    const c = canvasFor(tw, h, ppm);
    const ctx = c.getContext('2d');
    const r = rand(59);
    ctx.fillStyle = '#cfe3ea';
    ctx.fillRect(0, 0, c.width, c.height);
    const rows = Math.max(1, Math.round(h / 0.1));
    const [tx, ty] = [c.width / 8, c.height / rows];
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < 8; i++) {
        const v = r() * 30;
        ctx.fillStyle = `rgb(${22 + v},${116 + v},${160 + v})`;
        ctx.fillRect(i * tx + 0.8, j * ty + 0.8, tx - 1.6, ty - 1.6);
      }
    }
    return { canvas: c, tw, th: h };
  },

  /** The drain round the pool: a white slatted grating. */
  grating() {
    const ppm = 160;
    const c = canvasFor(0.4, 0.4, ppm);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2c3a42';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#eef2f3';
    for (let i = 0; i < 8; i++) {
      ctx.fillRect(i * 8, 0, 4.5, c.height);
      ctx.fillRect(0, i * 8, c.width, 2);
    }
    return { canvas: c, tw: 0.4, th: 0.4 };
  },
};

export const ROUGHNESS = {
  platform: 0.7, step: 0.85, tile: 0.35, poster: 0.75, edge: 0.9, ballast: 1, tunnel: 0.95, ceiling: 0.9, void: 1,
  pooltile: 0.25, poolwall: 0.25, deck: 0.8, mosaic: 0.4, roomwall: 0.3, poolceiling: 0.9,
  hangarfloor: 0.55, bay: 0.6, ramp: 0.6, hull: 0.5, crewwall: 0.6, crewfloor: 0.75, gantry: 0.5, gantryedge: 0.6,
  travertine: 0.55, terrazzo: 0.22, wavetile: 0.18, scales: 0.2, hexfloor: 0.35, cedar: 0.6, cladding: 0.55, poolmosaic: 0.2,
  poolbed: 0.25, poolmural: 0.25, medallion: 0.22, wettread: 0.7, bluetile: 0.18, grating: 0.6,
  underdeck: 0.8, hullceiling: 0.85, crewceiling: 0.9, channelwall: 0.6, hazard: 0.6, tread: 0.6,
};

/** A summer sky as an equirectangular picture: sea on the horizon, hills and fluffy clouds. */
export function parkSky() {
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = 2048;
  const ctx = c.getContext('2d');
  const r = rand(91);
  const mid = c.height / 2;
  let g = ctx.createLinearGradient(0, 0, 0, mid);
  g.addColorStop(0, '#2f86d6');
  g.addColorStop(0.55, '#6db8ea');
  g.addColorStop(0.9, '#bfe3f3');
  g.addColorStop(1, '#e4f3f6');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, mid + 2);
  g = ctx.createLinearGradient(0, mid, 0, mid + 260);
  g.addColorStop(0, '#5fb3d4');
  g.addColorStop(0.35, '#2f8fbd');
  g.addColorStop(1, '#2a7fa8');
  ctx.fillStyle = g;
  ctx.fillRect(0, mid, c.width, mid);

  // Draws at x, and again across the seam.
  const wrap = (x, reach, draw) => {
    for (const q of [x, x - c.width, x + c.width]) if (q > -reach && q < c.width + reach) draw(q);
  };
  const puff = (x, y, rad, col) =>
    wrap(x, rad, (q) => {
      const p = ctx.createRadialGradient(q, y, 0, q, y, rad);
      p.addColorStop(0, `rgba(${col},0.62)`);
      p.addColorStop(0.5, `rgba(${col},0.34)`);
      p.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = p;
      ctx.fillRect(q - rad, y - rad, rad * 2, rad * 2);
    });
  // Sun glow, high to the south-east (where the level's sunlight comes from).
  puff(c.width * 0.62, mid * 0.42, 420, '255,244,214');
  for (let i = 0; i < 26; i++) {
    const low = i < 15;
    const x = r() * c.width;
    const y = low ? mid - 90 - r() * 210 : mid * (0.2 + r() * 0.5);
    const size = (low ? 70 : 110) * (0.7 + r() * 0.8);
    // Heaps of soft puffs, big in the middle, over a flat grey underside.
    const heap = Array.from({ length: 46 }, () => {
      const s = (r() + r() + r()) / 1.5 - 1;
      return [s, r() * (1 - Math.abs(s)) ** 0.7, r()];
    }).sort((p, q) => p[1] - q[1]);
    for (const [s, , q] of heap.slice(0, 18)) puff(x + s * size * 2, y + size * 0.12, size * (0.28 + 0.2 * q), '205,221,233');
    for (const [s, h, q] of heap) puff(x + s * size * 2.2, y - h * size * 0.95, size * (0.2 + 0.36 * q * (1 - Math.abs(s))), '255,255,255');
  }
  // Hills in two layers, with gaps where you see the sea.
  for (const [col, amp, k, cut] of [['#8fb7b4', 64, 3, 0.1], ['#6f9f78', 46, 5, 0.25]]) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(0, mid + 4);
    for (let x = 0; x <= c.width; x += 8) {
      const a = (x / c.width) * Math.PI * 2;
      const h = 0.5 + 0.3 * Math.sin(a * k + 1) + 0.2 * Math.sin(a * (k * 2 + 1) + 2) + 0.05 * Math.sin(a * 23);
      ctx.lineTo(x, mid + 4 - Math.max(0, h - cut) * amp);
    }
    ctx.lineTo(c.width, mid + 4);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Mottled grey, tinted by the ground's own colours. */
export function lawnTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const r = rand(93);
  ctx.fillStyle = '#e6e6e6';
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, 5000, ['rgba(255,255,255,0.35)', 'rgba(90,100,80,0.25)', 'rgba(150,160,140,0.3)'], 2.2, r);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/** Deep space as an equirectangular sky: stars, a nebula and a ringed planet. */
export function spaceSky() {
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = 2048;
  const ctx = c.getContext('2d');
  const r = rand(77);
  ctx.fillStyle = '#04050c';
  ctx.fillRect(0, 0, c.width, c.height);
  // -Z (what you see through the bay doors) is at u = 0.25 of the texture.
  const ahead = c.width * 0.25;
  const cloud = (x, y, rad, col) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };
  for (let i = 0; i < 60; i++) {
    const x = ahead + (r() - 0.5) * 2200;
    const y = 1000 + (x - ahead) * 0.18 + (r() - 0.5) * 420;
    cloud(x, y, 120 + r() * 260, ['rgba(40,70,150,0.10)', 'rgba(20,120,140,0.09)', 'rgba(120,40,110,0.08)'][(r() * 3) | 0]);
  }
  for (let i = 0; i < 6500; i++) {
    const s = r() ** 6 * 3.2 + 0.7;
    ctx.fillStyle = ['#ffffff', '#cfe0ff', '#fff0d0', '#ffd8c0'][(r() * 4) | 0];
    ctx.globalAlpha = 0.35 + r() * 0.65;
    ctx.beginPath();
    ctx.arc(r() * c.width, r() * c.height, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // The planet, lit from the upper left, with a ring passing behind and in front.
  const px = ahead + 130;
  const py = 900;
  const R = 150;
  const ring = (a0, a1) => {
    for (const [rr, w, col] of [[1.55, 16, 'rgba(226,200,150,0.75)'], [1.8, 22, 'rgba(190,150,110,0.6)'], [2.05, 9, 'rgba(226,200,150,0.4)']]) {
      ctx.strokeStyle = col;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.ellipse(px, py, R * rr, R * rr * 0.24, -0.35, a0, a1);
      ctx.stroke();
    }
  };
  ring(Math.PI, Math.PI * 2);
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#c8703a';
  ctx.fillRect(px - R, py - R, R * 2, R * 2);
  ctx.translate(px, py);
  ctx.rotate(-0.35);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = ['rgba(240,190,120,0.35)', 'rgba(130,50,40,0.35)', 'rgba(250,225,180,0.25)'][i % 3];
    ctx.fillRect(-R, -R + i * 20 + r() * 8, R * 2, 6 + r() * 12);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const shade = ctx.createRadialGradient(px - R * 0.5, py - R * 0.5, R * 0.2, px - R * 0.3, py - R * 0.3, R * 1.5);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(0.55, 'rgba(4,4,14,0.35)');
  shade.addColorStop(1, 'rgba(4,4,14,0.97)');
  ctx.fillStyle = shade;
  ctx.fillRect(px - R, py - R, R * 2, R * 2);
  ctx.restore();
  ring(0, Math.PI);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/** A repeating base texture for a w x h metre face in the given style. */
export function baseTexture(style, w, h, opts = {}) {
  const make = STYLES[style];
  if (!make) throw new Error(`Unknown surface style: ${style}`);
  const { canvas, tw, th, once } = make(w, h, opts);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  // (A picture that isn't repeated mustn't bleed round from its far edge either.)
  map.wrapS = map.wrapT = once ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.repeat.set(w / tw, h / th);
  return { map, roughness: ROUGHNESS[style] };
}
