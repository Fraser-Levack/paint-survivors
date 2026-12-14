import * as THREE from 'three';
import { TEAM } from './constants.js';
import { THEIRS } from './paintColor.js';
import { sfx } from './audio.js';

// Enemy variants: two per species, tougher and stranger than the ordinary ones.
// They turn up as a run goes on (sooner for a strong build) and take a growing
// share of every pack, so there's always something that can stand up to you.
//
// Each is a kind: the species with these changes (the defaults are BASE in
// enemies.js). Models, hip, tail, muzzle and limbs are as in SPECIES.
//   intro      shown when the first one of a run arrives
//   from       threat at which they start to come (see Enemies.threat: roughly seconds)
//   most       how many can be alive at once: [to begin with, one more per this much threat]
//   chance     share of new enemies that are one (grows to double this)
//   hp, speed  multiples of an ordinary enemy's; hp also grows with threat
//   scale      size of the model; height, headY and radius (to hit) are in metres
//   range      how far from you it likes to be: [least, extra at random]
//   weave      how much it strafes as it closes in
//   weight     how hard it is to knock back or make flinch
//   turn       how fast it can turn round (radians/s); the rest turn instantly
//   guard      a shield in front: { from, to (heights), leak (share of damage let through) }
//   gun        changes to the ordinary burst-firing gun (GUN in enemies.js)
//   attack     or one of the ATTACKS below instead (the pufferfish's uses its gun too)
//   spinner    a part that spins as it fires: [model, position]
//   ward       puts force fields on others near it, and itself: { reach, most, share (of their health), own (likewise) }
//   xp         gem value, as a multiple
export const VARIANTS = {
  rat: [
    {
      id: 'binlid',
      name: 'Bin Lid Rat',
      intro: 'Bin Lid Rats! Aim for the head, or get behind them',
      models: ['rat_heavy', 'rat_heavy_leg', 'rat_tail'],
      fur: '#5e4a3e',
      from: 80,
      most: [3, 35],
      chance: 0.18,
      hp: 9,
      speed: 0.75,
      scale: 1.15,
      height: 1.58,
      headY: 1.13,
      radius: 0.56,
      hip: [-0.3, 5.5, 1.7],
      tail: [-3.4, 5.4, 0],
      muzzle: [7.9, 8.35, -3.5],
      range: [3, 2],
      weight: 4,
      turn: 2.1,
      guard: { from: 0.2, to: 1.13, leak: 0.04 },
      // A blunderbuss: two blasts of birdshot that stings up close and doesn't carry.
      gun: { burst: [2, 0], gap: 0.35, pellets: 9, spread: 1.7, speed: 22, damage: 1.5, size: 0.5, splat: 0.22, life: 0.6, windup: 0.35, rest: [1.7, 0.8], reach: 10, hold: 0.4, steady: true },
      xp: 3,
    },
    {
      id: 'sniper',
      name: 'Sniper Rat',
      intro: 'Sniper Rats! Dodge when the laser turns bright',
      models: ['rat_sniper', 'rat_leg', 'rat_tail'],
      fur: '#7c7068',
      from: 180,
      most: [2, 75],
      chance: 0.12,
      hp: 3.5,
      muzzle: [13.1, 8.4, -0.1],
      range: [20, 10],
      attack: 'snipe',
      xp: 2,
    },
  ],
  fish: [
    {
      id: 'piranha',
      name: 'Piranha',
      intro: 'Piranhas! Take cover when the barrels spin',
      models: ['fish_piranha', 'fish_piranha_leg', 'fish_piranha_tail'],
      spinner: ['fish_piranha_barrels', [5.5, 5.2, 0]],
      fur: '#4e6272',
      from: 80,
      most: [3, 40],
      chance: 0.17,
      hp: 6,
      speed: 0.9,
      scale: 1.1,
      height: 1.48,
      headY: 0.79,
      radius: 0.46,
      muzzle: [9.1, 5.2, 0],
      range: [9, 6],
      weight: 2,
      gun: { burst: [22, 12], gap: 0.05, spread: 1.15, speed: 28, damage: 3, size: 0.75, splat: 0.3, windup: 0.5, rest: [2.6, 0.9], reach: 32, hold: 0.5, steady: true },
      xp: 2,
    },
    {
      id: 'puffer',
      name: 'Pufferfish',
      intro: "Pufferfish! They're faster than you: pop them first",
      models: ['fish_puffer', 'fish_puffer_leg', 'fish_puffer_tail'],
      fur: '#c9974a',
      from: 170,
      most: [3, 40],
      chance: 0.15,
      hp: 6,
      speed: 1.6, // and faster still once it has seen you: see ATTACKS.swell
      weight: 3,
      scale: 0.95,
      height: 1.02,
      headY: 0.75,
      radius: 0.5,
      tail: [-3.9, 5.6, 0],
      range: [0, 0],
      weave: 0.3, // straight at you, more or less
      attack: 'swell',
      xp: 2,
      muzzle: [5, 6, 0],
      gun: { pellets: 3, spread: 1.3, speed: 30, damage: 5, shot: 'shard', size: 1.6, splat: 0.3, rest: [1, 0.8], reach: 28 },
    },
  ],
  alien: [
    {
      id: 'laser',
      name: 'Laser Alien',
      intro: 'Laser Aliens! Keep moving: the beam chases you',
      models: ['alien_laser', 'alien_laser_leg', 'alien_laser_leg_in'],
      fur: '#2e8fa3',
      from: 80,
      most: [2, 75],
      chance: 0.15,
      hp: 6,
      speed: 0.9,
      scale: 1.05,
      height: 1.42,
      headY: 0.82,
      muzzle: [9.6, 6.35, 0],
      range: [12, 8],
      weight: 1.5,
      attack: 'laser',
      xp: 2,
    },
    {
      id: 'warden',
      name: 'Warden',
      intro: 'Wardens! They shield the others, so splat them first',
      models: ['alien_warden', 'alien_laser_leg', 'alien_laser_leg_in'],
      limbs: [], // it hovers, so the legs go unused
      fur: '#8fc9a0',
      from: 180,
      most: [1, 140],
      chance: 0.1,
      hp: 7,
      speed: 0.75,
      scale: 1.2,
      height: 1.68,
      headY: 1.0,
      radius: 0.46,
      muzzle: [3.2, 13.6, -3.2],
      range: [13, 5],
      weight: 2,
      hovers: true,
      ward: { reach: 14, most: 10, share: 2.5, own: 1 },
      gun: { burst: [3, 0], gap: 0.22, speed: 22, damage: 9, shot: 'glob', size: 1.9, splat: 0.9, spread: 0.8, windup: 0.4, rest: [1.8, 0.8], reach: 34, hold: 0.4, steady: true },
      xp: 4,
    },
  ],
};

/** Every model a species (by its key in SPECIES) needs: its own and its variants'. */
export function enemyModels(species, key) {
  return [...species.models, ...VARIANTS[key].flatMap((v) => [...v.models, ...(v.spinner ? [v.spinner[0]] : [])])];
}

// ---- Beams and force fields, drawn afresh every frame

/**
 * Meshes asked for afresh each frame: next() hands them out, and any not asked
 * for by end() are hidden. So nothing has to remember to clear up after an
 * enemy that gets splatted halfway through something.
 */
class Redrawn {
  constructor(scene, make) {
    this.scene = scene;
    this.make = make;
    this.list = [];
    this.n = 0;
  }

  next() {
    let m = this.list[this.n];
    if (!m) {
      m = this.make();
      this.list.push(m);
      this.scene.add(m);
    }
    this.n++;
    m.visible = true;
    return m;
  }

  end() {
    for (let i = this.n; i < this.list.length; i++) this.list[i].visible = false;
    this.n = 0;
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const RAY = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
const BUBBLE = new THREE.SphereGeometry(1, 24, 16);
const VIOLET = new THREE.Color('#a94dff');
const PALE = new THREE.Color('#f0dcff');
const MAX_BUBBLES = 200;
const _dir = new THREE.Vector3();
const _matrix = new THREE.Matrix4();

export class Rays {
  constructor(scene) {
    this.rays = new Redrawn(scene, () => {
      const m = new THREE.Mesh(RAY, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
      m.renderOrder = 3;
      return m;
    });
    // Bubbles you see mostly by their rims. There can be one on most of the
    // crowd, so they're all drawn at once.
    const material = new THREE.ShaderMaterial({
      uniforms: { color: { value: VIOLET } },
      vertexShader: `
        attribute vec2 look;
        varying vec2 vLook;
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * (normal / vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2])));
          vV = normalize(-p.xyz);
          vLook = look;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying vec2 vLook; // strength, flash
        varying vec3 vN;
        varying vec3 vV;
        void main() {
          float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
          gl_FragColor = vec4(mix(color, vec3(1.0), vLook.y * 0.6), (0.07 + rim * 0.75) * vLook.x + vLook.y * 0.25);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BUBBLES * 2), 2);
    this.look.setUsage(THREE.DynamicDrawUsage);
    this.bubbles = new THREE.InstancedMesh(BUBBLE.clone().setAttribute('look', this.look), material, MAX_BUBBLES);
    this.bubbles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.bubbles.frustumCulled = false;
    this.bubbles.renderOrder = 3;
    this.bubbles.count = 0;
    this.bubbles.visible = false;
    this.n = 0;
    scene.add(this.bubbles);
  }

  ray(from, to, width, opacity, color = VIOLET) {
    _dir.subVectors(to, from);
    const len = _dir.length();
    if (len < 0.05) return;
    const m = this.rays.next();
    m.position.copy(from).addScaledVector(_dir, 0.5);
    m.quaternion.setFromUnitVectors(UP, _dir.divideScalar(len));
    m.scale.set(width, len, width);
    m.material.color.copy(color);
    m.material.opacity = opacity;
  }

  bubble(x, y, z, r, height, strength, flash) {
    if (this.n === MAX_BUBBLES) return;
    this.bubbles.setMatrixAt(this.n, _matrix.makeScale(r, height, r).setPosition(x, y, z));
    this.look.setXY(this.n++, strength, flash);
  }

  end() {
    this.rays.end();
    const { bubbles } = this;
    bubbles.count = this.n;
    bubbles.visible = this.n > 0;
    bubbles.instanceMatrix.needsUpdate = this.look.needsUpdate = this.n > 0;
    this.n = 0;
  }
}

// ---- Special attacks
//
// Each has update(foes, e, dt, at), called every frame once the enemy has moved,
// where `at` is { dist, clear } (clear: it isn't climbing or going round
// something). It sets e.hold, how much of its speed it keeps meanwhile.
// interrupt(e) is called when it's hurt.

const _from = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _hit = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _floor = new THREE.Vector3();

const SNIPE_TRACK = 0.75; // seconds the sight follows you
const SNIPE_LOCK = 0.28; // then it holds still this long before the shot: time to move
const SNIPE_SPEED = 80;
const SNIPE_DAMAGE = 25;
const SNIPE_REACH = 55;

const LASER_CHARGE = 0.7;
const LASER_FIRE = 2.2;
const LASER_REACH = 40;
const LASER_CHASE = 5; // m/s the beam's aim can follow you at: slower than you run
const LASER_TICK = 0.15;
const LASER_START = 34; // it only starts from this close
const LASER_DAMAGE = 5.5; // per tick

const LOOK_EVERY = 0.12; // seconds between checks for a clear line to you while charging

const RUSH_AT = 18; // metres from you that it breaks into a sprint, if it can see you
const RUSH = 1.3; // how much faster that is
const SWELL_AT = 3.6; // metres from you
const SWELL_TIME = 0.6;
const SWELL_SIZE = 0.6; // how much bigger it gets
const BURST_RADIUS = 4.2;
const BURST_DAMAGE = 45; // right next to it
const BURST_BALLS = 24;

/** Where the player's chest is. */
const chest = (player, out) => out.copy(player.pos).setY(player.pos.y + 1.1);

/** Stops charging up, and waits a while before trying again. */
function standDown(e, rest) {
  e.charge = 0;
  e.cooldown = rest;
}

/** Can it still see you? (Checked now and then while charging up, as it's a long way to look.) */
function lostSight(foes, e, dt) {
  e.look -= dt;
  if (e.look > 0) return false;
  e.look = LOOK_EVERY;
  return !foes.canSee(e, foes.game.player);
}

/** Follows the line from a through b until it hits something. Puts where in `out`; returns true if that was the player. */
function trace(game, a, b, reach, out) {
  _dir.subVectors(b, a).normalize();
  _prev.copy(a);
  for (let t = 0.2; t < reach; t += 0.2) {
    out.copy(a).addScaledVector(_dir, t);
    if (game.player.hitTest(out)) return true;
    if (game.world.isSolid(out)) {
      // Find the surface, so the splat lands on it.
      for (let i = 0; i < 4; i++) {
        _mid.lerpVectors(_prev, out, 0.5);
        (game.world.isSolid(_mid) ? out : _prev).copy(_mid);
      }
      return false;
    }
    _prev.copy(out);
  }
  return false;
}

export const ATTACKS = {
  /** Sniper Rat: a laser sight finds you, holds still, brightens, and then the shot comes down it. */
  snipe: {
    update(foes, e, dt, { dist, clear }) {
      const { game } = foes;
      const { player } = game;
      if (!e.charge) {
        if (e.cooldown > 0 || !clear || dist < 3 || dist > SNIPE_REACH) return;
        if (!foes.canSee(e, player)) {
          e.cooldown = 0.4;
          return;
        }
        sfx.charge(e.pos, SNIPE_TRACK + SNIPE_LOCK);
      }
      e.charge += dt;
      e.hold = 0;
      foes.muzzle(e, _from);
      const locked = e.charge > SNIPE_TRACK;
      if (!locked) {
        chest(player, e.aim);
        if (!clear || lostSight(foes, e, dt)) return standDown(e, 0.4);
      }
      trace(game, _from, e.aim, SNIPE_REACH + 4, _hit);
      if (locked) foes.rays.ray(_from, _hit, 0.022, 0.95, PALE);
      else foes.rays.ray(_from, _hit, 0.011, 0.35 + 0.35 * (e.charge / SNIPE_TRACK));
      if (e.charge < SNIPE_TRACK + SNIPE_LOCK) return;
      _vel.subVectors(e.aim, _from).setLength(SNIPE_SPEED);
      game.projectiles.spawn(TEAM.ENEMY, _from, _vel, { kind: 'needle', size: 1.6, damage: SNIPE_DAMAGE, splatRadius: 0.8, gravity: 0 });
      sfx.enemySnipe(_from);
      e.recoil = 1.6;
      standDown(e, 1.3 + Math.random() * 1.2);
    },
    // Hitting one puts it off its aim, but once it's locked on it will fire.
    interrupt(e) {
      if (e.charge && e.charge < SNIPE_TRACK) standDown(e, 0.5 + Math.random() * 0.5);
    },
  },

  /** Laser Alien: charges up, then holds a beam on you that can't quite turn as fast as you run. */
  laser: {
    update(foes, e, dt, { dist, clear }) {
      const { game } = foes;
      const { player, world } = game;
      if (!e.charge) {
        if (e.cooldown > 0 || !clear || dist < 2 || dist > LASER_START) return;
        if (!foes.canSee(e, player)) {
          e.cooldown = 0.4;
          return;
        }
        sfx.charge(e.pos, LASER_CHARGE);
      }
      e.charge += dt;
      foes.muzzle(e, _from);
      if (e.charge < LASER_CHARGE) {
        e.hold = 0.4;
        chest(player, e.aim);
        if (!clear || lostSight(foes, e, dt)) return standDown(e, 0.4);
        const k = e.charge / LASER_CHARGE;
        trace(game, _from, e.aim, LASER_REACH, _hit);
        foes.rays.ray(_from, _hit, 0.012, 0.2 + 0.4 * k);
        foes.rays.bubble(_from.x, _from.y, _from.z, 0.05 + 0.13 * k, 0.05 + 0.13 * k, 1, k);
        return;
      }
      e.hold = 0.12;
      chest(player, _aim).sub(e.aim);
      const gap = _aim.length();
      if (gap > 1e-3) e.aim.addScaledVector(_aim, Math.min(1, (LASER_CHASE * dt) / gap));
      const onYou = trace(game, _from, e.aim, LASER_REACH, _hit);
      const flicker = 0.85 + Math.random() * 0.3;
      foes.rays.ray(_from, _hit, 0.085 * flicker, 0.45);
      foes.rays.ray(_from, _hit, 0.035 * flicker, 1, PALE);
      e.tick -= dt;
      if (e.tick <= 0) {
        e.tick = LASER_TICK;
        e.recoil = 0.25;
        sfx.laser(_from);
        _vel.subVectors(_hit, _from).normalize();
        if (onYou) game.hurtPlayer(LASER_DAMAGE, _hit, _vel);
        else if (world.isSolid(_hit)) {
          world.splat(_hit, 0.4, TEAM.ENEMY, _vel);
          game.particles.burst(_hit, THEIRS, 5, 3, TEAM.ENEMY, world.floorBelow(_hit.x, _hit.y + 0.05, _hit.z));
        }
      }
      if (e.charge > LASER_CHARGE + LASER_FIRE) standDown(e, 1.3 + Math.random() * 1.2);
    },
    // Once it's halfway charged there's no stopping it.
    interrupt(e) {
      if (e.charge && e.charge < LASER_CHARGE / 2) standDown(e, 0.4 + Math.random() * 0.4);
    },
  },

  /** Pufferfish: shrieks and sprints at you, spitting spines, then swells up and bursts. Splat it first and it doesn't. */
  swell: {
    update(foes, e, dt, { dist, clear }) {
      const { game } = foes;
      const { player, world } = game;
      const level = Math.abs(player.pos.y - e.baseY) < 1.4;
      if (!e.charge) {
        e.look -= dt;
        if (!e.rush && dist < RUSH_AT && e.look <= 0) {
          e.look = LOOK_EVERY;
          e.rush = foes.canSee(e, player);
          if (e.rush) sfx.shriek(e.pos, e.pitch);
        }
        if (e.rush) {
          e.hold = RUSH;
          e.swell = 1.06 + Math.sin(foes.clock * 24 + e.pitch * 9) * 0.06; // barely holding it in
        }
        if (!clear) return;
        if (dist > SWELL_AT || !level) {
          const { gun } = e.kind;
          if (e.cooldown > 0 || dist < 5 || dist > gun.reach || !foes.canSee(e, player)) return;
          foes.shoot(e, dist);
          e.cooldown = gun.rest[0] + Math.random() * gun.rest[1];
          return;
        }
        sfx.swell(e.pos, SWELL_TIME);
      }
      e.charge += dt;
      e.hold = 0.6; // it keeps coming
      const k = Math.min(1, e.charge / SWELL_TIME);
      e.swell = 1 + SWELL_SIZE * k * k + Math.sin(e.charge * 55) * 0.03 * k;
      if (k < 1) return;

      // Bang. (It goes without counting as a kill: no gem for letting it.)
      _from.set(e.pos.x, e.baseY + 0.6, e.pos.z);
      _floor.set(e.pos.x, e.baseY, e.pos.z);
      foes.remove(e);
      world.splat(_floor, 2.2, TEAM.ENEMY, null, 1.6);
      game.particles.burst(_from, THEIRS, 60, 9, TEAM.ENEMY, _floor.y);
      game.effects.ring(_floor.x, _floor.y + 0.06, _floor.z, BURST_RADIUS, THEIRS);
      sfx.splat(_from, true);
      sfx.burst(_from);
      for (let i = 0; i < BURST_BALLS; i++) {
        const a = ((i + Math.random() * 0.5) / BURST_BALLS) * Math.PI * 2;
        _vel.set(Math.cos(a) * 11, 2 + Math.random() * 3, Math.sin(a) * 11);
        game.projectiles.spawn(TEAM.ENEMY, _from, _vel, { damage: 1, splatRadius: 0.45 });
      }
      if (level && dist < BURST_RADIUS) {
        _vel.subVectors(player.pos, _from).normalize();
        game.hurtPlayer(BURST_DAMAGE * (1 - 0.6 * (dist / BURST_RADIUS)), player.pos, _vel);
      }
    },
  },
};
