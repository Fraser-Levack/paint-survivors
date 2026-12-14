import * as THREE from 'three';

// A 2x2 atlas of splat shapes. Brightness = paint thickness (centre thicker
// than the rim), so the fluid sim gets more paint where the ball hit hardest.
//
// Each 256px cell spans 3.6 splat radii: the main blob has radius cell/3.6 and
// droplets reach ~1.7 radii, staying inside the cell so neighbours don't bleed.

const CELL = 256;
let texture = null;

function blob(ctx, x, y, r, rough = 0.45) {
  const n = 14 + ((Math.random() * 6) | 0);
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.random() * 0.25;
    const rr = r * (1 - rough / 2 + Math.random() * rough);
    pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
  }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  ctx.beginPath();
  const m0 = mid(pts[n - 1], pts[0]);
  ctx.moveTo(m0[0], m0[1]);
  for (let i = 0; i < n; i++) {
    const m = mid(pts[i], pts[(i + 1) % n]);
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
  }
  ctx.fill();
}

function drawCell(ctx, ox, oy) {
  const cx = ox + CELL / 2;
  const cy = oy + CELL / 2;
  const r = CELL / 3.6;

  ctx.save();
  ctx.beginPath();
  ctx.rect(ox + 2, oy + 2, CELL - 4, CELL - 4);
  ctx.clip();
  ctx.filter = 'blur(2px)';

  // Body: a wobbly blob plus a few lobes.
  ctx.fillStyle = 'rgb(150,150,150)';
  blob(ctx, cx, cy, r * 0.85);
  for (let i = 0; i < 5; i++) {
    const a = Math.random() * Math.PI * 2;
    blob(ctx, cx + Math.cos(a) * r * 0.45, cy + Math.sin(a) * r * 0.45, r * (0.35 + Math.random() * 0.25), 0.3);
  }

  // Fingers and droplets thrown outwards.
  ctx.strokeStyle = 'rgb(130,130,130)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const a = Math.random() * Math.PI * 2;
    const len = r * (1.15 + Math.random() * 0.45);
    ctx.lineWidth = r * (0.1 + Math.random() * 0.12);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
    ctx.fillStyle = 'rgb(140,140,140)';
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * len, cy + Math.sin(a) * len, ctx.lineWidth * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgb(120,120,120)';
  const drops = 6 + ((Math.random() * 6) | 0);
  for (let i = 0; i < drops; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = r * (1.0 + Math.random() * 0.7);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.05 + Math.random() * 0.1), 0, Math.PI * 2);
    ctx.fill();
  }

  // Thick centre where the ball burst.
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.75);
  g.addColorStop(0, 'rgba(105,105,105,1)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.75, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function getSplatMask() {
  if (texture) return texture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 2;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < 4; i++) drawCell(ctx, (i % 2) * CELL, Math.floor(i / 2) * CELL);
  texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.flipY = false;
  return texture;
}
