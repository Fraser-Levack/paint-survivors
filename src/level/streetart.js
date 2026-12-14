// Graffiti, grime and posters for the subway's walls, drawn into their base
// textures (so paint goes over them). Lengths are metres; `m` is pixels per
// metre. Stays clear of orange and purple: those are the teams' paint.

function rand(seed) {
  let s = (seed * 7919) % 2147483646 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

const INK = '#15161a';

// ------------------------------------------------------------------ graffiti

// Letters as strokes on a 2 x 3 grid (y up), drawn fat with round ends.
const LETTERS = {
  A: [[0, 0, 0.1, 2, 1, 3, 1.9, 2, 2, 0], [0.2, 1.1, 1.8, 1.1]],
  C: [[2, 2.6, 1, 3, 0.1, 2.2, 0.1, 0.8, 1, 0, 2, 0.4]],
  D: [[0.1, 0, 0.1, 3, 1.2, 2.9, 2, 1.8, 1.8, 0.6, 1, 0, 0.1, 0]],
  E: [[2, 3, 0.1, 3, 0.1, 0, 2, 0], [0.1, 1.5, 1.6, 1.5]],
  G: [[2, 2.6, 1, 3, 0.1, 2.2, 0.1, 0.8, 1, 0, 2, 0.4, 2, 1.4, 1.2, 1.4]],
  H: [[0.1, 0, 0.1, 3], [2, 0, 2, 3], [0.1, 1.5, 2, 1.5]],
  I: [[1, 0, 1, 3]],
  K: [[0.1, 0, 0.1, 3], [2, 3, 0.4, 1.5], [0.4, 1.5, 2, 0]],
  L: [[0.1, 3, 0.1, 0, 1.9, 0]],
  M: [[0, 0, 0.2, 3], [0.2, 3, 1, 1.4], [1, 1.4, 1.8, 3], [1.8, 3, 2, 0]],
  N: [[0.1, 0, 0.1, 3], [0.1, 3, 1.9, 0], [1.9, 0, 1.9, 3]],
  O: [[1, 3, 0.1, 2.2, 0.1, 0.8, 1, 0, 1.9, 0.8, 1.9, 2.2, 1, 3]],
  P: [[0.1, 0, 0.1, 3, 1.5, 3, 2, 2.2, 1.5, 1.4, 0.1, 1.4]],
  Q: [[1, 3, 0.1, 2.2, 0.1, 0.8, 1, 0, 1.9, 0.8, 1.9, 2.2, 1, 3], [1.2, 0.9, 2.1, -0.1]],
  R: [[0.1, 0, 0.1, 3, 1.5, 3, 2, 2.2, 1.5, 1.4, 0.1, 1.4], [1, 1.4, 2, 0]],
  S: [[1.9, 2.6, 1, 3, 0.1, 2.4, 0.4, 1.7, 1.6, 1.3, 1.9, 0.6, 1, 0, 0.1, 0.4]],
  T: [[0, 3, 2, 3], [1, 3, 1, 0]],
  U: [[0.1, 3, 0.1, 0.8, 1, 0, 1.9, 0.8, 1.9, 3]],
  W: [[0, 3, 0.4, 0], [0.4, 0, 1, 1.8], [1, 1.8, 1.6, 0], [1.6, 0, 2, 3]],
  Z: [[0, 3, 2, 3], [2, 3, 0, 0], [0, 0, 2, 0]],
  '!': [[1, 3, 1, 1.1], [1, 0, 1, 0.05]],
};

/** A smooth path through a letter's points. */
function stroke(ctx, pts, u) {
  ctx.beginPath();
  const n = pts.length / 2;
  const at = (i) => [pts[i * 2] * u, -pts[i * 2 + 1] * u];
  ctx.moveTo(...at(0));
  for (let i = 1; i < n - 1; i++) {
    const [x, y] = at(i);
    const [x2, y2] = at(i + 1);
    if (i === n - 2) ctx.quadraticCurveTo(x, y, x2, y2);
    else ctx.quadraticCurveTo(x, y, (x + x2) / 2, (y + y2) / 2);
  }
  if (n === 2) ctx.lineTo(...at(1));
  ctx.stroke();
}

function drips(ctx, r, x0, x1, y, w, n) {
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0);
    const len = w * (3 + r() * 10);
    ctx.fillRect(x, y, w, len);
    ctx.beginPath();
    ctx.arc(x + w / 2, y + len, w * 0.8, 0, 7);
    ctx.fill();
  }
}

const ART = {
  /** A big bubble-letter piece. `text`, `size` (letter height), `colors`: [fill low, fill high, glow]. */
  piece(ctx, m, r, { text, size, colors: [lo, hi, glow] }) {
    const u = (size / 3) * m;
    const adv = 2.55 * u;
    const letters = [...text].map((ch, i) => ({ ch, x: (i - (text.length - 1) / 2) * adv - u, y: (r() - 0.5) * 0.35 * u + 1.5 * u, a: (r() - 0.5) * 0.2 }));
    const W = text.length * adv;
    // A cloud of colour behind.
    ctx.fillStyle = glow;
    ctx.globalAlpha = 0.9;
    for (let i = 0; i < 16; i++) {
      ctx.beginPath();
      ctx.arc((i / 15 - 0.5) * W * 1.04, (r() - 0.5) * 1.7 * u, u * (0.9 + r() * 0.7), 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = ctx.lineJoin = 'round';
    const each = (fn) => {
      for (const l of letters) {
        ctx.save();
        ctx.translate(l.x, l.y);
        ctx.rotate(l.a);
        for (const s of LETTERS[l.ch] || []) fn(s);
        ctx.restore();
      }
    };
    // Block shadow, outline, fill, shine.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25 * u;
    ctx.save();
    for (let k = 0; k < 5; k++) {
      ctx.translate(0.07 * u, 0.07 * u);
      each((s) => stroke(ctx, s, u));
    }
    ctx.restore();
    each((s) => stroke(ctx, s, u));
    const g = ctx.createLinearGradient(0, u * 1.5, 0, -u * 1.5);
    g.addColorStop(0.15, lo);
    g.addColorStop(0.85, hi);
    for (const l of letters) {
      ctx.save();
      ctx.translate(l.x, l.y);
      ctx.rotate(l.a);
      const lg = ctx.createLinearGradient(0, 0, 0, -3 * u);
      lg.addColorStop(0.1, lo);
      lg.addColorStop(0.9, hi);
      ctx.lineWidth = 0.95 * u;
      ctx.strokeStyle = lg;
      for (const s of LETTERS[l.ch] || []) stroke(ctx, s, u);
      ctx.translate(-0.17 * u, -0.17 * u);
      ctx.lineWidth = 0.1 * u;
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      for (const s of LETTERS[l.ch] || []) stroke(ctx, s, u);
      ctx.restore();
    }
    ctx.fillStyle = INK;
    drips(ctx, r, -W * 0.48, W * 0.48, 1.7 * u, 0.018 * m, 7);
  },

  /** A quick one-colour tag in thin marker, underlined. */
  tag(ctx, m, r, { text, size, color = INK }) {
    const u = (size / 3) * m;
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.5, 0.3 * u);
    ctx.rotate(-0.07 - r() * 0.07);
    ctx.transform(1, 0, -0.25, 1, 0, 0);
    const W = text.length * 2.4 * u;
    [...text].forEach((ch, i) => {
      ctx.save();
      ctx.translate(-W / 2 + i * 2.4 * u, 1.5 * u + (r() - 0.5) * 0.7 * u);
      for (const s of LETTERS[ch] || []) stroke(ctx, s, u);
      ctx.restore();
    });
    ctx.beginPath();
    ctx.moveTo(-W * 0.52, 2.4 * u);
    ctx.quadraticCurveTo(0, 1.9 * u, W * 0.55, 2.3 * u);
    ctx.lineTo(W * 0.3, 2.9 * u);
    ctx.stroke();
    drips(ctx, r, -W * 0.4, W * 0.4, 1.5 * u, 0.012 * m, 3);
  },

  /** A crowned rat's head in stencil black, with goggles in `color`. */
  rat(ctx, m, r, { size, color }) {
    const u = size * m;
    const disc = (x, y, a, b, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.ellipse(x * u, y * u, a * u, b * u, 0, 0, 7);
      ctx.fill();
    };
    const poly = (pts, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * u, y * u));
      ctx.closePath();
      ctx.fill();
    };
    const grey = '#8b929c';
    for (const s of [-1, 1]) {
      disc(s * 0.34, -0.2, 0.22, 0.22, INK);
      disc(s * 0.34, -0.2, 0.17, 0.17, grey);
      disc(s * 0.34, -0.19, 0.1, 0.11, '#e58fa5');
    }
    poly([[-0.36, -0.1], [0.36, -0.1], [0.3, 0.22], [0.08, 0.5], [-0.08, 0.5], [-0.3, 0.22]], INK);
    disc(0, 0, 0.37, 0.3, INK);
    disc(0, 0, 0.33, 0.26, grey);
    poly([[-0.29, 0.08], [0.29, 0.08], [0.07, 0.45], [-0.07, 0.45]], grey);
    disc(0, 0.43, 0.075, 0.06, '#e58fa5');
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.02 * u;
    for (const s of [-1, 1]) {
      for (const k of [-0.07, 0, 0.07]) {
        ctx.beginPath();
        ctx.moveTo(s * 0.08 * u, 0.38 * u);
        ctx.lineTo(s * 0.42 * u, (0.36 + k * 1.6) * u);
        ctx.stroke();
      }
      disc(s * 0.15, -0.02, 0.15, 0.13, INK);
      disc(s * 0.15, -0.02, 0.115, 0.095, color);
      disc(s * 0.15 - 0.04, -0.06, 0.03, 0.02, '#ffffff');
    }
    poly([[-0.24, -0.27], [-0.27, -0.56], [-0.11, -0.41], [0, -0.62], [0.11, -0.41], [0.27, -0.56], [0.24, -0.27]], INK);
    poly([[-0.2, -0.3], [-0.22, -0.48], [-0.1, -0.36], [0, -0.53], [0.1, -0.36], [0.22, -0.48], [0.2, -0.3]], '#ffd92e');
    ctx.fillStyle = INK;
    drips(ctx, r, -0.2 * u, 0.2 * u, 0.3 * u, 0.02 * m, 3);
  },

  /** A wedge of cheese with an arrow: the way to the good stuff. */
  cheese(ctx, m, r, { size, flip = 1 }) {
    const u = size * m;
    ctx.scale(flip, 1);
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.05 * u;
    const face = (pts, fill) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * u, y * u));
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    face([[-0.5, 0.05], [0.25, -0.35], [0.5, -0.05]], '#ffe566');
    face([[-0.5, 0.05], [0.5, -0.05], [0.5, 0.35], [-0.5, 0.4]], '#ffc91f');
    ctx.fillStyle = '#b98400';
    for (const [x, y, q] of [[-0.25, 0.2, 0.07], [0.05, 0.13, 0.05], [0.28, 0.2, 0.08], [0, 0.29, 0.04]]) {
      ctx.beginPath();
      ctx.ellipse(x * u, y * u, q * u, q * 0.85 * u, 0, 0, 7);
      ctx.fill();
    }
    ctx.lineWidth = 0.07 * u;
    ctx.beginPath();
    ctx.moveTo(0.7 * u, 0.1 * u);
    ctx.lineTo(1.25 * u, 0.05 * u);
    ctx.moveTo(1.05 * u, -0.1 * u);
    ctx.lineTo(1.27 * u, 0.05 * u);
    ctx.lineTo(1.07 * u, 0.22 * u);
    ctx.stroke();
  },

  /** A burst of spray paint someone was testing. */
  spray(ctx, m, r, { size, color }) {
    const u = size * m;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, u);
    g.addColorStop(0, color);
    g.addColorStop(0.35, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = g;
    ctx.fillRect(-u, -u, 2 * u, 2 * u);
    ctx.fillStyle = color;
    for (let i = 0; i < 60; i++) {
      const a = r() * 7;
      const d = u * (0.4 + r() * 0.8);
      ctx.fillRect(Math.cos(a) * d, Math.sin(a) * d, 2, 2);
    }
    drips(ctx, r, -0.2 * u, 0.2 * u, 0, 0.015 * m, 3);
  },
};

/**
 * Everything on one stretch of a wall `len` metres long. The stretch starts
 * `u0` metres along it; things that cross a join are drawn on both sides of it.
 * `yPx(y)` is the canvas row for a height. art: [{ art, u, y, ... }].
 */
export function dirtyWall(ctx, m, yPx, { u0 = 0, len, top, floor = 0, seed = 1, art = [], dirt = 1 }) {
  const r = rand(seed);
  const W = ctx.canvas.width;
  const X = (u) => (u - u0) * m;
  const near = (u, pad) => X(u + pad) > 0 && X(u - pad) < W;
  const n = (perMetre) => Math.round(len * perMetre * dirt);

  // Tiles that have dropped off, showing the mortar behind. (On the 15 x 7.5 cm grid.)
  for (let i = 0; i < n(0.22); i++) {
    const [cu, cy, count] = [r() * len, floor + 0.5 + r() ** 1.5 * (top - floor - 1), 3 + ((r() * 7) | 0)];
    for (let k = 0; k < count; k++) {
      const row = Math.round((cy + (r() - 0.5) * 0.3) / 0.075);
      const col = Math.round((cu + (r() - 0.5) * 0.45) / 0.15) + (row % 2 ? 0.5 : 0);
      const v = 88 + r() * 26;
      ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      ctx.fillRect(X(col * 0.15), yPx((row + 1) * 0.075), 0.15 * m, 0.075 * m);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; // the tile above throws a little shadow
      ctx.fillRect(X(col * 0.15), yPx((row + 1) * 0.075), 0.15 * m, 2);
    }
  }
  // Odd replacement tiles.
  for (let i = 0; i < n(1.6); i++) {
    const row = Math.round((floor + r() * (top - floor)) / 0.075);
    const col = Math.round((r() * len) / 0.15) + (row % 2 ? 0.5 : 0);
    ctx.fillStyle = r() < 0.6 ? 'rgba(96,84,62,0.3)' : 'rgba(255,255,250,0.35)';
    ctx.fillRect(X(col * 0.15) + 1, yPx((row + 1) * 0.075) + 1, 0.15 * m - 2, 0.075 * m - 2);
  }

  for (const a of art) {
    if (!near(a.u, 6)) continue;
    ctx.save();
    ctx.translate(X(a.u), yPx(a.y));
    ART[a.art](ctx, m, rand(Math.round(a.u * 37 + a.y * 11) + 5), a);
    ctx.restore();
  }

  // Damp, from the ceiling down: soft patches, then the runs out of them.
  for (let i = 0; i < n(0.3); i++) {
    const [u, w, h, k] = [r() * len, 0.5 + r() * 1.4, 0.5 + r() * 1.8, 0.16 + r() * 0.2];
    if (!near(u, w)) continue;
    ctx.save();
    ctx.translate(X(u), yPx(top));
    ctx.scale(w * m, h * m);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(58,48,28,${k})`);
    g.addColorStop(0.7, `rgba(58,48,28,${k * 0.6})`);
    g.addColorStop(1, 'rgba(58,48,28,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-1, 0, 2, 1);
    ctx.restore();
  }
  for (let i = 0; i < n(2.4); i++) {
    const [u, w, h, k, rusty] = [r() * len, 0.015 + r() * 0.06, 0.5 + r() ** 2 * 4, 0.1 + r() * 0.22, r() < 0.3];
    const g = ctx.createLinearGradient(0, yPx(top), 0, yPx(top - h));
    const col = rusty ? '112,58,22' : '44,40,32';
    g.addColorStop(0, `rgba(${col},${k})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(X(u), yPx(top), w * m, h * m);
  }
  // Cracks.
  ctx.strokeStyle = 'rgba(38,34,28,0.75)';
  for (let i = 0; i < n(0.12); i++) {
    let [u, y] = [r() * len, floor + r() * (top - floor)];
    ctx.lineWidth = 1.5 + r();
    ctx.beginPath();
    ctx.moveTo(X(u), yPx(y));
    for (let k = 0; k < 9; k++) {
      u += (r() - 0.45) * 0.22;
      y -= 0.04 + r() * 0.14;
      ctx.lineTo(X(u), yPx(y));
    }
    ctx.stroke();
  }
  // Scuffs and splashes at foot height, and soot off the floor.
  for (let i = 0; i < n(1.5); i++) {
    ctx.fillStyle = `rgba(28,26,22,${0.08 + r() * 0.14})`;
    ctx.beginPath();
    ctx.ellipse(X(r() * len), yPx(floor + r() * 0.7), (0.05 + r() * 0.3) * m, (0.02 + r() * 0.07) * m, (r() - 0.5) * 0.5, 0, 7);
    ctx.fill();
  }
  const g = ctx.createLinearGradient(0, yPx(floor + 1.3), 0, yPx(floor));
  g.addColorStop(0, 'rgba(34,30,24,0)');
  g.addColorStop(1, 'rgba(34,30,24,0.4)');
  ctx.fillStyle = g;
  ctx.fillRect(0, yPx(floor + 1.3), W, 1.3 * m);
}

/** Stains, old chewing gum, scuffs and cracks on a floor tile `w` x `h` px that repeats down the canvas. */
export function dirtyFloor(ctx, m, w, h, seed = 3) {
  const r = rand(seed);
  // Drawn three times, a tile apart, so nothing is cut off where the tile repeats.
  const wrap = (y, fn) => {
    for (const o of [-h, 0, h]) {
      ctx.save();
      ctx.translate(0, y + o);
      fn();
      ctx.restore();
    }
  };
  const area = (w * h) / (m * m);
  for (let i = 0; i < area * 0.1; i++) {
    const [x, y, a, b, k, t] = [r() * w, r() * h, (0.25 + r() * 0.9) * m, (0.2 + r() * 0.5) * m, 0.08 + r() * 0.15, r() * 3];
    wrap(y, () => {
      ctx.translate(x, 0);
      ctx.rotate(t);
      ctx.scale(a, b);
      const g = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      g.addColorStop(0, `rgba(40,36,28,${k})`);
      g.addColorStop(0.75, `rgba(40,36,28,${k * 0.8})`);
      g.addColorStop(1, 'rgba(40,36,28,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
    });
  }
  for (let i = 0; i < area * 1.6; i++) {
    const [x, y, s] = [r() * w, r() * h, (0.012 + r() * 0.02) * m];
    const c = r() < 0.75 ? 'rgba(46,43,38,0.75)' : 'rgba(205,160,165,0.6)';
    wrap(y, () => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(x, 0, s * 1.2, s, x, 0, 7);
      ctx.fill();
    });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < area * 0.1; i++) {
    const [x, y, dx, dy] = [r() * w, r() * h, (r() - 0.5) * m, (r() - 0.5) * m];
    const pts = Array.from({ length: 6 }, (_, k) => [x + (dx * k) / 3 + (r() - 0.5) * 0.18 * m, (dy * k) / 3 + (r() - 0.5) * 0.18 * m]);
    wrap(y, () => {
      ctx.strokeStyle = 'rgba(40,37,32,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      pts.forEach((p, k) => ctx[k ? 'lineTo' : 'moveTo'](...p));
      ctx.stroke();
    });
  }
}

// ------------------------------------------------------------------- posters

const FONT = "Impact, 'Arial Black', 'Helvetica Neue', sans-serif";

/** A line of text squeezed to fit `w`, centred on x. */
function line(ctx, text, x, y, px, w, color, font = FONT) {
  ctx.font = `${px}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, w);
}

// Each draws on a page `W` x `H` px.
const POSTERS = {
  wanted(ctx, W, H, r) {
    ctx.fillStyle = '#e2cfa0';
    ctx.fillRect(0, 0, W, H);
    line(ctx, 'WANTED', W / 2, H * 0.11, H * 0.15, W * 0.86, '#3a2413');
    ctx.fillStyle = '#c9b37f';
    ctx.fillRect(W * 0.14, H * 0.21, W * 0.72, H * 0.47);
    ctx.save();
    ctx.translate(W / 2, H * 0.47);
    ART.rat(ctx, W, r, { size: 0.62, color: '#2fb7c9' });
    ctx.restore();
    line(ctx, 'DEAD OR PAINTED', W / 2, H * 0.755, H * 0.07, W * 0.84, '#3a2413');
    line(ctx, '500 CHEESES', W / 2, H * 0.87, H * 0.115, W * 0.84, '#a3271b');
  },
  splash(ctx, W, H) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#63c9ee');
    g.addColorStop(1, '#d8f4fb');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffe27a';
    ctx.beginPath();
    ctx.arc(W * 0.8, H * 0.33, W * 0.13, 0, 7);
    ctx.fill();
    ctx.lineCap = 'round';
    for (const [w, c] of [[0.17, '#c99412'], [0.13, '#ffd23a']]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = W * w;
      ctx.beginPath();
      ctx.moveTo(-W * 0.1, H * 0.3);
      ctx.bezierCurveTo(W * 0.7, H * 0.32, W * 0.75, H * 0.5, W * 0.4, H * 0.52);
      ctx.bezierCurveTo(W * 0.05, H * 0.55, W * 0.2, H * 0.7, W * 0.62, H * 0.74);
      ctx.stroke();
    }
    for (const [y, c] of [[0.74, '#2a9fc4'], [0.79, '#17749c']]) {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= 1.001; x += 0.02) ctx.lineTo(x * W, (y + 0.014 * Math.sin(x * 22 + y * 60)) * H);
      ctx.lineTo(W, H);
      ctx.fill();
    }
    line(ctx, 'SPLASH!', W / 2, H * 0.12, H * 0.16, W * 0.88, '#ffffff');
    line(ctx, 'WATER PARK', W / 2, H * 0.87, H * 0.075, W * 0.8, '#ffffff');
    line(ctx, '(fish may bite)', W / 2, H * 0.945, H * 0.04, W * 0.7, '#bfeaf6', 'Arial, sans-serif');
  },
  hangar(ctx, W, H, r) {
    ctx.fillStyle = '#0d1330';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`;
      const s = 1 + r() * 2.5;
      ctx.fillRect(r() * W, r() * H * 0.75, s, s);
    }
    ctx.fillStyle = 'rgba(120,255,160,0.3)';
    ctx.beginPath();
    ctx.moveTo(W * 0.4, H * 0.36);
    ctx.lineTo(W * 0.6, H * 0.36);
    ctx.lineTo(W * 0.84, H * 0.76);
    ctx.lineTo(W * 0.16, H * 0.76);
    ctx.fill();
    const e = (x, y, a, b, c) => {
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.ellipse(x * W, y * H, a * W, b * H, 0, 0, 7);
      ctx.fill();
    };
    e(0.5, 0.29, 0.17, 0.08, '#8ff0c4');
    e(0.5, 0.34, 0.38, 0.05, '#c7ccd9');
    e(0.5, 0.33, 0.38, 0.035, '#eef0f5');
    for (const x of [0.22, 0.36, 0.5, 0.64, 0.78]) e(x, 0.35, 0.022, 0.012, '#ffe27a');
    // A volunteer, going up.
    e(0.5, 0.56, 0.055, 0.04, '#0d1330');
    ctx.strokeStyle = '#0d1330';
    ctx.lineCap = 'round';
    ctx.lineWidth = W * 0.045;
    for (const [a, b, c, d] of [[0.5, 0.59, 0.5, 0.67], [0.5, 0.61, 0.38, 0.57], [0.5, 0.61, 0.62, 0.57], [0.5, 0.67, 0.43, 0.73], [0.5, 0.67, 0.58, 0.73]]) {
      ctx.beginPath();
      ctx.moveTo(a * W, b * H);
      ctx.lineTo(c * W, d * H);
      ctx.stroke();
    }
    line(ctx, 'SEE THE STARS', W / 2, H * 0.11, H * 0.1, W * 0.88, '#8ff0c4');
    line(ctx, 'VOLUNTEERS WANTED', W / 2, H * 0.84, H * 0.07, W * 0.88, '#ffffff');
    line(ctx, 'Hangar 7. No refunds.', W / 2, H * 0.92, H * 0.042, W * 0.8, '#9fb2d8', 'Arial, sans-serif');
  },
  gig(ctx, W, H, r) {
    ctx.fillStyle = '#e9e436';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H * 0.5);
    for (let i = 0; i < 24; i += 2) {
      ctx.fillStyle = '#d8264b';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, H, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(0, 0, W * 0.4, 0, 7);
    ctx.fill();
    ctx.translate(0, W * 0.04);
    ART.rat(ctx, W, r, { size: 0.6, color: '#e9e436' });
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.fillRect(0, 0, W, H * 0.19);
    ctx.fillRect(0, H * 0.82, W, H * 0.18);
    line(ctx, 'THE SEWER RATS', W / 2, H * 0.1, H * 0.12, W * 0.92, '#e9e436');
    line(ctx, 'LIVE! PLATFORM 2', W / 2, H * 0.875, H * 0.075, W * 0.88, '#ffffff');
    line(ctx, 'ONE NIGHT ONLY', W / 2, H * 0.95, H * 0.045, W * 0.7, '#e9e436');
  },
  gap(ctx, W, H) {
    ctx.fillStyle = '#f3f1ea';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1f6f78';
    ctx.fillRect(0, 0, W, H * 0.13);
    ctx.fillRect(0, H * 0.94, W, H * 0.06);
    line(ctx, 'TRAVEL SAFELY', W / 2, H * 0.068, H * 0.06, W * 0.8, '#ffffff');
    ctx.strokeStyle = '#d32f2f';
    ctx.lineWidth = W * 0.075;
    ctx.beginPath();
    ctx.arc(W / 2, H * 0.41, W * 0.34, 0, 7);
    ctx.stroke();
    ctx.fillStyle = '#1b4fa0';
    ctx.fillRect(W * 0.07, H * 0.355, W * 0.86, H * 0.11);
    line(ctx, 'MIND THE RATS', W / 2, H * 0.412, H * 0.08, W * 0.78, '#ffffff');
    line(ctx, 'Do not feed them.', W / 2, H * 0.75, H * 0.05, W * 0.8, '#2a2d33', 'Arial, sans-serif');
    line(ctx, 'Do not lend them paint.', W / 2, H * 0.83, H * 0.05, W * 0.84, '#2a2d33', 'Arial, sans-serif');
  },
  cola(ctx, W, H) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#d4273d');
    g.addColorStop(1, '#8e1226');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W * 0.5, H * 0.56);
    ctx.rotate(0.14);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(-W * 0.15, -H * 0.2, W * 0.36, H * 0.44);
    ctx.fillStyle = '#c9ced6';
    ctx.fillRect(-W * 0.16, -H * 0.235, W * 0.32, H * 0.45);
    ctx.fillStyle = '#ffd23a';
    ctx.fillRect(-W * 0.18, -H * 0.21, W * 0.36, H * 0.4);
    ctx.fillStyle = '#e3a90f';
    for (const [x, y, q] of [[-0.1, -0.15, 0.04], [0.1, -0.12, 0.03], [0.12, 0.13, 0.045], [-0.08, 0.14, 0.03]]) {
      ctx.beginPath();
      ctx.arc(x * W, y * H, q * W, 0, 7);
      ctx.fill();
    }
    line(ctx, 'CHED', 0, -H * 0.035, H * 0.09, W * 0.3, '#8e1226');
    line(ctx, 'COLA', 0, H * 0.05, H * 0.09, W * 0.3, '#8e1226');
    ctx.restore();
    line(ctx, 'IT’S GRATE', W / 2, H * 0.13, H * 0.14, W * 0.88, '#ffffff');
    line(ctx, 'NOW WITH REAL RIND', W / 2, H * 0.92, H * 0.055, W * 0.86, '#ffd9a0');
  },
  // Landscape: the line map.
  map(ctx, W, H) {
    ctx.fillStyle = '#f6f5f0';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#17324a';
    ctx.fillRect(0, 0, W, H * 0.14);
    line(ctx, 'UNDERGROUND LINES', W * 0.5, H * 0.075, H * 0.085, W * 0.7, '#ffffff');
    ctx.lineCap = ctx.lineJoin = 'round';
    const route = (c, pts) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = H * 0.026;
      ctx.beginPath();
      pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * W, y * H));
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = INK;
      ctx.lineWidth = H * 0.008;
      pts.forEach(([x0, y0], i) => {
        const [x1, y1] = pts[i + 1] || [x0, y0];
        for (const t of i + 1 < pts.length ? [0, 0.5] : [0]) {
          ctx.beginPath();
          ctx.arc((x0 + (x1 - x0) * t) * W, (y0 + (y1 - y0) * t) * H, H * 0.017, 0, 7);
          ctx.fill();
          ctx.stroke();
        }
      });
    };
    route('#d32f2f', [[0.07, 0.3], [0.3, 0.3], [0.5, 0.52], [0.93, 0.52]]);
    route('#1f9aa8', [[0.1, 0.8], [0.32, 0.8], [0.5, 0.52], [0.66, 0.27], [0.92, 0.27]]);
    route('#e3b40f', [[0.2, 0.2], [0.2, 0.62], [0.42, 0.9], [0.8, 0.9], [0.8, 0.4]]);
    const name = (t, x, y) => line(ctx, t, x * W, y * H, H * 0.042, W * 0.3, '#2a2d33', 'Arial, sans-serif');
    name('Cheddar Cross', 0.5, 0.6);
    name('Splash Park', 0.87, 0.2);
    name('Hangar 7', 0.89, 0.6);
    name('Sewer Street', 0.15, 0.37);
    name('Tail End', 0.1, 0.88);
    name('Gouda Green', 0.62, 0.84);
    ctx.fillStyle = '#d32f2f';
    ctx.beginPath();
    ctx.moveTo(W * 0.5, H * 0.5);
    ctx.lineTo(W * 0.48, H * 0.43);
    ctx.lineTo(W * 0.52, H * 0.43);
    ctx.fill();
    line(ctx, 'YOU ARE HERE', W * 0.5, H * 0.395, H * 0.05, W * 0.3, '#d32f2f');
  },
};

/** A pasted-up poster: `design`, worn by `age` (0 to 1), `doodle` if someone's been at it with a marker. */
export function drawPoster(ctx, W, H, { design, age = 0.5, seed = 1, doodle = false }) {
  const r = rand(seed + design.length * 13);
  POSTERS[design](ctx, W, H, r);
  if (doodle) {
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineWidth = W * 0.014;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(W * 0.5, H * 0.53);
      ctx.quadraticCurveTo(W * (0.5 + s * 0.14), H * 0.5, W * (0.5 + s * 0.2), H * 0.56);
      ctx.stroke();
    }
  }
  // Creases, water stains, dirt, and a pale border of paste.
  for (let i = 0; i < 5 * age; i++) {
    const y = r() * H;
    const tilt = (r() - 0.5) * 0.2 * H;
    for (const [o, c] of [[0, 'rgba(255,255,255,0.35)'], [2, 'rgba(0,0,0,0.25)']]) {
      ctx.strokeStyle = c;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y + o);
      ctx.lineTo(W, y + tilt + o);
      ctx.stroke();
    }
  }
  for (let i = 0; i < 9 * age; i++) {
    const g = ctx.createLinearGradient(0, 0, 0, H * (0.3 + r() * 0.6));
    g.addColorStop(0, `rgba(70,56,30,${0.15 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(70,56,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(r() * W, 0, (0.01 + r() * 0.06) * W, H);
  }
  ctx.fillStyle = `rgba(60,52,38,${0.16 * age})`;
  ctx.fillRect(0, 0, W, H);
  // Torn corners, showing the wall's grey paste.
  const tear = (cx, cy, dx, dy, s) => {
    ctx.fillStyle = '#a9a391';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + dx * s * 1.2, cy);
    for (let k = 1; k < 7; k++) ctx.lineTo(cx + dx * s * (1.2 - k * 0.17 + (r() - 0.5) * 0.16), cy + dy * s * (k * 0.15 + (r() - 0.5) * 0.12));
    ctx.lineTo(cx, cy + dy * s);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  };
  if (age > 0.35) tear(r() < 0.5 ? 0 : W, 0, 0, 1, 0);
  if (age > 0.35) tear(W, H, -1, -1, W * 0.28 * age);
  if (age > 0.6) tear(0, 0, 1, 1, W * 0.22 * age);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(0, 0, W, H);
}
