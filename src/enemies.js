import * as THREE from 'three';
import { makePaintableMesh } from './assets.js';
import { buildLods, useLods } from './lod.js';
import { GRAVITY, TEAM } from './constants.js';
import { THEIRS } from './paintColor.js';
import { sfx } from './audio.js';
import { NavGrid } from './nav.js';
import { ATTACKS, Rays, VARIANTS } from './variants.js';

// Armed critters: upright, with little paintball guns. They keep their
// distance, strafe, and fire short bursts. Each level picks a species (tunnel
// rats, rabid pool fish, aliens); they share one rig and one set of behaviours.
// Later in a run, tougher variants of the species join in (see variants.js).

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
const BODY_RADIUS = 0.38;

// Attachment points in model units (see models/rat*.irsm).
const HIP = [-0.3, 5.5, 1.2];
const TAIL = [-2.0, 5.0, 0];
const MUZZLE = [7.8, 8.15, 0];
const MODEL_TOP = 14.4;
// Rats alive at once: at first, at most, and the threat it takes to make room for
// one more. (What limits it is drawing them: see lod.js.)
const CROWD = [45, 100, 9];
const SHADOW_REACH = 22; // further off than this, you can't tell they have no shadow

// An ordinary enemy. Variants are changes to this (see the list in variants.js).
const BASE = {
  hp: 1,
  speed: 1,
  scale: 1,
  height: HEIGHT,
  radius: 0.42,
  range: [5, 6],
  weave: 0.75,
  weight: 1,
  xp: 1,
};

// The ordinary gun: bursts of `burst` shots (least, extra at random), `gap`
// seconds apart, after a brief aim (`windup`), with `rest` seconds in between.
const GUN = {
  burst: [2, 1],
  gap: 0.14,
  windup: 0.25,
  rest: [2.4, 2.2],
  reach: 20,
  pellets: 1,
  spread: 1, // how badly it misses
  speed: 19,
  damage: 6, // per ball
  size: 1,
  splat: 0.5,
  shot: 'ball',
  hold: 0.15, // share of its speed it keeps while firing
  steady: false, // true if being hit doesn't interrupt it
};

const THREAT_PER_LEVEL = 3; // seconds each of your levels brings variants forward by
const TOUGHEN = 200; // threat it takes for a variant's health to double (on top of everyone's growing)
const WARD_FILL = 0.8; // seconds for a force field to fill up
const WARD_REST = 1.6; // seconds after a hit before it starts to

const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _wp = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _chest = new THREE.Vector3();
const _door = new THREE.Vector3();
const _orb = new THREE.Vector3();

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
    this.ordinary = { ...BASE, muzzle: MUZZLE, limbs: null, hip: HIP, tail: TAIL, ...this.species, id: species };
    this.variants = VARIANTS[species].map((v) => ({ ...this.ordinary, ...v }));
    for (const kind of [this.ordinary, ...this.variants]) {
      kind.gun = { ...GUN, ...kind.gun };
      kind.unit = (HEIGHT / MODEL_TOP) * kind.scale; // metres per model unit
      kind.furColor = new THREE.Color(kind.fur);
      kind.geo = kind.models.map((name) => models[name]); // body, leg, tail
      if (kind.spinner) kind.geo.push(models[kind.spinner[0]]);
      for (const geo of kind.geo) buildLods(geo); // worked out now, not when the first one walks in
      kind.pool = []; // rigs are reused: their meshes share buffers with the base models
    }
    this.game = game;
    this.scene = scene;
    this.material = material;
    this.rays = new Rays(scene);
    this.seen = new Set(); // variants you've met this run
    this.list = [];
    this.chatter = 2;
  }

  get count() {
    return this.list.length;
  }

  /** How many more rats can be spawned. */
  get room() {
    const [least, most, per] = CROWD;
    const max = Math.min(most, least + Math.floor(Math.max(0, this.threat - 150) / per));
    return Math.max(0, max - this.list.length);
  }

  /** Builds one rat: a group with the body, two legs and a tail (or the species' own limbs) as paintable meshes. */
  makeRig(kind) {
    const [body, leg, tail, barrels] = kind.geo;
    const u = kind.unit;
    const root = new THREE.Group();
    const lean = new THREE.Group(); // leans/recoils/falls about the feet
    root.add(lean);
    const parts = [];
    const add = (geo, x, y, z) => {
      const m = makePaintableMesh(geo, this.material);
      m.position.set(x * u, y * u, z * u);
      m.scale.setScalar(u);
      useLods(m, geo);
      m.userData.lodScale = body.boundingSphere.radius / geo.boundingSphere.radius;
      m.castShadow = geo === body;
      lean.add(m);
      parts.push(m);
      return m;
    };
    add(body, 0, 0, 0);
    const spinner = barrels ? add(barrels, ...kind.spinner[1]) : null;
    if (kind.limbs) {
      const limbs = kind.limbs.map(([model, hip, turn, offset]) => {
        const m = add(model === 1 ? leg : tail, ...hip);
        m.rotation.order = 'ZXY'; // swing about the body's axes, whichever way the limb points
        m.rotation.y = turn;
        return { mesh: m, side: Math.sign(hip[2]), offset, outer: model === 1 };
      });
      return { root, lean, limbs, spinner, parts };
    }
    const [hx, hy, hz] = kind.hip;
    const legL = add(leg, hx, hy, hz);
    const legR = add(leg, hx, hy, -hz);
    const tailMesh = add(tail, ...kind.tail);
    return { root, lean, legL, legR, tail: tailMesh, spinner, parts };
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

  /** How dangerous things should be by now: seconds into the run, brought forward by your level. */
  get threat() {
    return this.game.time + (this.game.level - 1) * THREAT_PER_LEVEL;
  }

  /** Which kind the next enemy is: ordinary to begin with, then more and more variants. */
  pickKind() {
    const { threat } = this;
    let roll = Math.random();
    for (const v of this.variants) {
      const over = threat - v.from;
      if (over < 0) continue;
      if (!this.seen.has(v)) return v; // the first one comes as soon as it can
      const chance = v.chance * Math.min(2, 1 + over / 300);
      if (roll < chance) {
        const alive = this.list.filter((e) => e.kind === v && !e.dying).length;
        return alive < v.most[0] + Math.floor(over / v.most[1]) ? v : this.ordinary;
      }
      roll -= chance;
    }
    return this.ordinary;
  }

  /**
   * A new enemy, as tough and fast as the time calls for. Everything that brings
   * enemies in (packs, trains, saucers, the lift) comes through here. `kind`
   * picks one; otherwise it depends how the run's going.
   */
  recruit(pos, kind = this.pickKind()) {
    const { time, hud } = this.game;
    if (kind.intro && !this.seen.has(kind)) {
      this.seen.add(kind);
      hud.toast(kind.intro, 'foe');
    }
    const grown = kind.from ? 1 + Math.max(0, this.threat - kind.from) / TOUGHEN : 1;
    const hp = (2 + Math.floor(time / 45)) * kind.hp * grown;
    const speed = Math.min(5.4, 3.4 + time * 0.01) * (0.85 + Math.random() * 0.3) * kind.speed;
    return this.spawn(pos, hp, speed, kind);
  }

  spawn(pos, hp, speed, kind = this.ordinary) {
    const rig = kind.pool.pop() || this.makeRig(kind);
    for (const m of rig.parts) m.userData.paint.reset();
    rig.root.position.copy(pos);
    rig.root.scale.setScalar(1);
    rig.lean.rotation.set(0, 0, 0);
    rig.lean.scale.setScalar(1);
    this.scene.add(rig.root);
    const e = {
      kind,
      rig,
      mesh: rig.root,
      pos: rig.root.position,
      baseY: pos.y, // feet height; pos.y adds the bounce
      vy: 0,
      hp,
      maxHp: hp,
      speed,
      pitch: 0.8 + Math.random() * 0.5, // squeak voice
      range: kind.range[0] + Math.random() * kind.range[1], // preferred distance from the player
      facing: null, // which way it's turned (radians)
      hold: 1, // share of its speed it keeps while attacking
      charge: 0, // seconds into a special attack
      aim: new THREE.Vector3(), // where that's aimed
      tick: 0, // until a laser next does damage
      look: 0, // until it next checks it can still see you, while it charges up
      swell: 1, // how big a pufferfish has got
      rush: false, // whether it has seen you and is sprinting
      spin: 0, // how fast its barrels are going
      shield: 0, // force field left (see ward)
      shieldMax: 0,
      shieldRest: 0, // seconds until it starts to refill
      shieldFlash: 0,
      warded: 0, // seconds until it starts to fade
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
    this.seen.clear();
    this.rays.end();
  }

  /** Removes a rat without a kill (e.g. it rode a train away). */
  remove(e) {
    const i = this.list.indexOf(e);
    if (i < 0) return;
    this.unboard(e);
    this.scene.remove(e.rig.root);
    for (const m of e.rig.parts) m.userData.paint.dispose();
    e.kind.pool.push(e.rig);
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
      const r = e.kind.radius * e.swell + pad;
      if (y > 0.15 - pad && y < e.kind.height * e.swell + pad && dx * dx + dz * dz < r * r) {
        this.headshot = y > e.kind.headY * e.swell;
        return e;
      }
    }
    return null;
  }

  /** Living rats within `radius` of a point (for splash damage). */
  near(p, radius) {
    return this.list.filter((e) => !e.dying && e.pos.distanceTo(p) < radius + BODY_RADIUS);
  }

  /**
   * The share of a hit's damage that gets past a shield carried in front, for a
   * hit at height `y` (world) travelling along `dir`.
   */
  guard(e, y, dir) {
    const { guard } = e.kind;
    if (!guard || e.facing === null) return 1;
    const h = y - e.baseY;
    if (h < guard.from || h > guard.to) return 1;
    const flat = Math.hypot(dir.x, dir.z) || 1;
    const into = (dir.z * Math.sin(e.facing) - dir.x * Math.cos(e.facing)) / flat; // 1: straight at its front
    return into > 0.35 ? guard.leak : 1;
  }

  /** Knocks an enemy along. Big ones don't go far. */
  shove(e, x, z) {
    e.vx += x / e.kind.weight;
    e.vz += z / e.kind.weight;
  }

  /** Splats paint onto whichever parts of the rat are near the hit. */
  paint(e, p, radius, team, amount) {
    for (const m of e.rig.parts) m.userData.paint.splat(p, radius, team, amount);
  }

  damage(e, amount) {
    if (e.dying) return;
    _to.set(e.pos.x, e.baseY + 1, e.pos.z);
    if (e.shield > 0) {
      // The force field takes it, or as much as it can.
      const soaked = Math.min(e.shield, amount);
      e.shield -= soaked;
      amount -= soaked;
      e.shieldRest = WARD_REST;
      e.shieldFlash = 1;
      if (e.shield <= 0) {
        this.game.particles.burst(_to, THEIRS, 24, 5, -1, e.baseY);
        sfx.shieldBreak(_to);
      } else sfx.shieldHit(_to);
      if (amount <= 0) return;
    }
    e.hp -= amount;
    e.flinch = 1 / e.kind.weight;
    if (!e.kind.gun.steady) e.burst = 0; // interrupted
    ATTACKS[e.kind.attack]?.interrupt?.(e);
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
    this.ward(dt);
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
        rig.lean.scale.setScalar(THREE.MathUtils.lerp(e.swell, 1, t));
        if (e.dying > 0.55) rig.root.scale.setScalar(Math.max(0.01, 1 - (e.dying - 0.55) / 0.2));
        if (e.dying > 0.75) {
          this.scene.remove(rig.root);
          for (const m of rig.parts) m.userData.paint.dispose();
          e.kind.pool.push(rig);
          this.list.splice(i, 1);
        }
        continue;
      }

      const dx = player.pos.x - e.pos.x;
      const dz = player.pos.z - e.pos.z;
      const dist = Math.max(0.001, Math.hypot(dx, dz));
      e.rig.parts[0].castShadow = dist < SHADOW_REACH;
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
          this.face(e, Math.atan2(-dz, dx), Infinity);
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
        const far = dist > Math.max(16, e.range + 3);
        const radial = far ? 1 : THREE.MathUtils.clamp((dist - e.range) * 0.6, -0.8, 1);
        const side = far ? 0.15 : e.kind.weave;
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
          if (e.hp > floor && e.shield <= 0) e.hp = Math.max(floor, e.hp - this.game.stats.acid * 0.5);
        }
      }
      const go = e.burst > 0 ? e.kind.gun.hold : e.hold;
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
      const bob = e.kind.hovers ? 0.06 + Math.sin(this.clock * 2.2 + e.pitch * 9) * 0.05 : Math.abs(Math.cos(e.phase)) * 0.06 * stride;
      e.pos.y = e.baseY + bob;
      e.recoil = Math.max(0, e.recoil - dt * 9);
      e.flinch = Math.max(0, e.flinch - dt * 5);
      rig.lean.rotation.z = -0.12 * stride + 0.18 * e.recoil + 0.35 * e.flinch + (climbing ? -0.35 : 0);
      rig.lean.rotation.x = Math.sin(e.phase) * 0.06 * stride;
      const off = this.face(e, Math.atan2(-dz, dx), dt);

      // Attacking: something special, or short bursts from mid range.
      e.cooldown -= dt;
      const { gun, attack } = e.kind;
      if (attack) {
        e.hold = 1;
        ATTACKS[attack].update(this, e, dt, { dist, clear: !climbing && !detour });
        if (!rig.root.parent) continue; // it burst
        rig.lean.scale.setScalar(e.swell);
      } else if (e.burst > 0) {
        e.burstTimer -= dt;
        if (e.burstTimer <= 0) {
          this.shoot(e, dist);
          e.burst--;
          e.burstTimer = gun.gap;
        }
      } else if (e.cooldown <= 0 && dist > 2 && dist < gun.reach && !climbing && !detour && off < 0.5) {
        e.burst = gun.burst[0] + Math.floor(Math.random() * (gun.burst[1] + 1));
        e.burstTimer = gun.windup; // brief aim before the first shot
        e.cooldown = gun.rest[0] + Math.random() * gun.rest[1];
        if (rig.spinner) sfx.spinUp(e.pos, gun.windup);
      }
      if (rig.spinner) {
        e.spin += ((e.burst > 0 ? 26 : 0) - e.spin) * Math.min(1, dt * 4);
        rig.spinner.rotation.x += e.spin * dt;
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
    this.drawShields(dt);
    this.rays.end();
  }

  /** Turns towards an angle, as fast as it can. Returns how far off it still is. */
  face(e, angle, dt) {
    const { turn } = e.kind;
    if (!turn || e.facing === null || dt === Infinity) e.facing = angle;
    else {
      const left = Math.atan2(Math.sin(angle - e.facing), Math.cos(angle - e.facing));
      e.facing += THREE.MathUtils.clamp(left, -turn * dt, turn * dt);
    }
    e.mesh.rotation.y = e.facing;
    return Math.abs(Math.atan2(Math.sin(angle - e.facing), Math.cos(angle - e.facing)));
  }

  /** Wardens keep force fields up on themselves and the nearest few others. Without one, they fade. */
  ward(dt) {
    for (const w of this.list) {
      const { ward } = w.kind;
      if (!ward || w.dying || w.boarded) continue;
      this.muzzle(w, _orb);
      w.warded = 0.25;
      w.shieldMax = w.maxHp * ward.own;
      const near = this.list
        .filter((e) => !e.kind.ward && !e.dying && !e.boarded && e.pos.distanceTo(w.pos) < ward.reach)
        .sort((a, b) => a.pos.distanceToSquared(w.pos) - b.pos.distanceToSquared(w.pos));
      for (const e of near.slice(0, ward.most)) {
        e.warded = 0.25;
        e.shieldMax = e.maxHp * ward.share;
        _to.set(e.pos.x, e.baseY + e.kind.height * 0.6, e.pos.z);
        this.rays.ray(_orb, _to, 0.014, 0.3); // so you can see whose doing it is
      }
    }
    for (const e of this.list) {
      if (e.dying || !e.shieldMax) continue;
      e.shieldRest -= dt;
      e.warded -= dt;
      if (e.warded <= 0) e.shield = Math.max(0, e.shield - (e.shieldMax * dt) / 0.4);
      else if (e.shieldRest <= 0) e.shield = Math.min(e.shieldMax, e.shield + (e.shieldMax * dt) / WARD_FILL);
    }
  }

  drawShields(dt) {
    for (const e of this.list) {
      e.shieldFlash = Math.max(0, e.shieldFlash - dt * 5);
      if (e.shield <= 0 || e.dying) continue;
      const h = e.kind.height;
      this.rays.bubble(e.pos.x, e.baseY + h * 0.52, e.pos.z, h * 0.56, h * 0.66, 0.35 + 0.65 * (e.shield / e.shieldMax), e.shieldFlash);
    }
  }

  /** Muzzle position in world space. */
  muzzle(e, out) {
    const u = e.kind.unit;
    e.mesh.updateMatrixWorld();
    const [x, y, z] = e.kind.muzzle;
    out.set(x * u, y * u, z * u).applyMatrix4(e.rig.lean.matrixWorld);
    // Up against a wall, a long barrel would poke through it.
    if (this.game.world.isSolid(out)) out.set(e.pos.x, out.y, e.pos.z);
    return out;
  }

  shoot(e, dist) {
    const { player, projectiles } = this.game;
    const { gun } = e.kind;
    this.muzzle(e, _from);
    // Lead the target a little, and miss a little.
    const lead = (dist / gun.speed) * 0.5;
    const miss = (0.5 + dist * 0.06) * gun.spread;
    for (let i = 0; i < gun.pellets; i++) {
      _to.set(
        player.pos.x + player.vel.x * lead + (Math.random() - 0.5) * miss,
        player.pos.y + 0.9 + (Math.random() - 0.5) * 0.6 * gun.spread,
        player.pos.z + player.vel.z * lead + (Math.random() - 0.5) * miss,
      );
      projectiles.spawn(TEAM.ENEMY, _from, ballistic(_from, _to, gun.speed, _vel), {
        kind: gun.shot,
        size: gun.size,
        damage: gun.damage,
        splatRadius: gun.splat,
        maxLife: gun.life,
      });
    }
    e.recoil = gun.gap < 0.1 ? 0.3 : 1; // rapid fire judders rather than kicks
    if (gun.pellets > 1) sfx.enemyBlast(_from);
    else sfx.enemyShoot(_from);
  }
}
