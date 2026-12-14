import * as THREE from 'three';
import { makePaintableMesh } from './assets.js';
import { GRAVITY, TEAM } from './constants.js';
import { sfx } from './audio.js';
import { NavGrid } from './nav.js';

// Armed critters: upright, with little paintball guns. They keep their
// distance, strafe, and fire short bursts. Each level picks a species (tunnel
// rats, rabid pool fish, aliens); they share one rig and one set of behaviours.

/**
 * Species share the rig's frame (hips, tail and gun at the same model-unit
 * positions), so only these differ.
 *   models   body, leg and tail IronSmith models
 *   fur      particle colour when one is splatted
 *   headY    hits above this height (metres from the feet) are headshots
 *   climb    how high a ledge they can get up; climbSpeed: how fast
 *   vaults   false if railings stop it, however high it can climb
 *   swim     speed multiplier in water
 *   voice    sfx methods for getting hurt and for chatter
 *   muzzle   where its gun fires from, if not where the rat's does
 *   hip, tail where the legs (one side) and the tail join on, likewise
 *   clambers climbs over crates and the like (the others barge through)
 *   limbs    what it stands on, if not two legs and a tail: each is
 *            [model (index into models), hip, turn about Y, walk cycle offset]
 */
export const SPECIES = {
  rat: {
    name: 'rat',
    plural: 'rats',
    models: ['rat', 'rat_leg', 'rat_tail'],
    fur: '#9a8d84',
    headY: 0.88,
    climb: 1.3, // platform edges
    climbSpeed: 3,
    swim: 0.7,
    voice: { hurt: 'squeak', chatter: 'chitter' },
  },
  fish: {
    name: 'fish',
    plural: 'fish',
    models: ['fish', 'fish_leg', 'fish_tail'],
    fur: '#1263cc',
    headY: 0.72, // they're mostly head
    muzzle: [6.6, 5.45, 0],
    hip: [-0.1, 3.7, 1.5],
    tail: [-2.1, 3.2, 0],
    climb: 1.85, // they leap straight out of the deep end
    climbSpeed: 5,
    swim: 1.35, // and they're quick in the water
    voice: { hurt: 'glub', chatter: 'gnash' },
  },
  alien: {
    name: 'alien',
    plural: 'aliens',
    models: ['alien', 'alien_leg', 'alien_leg_in'],
    fur: '#5fbf4a',
    headY: 0.78, // mostly head, too
    climb: 1.3, // out of the landing channels
    vaults: false, // the gantry's railings keep them in
    climbSpeed: 3,
    swim: 0.6,
    clambers: true,
    voice: { hurt: 'warble', chatter: 'babble' },
    muzzle: [7.2, 6.4, 0],
    // Four tentacles: two long ones out to the sides, two short ones between.
    limbs: [
      [1, [0, 5, 1.5], 0, 0],
      [1, [0, 5, -1.5], Math.PI, Math.PI],
      [2, [0.3, 5, 0.85], 0, Math.PI * 1.5],
      [2, [0.3, 5, -0.85], 0, Math.PI * 0.5],
    ],
  },
};

const HEIGHT = 1.35; // metres, feet to ear tips
const ACID_FLOOR = 0.25; // Acid Paint can't take a rat below this share of its health
const HIT_RADIUS = 0.42;
const BODY_RADIUS = 0.38;
const BALL_SPEED = 19;

// Attachment points in model units (see models/rat*.irsm).
const HIP = [-0.3, 5.5, 1.2];
const TAIL = [-2.0, 5.0, 0];
const MUZZLE = [7.8, 8.15, 0];
const MODEL_TOP = 14.4;
const MAX = 45; // rats alive at once (each is ~100k triangles)

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _wp = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _door = new THREE.Vector3();

/** Velocity for a low-arc shot from `from` to `to` at a fixed speed. */
function ballistic(from, to, speed, out) {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const dy = to.y - from.y;
  const D = Math.max(0.01, Math.hypot(dx, dz));
  const v2 = speed * speed;
  const disc = v2 * v2 - GRAVITY * (GRAVITY * D * D + 2 * dy * v2);
  const angle = disc < 0 ? Math.PI / 4 : Math.atan2(v2 - Math.sqrt(disc), GRAVITY * D);
  const horiz = Math.cos(angle) * speed;
  return out.set((dx / D) * horiz, Math.sin(angle) * speed, (dz / D) * horiz);
}

export class Enemies {
  constructor(game, scene, models, material, species = 'rat') {
    this.species = SPECIES[species];
    // Levels with rooms and corridors get a flow field so enemies use doorways.
    this.nav = game.map.nav ? new NavGrid(game.world, this.species.climb) : null;
    const { models: names, muzzle = MUZZLE, limbs = null, hip = HIP, tail: tailAt = TAIL } = this.species;
    const [body, leg, tail] = names.map((name) => models[name]);
    models = { body, leg, tail };
    this.muzzleAt = muzzle;
    this.limbs = limbs;
    this.hip = hip;
    this.tailAt = tailAt;
    this.game = game;
    this.scene = scene;
    this.models = models; // { body, leg, tail }
    this.material = material;
    this.unit = HEIGHT / MODEL_TOP; // metres per model unit
    this.list = [];
    this.pool = []; // rigs are reused: their meshes share buffers with the base models
    this.chatter = 2;
  }

  get count() {
    return this.list.length;
  }

  /** How many more rats can be spawned. */
  get room() {
    return Math.max(0, MAX - this.list.length);
  }

  /** Builds one rat: a group with the body, two legs and a tail (or the species' own limbs) as paintable meshes. */
  makeRig() {
    const { body, leg, tail } = this.models;
    const u = this.unit;
    const root = new THREE.Group();
    const lean = new THREE.Group(); // leans/recoils/falls about the feet
    root.add(lean);
    const parts = [];
    const add = (geo, x, y, z) => {
      const m = makePaintableMesh(geo, this.material);
      m.position.set(x * u, y * u, z * u);
      m.scale.setScalar(u);
      m.castShadow = geo === body;
      lean.add(m);
      parts.push(m);
      return m;
    };
    add(body, 0, 0, 0);
    if (this.limbs) {
      const limbs = this.limbs.map(([model, hip, turn, offset]) => {
        const m = add(model === 1 ? leg : tail, ...hip);
        m.rotation.order = 'ZXY'; // swing about the body's axes, whichever way the limb points
        m.rotation.y = turn;
        return { mesh: m, side: Math.sign(hip[2]), offset, outer: model === 1 };
      });
      return { root, lean, limbs, parts };
    }
    const [hx, hy, hz] = this.hip;
    const legL = add(leg, hx, hy, hz);
    const legR = add(leg, hx, hy, -hz);
    const tailMesh = add(tail, ...this.tailAt);
    return { root, lean, legL, legR, tail: tailMesh, parts };
  }

  /**
   * Poses the legs: `swing` is how far they swing (0 standing still), from
   * e.phase. `pose`: 'climb', 'hang' (riding in) or a number, how far through
   * toppling over it is.
   */
  pose(e, swing, pose = null) {
    const { rig, phase } = e;
    const falling = typeof pose === 'number';
    if (rig.limbs) {
      // Tentacles ripple one after the other, the outer pair lifting as they reach.
      for (const l of rig.limbs) {
        const a = phase + l.offset;
        l.mesh.rotation.z = falling ? -0.9 * pose : pose === 'climb' ? Math.sin(a * 2) * 0.7 : Math.sin(a) * 0.5 * swing;
        const lift = falling ? 0.7 * pose : l.outer ? Math.max(0, Math.cos(a)) * 0.35 * swing + Math.sin(phase * 0.4 + l.offset) * 0.04 : 0;
        l.mesh.rotation.x = -l.side * lift;
      }
      return;
    }
    if (falling) {
      rig.legL.rotation.z = rig.legR.rotation.z = -0.8 * pose;
      return;
    }
    if (pose === 'hang') {
      rig.legL.rotation.z = rig.legR.rotation.z = 0;
      rig.tail.rotation.y = Math.sin(phase) * 0.4;
      return;
    }
    const s = Math.sin(phase) * 0.75 * swing;
    rig.legL.rotation.z = pose === 'climb' ? 0.9 : s;
    rig.legR.rotation.z = pose === 'climb' ? -0.4 : -s;
    rig.tail.rotation.y = Math.sin(phase * 0.5 + 1) * 0.5;
    rig.tail.rotation.z = -0.25 + Math.sin(phase * 0.7) * 0.15;
  }

  spawn(pos, hp, speed) {
    const rig = this.pool.pop() || this.makeRig();
    for (const m of rig.parts) m.userData.paint.reset();
    rig.root.position.copy(pos);
    rig.root.scale.setScalar(1);
    rig.lean.rotation.set(0, 0, 0);
    this.scene.add(rig.root);
    const e = {
      rig,
      mesh: rig.root,
      pos: rig.root.position,
      baseY: pos.y, // feet height; pos.y adds the bounce
      vy: 0,
      hp,
      maxHp: hp,
      speed,
      pitch: 0.8 + Math.random() * 0.5, // squeak voice
      range: 5 + Math.random() * 6, // preferred distance from the player
      strafe: Math.random() < 0.5 ? 1 : -1,
      strafeTimer: 1 + Math.random() * 2,
      cooldown: 1.2 + Math.random() * 2,
      burst: 0,
      burstTimer: 0,
      recoil: 0,
      phase: Math.random() * 10,
      flinch: 0,
      dying: 0,
      vx: 0,
      vz: 0,
      boarded: null, // the train line it's riding in on, until the doors open
    };
    this.list.push(e);
    return e;
  }

  /** Is there nothing solid between an enemy's eyes and the player's chest? */
  canSee(e, player) {
    const steps = Math.ceil(e.pos.distanceTo(player.pos) / 0.4);
    for (let k = 1; k < steps; k++) {
      _eye.set(e.pos.x, e.baseY + 1.3, e.pos.z);
      _chest.copy(player.pos).y += 1.1;
      if (this.game.world.isSolid(_eye.lerp(_chest, k / steps))) return false;
    }
    return true;
  }

  /** Clears them all away. */
  reset() {
    for (const e of [...this.list]) this.remove(e);
  }

  /** Removes a rat without a kill (e.g. it rode a train away). */
  remove(e) {
    const i = this.list.indexOf(e);
    if (i < 0) return;
    this.unboard(e);
    this.scene.remove(e.rig.root);
    for (const m of e.rig.parts) m.userData.paint.dispose();
    this.pool.push(e.rig);
    this.list.splice(i, 1);
  }

  unboard(e) {
    if (!e.boarded) return;
    e.boarded.boarded.delete(e);
    e.boarded = null;
  }

  /**
   * The living rat whose body contains point p, or null. Sets
   * `this.headshot` if the point is in its head.
   */
  /** The rat a point is inside (pad: extra reach, for wide shots), and whether it's a headshot. */
  hitTest(p, exclude = null, pad = 0) {
    for (const e of this.list) {
      if (e.dying || exclude?.has(e)) continue;
      const dx = p.x - e.pos.x;
      const dz = p.z - e.pos.z;
      const y = p.y - e.baseY;
      const r = HIT_RADIUS + pad;
      if (y > 0.15 - pad && y < HEIGHT + pad && dx * dx + dz * dz < r * r) {
        this.headshot = y > this.species.headY;
        return e;
      }
    }
    return null;
  }

  /** Living rats within `radius` of a point (for splash damage). */
  near(p, radius) {
    return this.list.filter((e) => !e.dying && e.pos.distanceTo(p) < radius + BODY_RADIUS);
  }

  /** Splats paint onto whichever parts of the rat are near the hit. */
  paint(e, p, radius, team, amount) {
    for (const m of e.rig.parts) m.userData.paint.splat(p, radius, team, amount);
  }

  damage(e, amount) {
    if (e.dying) return;
    e.hp -= amount;
    e.flinch = 1;
    e.burst = 0; // interrupted
    _to.set(e.pos.x, e.baseY + 1, e.pos.z);
    if (e.hp <= 0) {
      e.dying = 1e-4;
      this.unboard(e);
      e.fallDir = Math.random() < 0.5 ? 1 : -1;
      sfx[this.species.voice.hurt](_to, e.pitch, true);
      this.game.onEnemyKilled(e);
    } else {
      sfx[this.species.voice.hurt](_to, e.pitch);
    }
  }

  update(dt) {
    const { player, world, trains, hangar } = this.game;
    this.chatter -= dt;
    this.clock = (this.clock || 0) + dt;
    if (this.nav) this.nav.update(player.pos.x, player.pos.y, player.pos.z);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const e = this.list[i];
      const rig = e.rig;

      if (e.dying) {
        // Topple over backwards, then shrink away.
        e.dying += dt;
        const t = Math.min(1, e.dying / 0.25);
        rig.lean.rotation.z = (Math.PI / 2) * t * t * 0.95;
        rig.lean.rotation.x = e.fallDir * 0.3 * t;
        this.pose(e, 0, t);
        if (e.dying > 0.55) rig.root.scale.setScalar(Math.max(0.01, 1 - (e.dying - 0.55) / 0.2));
        if (e.dying > 0.75) {
          this.scene.remove(rig.root);
          for (const m of rig.parts) m.userData.paint.dispose();
          this.pool.push(rig);
          this.list.splice(i, 1);
        }
        continue;
      }

      const dx = player.pos.x - e.pos.x;
      const dz = player.pos.z - e.pos.z;
      const dist = Math.max(0.001, Math.hypot(dx, dz));
      const fx = dx / dist;
      const fz = dz / dist;

      // Riding in on a train: wait (fidgeting, chattering) until the doors open.
      if (e.boarded) {
        if (e.boarded.open > 0.7 && e.boarded.state !== 'arriving') {
          this.unboard(e);
          e.cooldown = 0.8 + Math.random() * 1.5;
        } else {
          e.phase += dt * 3;
          e.pos.y = e.baseY + Math.abs(Math.sin(e.phase)) * 0.03;
          this.pose(e, 0, 'hang');
          rig.lean.rotation.z = Math.sin(e.phase * 0.5) * 0.05;
          e.mesh.rotation.y = Math.atan2(-dz, dx);
          continue;
        }
      }

      // Close to their preferred range, strafing sideways; rush in from far away.
      e.strafeTimer -= dt;
      if (e.strafeTimer <= 0) {
        e.strafe = -e.strafe;
        e.strafeTimer = 1.2 + Math.random() * 2.5;
      }
      let mx, mz;
      // Something in the way (a wall, lockers): follow the flow field round
      // through the doorways. (Checked a few times a second, not every frame.)
      let detour = false;
      const doors = trains.route(e.pos, player.pos, _door) || hangar?.route(e.pos, player.pos, _door);
      if (this.nav && !doors) {
        e.navTimer = (e.navTimer || 0) - dt;
        if (e.navTimer <= 0) {
          e.navTimer = 0.2 + Math.random() * 0.1;
          e.blocked = !this.nav.clearLine(e.pos.x, e.baseY, e.pos.z, player.pos.x, player.pos.y, player.pos.z);
          // Up behind a railing with you in sight below: some stay a while and
          // shoot over it, the rest come and find you.
          if (this.nav.railed && dist < 16 && this.canSee(e, player)) {
            if (!(e.snipeUntil > this.clock)) {
              e.snipeUntil = this.clock + 4 + Math.random() * 6;
              e.sniper = Math.random() < 0.5;
            }
            if (e.sniper) e.blocked = false;
          }
        }
        detour = e.blocked && this.nav.route(e.pos.x, e.baseY, e.pos.z, _wp) !== Infinity;
      }
      if (doors) _wp.copy(_door);
      if (detour || doors) {
        // Head for the next doorway (or the doors, getting on or off a train or a lift).
        const wx = _wp.x - e.pos.x;
        const wz = _wp.z - e.pos.z;
        const wl = Math.max(1e-3, Math.hypot(wx, wz));
        mx = wx / wl;
        mz = wz / wl;
      } else {
        const radial = dist > 16 ? 1 : THREE.MathUtils.clamp((dist - e.range) * 0.6, -0.8, 1);
        const side = dist > 16 ? 0.15 : 0.75;
        mx = fx * radial - fz * e.strafe * side;
        mz = fz * radial + fx * e.strafe * side;
      }

      // Keep a little space between rats.
      for (const o of this.list) {
        if (o === e || o.dying) continue;
        const ox = e.pos.x - o.pos.x;
        const oz = e.pos.z - o.pos.z;
        const d = Math.hypot(ox, oz);
        if (d < 1.1 && d > 1e-4) {
          mx += (ox / d) * (1.1 - d) * 2;
          mz += (oz / d) * (1.1 - d) * 2;
        }
      }
      const ml = Math.hypot(mx, mz);
      if (ml > 1) {
        mx /= ml;
        mz /= ml;
      }

      // Plant their feet while firing a burst. Player paint is slippery for rats.
      e.pos.y = e.baseY;
      const inPaint = world.ownerAt(e.pos) === TEAM.PLAYER;
      let slow = inPaint ? 0.6 : 1;
      if (world.water.length && world.waterDepth(e.pos) > 0.2) slow *= this.species.swim;
      // Stink Mist: rats choke and slow down in the gas (see clouds.js).
      if (e.stink > 0) {
        slow *= 0.5;
        e.stink -= dt;
      }
      // Wet Cement: your paint is setting on them.
      if (e.gunk > 0) {
        slow *= 1 - this.game.stats.slow;
        e.gunk -= dt;
      }
      // Foam Party: stuck to the spot.
      if (e.stuck > 0) {
        slow = 0;
        e.stuck -= dt;
      }
      // Acid Paint: your paint burns rats standing in it (ticks, so they don't flinch every frame).
      if (inPaint && this.game.stats.acid > 0) {
        e.acid = (e.acid || 0) + dt;
        if (e.acid >= 0.5) {
          e.acid -= 0.5;
          // Acid only softens: it can't take a rat below a quarter of its
          // health, and it doesn't make it flinch (so it can still shoot back).
          const floor = e.maxHp * ACID_FLOOR;
          if (e.hp > floor) e.hp = Math.max(floor, e.hp - this.game.stats.acid * 0.5);
        }
      }
      const go = e.burst > 0 ? 0.15 : 1;
      // No turning round in mid-air, or they'd land back on the edge they stepped off.
      const k = e.falling ? 0 : Math.min(1, dt * 8);
      e.vx += (mx * e.speed * slow * go - e.vx) * k;
      e.vz += (mz * e.speed * slow * go - e.vz) * k;
      const ox = e.pos.x;
      const oz = e.pos.z;
      e.pos.x += e.vx * dt;
      e.pos.z += e.vz * dt;
      world.moveCircle(e.pos, BODY_RADIUS, HEIGHT, this.species.climb, true, this.species.vaults !== false);
      const moved = Math.hypot(e.pos.x - ox, e.pos.z - oz) / Math.max(dt, 1e-4);

      // Scramble up ledges, drop off them.
      const ground = this.species.clambers
        ? world.standHeight(e.pos.x, e.pos.z, e.baseY, this.species.climb, HEIGHT)
        : world.groundHeight(e.pos.x, e.pos.z, e.baseY, this.species.climb);
      const climbing = ground > e.baseY + 0.05;
      if (ground > e.baseY) {
        e.baseY = Math.min(ground, e.baseY + this.species.climbSpeed * dt);
        e.vy = 0;
      } else if (ground < e.baseY) {
        e.vy -= GRAVITY * dt;
        e.baseY = Math.max(ground, e.baseY + e.vy * dt);
        if (e.baseY === ground) e.vy = 0;
      }
      e.falling = e.baseY > ground + 0.05;

      // Animate: scurrying legs, bounce, swishing tail, recoil and flinch.
      const stride = Math.min(1, moved / 3);
      e.phase += dt * (4 + moved * 3.2);
      this.pose(e, stride, climbing ? 'climb' : null);
      e.pos.y = e.baseY + Math.abs(Math.cos(e.phase)) * 0.06 * stride;
      e.recoil = Math.max(0, e.recoil - dt * 9);
      e.flinch = Math.max(0, e.flinch - dt * 5);
      rig.lean.rotation.z = -0.12 * stride + 0.18 * e.recoil + 0.35 * e.flinch + (climbing ? -0.35 : 0);
      rig.lean.rotation.x = Math.sin(e.phase) * 0.06 * stride;
      e.mesh.rotation.y = Math.atan2(-dz, dx);

      // Shooting: short bursts from mid range.
      e.cooldown -= dt;
      if (e.burst > 0) {
        e.burstTimer -= dt;
        if (e.burstTimer <= 0) {
          this.shoot(e, dist);
          e.burst--;
          e.burstTimer = 0.14;
        }
      } else if (e.cooldown <= 0 && dist > 2 && dist < 20 && !climbing && !detour) {
        e.burst = 2 + ((Math.random() * 2) | 0);
        e.burstTimer = 0.25; // brief aim before the first shot
        e.cooldown = 2.4 + Math.random() * 2.2;
      }

      // A nibble if you let them get too close.
      if (dist < 0.9 && Math.abs(player.pos.y - e.baseY) < 1.2) player.damage(10 * dt);

      // Now and then, a nearby rat chatters.
      if (this.chatter <= 0 && dist < 12 && Math.random() < 0.1) {
        _to.set(e.pos.x, e.baseY + 1, e.pos.z);
        sfx[this.species.voice.chatter](_to, e.pitch);
        this.chatter = 1.5 + Math.random() * 3;
      }
    }
  }

  /** Muzzle position in world space. */
  muzzle(e, out) {
    const u = this.unit;
    e.mesh.updateMatrixWorld();
    const [x, y, z] = this.muzzleAt;
    return out.set(x * u, y * u, z * u).applyMatrix4(e.rig.lean.matrixWorld);
  }

  shoot(e, dist) {
    const { player, projectiles } = this.game;
    this.muzzle(e, _from);
    // Lead the target a little, and miss a little.
    const lead = (dist / BALL_SPEED) * 0.5;
    const miss = 0.5 + dist * 0.06;
    _to.set(
      player.pos.x + player.vel.x * lead + (Math.random() - 0.5) * miss,
      player.pos.y + 0.9 + (Math.random() - 0.5) * 0.6,
      player.pos.z + player.vel.z * lead + (Math.random() - 0.5) * miss,
    );
    projectiles.spawn(TEAM.ENEMY, _from, ballistic(_from, _to, BALL_SPEED, _vel), { splatRadius: 0.5 });
    e.recoil = 1;
    sfx.enemyShoot(_from);
  }
}
