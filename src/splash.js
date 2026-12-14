import { splatPath } from './icons.js';

// The splash screen. A paintball flies across it trailing five stripes of paint
// as the game loads, and bursts when it's ready to play.

const STRIPES = ['#ffffff', '#ffd60a', '#ff6a13', '#ff3d8b', '#3ff0ff'];
const still = matchMedia('(prefers-reduced-motion: reduce)');
const $ = (id) => document.getElementById(id);

export class Splash {
  constructor() {
    this.el = $('splash');
    this.status = $('splash-status');
    this.go = $('splash-go');
    this.shown = 0; // how far along the ball is drawn (0..1)
    this.target = 0;
    this.burst = false;
    $('trail').innerHTML =
      STRIPES.map((c) => `<path class="stripe" stroke="${c}" fill="none"/>`).join('') +
      '<g class="ball"><circle r="1"/><path class="seam" d="M0-1C.3-.6.3.6 0 1"/><path class="glint" d="M-.62-.3C-.55-.5-.4-.63-.2-.7"/></g>' +
      `<g class="burst"><g>${splatPath(0, 0, 1, 'blob')}<circle cx="31" cy="24" r="3.5"/><circle cx="26" cy="-30" r="2.5"/><circle cx="-13" cy="-32" r="3"/></g></g>`;
    this.stripes = [...$('trail').querySelectorAll('.stripe')];
    this.ball = $('trail').querySelector('.ball');
    this.splat = $('trail').querySelector('.burst');
    this.onResize = () => this.draw();
    addEventListener('resize', this.onResize);
    this.tick = this.tick.bind(this);
    this.draw();
    requestAnimationFrame(this.tick);
  }

  /** p: 0..1 of the loading. The last stretch is kept for when it's really ready. */
  progress(p, text) {
    this.target = Math.max(this.target, p * 0.82);
    this.status.textContent = text ?? `Mixing paint, ${Math.round(p * 100)}%`;
  }

  tick() {
    if (this.gone) return;
    const gap = this.target - this.shown;
    this.shown = still.matches ? this.target : Math.min(this.target, this.shown + Math.max(gap * 0.09, 0.004));
    this.draw();
    if (this.shown >= 1 && !this.burst) {
      this.burst = true;
      this.el.classList.add('ready');
      this.arrived?.();
    }
    requestAnimationFrame(this.tick);
  }

  /** Lays out the trail: in from the left, then a wide bend up to where the ball bursts. */
  draw() {
    const w = innerWidth;
    const h = innerHeight;
    const t = Math.min(h * 0.034, w * 0.03); // a stripe's width
    const y0 = h * 0.7;
    const bend = t * 7; // radius of the middle stripe's bend
    const x1 = w * 0.84 - bend; // where the bend starts
    const up = y0 - bend - h * 0.3;
    const arc = (bend * Math.PI) / 2;
    const s = this.shown * (x1 + arc + up); // how far the ball has come
    this.stripes.forEach((path, i) => {
      const d = (i - 2) * t;
      const r = bend + d;
      path.setAttribute('stroke-width', t + 0.6); // a hair over, so no gap shows between stripes
      path.setAttribute('d', `M0 ${y0 + d}H${x1}A${r} ${r} 0 0 0 ${x1 + r} ${y0 - bend}V${h * 0.3}`);
      const drawn = s < x1 ? s : s < x1 + arc ? x1 + ((s - x1) / arc) * ((r * Math.PI) / 2) : x1 + (r * Math.PI) / 2 + (s - x1 - arc);
      path.setAttribute('stroke-dasharray', `${Math.max(0, drawn)} 99999`);
    });
    let x = s;
    let y = y0;
    let turn = 0;
    if (s > x1) {
      turn = Math.min(1, (s - x1) / arc) * (Math.PI / 2);
      x = x1 + Math.sin(turn) * bend;
      y = y0 - bend + Math.cos(turn) * bend - Math.max(0, s - x1 - arc);
    }
    this.ball.setAttribute('transform', `translate(${x} ${y}) rotate(${(-turn * 180) / Math.PI}) scale(${t * 3.3})`);
    this.splat.setAttribute('transform', `translate(${x1 + bend} ${h * 0.3}) scale(${Math.min(h, w) * 0.0078})`);
  }

  /** The ball flies the last stretch and bursts. */
  async finish() {
    this.target = 1;
    if (!this.burst) await new Promise((done) => (this.arrived = done));
  }

  /** Offers the start button, and waits for a click anywhere or a key. */
  async waitForStart() {
    this.status.textContent = '';
    this.go.hidden = false;
    await new Promise((done) => {
      const start = (e) => {
        if (e.type === 'keydown' && (e.repeat || e.ctrlKey || e.altKey || e.metaKey || !['Enter', 'Space'].includes(e.code))) return;
        e.preventDefault();
        removeEventListener('keydown', start);
        this.el.removeEventListener('click', start);
        done();
      };
      addEventListener('keydown', start);
      this.el.addEventListener('click', start);
    });
  }

  /** The splat floods the screen, then clears to show what's behind. */
  leave() {
    this.el.classList.add('leaving');
    removeEventListener('resize', this.onResize);
    setTimeout(() => {
      this.gone = true;
      this.el.remove();
    }, still.matches ? 0 : 650);
  }
}
