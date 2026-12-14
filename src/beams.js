import * as THREE from 'three';
import { TEAM } from './constants.js';
import { YOURS, YOURS_PALE } from './paintColor.js';

// Instant paint beams (the Long Drip). A beam hits everything along its line
// at once: every rat within its width (it never stops at a rat) up to the
// first wall, which gets a big splat. Paint rains off the beam onto the floor
// below it, and the beam itself glows and fades out in a moment.

const STEP = 0.25; // metres between samples along the beam
const FADE = 0.35; // seconds the beam stays visible
const UP = new THREE.Vector3(0, 1, 0);
// Tapered: thin at the muzzle (bottom), full width downrange (top).
const CYL = new THREE.CylinderGeometry(1, 0.2, 1, 14, 1, true);
const _p = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _drip = new THREE.Vector3();

export class Beams {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.list = [];
    this.coreMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.coreMat.color = YOURS_PALE;
    this.glowMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glowMat.color = YOURS;
    this.critMat = new THREE.MeshBasicMaterial({ color: '#ffc23f', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  /**
   * from: where the ray starts (the eye, so it goes where the crosshair is);
   * dir: unit direction; visFrom: where the drawn beam starts (the muzzle).
   * opts: damage, width, range, splatRadius, headMul, splash, drip, dripRadius,
   * crit, knock, freeze, bounces (walls it reflects off).
   */
  fire(from, dir, visFrom, opts) {
    const g = this.game;
    const { world, enemies } = g;
    const range = opts.range ?? 150;
    const hits = new Set();
    // A stand-in for a projectile, for the hit callbacks.
    const b = {
      mesh: { position: _p },
      vel: dir,
      team: TEAM.PLAYER,
      damage: opts.damage,
      radius: opts.splatRadius,
      splash: opts.splash ?? 0,
      headMul: opts.headMul ?? 2,
      closeTime: 0,
      closeMul: 1,
      life: 1,
      crit: !!opts.crit,
      knock: opts.knock,
      freeze: opts.freeze,
    };
    let end = range;
    let hitWall = false;
    let nextDrip = 1.5;
    for (let t = STEP; t <= range; t += STEP) {
      _p.copy(from).addScaledVector(dir, t);
      if (world.isSolid(_p)) {
        // Find where it entered the surface.
        let lo = t - STEP;
        let hi = t;
        for (let i = 0; i < 6; i++) {
          const m = (lo + hi) / 2;
          if (world.isSolid(_mid.copy(from).addScaledVector(dir, m))) hi = m;
          else lo = m;
        }
        end = hi;
        hitWall = true;
        break;
      }
      let e;
      while ((e = enemies.hitTest(_p, hits, opts.width))) {
        hits.add(e);
        g.onEnemyHit(e, b);
      }
      // Paint drips off the beam and falls to the floor beneath it.
      if (opts.drip > 0 && t >= nextDrip) {
        nextDrip += opts.drip;
        _drip.set((Math.random() - 0.5) * 0.6, -1 - Math.random(), (Math.random() - 0.5) * 0.6);
        g.projectiles.spawnDrip(TEAM.PLAYER, _p, _drip, opts.dripRadius ?? 0.35, b.crit);
      }
    }
    _p.copy(from).addScaledVector(dir, end);
    if (hitWall) {
      g.onWorldHit(b);
      // A wide beam leaves a wide mark: a ring of extra splats round the impact.
      g.particles.burst(_p, YOURS, 26, 6, TEAM.PLAYER, world.floorBelow(_p.x, _p.y + 0.05, _p.z));
    }
    this.draw(visFrom, _p, opts.width, b.crit);
    if (hitWall && opts.bounces > 0) {
      // Reflect: flip whichever axis runs into the wall, and carry on from just
      // short of it. (A reflected beam can hit the same rats again.)
      const start = from.clone().addScaledVector(dir, Math.max(0, end - 0.1));
      const next = dir.clone();
      for (const axis of ['x', 'y', 'z']) {
        _mid.copy(start);
        _mid[axis] += Math.sign(dir[axis]) * 0.25;
        if (world.isSolid(_mid)) next[axis] *= -1;
      }
      if (next.equals(dir)) next.negate();
      this.fire(start, next, start, { ...opts, range: range - end, bounces: opts.bounces - 1 });
    }
    return hits.size;
  }

  /** Draws a fading beam from a to b. glowMat overrides its colour. */
  draw(a, b, width, crit, glowMat = null) {
    _dir.subVectors(b, a);
    const len = _dir.length();
    if (len < 0.1) return;
    _dir.divideScalar(len);
    const make = (mat, r) => {
      const m = new THREE.Mesh(CYL, mat.clone());
      m.position.copy(a).addScaledVector(_dir, len / 2);
      m.quaternion.setFromUnitVectors(UP, _dir);
      m.scale.set(r, len, r);
      m.renderOrder = 3;
      this.scene.add(m);
      return m;
    };
    this.list.push({
      t: 0,
      core: make(this.coreMat, width * 0.18),
      glow: make(glowMat ?? (crit ? this.critMat : this.glowMat), width * 0.6),
      r: width,
    });
  }

  remove(i) {
    for (const m of [this.list[i].core, this.list[i].glow]) {
      this.scene.remove(m);
      m.material.dispose();
    }
    this.list.splice(i, 1);
  }

  reset() {
    while (this.list.length) this.remove(0);
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const beam = this.list[i];
      beam.t += dt;
      const k = beam.t / FADE;
      if (k >= 1) {
        this.remove(i);
        continue;
      }
      // The core thins out fast; the glow swells and fades.
      beam.core.material.opacity = (1 - k) ** 2;
      beam.core.scale.x = beam.core.scale.z = beam.r * 0.18 * (1 - k * 0.8);
      beam.glow.material.opacity = 0.75 * (1 - k);
      beam.glow.scale.x = beam.glow.scale.z = beam.r * (0.6 + k * 0.5);
    }
  }
}

