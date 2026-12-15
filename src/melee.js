import * as THREE from 'three';
import { TEAM } from './constants.js';
import { YOURS, YOURS_PALE } from './paintColor.js';
import { sfx } from './audio.js';

// Melee weapons (the katana): a slash hits every rat in an arc in front of
// you, paints the walls and floor it sweeps across, knocks rats back and cuts
// incoming rat paintballs out of the air. Each slash leaves a glowing crescent.

const _fwd = new THREE.Vector3();
const _flat = new THREE.Vector3();
const _to = new THREE.Vector3();
const _p = new THREE.Vector3();
const _ray = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Melee {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.arcs = [];
    // A crescent in the camera's horizontal plane, centred straight ahead (-Z).
    const half = Math.PI * 0.42;
    this.geometry = new THREE.RingGeometry(0.9, 1.25, 48, 1, Math.PI / 2 - half, half * 2).rotateX(-Math.PI / 2);
    this.coreGeometry = new THREE.RingGeometry(1.08, 1.16, 48, 1, Math.PI / 2 - half, half * 2).rotateX(-Math.PI / 2);
  }

  /**
   * Swings: hits rats within `range` metres and `arc` (cosine of the half
   * angle) of where you're facing. `dir` is the swing direction (1 = right to
   * left), which tilts the crescent; `heal` is health back per rat. Returns how many rats were hit.
   */
  slash({ damage, range, arc, crit, dir, heal = 0 }) {
    const g = this.game;
    const cam = g.camera;
    cam.getWorldDirection(_fwd);
    _flat.set(_fwd.x, 0, _fwd.z).normalize();
    const eye = cam.position;

    let hits = 0;
    for (const e of g.enemies.list) {
      if (e.dying) continue;
      _to.set(e.pos.x - eye.x, 0, e.pos.z - eye.z);
      const d = _to.length();
      if (d > range + 0.4) continue;
      if (Math.abs(e.baseY + 0.7 - eye.y) > 2.2) continue; // not on another floor
      if (d > 0.35 && _to.dot(_flat) / d < arc) continue;
      _p.set(e.pos.x, e.baseY + 0.75, e.pos.z);
      g.enemies.paint(e, _p, 0.7, TEAM.PLAYER, 1.5);
      // A shield stops three quarters of a slash from the front (a blade's harder to block than a paintball).
      const blocked = g.enemies.guard(e, _p.y, _flat) < 1;
      if (blocked) sfx.clang(_p);
      e.goldHit = !!crit;
      g.enemies.damage(e, (blocked ? damage * 0.25 : damage) * g.effects.reachMul(e));
      g.particles.burst(_p, YOURS, 16, 5, TEAM.PLAYER, e.baseY);
      // Knock it back a little.
      g.enemies.shove(e, _flat.x * 5, _flat.z * 5);
      g.effects.onHit(e, { damage, crit }, _p);
      hits++;
    }
    if (hits && heal) g.player.heal(hits * heal);
    if (hits) {
      sfx.splat(_p, true);
      g.hud.hitMarker(crit ? 'crit' : 'hit');
    }

    // Paint what the blade sweeps across: walls in the arc, and the floor.
    const steps = 7;
    const halfAngle = Math.acos(arc);
    for (let i = 0; i < steps; i++) {
      const a = -halfAngle + (2 * halfAngle * i) / (steps - 1);
      _ray.copy(_flat).applyAxisAngle(UP, a);
      let painted = false;
      for (let t = 0.4; t <= range; t += 0.2) {
        _p.copy(eye).addScaledVector(_ray, t);
        _p.y -= 0.35;
        if (g.world.isSolid(_p)) {
          g.world.splat(_p, 0.45, TEAM.PLAYER, _ray, 1.2);
          painted = true;
          break;
        }
      }
      if (!painted && i % 2 === 0) {
        _p.copy(eye).addScaledVector(_ray, range * 0.8);
        _p.y = g.world.floorBelow(_p.x, eye.y, _p.z);
        if (eye.y - _p.y < 2.5) g.world.splat(_p, 0.35, TEAM.PLAYER, null, 0.9);
      }
    }

    // Cut rat paintballs out of the air.
    let cut = 0;
    for (const b of g.projectiles.list) {
      if (b.team !== TEAM.ENEMY || b.dead) continue;
      _to.subVectors(b.mesh.position, eye);
      const d = _to.length();
      if (d > range + 0.6 || _to.dot(_fwd) / Math.max(d, 1e-3) < arc - 0.15) continue;
      b.dead = true;
      g.particles.burst(b.mesh.position, YOURS, 8, 3, -1, g.world.floorBelow(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z));
      cut++;
    }
    if (cut) sfx.deflect();

    this.spawnArc(dir, range);
    return hits;
  }

  spawnArc(dir, range) {
    const g = this.game;
    const glow = new THREE.MeshBasicMaterial({ color: YOURS, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const core = new THREE.MeshBasicMaterial({ color: YOURS_PALE, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.geometry, glow), new THREE.Mesh(this.coreGeometry, core));
    group.position.copy(g.camera.position);
    group.quaternion.copy(g.camera.quaternion);
    group.rotateZ(dir * 0.35); // a diagonal slash
    group.rotateX(-0.5); // tipped down in front, so you see it from above rather than edge-on
    group.translateY(-0.2);
    const s = range * 0.75;
    group.scale.setScalar(s);
    this.scene.add(group);
    this.arcs.push({ group, glow, core, life: 0, scale: s });
  }

  remove(i) {
    const a = this.arcs[i];
    this.scene.remove(a.group);
    a.glow.dispose();
    a.core.dispose();
    this.arcs.splice(i, 1);
  }

  reset() {
    while (this.arcs.length) this.remove(0);
  }

  update(dt) {
    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.life += dt;
      const t = a.life / 0.2;
      a.glow.opacity = 0.55 * (1 - t);
      a.core.opacity = 0.9 * (1 - t);
      a.group.scale.setScalar(a.scale * (1 + t * 0.25));
      if (t >= 1) this.remove(i);
    }
  }
}
