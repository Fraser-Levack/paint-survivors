import * as THREE from 'three';
import { TEAM } from './constants.js';
import { YOURS } from './paintColor.js';
import { sfx } from './audio.js';

// What the stranger power-ups do: things that happen on a hit, on a kill, on
// landing, or on a timer. Each reads its strength from the player's stats
// (src/upgrades.js), so a power-up you don't have costs nothing.

const FRENZY_TIME = 3;
const FRENZY_MAX = 6;
const ORB_RADIUS = 1.9; // metres from you
const ORB_DAMAGE = 3;
const ORB_GAP = 0.5; // seconds before an orb can hit the same rat again
const GEYSER_GAP = 2.5;
const ZAP_RANGE = 5;

const GOLD = new THREE.Color('#ffc23f');
const RING = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
const ORB = new THREE.SphereGeometry(0.14, 14, 10);

export class Effects {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.rings = [];
    this.orbs = [];
    this.orbAngle = 0;
    this.reset();
    this.zapMat = new THREE.MeshBasicMaterial({ color: '#8ff6ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  /** Back to how a run begins. */
  reset() {
    this.queue = []; // things due to happen shortly: { t, fn }
    this.geyserTimer = GEYSER_GAP;
    this.frenzy = 0; // stacks
    this.frenzyTimer = 0;
    this.revived = false;
    for (const r of this.rings) {
      this.scene.remove(r.mesh);
      r.mesh.material.dispose();
    }
    for (const o of this.orbs) this.scene.remove(o.mesh);
    this.rings.length = this.orbs.length = 0;
  }

  /** Runs fn after `t` seconds of play (paused time doesn't count). */
  later(t, fn) {
    this.queue.push({ t, fn });
  }

  /** The fire-rate bonus from kills in the last few seconds. */
  get frenzyBonus() {
    return this.frenzy * this.game.stats.frenzy;
  }

  floorAt(p) {
    return this.game.world.floorBelow(p.x, p.y + 0.1, p.z);
  }

  // ---- On a hit (shots, beams and swords). `shot` is the projectile, or the
  // bits of one that a beam or sword has.

  onHit(enemy, shot, pos) {
    const { stats, enemies, projectiles, beams } = this.game;
    if (shot.knock && shot.vel) {
      const l = Math.hypot(shot.vel.x, shot.vel.z) || 1;
      enemy.vx += (shot.vel.x / l) * shot.knock;
      enemy.vz += (shot.vel.z / l) * shot.knock;
    }
    if (shot.freeze) enemy.stuck = shot.freeze;
    if (stats.slow > 0) enemy.gunk = 2;
    if (shot.child) return; // shards don't set off more shards and zaps

    if (stats.zap > 0) {
      const from = pos.clone();
      enemies
        .near(from, ZAP_RANGE)
        .filter((e) => e !== enemy)
        .sort((a, b) => a.pos.distanceToSquared(from) - b.pos.distanceToSquared(from))
        .slice(0, stats.zap)
        .forEach((e) => {
          const to = new THREE.Vector3(e.pos.x, e.baseY + 0.75, e.pos.z);
          beams.draw(from, to, 0.12, false, this.zapMat);
          enemies.paint(e, to, 0.3, TEAM.PLAYER, 0.8);
          enemies.damage(e, shot.damage * 0.35);
        });
    }
    if (stats.split > 0 && shot.vel) {
      const shards = { kind: 'shard', count: stats.split, speed: 22, size: 1, damage: shot.damage * 0.33, splat: 0.35, cone: 0.7 };
      projectiles.scatterFrom(pos, shot.vel, shards, { crit: shot.crit, skip: enemy });
    }
  }

  // ---- On a kill

  onKill(e) {
    const { stats } = this.game;
    if (stats.frenzy > 0) {
      this.frenzy = Math.min(FRENZY_MAX, this.frenzy + 1);
      this.frenzyTimer = FRENZY_TIME;
    }
    if (stats.pop > 0) {
      const p = new THREE.Vector3(e.pos.x, e.baseY + 0.5, e.pos.z);
      // A beat later, so a chain of them ripples through a crowd.
      this.later(0.12, () => this.blast(p, 2.6, Math.max(1, e.maxHp * this.game.stats.pop)));
    }
  }

  /** An explosion of paint: hurts rats within `radius`, splats the floor. */
  blast(p, radius, damage, color = YOURS) {
    const { enemies, world, particles } = this.game;
    const floor = this.floorAt(p);
    this.ring(p.x, floor + 0.06, p.z, radius);
    world.splat(new THREE.Vector3(p.x, floor, p.z), radius * 0.6, TEAM.PLAYER, null, 1.3);
    particles.burst(p, color, 26, radius * 2.4, TEAM.PLAYER, floor);
    for (const e of enemies.near(p, radius)) enemies.damage(e, damage);
    sfx.splat(p, true);
  }

  /** A flat ring that races outwards along the floor. */
  ring(x, y, z, radius) {
    const mat = new THREE.MeshBasicMaterial({ color: YOURS, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(RING, mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, radius, t: 0 });
  }

  // ---- On landing (Belly Flop). `speed` is how fast you hit the ground.

  onLand(speed) {
    const { stats, player } = this.game;
    if (stats.slam <= 0 || speed < 4) return;
    const force = Math.min(2.5, speed / 5.5); // 1 for an ordinary jump
    const p = player.pos.clone();
    p.y += 0.3;
    this.blast(p, 2.4 + force * 0.8, stats.slam * force * stats.damage);
  }

  // ---- Second Coat

  /** Called when you'd die. Returns true if you get back up instead. */
  tryRevive() {
    const g = this.game;
    if (!g.stats.revive || this.revived) return false;
    this.revived = true;
    g.player.hp = g.stats.maxHp * 0.5;
    g.player.safe = 2;
    const p = g.player.pos.clone();
    p.y += 0.6;
    // Next frame: dying can happen in the middle of the enemies' own update.
    this.later(0, () => this.blast(p, 9, 60, GOLD));
    g.hud.toast('Second Coat!', 'synergy');
    sfx.synergy();
    return true;
  }

  // ---- Every frame

  update(dt) {
    const { stats } = this.game;
    const due = [];
    this.queue = this.queue.filter((q) => (q.t -= dt) > 0 || (due.push(q), false));
    for (const q of due) q.fn(); // may queue more

    if (this.frenzy > 0 && (this.frenzyTimer -= dt) <= 0) this.frenzy = 0;
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt / 0.35;
      if (r.t >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      r.mesh.scale.setScalar(Math.max(0.01, r.radius * (1 - (1 - r.t) ** 3)));
      r.mesh.material.opacity = 0.9 * (1 - r.t);
    }
    this.updateOrbs(dt);
    if (stats.geyser > 0 && (this.geyserTimer -= dt) <= 0) {
      this.geyserTimer = GEYSER_GAP;
      this.eruptGeysers(stats.geyser);
    }
  }

  /** Paint Satellites: circle you, batter rats, soak up their paintballs. */
  updateOrbs(dt) {
    const { stats, player, enemies, projectiles, particles } = this.game;
    while (this.orbs.length < stats.orbs) {
      const mesh = new THREE.Mesh(ORB, projectiles.glowMaterials[TEAM.PLAYER]);
      this.scene.add(mesh);
      this.orbs.push({ mesh, hits: new Map() }); // hits: rat -> seconds until it can be hit again
    }
    while (this.orbs.length > stats.orbs) this.scene.remove(this.orbs.pop().mesh);
    if (!this.orbs.length) return;
    this.orbAngle += dt * 3.2;
    this.orbs.forEach((o, i) => {
      const a = this.orbAngle + (i / this.orbs.length) * Math.PI * 2;
      const p = o.mesh.position;
      p.set(player.pos.x + Math.cos(a) * ORB_RADIUS, player.pos.y + 0.85 + Math.sin(a * 2) * 0.15, player.pos.z + Math.sin(a) * ORB_RADIUS);
      for (const [e, t] of o.hits) {
        if (t - dt <= 0) o.hits.delete(e);
        else o.hits.set(e, t - dt);
      }
      const e = enemies.hitTest(p, o.hits, 0.25);
      if (e) {
        o.hits.set(e, ORB_GAP);
        enemies.paint(e, p, 0.45, TEAM.PLAYER, 1.2);
        particles.burst(p, YOURS, 10, 3.5, TEAM.PLAYER, e.baseY);
        sfx.splat(p);
        if (stats.slow > 0) e.gunk = 2;
        enemies.damage(e, ORB_DAMAGE * stats.damage * this.game.gun.rankMul);
      }
      for (const b of projectiles.list) {
        if (b.team !== TEAM.ENEMY || b.dead || b.mesh.position.distanceToSquared(p) > 0.45 * 0.45) continue;
        b.dead = true;
        particles.burst(p, YOURS, 8, 3, -1, this.floorAt(p));
      }
    });
  }

  /** Old Faithful: your paint erupts under rats that are standing in it. */
  eruptGeysers(n) {
    const { enemies, world, particles } = this.game;
    const on = enemies.list.filter((e) => !e.dying && !e.boarded && world.ownerAt(e.pos) === TEAM.PLAYER);
    for (let k = 0; k < n && on.length; k++) {
      const e = on.splice((Math.random() * on.length) | 0, 1)[0];
      const p = new THREE.Vector3(e.pos.x, e.baseY + 0.1, e.pos.z);
      for (let i = 0; i < 3; i++) this.later(i * 0.06, () => particles.burst(p, YOURS, 18, 9, TEAM.PLAYER, p.y - 0.1));
      this.ring(p.x, p.y, p.z, 1.3);
      enemies.paint(e, p, 0.9, TEAM.PLAYER, 1.5);
      sfx.splat(p, true);
      // Thrown in the air.
      e.baseY += 0.15;
      e.vy = 5;
      enemies.damage(e, Math.max(1, e.maxHp * 0.4));
    }
  }
}
