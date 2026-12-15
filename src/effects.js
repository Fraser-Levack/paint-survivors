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
const DRIP_TICK = 0.5; // seconds between a syringe's drips

const STILL_TIME = 1.5; // seconds of standing still for the full Still Life bonus
const NEAR = 6; // metres: Personal Space
const COMBO = 6; // hits on the same rat per Paint by Numbers burst
const OVER_RANGE = 9;
const DUCK_GAP = 0.5; // seconds between a duck's shots
const DUCK_RANGE = 22;
const DUCK_DAMAGE = 2.4;
const HOLE_TIME = 2.4;
const HOLE_RADIUS = 6.5;

const GOLD = new THREE.Color('#ffc23f');
const BUBBLE = new THREE.Color('#cff4ff');
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
const RING = new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2);
// A plughole: a dark disc with two spiral arms of paint turning over it.
const HOLE = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
const ARMS = [0, 1, 2].map((i) => new THREE.RingGeometry(0.3 + i * 0.25, 0.42 + i * 0.25, 40, 1, (i * Math.PI) / 3, Math.PI * 1.3).rotateX(-Math.PI / 2));
const ORB = new THREE.SphereGeometry(0.14, 14, 10);

export class Effects {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.rings = [];
    this.orbs = [];
    this.ducks = []; // Duck Squad
    this.holes = []; // Plughole
    this.orbAngle = 0;
    this.reset();
    this.zapMat = new THREE.MeshBasicMaterial({ color: '#8ff6ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  }

  /** Back to how a run begins. */
  reset() {
    this.queue = []; // things due to happen shortly: { t, fn }
    this.geyserTimer = GEYSER_GAP;
    this.dripTimer = DRIP_TICK;
    this.frenzy = 0; // stacks
    this.frenzyTimer = 0;
    this.revived = false;
    this.still = 0; // 0..1: how settled you are (Still Life)
    this.bubbleIn = 0; // seconds until Bubble Wrap is back
    this.thornsIn = 0;
    this.drained = 0; // kills towards the next plughole
    while (this.holes.length) this.closeHole(0);
    for (const d of this.ducks) this.scene.remove(d.mesh);
    this.ducks.length = 0;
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
      enemies.shove(enemy, (shot.vel.x / l) * shot.knock, (shot.vel.z / l) * shot.knock);
    }
    if (shot.freeze) enemy.stuck = shot.freeze;
    if (shot.dose) (enemy.doses ||= []).push({ dps: shot.dose.dps, t: shot.dose.time });
    if (stats.slow > 0) enemy.gunk = 2;
    if (stats.near > 0 && shot.vel && this.close(enemy)) {
      const l = Math.hypot(shot.vel.x, shot.vel.z) || 1;
      enemies.shove(enemy, (shot.vel.x / l) * 3, (shot.vel.z / l) * 3);
    }
    if (shot.child) return; // shards don't set off more shards and zaps

    if (stats.combo > 0 && (enemy.combo = (enemy.combo ?? 0) + 1) >= COMBO) {
      enemy.combo = 0;
      const at = new THREE.Vector3(enemy.pos.x, enemy.baseY + 0.5, enemy.pos.z);
      this.later(0, () => this.blast(at, 1.6, stats.combo * this.power, GOLD));
    }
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

  /** Damage multiplier for things that aren't shots, so they keep up with your build. */
  get power() {
    return this.game.stats.damage * this.game.gun.rankMul;
  }

  distance(e) {
    const { pos } = this.game.player;
    return Math.hypot(e.pos.x - pos.x, e.baseY - pos.y, e.pos.z - pos.z);
  }

  close(e) {
    return this.distance(e) < NEAR;
  }

  /** Personal Space and The Long Game: how much harder a hit lands at this distance. */
  reachMul(e) {
    const { near, far } = this.game.stats;
    if (!near && !far) return 1;
    const d = this.distance(e);
    return 1 + (d < NEAR ? near : 0) + (far * Math.min(d, 40)) / 10;
  }

  // ---- On a kill

  onKill(e) {
    const { stats } = this.game;
    const at = new THREE.Vector3(e.pos.x, e.baseY + 0.75, e.pos.z);
    const over = -e.hp * stats.overkill;
    if (over >= 0.5) this.later(0.06, () => this.overspray(at, over));
    if (e.goldHit && stats.critDamage > 0) this.game.pickups.dropGem(new THREE.Vector3(e.pos.x + 0.4, e.baseY, e.pos.z), e.kind.xp * stats.xpGain);
    if (stats.drain > 0 && ++this.drained >= stats.drain && this.holes.length < 2) {
      this.drained = 0;
      this.openHole(at);
    }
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

  /** Overspray: what a rat didn't need goes to the nearest one. */
  overspray(from, damage) {
    const { enemies, beams } = this.game;
    let best = null;
    let d = OVER_RANGE;
    for (const e of enemies.near(from, OVER_RANGE)) {
      const x = e.pos.distanceTo(from);
      if (x < d) [best, d] = [e, x];
    }
    if (!best) return;
    const to = beams.chest(best);
    beams.draw(from, to, 0.3, false);
    enemies.paint(best, to, 0.5, TEAM.PLAYER, 1.2);
    sfx.splat(to);
    best.goldHit = false;
    enemies.damage(best, damage);
  }

  // ---- When you're hit

  /** Bubble Wrap: takes the hit if it's up. Returns true if it did. */
  popBubble() {
    const { stats, player, enemies } = this.game;
    if (!stats.bubble || this.bubbleIn > 0) return false;
    this.bubbleIn = stats.bubble;
    player.safe = Math.max(player.safe, 0.5); // the rest of the burst, too
    const p = player.pos.clone();
    p.y += 0.6;
    this.ring(p.x, player.pos.y + 0.08, p.z, 4.5, BUBBLE);
    this.game.particles.burst(p, BUBBLE, 30, 6, -1, player.pos.y);
    for (const e of enemies.near(p, 4.5)) {
      const d = Math.max(0.3, Math.hypot(e.pos.x - p.x, e.pos.z - p.z));
      enemies.shove(e, ((e.pos.x - p.x) / d) * 12, ((e.pos.z - p.z) / d) * 12);
    }
    sfx.glub(p, 0.8);
    return true;
  }

  /** Splash Back: shards out of you in every direction. */
  splashBack() {
    const { stats, player, projectiles } = this.game;
    if (!stats.thorns || this.thornsIn > 0) return;
    this.thornsIn = 0.4; // so a machine gun doesn't fill the room
    const p = player.pos.clone();
    p.y += 1;
    projectiles.scatterFrom(p, new THREE.Vector3(0, 0.3, 0), { kind: 'shard', count: stats.thorns, speed: 18, size: 1, damage: 3 * this.power, splat: 0.4, cone: 4, bounces: 1 });
  }

  // ---- Duck Squad

  updateDucks(dt) {
    const { stats, player, enemies, projectiles, beams, camera } = this.game;
    while (this.ducks.length < stats.ducks) {
      const mesh = projectiles.make('duck');
      projectiles.setMaterial(mesh, projectiles.materials[TEAM.PLAYER], true);
      mesh.scale.setScalar(1.35);
      mesh.position.copy(camera.position);
      this.scene.add(mesh);
      this.ducks.push({ mesh, wait: Math.random() * DUCK_GAP, phase: Math.random() * 6, aim: new THREE.Vector3(0, 0, -1) });
    }
    while (this.ducks.length > stats.ducks) this.scene.remove(this.ducks.pop().mesh);
    const yaw = camera.rotation.y;
    this.ducks.forEach((d, i) => {
      d.phase += dt;
      // Left shoulder, right shoulder, then above and ahead.
      const [x, y, z] = [[-1.5, 0.45, -2.1], [1.5, 0.55, -2.2], [0.5, 1.15, -2.7]][i % 3];
      const p = d.mesh.position;
      const want = new THREE.Vector3(x, y + Math.sin(d.phase * 2.4) * 0.07, z).applyAxisAngle(UP, yaw);
      want.add(player.pos).y += 1.45;
      p.lerp(want, Math.min(1, dt * 9));
      d.wait -= dt;
      if (d.wait <= 0) {
        d.wait = DUCK_GAP;
        const rat = enemies
          .near(p, DUCK_RANGE)
          .filter((e) => !e.boarded)
          .sort((a, b) => a.pos.distanceToSquared(p) - b.pos.distanceToSquared(p))
          .slice(0, 4)
          .find((e) => beams.clear(p, beams.chest(e)));
        if (rat) {
          d.aim.copy(beams.chest(rat)).sub(p).normalize();
          projectiles.spawn(TEAM.PLAYER, p.clone().addScaledVector(d.aim, 0.25), d.aim.clone().multiplyScalar(42), {
            kind: 'ball', size: 1, damage: DUCK_DAMAGE * this.power, splatRadius: 0.45 * stats.splat, gravity: 0.5, child: true,
          });
          sfx.squeak(p, 1.3 + Math.random() * 0.2);
        } else d.aim.set(0, 0, -1).applyAxisAngle(UP, yaw);
      }
      d.mesh.quaternion.slerp(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(d.aim, ORIGIN, UP)), Math.min(1, dt * 12));
      d.mesh.userData.flame.scale.set(1, 1, 0.35 + Math.random() * 0.15);
    });
  }

  // ---- Plughole

  openHole(at) {
    const floor = this.floorAt(at);
    const group = new THREE.Group();
    group.position.set(at.x, floor + 0.05, at.z);
    const mats = [new THREE.MeshBasicMaterial({ color: '#0a0810', transparent: true, opacity: 0.85, depthWrite: false }), new THREE.MeshBasicMaterial({ color: YOURS, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })];
    const disc = new THREE.Mesh(HOLE, mats[0]);
    const swirl = new THREE.Group();
    swirl.position.y = 0.02;
    for (const a of ARMS) swirl.add(new THREE.Mesh(a, mats[1]));
    group.add(disc, swirl);
    this.scene.add(group);
    this.holes.push({ group, swirl, mats, t: 0, pos: group.position });
    sfx.glub(at, 0.5, true);
  }

  closeHole(i) {
    const h = this.holes[i];
    this.scene.remove(h.group);
    for (const m of h.mats) m.dispose();
    this.holes.splice(i, 1);
  }

  updateHoles(dt) {
    const { enemies } = this.game;
    for (let i = this.holes.length - 1; i >= 0; i--) {
      const h = this.holes[i];
      h.t += dt;
      h.swirl.rotation.y += dt * 9;
      h.group.scale.setScalar(2.2 * Math.min(1, h.t / 0.25));
      for (const e of enemies.near(h.pos, HOLE_RADIUS)) {
        if (e.boarded || Math.abs(e.baseY - h.pos.y) > 1.5) continue;
        const x = h.pos.x - e.pos.x;
        const z = h.pos.z - e.pos.z;
        const d = Math.hypot(x, z);
        if (d < 0.4) continue;
        // Steady against their own running (which pulls their speed back 8 times a second), and round a bit.
        const pull = 95 * dt * Math.min(1, d);
        enemies.shove(e, ((x - z * 0.4) / d) * pull, ((z + x * 0.4) / d) * pull);
        e.gunk = Math.max(e.gunk ?? 0, 0.1);
      }
      if (h.t < HOLE_TIME) continue;
      const p = h.pos.clone();
      this.closeHole(i);
      p.y += 0.4;
      this.blast(p, 3.6, 14 * this.power);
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
  ring(x, y, z, radius, color = YOURS) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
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
    this.updateDucks(dt);
    this.updateHoles(dt);
    const { vel, onGround } = this.game.player;
    const calm = onGround && Math.hypot(vel.x, vel.z) < 0.8;
    this.still = calm ? Math.min(1, this.still + dt / STILL_TIME) : Math.max(0, this.still - dt * 2.5);
    this.bubbleIn = Math.max(0, this.bubbleIn - dt);
    this.thornsIn = Math.max(0, this.thornsIn - dt);
    if ((this.dripTimer -= dt) <= 0) {
      this.dripTimer += DRIP_TICK;
      this.dripDoses();
    }
    if (stats.geyser > 0 && (this.geyserTimer -= dt) <= 0) {
      this.geyserTimer = GEYSER_GAP;
      this.eruptGeysers(stats.geyser);
    }
  }

  /** Rats with syringes in them (Drip Feeder): every dose hurts, and they leak a trail of your paint. */
  dripDoses() {
    const { enemies, world, particles } = this.game;
    for (const e of enemies.list) {
      if (!e.doses?.length || e.dying) continue;
      let damage = 0;
      for (const d of e.doses) {
        damage += d.dps * Math.min(DRIP_TICK, d.t);
        d.t -= DRIP_TICK;
      }
      const n = e.doses.length;
      e.doses = e.doses.filter((d) => d.t > 0);
      const p = new THREE.Vector3(e.pos.x, e.baseY + e.kind.headY, e.pos.z);
      enemies.paint(e, p, 0.3, TEAM.PLAYER, 0.8);
      particles.burst(p, YOURS, 4 + n * 2, 2, TEAM.PLAYER, e.baseY);
      world.splat(p.setY(e.baseY), 0.22 + Math.min(n, 6) * 0.05, TEAM.PLAYER, null, 1);
      enemies.damage(e, damage);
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
