// The hip-fire crosshair, drawn on a canvas. Each gun has its own style, and
// its size follows the gun's current spread (recoil, moving, jumping, aiming),
// so the gap shows how accurate the next shot will be. Hit markers flash
// round it. Hidden while aiming down sights (the sights take over), except
// for the hit markers.

import { yourPaint } from './paintColor.js';

const HIT_TIME = 0.22;
const HIT_COLOR = { hit: '#ffffff', head: '#ff4040', crit: '#ffc23f' };

export class Crosshair {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.hitKind = null;
    this.hitT = 0;
    this.gap = 8;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.dpr = dpr;
  }

  hit(kind) {
    this.hitKind = kind;
    this.hitT = HIT_TIME;
  }

  /** Spread (radians of aim error) to pixels from the centre. */
  toPx(angle, fov) {
    return (Math.tan(angle) / Math.tan(((fov / 2) * Math.PI) / 180)) * (innerHeight / 2);
  }

  draw(game, dt) {
    const { ctx, canvas, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (game.state !== 'playing' && game.state !== 'paused' && game.state !== 'levelup') return;
    ctx.setTransform(dpr, 0, 0, dpr, innerWidth * dpr * 0.5, innerHeight * dpr * 0.5);
    const gun = game.gun;
    const def = gun.def;
    const aimed = game.weapon.ads;

    // Gap: the spread cone's radius on screen (pellet guns: their cone too).
    const angle = gun.spreadNow * 0.6 + (def.pellets > 1 ? def.cone : 0);
    const target = Math.max(3, this.toPx(angle, game.camera.fov));
    this.gap += (target - this.gap) * Math.min(1, dt * 22);
    const r = this.gap;

    if (aimed < 0.5) {
      ctx.globalAlpha = 1 - aimed * 2;
      this.shape(def.crosshair ?? 'classic', r, gun);
      ctx.globalAlpha = 1;
    }

    if (this.hitT > 0) {
      this.hitT -= dt;
      const k = this.hitT / HIT_TIME;
      const d = (aimed > 0.5 ? 10 : r + 5) + (1 - k) * 6;
      const len = this.hitKind === 'crit' ? 9 : 7;
      ctx.globalAlpha = Math.min(1, k * 1.6);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        this.line(c * d, s * d, c * (d + len), s * (d + len), HIT_COLOR[this.hitKind], this.hitKind === 'hit' ? 2 : 3);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ---- drawing helpers: a dark outline under a light stroke

  line(x1, y1, x2, y2, color = '#fff', w = 2) {
    const { ctx } = this;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = w + 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  }

  arc(r, a0, a1, color = '#fff', w = 2, cx = 0, cy = 0) {
    const { ctx } = this;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = w + 2;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.stroke();
  }

  dot(x, y, r = 1.6, color = yourPaint.hex) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r + 1, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** Four lines at the gap; `skip` leaves some out (e.g. the top one for a T). */
  cross(r, len, w, skip = [], angle = 0) {
    for (let i = 0; i < 4; i++) {
      if (skip.includes(i)) continue;
      const a = angle + (i * Math.PI) / 2 - Math.PI / 2; // 0 = up, then right, down, left
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.line(c * r, s * r, c * (r + len), s * (r + len), '#fff', w);
    }
  }

  shape(style, r, gun) {
    const T = Math.PI * 2;
    switch (style) {
      case 'tee': // Hand Cannon: a T, open at the top
        this.cross(r, 9, 2.5, [0]);
        this.dot(0, 0, 2);
        break;
      case 'circle': // Spritzer: a ring the size of the spray
        this.arc(r + 2, 0, T, '#fff', 1.5);
        this.dot(0, 0, 1.4);
        break;
      case 'shotgun': // Bucket Blaster: four arcs round the pellet cone
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + Math.PI / 4;
          this.arc(r, a - 0.42, a + 0.42, '#fff', 2.5);
        }
        this.dot(0, 0, 1.8);
        break;
      case 'rifle': // Drencher: a bold cross with a dot
        this.cross(r, 10, 2.5);
        this.dot(0, 0, 1.6);
        break;
      case 'brackets': {
        // Firehose: [ ] brackets that close in as the barrels spin up
        const h = 9 + (1 - gun.spin) * 4;
        for (const sx of [-1, 1]) {
          const x = sx * (r + 3);
          this.line(x, -h, x, h, '#fff', 2);
          this.line(x, -h, x - sx * 5, -h, '#fff', 2);
          this.line(x, h, x - sx * 5, h, '#fff', 2);
        }
        this.dot(0, 0, 1.6);
        break;
      }
      case 'toy': // Squirt Pistol: a little ring with three bubbles
        this.arc(5, 0, T, '#9ff6ff', 1.5);
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i * T) / 3;
          this.dot(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7), 2.2, '#ffd23f');
        }
        break;
      case 'x': // Soaker Carbine: a diagonal cross
        this.cross(r, 7, 2, [], Math.PI / 4);
        this.dot(0, 0, 1.4);
        break;
      case 'triangle': // Triple Tap: three lines pointing in, like its barrels
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i * T) / 3 + Math.PI;
          this.line(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * (r + 8), Math.sin(a) * (r + 8), '#fff', 2);
        }
        this.dot(0, 0, 1.6);
        break;
      case 'corners': {
        // Scoped guns at the hip: wide corner brackets (hip-fire is sloppy)
        const d = r + 4;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          this.line(sx * d, sy * d, sx * (d - 7), sy * d, '#fff', 2);
          this.line(sx * d, sy * d, sx * d, sy * (d - 7), '#fff', 2);
        }
        this.dot(0, 0, 1.3);
        break;
      }
      case 'chevron': // Sightliner: a chevron in the middle, side lines at the gap
        this.line(-5, 4, 0, 0, '#ff5a4a', 2);
        this.line(5, 4, 0, 0, '#ff5a4a', 2);
        this.cross(r + 2, 8, 2, [0, 2]);
        break;
      case 'bubbles': // Bubble Wand: a loose cluster of rings at the spread
        for (let i = 0; i < 5; i++) {
          const a = -Math.PI / 2 + (i * T) / 5;
          this.arc(3 + (i % 2) * 1.5, 0, T, '#cff4ff', 1.5, Math.cos(a) * (r + 6), Math.sin(a) * (r + 6));
        }
        this.dot(0, 0, 1.4, '#cff4ff');
        break;
      case 'duck': // Quackzooka: a launch cradle with a duck-yellow dot
        this.arc(r + 8, Math.PI * 0.15, Math.PI * 0.85, '#ffd23f', 2.5);
        this.cross(r, 6, 2, [2]);
        this.dot(0, 0, 2.2, '#ffd23f');
        break;
      case 'star': // Piñata Popper: a starburst of eight party-coloured ticks
        for (let i = 0; i < 8; i++) {
          const a = (i * T) / 8;
          const col = ['#ff4f9a', '#ffd23f', '#3ff0ff', '#43c463'][i % 4];
          this.line(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * (r + (i % 2 ? 5 : 9)), Math.sin(a) * (r + (i % 2 ? 5 : 9)), col, 2);
        }
        break;
      case 'boomerang': // Comeback Kid: two arcs curving round, like its flight path
        this.arc(r + 7, Math.PI * 0.6, Math.PI * 1.4, '#ffb020', 2.5);
        this.arc(r + 7, -Math.PI * 0.4, Math.PI * 0.4, '#fff', 1.5);
        this.dot(0, 0, 1.8);
        break;
      case 'roller': // The Decorator: a wide floor line under the dot
        this.line(-(r + 16), r + 10, r + 16, r + 10, '#ff7a1a', 3);
        this.line(-(r + 16), r + 6, -(r + 16), r + 14, '#fff', 2);
        this.line(r + 16, r + 6, r + 16, r + 14, '#fff', 2);
        this.dot(0, 0, 1.8);
        break;
      case 'hex': // The Hive: a honeycomb hexagon
        for (let i = 0; i < 6; i++) {
          const a0 = (i * T) / 6 + Math.PI / 6;
          const a1 = ((i + 1) * T) / 6 + Math.PI / 6;
          const R = r * 0.5 + 10; // the bees home in, so the launch scatter matters less
          this.line(Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R, '#ffc62e', 2);
        }
        this.dot(0, 0, 1.8, '#ffc62e');
        break;
      case 'slash': // Wet Edge: the reach of a swing, as a wide arc above the dot
        this.arc(30, -Math.PI * 0.85, -Math.PI * 0.15, 'rgba(255,255,255,0.75)', 2);
        this.dot(0, 0, 1.8);
        break;
      case 'notes': { // Smooth Operator: a little note either side of the gap
        for (const sx of [-1, 1]) {
          const x = sx * (r + 9);
          this.dot(x - 2, 3, 2.6, '#ffd23f');
          this.line(x + 0.5, 3, x + 0.5, -7, '#ffd23f', 1.5);
          this.line(x + 0.5, -7, x + 4, -4, '#ffd23f', 1.5);
        }
        this.dot(0, 0, 1.5);
        break;
      }
      case 'post': // Splatabiner 98: an old-fashioned post and side bars
        this.line(0, 2, 0, r + 12, '#e8d9a8', 3);
        this.line(-(r + 12), 0, -r, 0, '#e8d9a8', 2);
        this.line(r, 0, r + 12, 0, '#e8d9a8', 2);
        break;
      case 'drip': // Drip Feeder: a drop, its tip at the aim point
        this.arc(5, -Math.PI * 0.12, Math.PI * 1.12, '#3ff0ff', 2, 0, 12);
        this.line(-4.7, 10, 0, 0, '#3ff0ff', 2);
        this.line(4.7, 10, 0, 0, '#3ff0ff', 2);
        this.cross(r + 4, 6, 2, [0, 2]);
        break;
      case 'spear': { // Javelin: a spearhead that closes as you wind up, and a meter
        const k = 1.3;
        this.line(-(r + 4) * k, r + 4, 0, 0, '#fff', 2);
        this.line((r + 4) * k, r + 4, 0, 0, '#fff', 2);
        this.line(0, 4, 0, r + 14, '#fff', 2);
        if (gun.draw > 0) this.arc(r + 12, -Math.PI / 2, -Math.PI / 2 + T * gun.draw, gun.draw >= 1 ? '#ffd23f' : '#ffb020', 2.5);
        break;
      }
      case 'revolver': // Six Shooter: the six chambers, filled while loaded
        for (let i = 0; i < 6; i++) {
          const a = -Math.PI / 2 + (i * T) / 6;
          const x = Math.cos(a) * (r + 9);
          const y = Math.sin(a) * (r + 9);
          if (i < gun.ammo) this.dot(x, y, 2.6, '#ff7a1a');
          else this.arc(2.4, 0, T, 'rgba(255,255,255,0.6)', 1.2, x, y);
        }
        this.dot(0, 0, 1.5);
        break;
      case 'dot': // Hush: a pinprick and a faint ring; gold when the ambush crit is ready
        this.arc(r + 6, 0, T, gun.def.ambush && gun.quiet >= gun.def.ambush ? '#ffd23f' : 'rgba(255,255,255,0.45)', 1.2);
        this.dot(0, 0, 1.3);
        break;
      case 'box': { // Buzzbox: tight square corners
        const d = r + 3;
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          this.line(sx * d, sy * d, sx * (d - 4), sy * d, '#fff', 2);
          this.line(sx * d, sy * d, sx * d, sy * (d - 4), '#fff', 2);
        }
        this.dot(0, 0, 1.3);
        break;
      }
      case 'cloud': // Stink Mist: a dashed green ring
        for (let i = 0; i < 8; i++) {
          const a = (i * T) / 8;
          this.arc(r + 7, a, a + 0.45, '#b6f03a', 2);
        }
        this.dot(0, 0, 1.6, '#b6f03a');
        break;
      default: // classic (Splat Marker): thin cross and dot
        this.cross(r, 7, 2);
        this.dot(0, 0, 1.6);
    }
  }
}
