import * as THREE from 'three';
import { TEAM } from './constants.js';
import { YOURS, YOURS_PALE } from './paintColor.js';

// Instant paint beams (the Long Drip). A beam hits everything along its line
// at once: every rat within its width (it never stops at a rat) up to the
// first wall, which gets a big splat. Paint rains off the beam onto the floor
// below it, and the beam itself glows and fades out in a moment.
//
// A beam can also lock on (the B.F.G., `locks`): it picks a rat near the
// crosshair, then the nearest one it can reach from there, and so on, and bends
// through all of them. While you hold such a gun the rats it would hit are marked.

const STEP = 0.25; // metres between samples along the beam
const FADE = 0.35; // seconds the beam stays visible
const LOCK_CONE = 0.8; // cosine: the first rat can be about 37 degrees off the crosshair
const LOCK_RANGE = 60;
const HOP = 14; // metres from one rat to the next
const UP = new THREE.Vector3(0, 1, 0);
const MARK = new THREE.RingGeometry(0.8, 1, 6);
const _chest = new THREE.Vector3();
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
    this.marks = []; // the lock-on markers
    this.locked = [];
    this.lockTimer = 0;
    this.markMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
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

  /** Nothing solid between two points? */
  clear(a, b) {
    const n = Math.ceil(a.distanceTo(b) / 0.4);
    for (let k = 1; k < n; k++) if (this.game.world.isSolid(_mid.lerpVectors(a, b, k / n))) return false;
    return true;
  }

  chest(e, out = new THREE.Vector3()) {
    return out.set(e.pos.x, e.baseY + e.kind.height * 0.5, e.pos.z);
  }

  /** Where a rat can be seen from: eye height, so benches and kerbs don't hide it. */
  eyes(e) {
    return new THREE.Vector3(e.pos.x, e.baseY + e.kind.height * 0.85, e.pos.z);
  }

  /** The rats a chain would go through, in order: the one nearest the crosshair, then hop by hop. */
  pickLocks(from, dir, count, taken = null) {
    const free = this.game.enemies.list.filter((e) => !e.dying && !e.boarded && !taken?.has(e));
    const out = [];
    const ranked = free
      .map((e) => {
        const d = this.chest(e, _chest).sub(from).length();
        return { e, d, cos: _chest.dot(dir) / Math.max(d, 1e-3) };
      })
      .filter((x) => x.d < LOCK_RANGE && x.cos > LOCK_CONE)
      .sort((a, b) => b.cos - a.cos);
    const first = ranked.find((x) => this.clear(from, this.eyes(x.e)));
    if (!first) return out;
    out.push(first.e);
    while (out.length < count) {
      const at = this.eyes(out.at(-1));
      const next = free
        .filter((e) => !out.includes(e) && e.pos.distanceToSquared(at) < HOP * HOP)
        .sort((a, b) => a.pos.distanceToSquared(at) - b.pos.distanceToSquared(at))
        .find((e) => this.clear(at, this.eyes(e)));
      if (!next) break;
      out.push(next);
    }
    return out;
  }

  /**
   * A beam that bends through every rat it's locked on to, and anything else in
   * the way, then carries on into a wall. With nothing to lock on to it goes
   * straight. `taken`: rats other beams of the same shot have locked.
   */
  chain(from, dir, visFrom, opts, taken) {
    const g = this.game;
    const targets = this.pickLocks(from, dir, opts.locks, taken);
    if (!targets.length) return this.fire(from, dir, visFrom, { ...opts, bounces: 0 });
    for (const e of targets) taken.add(e);
    const points = [visFrom.clone(), ...targets.map((e) => this.chest(e))];
    // Out of the last rat the way it came in, until it meets a wall.
    const last = points.at(-1);
    const out = last.clone().sub(points.at(-2)).normalize();
    let far = 0;
    while (far < 30 && !g.world.isSolid(_p.copy(last).addScaledVector(out, far + STEP))) far += STEP;
    const end = last.clone().addScaledVector(out, far + STEP);
    points.push(end);
    const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');

    const b = {
      mesh: { position: _p }, vel: _dir, team: TEAM.PLAYER, damage: opts.damage, radius: opts.splatRadius, splash: opts.splash ?? 0,
      headMul: opts.headMul ?? 2, closeTime: 0, closeMul: 1, life: 1, crit: !!opts.crit, knock: opts.knock, freeze: opts.freeze,
    };
    const hits = new Set();
    const hit = (e) => {
      hits.add(e);
      g.onEnemyHit(e, b);
    };
    const steps = Math.ceil(curve.getLength() / STEP);
    const samples = curve.getSpacedPoints(steps); // taken first: hits reuse the temp vectors
    let nextDrip = 1.5;
    for (let i = 1; i <= steps; i++) {
      b.vel = samples[i].clone().sub(samples[i - 1]).normalize();
      _p.copy(samples[i]);
      let e;
      while ((e = g.enemies.hitTest(_p, hits, opts.width))) hit(e);
      if (opts.drip > 0 && i * STEP >= nextDrip) {
        nextDrip += opts.drip;
        _drip.set((Math.random() - 0.5) * 0.6, -1 - Math.random(), (Math.random() - 0.5) * 0.6);
        g.projectiles.spawnDrip(TEAM.PLAYER, _p, _drip, opts.dripRadius ?? 0.35, b.crit);
      }
    }
    for (const e of targets) {
      if (hits.has(e) || e.dying) continue;
      _p.copy(this.chest(e));
      g.enemies.headshot = false;
      hit(e);
    }
    _p.copy(end);
    if (far < 30) g.onWorldHit(b);
    this.drawCurve(curve, steps, opts.width, b.crit);
    return hits.size;
  }

  drawCurve(curve, steps, width, crit) {
    const make = (mat, r) => {
      const rings = Math.min(240, steps);
      const geo = new THREE.TubeGeometry(curve, rings, r, 8);
      // Thin at the muzzle, so it doesn't fill the view, and full width 4 m out.
      const at = geo.attributes.position;
      const length = curve.getLength();
      for (let i = 0; i <= rings && (i / rings) * length < 4; i++) {
        curve.getPointAt(i / rings, _mid);
        const k = 0.1 + 0.9 * ((i / rings) * length) / 4;
        for (let j = i * 9; j < (i + 1) * 9; j++) at.setXYZ(j, _mid.x + (at.getX(j) - _mid.x) * k, _mid.y + (at.getY(j) - _mid.y) * k, _mid.z + (at.getZ(j) - _mid.z) * k);
      }
      const m = new THREE.Mesh(geo, mat.clone());
      m.renderOrder = 3;
      this.scene.add(m);
      return m;
    };
    this.list.push({ t: 0, curved: true, fade: 0.55, core: make(this.coreMat, width * 0.16), glow: make(crit ? this.critMat : this.glowMat, width * 0.5), r: width });
  }

  /** Marks the rats an auto-locking gun would hit right now. */
  updateLocks(dt) {
    const { gun, camera } = this.game;
    const on = gun.locks > 0 && gun.ammo > 0 && gun.reloading <= 0;
    if (!on) this.locked = [];
    else if ((this.lockTimer -= dt) <= 0) {
      this.lockTimer = 0.1;
      this.locked = this.pickLocks(camera.position, camera.getWorldDirection(new THREE.Vector3()), gun.locks);
    }
    this.locked = this.locked.filter((e) => !e.dying);
    while (this.marks.length < this.locked.length) {
      const m = new THREE.Mesh(MARK, this.markMat);
      m.renderOrder = 4;
      this.scene.add(m);
      this.marks.push(m);
    }
    this.marks.forEach((m, i) => {
      const e = this.locked[i];
      m.visible = !!e;
      if (!e) return;
      this.chest(e, m.position);
      m.quaternion.copy(camera.quaternion);
      m.rotateZ(performance.now() / 700);
      // The same size on screen from about 8 m out; the first one's the biggest.
      m.scale.setScalar(Math.max(0.5, m.position.distanceTo(camera.position) * 0.035) * (i ? 0.8 : 1.2));
    });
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
      if (this.list[i].curved) m.geometry.dispose();
    }
    this.list.splice(i, 1);
  }

  reset() {
    while (this.list.length) this.remove(0);
    this.locked = [];
    for (const m of this.marks) m.visible = false;
  }

  update(dt) {
    this.updateLocks(dt);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const beam = this.list[i];
      beam.t += dt;
      const k = beam.t / (beam.fade ?? FADE);
      if (k >= 1) {
        this.remove(i);
        continue;
      }
      // The core thins out fast; the glow swells and fades.
      beam.core.material.opacity = (1 - k) ** 2;
      if (beam.curved) {
        beam.glow.material.opacity = 0.75 * (1 - k);
        continue; // a bent tube can't be thinned by scaling it
      }
      beam.core.scale.x = beam.core.scale.z = beam.r * 0.18 * (1 - k * 0.8);
      beam.glow.material.opacity = 0.75 * (1 - k);
      beam.glow.scale.x = beam.glow.scale.z = beam.r * (0.6 + k * 0.5);
    }
  }
}

