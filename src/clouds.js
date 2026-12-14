import * as THREE from 'three';
import { TEAM } from './constants.js';

// Stink clouds (Stink Mist): lingering green gas that hurts and slows every
// rat inside it. Puffs that land close to an existing cloud feed it instead
// of making a new one, so holding the trigger builds one big, nasty cloud.

const MAX_CLOUDS = 28;
const TICK = 0.25; // seconds between damage ticks
const _p = new THREE.Vector3();

function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(214,255,120,0.95)');
  grad.addColorStop(0.45, 'rgba(150,210,60,0.55)');
  grad.addColorStop(1, 'rgba(90,140,30,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Clouds {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.list = [];
    this.texture = cloudTexture();
  }

  /** A puff of gas arrives at `pos`: feed a nearby cloud or start a new one. */
  add(pos, { dps, radius = 1.6, life = 4.5 }) {
    const g = this.game;
    _p.copy(pos);
    const floor = g.world.floorBelow(_p.x, _p.y + 0.2, _p.z);
    if (_p.y - floor > 1.4) _p.y = Math.max(floor + 0.9, _p.y - 0.4); // sinks a little: it's heavier than air
    for (const c of this.list) {
      if (c.pos.distanceToSquared(_p) < 1.1 * 1.1) {
        c.life = Math.max(c.life, life);
        c.radius = Math.min(radius * 1.6, c.radius + 0.08);
        c.dps = Math.max(c.dps, dps);
        return;
      }
    }
    if (this.list.length >= MAX_CLOUDS) this.remove(0);
    const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, opacity: 0 });
    const group = new THREE.Group();
    group.position.copy(_p);
    const puffs = [];
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(material);
      const a = (i / 6) * Math.PI * 2;
      s.userData.base = new THREE.Vector3(Math.cos(a) * 0.45, (i % 3) * 0.22 - 0.2, Math.sin(a) * 0.45);
      s.userData.phase = Math.random() * 6.28;
      group.add(s);
      puffs.push(s);
    }
    this.scene.add(group);
    g.world.splat(_p.clone().setY(floor), 0.6, TEAM.PLAYER, null, 0.5);
    this.list.push({ pos: _p.clone(), group, puffs, material, radius, life, maxLife: life, dps, age: 0, tick: 0 });
  }

  remove(i) {
    const c = this.list[i];
    this.scene.remove(c.group);
    c.material.dispose();
    this.list.splice(i, 1);
  }

  reset() {
    while (this.list.length) this.remove(0);
  }

  update(dt) {
    const { enemies } = this.game;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      c.age += dt;
      c.life -= dt;
      if (c.life <= 0) {
        this.remove(i);
        continue;
      }
      // Fade in fast, out slowly; the puffs churn and swell.
      c.material.opacity = Math.min(1, c.age * 5, c.life / 1.2) * 0.7;
      const size = c.radius * 1.5;
      for (const s of c.puffs) {
        const t = c.age * 1.3 + s.userData.phase;
        s.position.copy(s.userData.base).multiplyScalar(c.radius / 1.6);
        s.position.x += Math.sin(t) * 0.12;
        s.position.y += Math.sin(t * 0.7) * 0.08 + c.age * 0.04;
        s.scale.setScalar(size * (0.85 + Math.sin(t * 1.3) * 0.12));
      }
      c.tick -= dt;
      if (c.tick > 0) continue;
      c.tick = TICK;
      for (const e of enemies.near(c.pos, c.radius)) {
        e.stink = 0.4; // slowed while in the gas (see enemies.js)
        enemies.damage(e, c.dps * TICK);
      }
    }
  }
}
