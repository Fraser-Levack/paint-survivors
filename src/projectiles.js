import * as THREE from 'three';
import { GRAVITY, TEAM } from './constants.js';
import { TEAM_COLOR, THEIRS, YOURS_DARK } from './paintColor.js';
import { sfx } from './audio.js';

// Everything a gun fires that flies (the Long Drip's beam is in beams.js).
// Each shot has a kind, which sets how it looks and moves:
//
//   ball     a classic paintball
//   spray    a small mist droplet that slows down quickly (short range)
//   glob     a big wobbling glob that bursts over an area
//   balloon  a paint balloon: wobbles, bursts with a small splash
//   bolt     a long streak of paint (motion-stretched)
//   shard    a short stretched pellet (shotgun)
//   stream   a stretched droplet; fired fast, they read as a jet
//   needle   a thin, very fast glowing dart with a long tracer tail
//   slug     a heavy glowing slug with a tracer tail
//   sub      a fat, slow, glowing round (Subwoofer)
//   shell    a huge anti-tank slug, as wide as a doorway (Duck Hunt)
//   bola     three linked balls spinning round each other (hits a wider area)
//
// The weird ones (their behaviour comes from the gun's `shot` options):
//   duck       a rubber duck on a rocket: gathers speed (boost), explodes and bounces (bounces)
//   roller     a paint roller that rolls along the floor painting a stripe (roll)
//   bubble     a soap bubble that floats up and drifts (negative gravity, drag)
//   pinata     bursts into candy shards after a moment or on impact (fuse, children)
//   boomerang  curves out and flies back to you (boomerang); catching it refunds it
//   bee        a paint bee that homes in on the nearest rat (homing: turn rate)
//   note       a glowing music note that weaves side to side (wave)
//   pellet     a small, dark, quiet pellet (silenced pistol)
//   mist       a puff of stink gas: passes through rats, becomes a cloud (gas; see clouds.js)
//   dart       a syringe of paint: leaves a drip in the rat (dose); sticks in walls (stick)
//   spear      a thrown spear (its model); sticks in walls (stick)
//   gum        a bouncy gumball in a candy colour (Gumball Machine)
//   toxic      a green bubble full of stink gas (Swamp Breath)
//
// Any shot can also bounce, ricochet from rat to rat, bend towards rats (seek)
// or let off other shots, from power-ups, synergies and fusions.

const MAX_SHOTS = 420; // with this many in the air, shots stop letting off drips, shards and the like
const STEP = 0.2; // max metres travelled between collision checks
const Z = new THREE.Vector3(0, 0, 1);
const _prev = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _drip = new THREE.Vector3();
const _dir = new THREE.Vector3();
const WATER_SPLASH = new THREE.Color('#d8f4ff');
const FLAME = new THREE.Color('#ffb020');
const SMOKE = new THREE.Color('#b9bcc6');

const SPHERE = new THREE.SphereGeometry(0.07, 12, 9);
// A capsule along +Z with its front tip at the origin and its tail at z = -2:
// scaled by (width, width, length / 2) it trails behind the shot's position.
const STREAK = new THREE.CapsuleGeometry(0.5, 1, 4, 10).rotateX(Math.PI / 2).translate(0, 0, -1);

// Look per kind: stretched along the flight (streak: length in metres), glow, wobble.
const KINDS = {
  ball: {},
  spray: {},
  glob: { wobble: 0.22 },
  balloon: { wobble: 0.12, balloon: true },
  bolt: { streak: 0.55, width: 0.09, glow: true },
  shard: { streak: 0.22, width: 0.06 },
  stream: { streak: 0.32, width: 0.07 },
  needle: { streak: 1.8, width: 0.035, glow: true },
  slug: { streak: 0.9, width: 0.11, glow: true },
  sub: { streak: 0.42, width: 0.15, glow: true },
  shell: { streak: 1.5, width: 0.62, glow: true },
  bola: { bola: true },
  duck: { model: 'duck', face: true },
  roller: { model: 'roller' },
  bubble: { model: 'bubble', wobble: 0.1, pops: true },
  toxic: { model: 'toxic', wobble: 0.1, pops: true },
  gum: { model: 'gum' },
  pinata: { model: 'pinata', tumble: true },
  boomerang: { model: 'boomerang' },
  bee: { model: 'bee', face: true },
  note: { model: 'note', glow: true },
  pellet: { streak: 0.16, width: 0.045, dark: true },
  mist: { model: 'mist' },
  dart: { model: 'dart', face: true },
  spear: { model: 'spear', face: true },
};

// Shared materials for the weird shots' fixed colours (parts marked paint
// take the team's paint colour instead).
const FIXED = {};
const fixedMat = (color, extra = {}) => (FIXED[color + JSON.stringify(extra)] ||= new THREE.MeshStandardMaterial({ color, roughness: 0.45, ...extra }));
const _hits = new THREE.Vector3();
const _side = new THREE.Vector3();
const _want = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Projectiles {
  constructor(game, scene) {
    this.game = game;
    this.scene = scene;
    this.list = [];
    this.pools = {};
    this.stuck = []; // darts and spears left in walls
    this.materials = {};
    this.glowMaterials = {};
    for (const team of [TEAM.PLAYER, TEAM.ENEMY]) {
      this.materials[team] = new THREE.MeshStandardMaterial({
        emissiveIntensity: 0.4,
        roughness: 0.25,
      });
      this.glowMaterials[team] = new THREE.MeshStandardMaterial({
        emissiveIntensity: 1.6,
        roughness: 0.3,
      });
      for (const m of [this.materials[team], this.glowMaterials[team]]) m.color = m.emissive = TEAM_COLOR[team];
    }
    // Quiet shots (silenced pistol): darker, no glow.
    this.darkMaterials = {
      [TEAM.PLAYER]: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
      [TEAM.ENEMY]: new THREE.MeshStandardMaterial({ color: THEIRS.clone().multiplyScalar(0.5), roughness: 0.6 }),
    };
    this.darkMaterials[TEAM.PLAYER].color = YOURS_DARK;
    // Critical hits glow gold.
    this.materials.crit = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb627', emissiveIntensity: 0.9, roughness: 0.2 });
    this.glowMaterials.crit = this.materials.crit;
    this.darkMaterials.crit = this.materials.crit;
  }

  /** A mesh part for the weird shots; `paint` parts take the team colour. */
  part(geo, color, x = 0, y = 0, z = 0, paint = false) {
    const m = new THREE.Mesh(geo, color ? fixedMat(color) : undefined);
    m.position.set(x, y, z);
    m.userData.paint = paint;
    return m;
  }

  makeModel(name) {
    const g = new THREE.Group();
    const S = SPHERE;
    if (name === 'duck') {
      const body = this.part(S, '#ffd23f');
      body.scale.set(1.0, 0.85, 1.25);
      const head = this.part(S, '#ffd23f', 0, 0.075, 0.06);
      head.scale.setScalar(0.62);
      const beak = this.part(new THREE.ConeGeometry(0.02, 0.05, 8).rotateX(Math.PI / 2), '#ff7a1a', 0, 0.07, 0.115);
      const tail = this.part(new THREE.ConeGeometry(0.025, 0.05, 6).rotateX(-Math.PI / 3), '#ffd23f', 0, 0.035, -0.085);
      const eyeL = this.part(S, '#16131c', 0.025, 0.09, 0.09);
      const eyeR = this.part(S, '#16131c', -0.025, 0.09, 0.09);
      eyeL.scale.setScalar(0.1);
      eyeR.scale.setScalar(0.1);
      // Strapped to a rocket: a tube with a nose, fins and a flame that flickers.
      const tube = this.part(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 12).rotateX(Math.PI / 2), '#e8402c', 0, -0.07, -0.01);
      const nose = this.part(new THREE.ConeGeometry(0.03, 0.06, 12).rotateX(Math.PI / 2), '#ffffff', 0, -0.07, 0.12);
      const nozzle = this.part(new THREE.CylinderGeometry(0.02, 0.032, 0.03, 12).rotateX(Math.PI / 2), '#3b3f47', 0, -0.07, -0.12);
      const strap = this.part(new THREE.TorusGeometry(0.068, 0.006, 6, 20), '#23252b', 0, -0.03, 0);
      g.add(body, head, beak, tail, eyeL, eyeR, tube, nose, nozzle, strap);
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        const fin = this.part(new THREE.BoxGeometry(0.045, 0.006, 0.05), '#ffd23f', Math.cos(a) * 0.045, -0.07 + Math.sin(a) * 0.045, -0.09);
        fin.rotation.z = a;
        g.add(fin);
      }
      const flame = new THREE.Group();
      flame.position.set(0, -0.07, -0.13);
      for (const [r, l, c] of [[0.03, 0.22, '#ff7a1a'], [0.017, 0.13, '#fff2a0']]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(r, l, 10).rotateX(-Math.PI / 2).translate(0, 0, -l / 2), (FIXED[`flame${c}`] ||= new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, depthWrite: false })));
        flame.add(cone);
      }
      g.add(flame);
      g.userData.flame = flame;
    } else if (name === 'roller') {
      // The frame stays upright; the roller spins on its axle (local X).
      const spin = new THREE.Group();
      const roll = this.part(new THREE.CylinderGeometry(0.1, 0.1, 0.36, 16).rotateZ(Math.PI / 2), null, 0, 0, 0, true);
      const capL = this.part(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateZ(Math.PI / 2), '#c7ccd4', 0.19, 0, 0);
      const capR = this.part(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateZ(Math.PI / 2), '#c7ccd4', -0.19, 0, 0);
      const stripe = this.part(new THREE.BoxGeometry(0.37, 0.025, 0.02), '#ffffff', 0, 0.1, 0);
      spin.add(roll, capL, capR, stripe);
      const arm = this.part(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), '#c7ccd4', 0.21, 0.08, -0.06);
      arm.rotation.x = -0.6;
      const handle = this.part(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 8), '#c08040', 0.21, 0.2, -0.17);
      handle.rotation.x = -0.6;
      g.add(spin, arm, handle);
      g.userData.spin = spin;
    } else if (name === 'bubble') {
      const film = new THREE.Mesh(
        SPHERE,
        (FIXED.bubble ||= new THREE.MeshStandardMaterial({ color: '#cff4ff', emissive: '#5ab8ff', emissiveIntensity: 0.25, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.35, depthWrite: false })),
      );
      const shine = this.part(S, '#ffffff', 0.025, 0.03, 0.04);
      shine.scale.setScalar(0.2);
      const core = this.part(S, null, 0, 0, 0, true); // the paint inside
      core.scale.setScalar(0.35);
      g.add(film, shine, core);
    } else if (name === 'gum') {
      const colors = ['#ff4f9a', '#ffd23f', '#3ff0ff', '#43c463', '#ff7a1a'];
      const ball = this.part(S, colors[(Math.random() * colors.length) | 0]);
      const shine = this.part(S, '#ffffff', 0.025, 0.035, 0.035);
      shine.scale.setScalar(0.22);
      g.add(ball, shine);
    } else if (name === 'toxic') {
      const film = new THREE.Mesh(
        SPHERE,
        (FIXED.toxic ||= new THREE.MeshStandardMaterial({ color: '#c8f05a', emissive: '#6aa81e', emissiveIntensity: 0.6, roughness: 0.1, transparent: true, opacity: 0.5, depthWrite: false })),
      );
      const shine = this.part(S, '#ffffff', 0.025, 0.03, 0.04);
      shine.scale.setScalar(0.2);
      const core = this.part(S, '#7fb52a');
      core.scale.setScalar(0.45);
      g.add(film, shine, core);
    } else if (name === 'pinata') {
      const colors = ['#ff4f9a', '#ffd23f', '#3ff0ff', '#43c463', '#ff7a1a'];
      const core = this.part(S, '#ff4f9a');
      g.add(core);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const spike = this.part(new THREE.ConeGeometry(0.03, 0.09, 8), colors[i], Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0);
        spike.rotation.z = a - Math.PI / 2;
        const tassel = this.part(new THREE.BoxGeometry(0.008, 0.05, 0.008), colors[(i + 2) % 5], Math.cos(a) * 0.12, Math.sin(a) * 0.12 - 0.03, 0);
        g.add(spike, tassel);
      }
    } else if (name === 'boomerang') {
      // A flat V that spins about the vertical.
      const spin = new THREE.Group();
      for (const sgn of [1, -1]) {
        const arm = this.part(new THREE.BoxGeometry(0.2, 0.018, 0.05), '#c08040', 0.075 * sgn, 0, 0.045);
        arm.rotation.y = sgn * 0.75;
        const tip = this.part(S, null, 0.15 * sgn, 0, -0.02, true);
        tip.scale.setScalar(0.35);
        spin.add(arm, tip);
      }
      g.add(spin);
      g.userData.spin = spin;
    } else if (name === 'note') {
      // A quaver (one head) or a pair of beamed quavers, all in paint.
      const two = Math.random() < 0.5;
      const heads = two ? [-0.06, 0.06] : [0];
      for (const x of heads) {
        const head = this.part(S, null, x, two && x > 0 ? 0.02 : 0, 0, true);
        head.scale.set(0.75, 0.55, 0.55);
        head.rotation.z = 0.4;
        const stem = this.part(new THREE.BoxGeometry(0.012, 0.13, 0.012), null, x + 0.045, (two && x > 0 ? 0.02 : 0) + 0.065, 0, true);
        g.add(head, stem);
      }
      if (two) {
        const beam = this.part(new THREE.BoxGeometry(0.135, 0.022, 0.014), null, 0.045, 0.135, 0, true);
        beam.rotation.z = 0.17;
        g.add(beam);
      } else {
        const flag = this.part(new THREE.BoxGeometry(0.05, 0.016, 0.012), null, 0.065, 0.11, 0, true);
        flag.rotation.z = -0.7;
        g.add(flag);
      }
    } else if (name === 'mist') {
      const puff = new THREE.Mesh(
        SPHERE,
        (FIXED.mist ||= new THREE.MeshStandardMaterial({ color: '#a6d84a', emissive: '#5a8a20', emissiveIntensity: 0.4, transparent: true, opacity: 0.45, depthWrite: false, roughness: 1 })),
      );
      const puff2 = puff.clone();
      puff2.position.set(0.05, 0.03, 0);
      puff2.scale.setScalar(0.7);
      g.add(puff, puff2);
    } else if (name === 'dart') {
      // A syringe, needle first, its tip at the origin.
      const steel = this.part(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6).rotateX(Math.PI / 2), '#c7ccd4', 0, 0, -0.045);
      const dose = this.part(new THREE.CylinderGeometry(0.019, 0.019, 0.11, 12).rotateX(Math.PI / 2), null, 0, 0, -0.145, true);
      const capA = this.part(new THREE.CylinderGeometry(0.024, 0.016, 0.02, 12).rotateX(Math.PI / 2), '#f4f1ea', 0, 0, -0.09);
      const capB = this.part(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12).rotateX(Math.PI / 2), '#f4f1ea', 0, 0, -0.2);
      const tuft = this.part(new THREE.ConeGeometry(0.026, 0.07, 8).rotateX(Math.PI / 2), '#3ff0ff', 0, 0, -0.24);
      g.add(steel, dose, capA, capB, tuft);
    } else if (name === 'spear') {
      // The spear itself, from its IronSmith model, turned so its tip is at the
      // origin pointing along +Z.
      const geo = (this.spearGeo ||= this.game.models.gun_spear.clone().translate(-10.6, 0, 0).rotateY(-Math.PI / 2).scale(0.042, 0.042, 0.042));
      g.add(new THREE.Mesh(geo, this.game.material));
    } else if (name === 'bee') {
      const body = this.part(S, null, 0, 0, 0, true);
      body.scale.set(0.55, 0.55, 0.85);
      const stripeGeo = new THREE.TorusGeometry(0.036, 0.008, 6, 14);
      const s1 = this.part(stripeGeo, '#16131c', 0, 0, 0.012);
      const s2 = this.part(stripeGeo, '#16131c', 0, 0, -0.022);
      s2.scale.setScalar(0.9);
      const wingMat = (FIXED.wing ||= new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, roughness: 0.2, depthWrite: false }));
      const wings = new THREE.Group();
      for (const sgn of [1, -1]) {
        const w = new THREE.Mesh(SPHERE, wingMat);
        w.scale.set(0.45, 0.08, 0.3);
        w.position.set(0.035 * sgn, 0.035, -0.005);
        w.rotation.z = sgn * 0.5;
        wings.add(w);
      }
      const sting = this.part(new THREE.ConeGeometry(0.01, 0.03, 6).rotateX(-Math.PI / 2), '#16131c', 0, 0, -0.065);
      g.add(body, s1, s2, wings, sting);
      g.userData.wings = wings;
    }
    return g;
  }

  make(kind) {
    const k = KINDS[kind];
    if (k.model) return this.makeModel(k.model);
    if (k.streak) return new THREE.Mesh(STREAK);
    if (k.balloon) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(SPHERE);
      const knot = new THREE.Mesh(SPHERE);
      knot.scale.setScalar(0.28);
      knot.position.z = -0.085;
      g.add(body, knot);
      return g;
    }
    if (k.bola) {
      // Three balls round a spinning hub; the group faces the flight.
      const g = new THREE.Group();
      const spin = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const ball = new THREE.Mesh(SPHERE);
        const a = (i / 3) * Math.PI * 2;
        ball.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0);
        ball.scale.setScalar(0.75);
        spin.add(ball);
      }
      const hub = new THREE.Mesh(SPHERE);
      hub.scale.setScalar(0.35);
      spin.add(hub);
      g.add(spin);
      g.userData.spin = spin;
      return g;
    }
    return new THREE.Mesh(SPHERE);
  }

  setMaterial(obj, material, fixed = false) {
    if (obj.isMesh) obj.material = material;
    else obj.traverse((o) => o.isMesh && (!fixed || o.userData.paint) && (o.material = material));
  }

  /** Too many shots in the air to add side effects of other shots. */
  get crowded() {
    return this.list.length >= MAX_SHOTS;
  }

  spawn(team, pos, vel, opts = {}) {
    const kind = KINDS[opts.kind] ? opts.kind : 'ball';
    const look = KINDS[kind];
    const obj = (this.pools[kind] ||= []).pop() || this.make(kind);
    const mats = look.glow ? this.glowMaterials : look.dark ? this.darkMaterials : this.materials;
    this.setMaterial(obj, opts.crit ? mats.crit : mats[team], !!look.model);
    obj.position.copy(pos);
    const size = opts.size ?? 1;
    obj.scale.setScalar(size);
    obj.quaternion.identity();
    this.scene.add(obj);
    const b = {
      mesh: obj,
      kind,
      look,
      size,
      vel: vel.clone(),
      team,
      life: 0,
      dist: 0, // metres flown (a streak's tail never reaches further back than this)
      phase: Math.random() * 6.28,
      damage: opts.damage ?? 1,
      radius: opts.splatRadius ?? 0.5,
      splash: opts.splash ?? 0,
      gravity: opts.gravity ?? GRAVITY,
      drag: opts.drag ?? 0, // per second: velocity shrinks by exp(-drag * t)
      hitRadius: opts.hitRadius ?? 0, // extra reach when testing rats (bolas)
      headMul: opts.headMul ?? 2, // damage multiplier for headshots
      closeTime: opts.closeTime ?? 0,
      closeMul: opts.closeMul ?? 1,
      paintOnly: !!opts.paintOnly, // a drip: paints what it lands on, ignores rats
      drip: opts.drip ?? 0, // a spurt: drops paint every `drip` metres along its flight
      dripRadius: opts.dripRadius ?? 0.3,
      dripDist: 0,
      pierce: opts.pierce ?? 0, // rats it can still pass through
      hits: opts.skip ? new Set([opts.skip]) : null, // rats it won't hit (again)
      crit: !!opts.crit,
      maxLife: opts.maxLife ?? 6,
      bounces: opts.bounces ?? 0, // walls bounce it this many times
      bouncy: opts.bouncy ?? 0.72, // share of its speed kept on each bounce
      bounceGain: opts.bounceGain ?? 0, // damage gained per bounce
      bounceChildren: opts.bounceChildren ?? null, // shots let off on each bounce
      ricochet: opts.ricochet ?? 0, // rats it can still jump to
      pierceGain: opts.pierceGain ?? 0, // damage gained per rat passed or jumped from
      seek: opts.seek ?? 0, // Smart Paint: how fast it bends towards rats ahead (radians/s)
      knock: opts.knock ?? 0, // pushes rats back
      freeze: opts.freeze ?? 0, // sticks rats to the spot (seconds)
      collect: opts.collect ?? 0, // sends XP gems within this distance to you
      shed: opts.shed ?? null, // lets off shots as it goes ({ every, ... })
      shedDist: 0,
      popGas: opts.popGas ?? null, // leaves a stink cloud where it ends
      child: !!opts.child, // came out of another shot: doesn't set off more
      roll: !!opts.roll, // rollers: stick to the floor and paint a stripe
      rollPaint: 0,
      fuse: opts.fuse ?? 0, // pinatas: burst after this many seconds
      children: opts.children ?? null, // ...into these
      clusters: opts.clusters ?? null, // ...and these, which burst again
      contact: opts.contact ?? 0, // metres of blast on hitting a rat (walls don't set it off)
      blast: !!opts.blast, // goes off like a rocket wherever it hits
      boost: opts.boost ?? null, // rockets: speed grows by `rate` per second, up to `max`
      puff: 0,
      dose: opts.dose ?? null, // syringes: keeps hurting the rat ({ dps, time })
      boomerang: !!opts.boomerang, // flies out and comes back
      homing: opts.homing ?? 0, // bees: turn rate (radians/s) toward the nearest rat
      wave: opts.wave ?? null, // notes: weave side to side ({ amp, freq }, phase 0 or PI)
      wavePhase: opts.wavePhase ?? 0,
      stick: !!opts.stick, // darts and spears stay stuck in walls for a while
      gas: opts.gas ?? null, // stink puffs: become a cloud ({ dps, radius, life })
      dead: false, // cut out of the air (katana): removed next update
      speed: vel.length(),
      target: null,
      retarget: 0,
    };
    this.list.push(b);
    this.pose(b);
  }

  /** Orients and stretches a shot's mesh for the frame. */
  pose(b) {
    const { look, mesh, size } = b;
    if (look.streak) {
      _dir.copy(b.vel).normalize();
      mesh.quaternion.setFromUnitVectors(Z, _dir);
      const len = Math.max(0.05, Math.min(look.streak * size, b.dist));
      const w = look.width * size;
      mesh.scale.set(w, w, len / 2);
    } else if (look.wobble) {
      const t = b.life * 26 + b.phase;
      const s = look.wobble;
      _dir.copy(b.vel).normalize();
      mesh.quaternion.setFromUnitVectors(Z, _dir);
      mesh.scale.set(size * (1 + Math.sin(t) * s), size * (1 - Math.sin(t) * s), size * (look.balloon ? 1.3 : 1) * (1 + Math.cos(t * 0.7) * s));
    } else if (look.model) {
      const m = look.model;
      if (look.face || m === 'roller') {
        _dir.copy(b.vel);
        if (m === 'roller') _dir.y = 0;
        if (_dir.lengthSq() > 1e-6) mesh.quaternion.setFromUnitVectors(Z, _dir.normalize());
      }
      if (m === 'roller') mesh.userData.spin.rotation.x = b.dist / (0.1 * size);
      else if (m === 'boomerang') mesh.userData.spin.rotation.y = b.life * 30;
      else if (m === 'bee') mesh.userData.wings.rotation.z = Math.sin(b.life * 90) * 0.5;
      else if (look.tumble) mesh.rotation.set(b.life * 7 + b.phase, b.life * 5, b.life * 3);
      else if (m === 'duck') {
        // A lazy roll that spins up as it gathers speed; the flame grows with it.
        const v = b.vel.length();
        mesh.rotateZ(b.life * 2 + b.dist * 0.35);
        mesh.userData.flame.scale.set(1, 1, (0.5 + v / 22) * (0.8 + Math.random() * 0.4));
      }
      else if (m === 'note') {
        mesh.rotation.set(0, b.life * 5 + b.phase, Math.sin(b.life * 10) * 0.3);
      } else if (m === 'mist') mesh.scale.setScalar(size * (1 + b.life * 5));
    } else if (look.bola) {
      _dir.copy(b.vel).normalize();
      mesh.quaternion.setFromUnitVectors(Z, _dir);
      mesh.userData.spin.rotation.z = b.life * 28 + b.phase;
    }
  }

  unstick(i) {
    const s = this.stuck[i];
    this.scene.remove(s.mesh);
    this.pools[s.kind].push(s.mesh);
    this.stuck.splice(i, 1);
  }

  reset() {
    while (this.stuck.length) this.unstick(0);
    for (const b of this.list) {
      this.scene.remove(b.mesh);
      this.pools[b.kind].push(b.mesh);
    }
    this.list.length = 0;
  }

  update(dt) {
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      if ((this.stuck[i].t -= dt) <= 0) this.unstick(i);
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      b.life += dt;
      const steps = Math.max(1, Math.ceil((b.vel.length() * dt) / STEP));
      const h = dt / steps;
      let hit = b.dead;
      let caught = false;
      for (let s = 0; s < steps && !hit; s++) {
        if (b.homing) this.steerHoming(b, h);
        else if (b.seek) this.steerSeek(b, h);
        if (b.collect) this.collectGems(b);
        if (b.wave) {
          _side.crossVectors(UP, b.vel).normalize();
          b.vel.addScaledVector(_side, Math.cos(b.life * b.wave.freq + b.wavePhase) * b.wave.amp * h).setLength(b.speed);
        }
        if (b.boomerang && (caught = this.steerBoomerang(b, h))) break;
        _prev.copy(b.mesh.position);
        b.mesh.position.addScaledVector(b.vel, h);
        b.dist += b.vel.length() * h;
        b.vel.y -= b.gravity * h;
        if (b.drag) b.vel.multiplyScalar(Math.exp(-b.drag * h));
        if (b.boost) {
          const v = b.vel.length();
          if (v < b.boost.max) b.vel.multiplyScalar(Math.min(b.boost.max / v, Math.exp(b.boost.rate * h)));
        }
        if (b.roll) this.rollAlong(b, h);
        hit = this.collide(b, _prev);
        if (b.shed && !hit) {
          b.shedDist += b.vel.length() * h;
          if (b.shedDist >= b.shed.every) {
            b.shedDist = 0;
            this.shedShots(b);
          }
        }
        if (b.drip > 0 && !hit) {
          b.dripDist += b.vel.length() * h;
          if (b.dripDist >= b.drip) {
            b.dripDist -= b.drip;
            this.dropDrip(b);
          }
        }
      }
      if (b.boost && !hit && (b.puff -= dt) <= 0) {
        // A trail of sparks and smoke.
        b.puff = 0.025;
        const p = b.mesh.position;
        this.game.particles.burst(p, b.life % 0.1 < 0.05 ? FLAME : SMOKE, 2, 0.9, -1, p.y - 2);
      }
      if (b.fuse && !hit && b.life >= b.fuse) {
        this.burstCluster(b);
        hit = true;
      }
      if (!hit) this.pose(b);
      if (!hit && !caught && b.life > b.maxLife && b.look.pops) this.pop(b);
      if (b.popGas && (hit || b.life > b.maxLife)) this.game.clouds.add(b.mesh.position, b.popGas);
      if (!hit && b.gas && b.life > b.maxLife) this.game.clouds.add(b.mesh.position, b.gas);
      if (hit || caught || b.life > b.maxLife) {
        if (b.stuck) {
          // Stays in the wall a while (see update's stuck list).
          this.stuck.push({ mesh: b.mesh, kind: b.kind, t: 8 });
          if (this.stuck.length > 30) this.unstick(0);
        } else {
          this.scene.remove(b.mesh);
          this.pools[b.kind].push(b.mesh);
        }
        this.list[i] = this.list[this.list.length - 1];
        this.list.pop();
      }
    }
  }

  /**
   * A spurt shot sheds blobs of paint as it flies. They fall and splat on the
   * floor below, painting a streak along the shot's path.
   */
  dropDrip(b) {
    _drip.copy(b.vel).multiplyScalar(0.04);
    _drip.y -= 1 + Math.random();
    _drip.x += (Math.random() - 0.5) * 0.8;
    _drip.z += (Math.random() - 0.5) * 0.8;
    this.spawnDrip(b.team, b.mesh.position, _drip, b.dripRadius, b.crit);
  }

  /** A falling blob that only paints (no damage). */
  spawnDrip(team, pos, vel, radius, crit = false) {
    if (this.crowded) return;
    this.spawn(team, pos, vel, {
      paintOnly: true,
      damage: 0,
      splatRadius: radius * (0.7 + Math.random() * 0.6),
      gravity: 9.8,
      size: 0.75,
      crit,
    });
  }

  collide(b, prev) {
    const p = b.mesh.position;
    const g = this.game;

    // Hitting water: a splash, and the water slows the ball down.
    if (g.world.water.length) {
      const w = g.world.crossedWater(prev, p);
      if (w) {
        _drip.set(p.x, w.y, p.z);
        g.particles.burst(_drip, WATER_SPLASH, 5, 2.2, -1, w.y - 0.05);
        b.vel.multiplyScalar(0.55);
      }
    }

    if (b.paintOnly) {
      // Drips only care about the world.
    } else if (b.team === TEAM.PLAYER) {
      const enemy = b.gas ? null : g.enemies.hitTest(p, b.hits, b.hitRadius);
      if (enemy) {
        const { splash } = b;
        b.splash += b.contact;
        g.onEnemyHit(enemy, b);
        if (b.boost || b.blast || b.contact) this.boom(b);
        b.splash = splash;
        if (b.children) this.burstCluster(b);
        if (b.look.pops) sfx.glub(p, 2.2);
        if (b.ricochet > 0 && this.ricochet(b, enemy)) return false;
        if (b.pierce <= 0) return true;
        // Piercing: keep flying, and don't hit this rat again.
        b.pierce--;
        b.damage *= 1 + b.pierceGain;
        (b.hits ||= new Set()).add(enemy);
      }
    } else if (g.player.hitTest(p)) {
      g.onPlayerHit(b);
      return true;
    }

    if (g.world.isSolid(p)) {
      // Back up to where the ball entered the surface, so the splat sits on it.
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 5; i++) {
        const m = (lo + hi) / 2;
        if (g.world.isSolid(_mid.lerpVectors(prev, p, m))) hi = m;
        else lo = m;
      }
      p.lerpVectors(prev, p, hi);
      if (b.gas) {
        g.clouds.add(prev, b.gas);
        return true;
      }
      if (b.bounces > 0 && !this.crowded) {
        this.bounce(b, prev);
        return false;
      }
      if (b.stick) {
        // Bury the tip a little so it looks stuck in.
        b.stuck = true;
        p.addScaledVector(_dir.copy(b.vel).normalize(), 0.1);
      }
      g.onWorldHit(b);
      if (b.boost || b.blast) this.boom(b);
      if (b.children) this.burstCluster(b);
      return true;
    }
    return false;
  }

  // ---- The weird shots' behaviours

  /** Ducks, gumballs and Bank Shot: reflect off the surface that was hit, lose some speed and splat. */
  bounce(b, prev) {
    const g = this.game;
    const p = b.mesh.position;
    // Which axis crossed into the solid? Flip that part of the velocity.
    let flipped = false;
    for (const axis of ['x', 'y', 'z']) {
      _hits.copy(prev);
      _hits[axis] = p[axis] + Math.sign(b.vel[axis]) * 0.05;
      if (g.world.isSolid(_hits)) {
        b.vel[axis] *= -1;
        flipped = true;
      }
    }
    if (!flipped) b.vel.multiplyScalar(-1);
    b.vel.multiplyScalar(b.bouncy);
    p.copy(prev);
    b.bounces--;
    g.onWorldHit(b);
    b.damage *= 1 + b.bounceGain;
    if (b.boost || b.blast) this.boom(b);
    if (b.kind === 'duck') sfx.squeak(p, 0.42 + Math.random() * 0.1);
    if (b.bounceChildren) this.scatterFrom(p, b.vel, b.bounceChildren, { crit: b.crit });
  }

  /** A rocket going off (the damage is its splash; see Game.onWorldHit): a flash, a ring and flying paint. */
  boom(b) {
    const g = this.game;
    const p = b.mesh.position;
    const floor = g.world.floorBelow(p.x, p.y + 0.05, p.z);
    g.effects.ring(p.x, p.y, p.z, b.splash);
    g.particles.burst(p, FLAME, 16, 7, -1, floor);
    g.particles.burst(p, TEAM_COLOR[b.team], 24, 6, b.team, floor);
    sfx.splat(p, true);
  }

  /** Rollers: hug the floor, paint a stripe, fall off edges. */
  rollAlong(b, h) {
    const g = this.game;
    const p = b.mesh.position;
    const r = 0.1 * b.size;
    const floor = g.world.floorBelow(p.x, p.y + 0.4, p.z);
    if (p.y - r - floor < 0.08 && b.vel.y <= 0.5) {
      p.y = floor + r;
      b.vel.y = 0;
      // Roll along the ground: keep the horizontal speed, a little friction.
      b.vel.multiplyScalar(Math.exp(-0.15 * h));
      b.rollPaint += Math.hypot(b.vel.x, b.vel.z) * h;
      if (b.rollPaint > 0.3) {
        b.rollPaint = 0;
        _hits.set(p.x, floor, p.z);
        g.world.splat(_hits, b.radius, b.team, null, 1.3);
      }
    }
  }

  /** Bees: turn toward the nearest rat (re-picked a few times a second). */
  steerHoming(b, h) {
    const g = this.game;
    b.retarget -= h;
    if (b.retarget <= 0 || !b.target || b.target.dying || b.hits?.has(b.target)) {
      b.retarget = 0.2;
      let best = 30 * 30;
      b.target = null;
      for (const e of g.enemies.list) {
        if (e.dying || b.hits?.has(e)) continue; // bees that survive a sting move on
        const d = e.pos.distanceToSquared(b.mesh.position);
        if (d < best) {
          best = d;
          b.target = e;
        }
      }
    }
    if (b.life < 0.12) return; // fly out of the barrel first
    if (b.target) {
      _want.copy(b.target.pos);
      _want.y = b.target.baseY + 0.7;
      _want.sub(b.mesh.position).normalize();
    } else {
      _want.copy(b.vel).normalize();
    }
    // A little buzzing wander, then turn toward the target at the turn rate.
    _want.x += Math.sin(b.life * 23 + b.phase) * 0.25;
    _want.y += Math.cos(b.life * 19 + b.phase) * 0.2;
    _dir.copy(b.vel).normalize();
    _dir.lerp(_want.normalize(), Math.min(1, b.homing * h)).normalize();
    b.vel.copy(_dir).multiplyScalar(b.speed);
  }

  /** Smart Paint: bend towards the rat nearest the shot's line, if one is close to it. */
  steerSeek(b, h) {
    const g = this.game;
    b.retarget -= h;
    if (b.retarget <= 0 || b.target?.dying || (b.target && b.hits?.has(b.target))) {
      b.retarget = 0.12;
      b.target = null;
      let best = 0.9; // cosine: about 25 degrees either side
      _dir.copy(b.vel).normalize();
      for (const e of g.enemies.list) {
        if (e.dying || b.hits?.has(e)) continue;
        _want.set(e.pos.x, e.baseY + 0.75, e.pos.z).sub(b.mesh.position);
        const d = _want.length();
        const cos = _want.dot(_dir) / Math.max(d, 1e-3);
        if (d < 22 && cos > best) {
          best = cos;
          b.target = e;
        }
      }
    }
    if (!b.target) return;
    const speed = b.vel.length();
    _want.set(b.target.pos.x, b.target.baseY + 0.75, b.target.pos.z).sub(b.mesh.position).normalize();
    // Faster shots have less time to turn, so they turn harder.
    _dir.copy(b.vel).normalize().lerp(_want, Math.min(1, b.seek * (speed / 20) * h)).normalize();
    b.vel.copy(_dir).multiplyScalar(speed);
  }

  /** Trick Shot: jump to the nearest rat not hit yet. False if there isn't one. */
  ricochet(b, from) {
    const p = b.mesh.position;
    (b.hits ||= new Set()).add(from);
    let best = 10 * 10;
    let next = null;
    for (const e of this.game.enemies.list) {
      if (e.dying || b.hits.has(e)) continue;
      const d = e.pos.distanceToSquared(p);
      if (d < best) {
        best = d;
        next = e;
      }
    }
    if (!next) return false;
    b.ricochet--;
    b.damage *= 1 + b.pierceGain;
    b.vel.set(next.pos.x, next.baseY + 0.75, next.pos.z).sub(p).setLength(b.speed);
    b.dist = 0; // so its tail doesn't stretch back round the corner
    sfx.deflect();
    return true;
  }

  /** Magnetic Return: XP gems near the shot fly to you. */
  collectGems(b) {
    const r = b.collect * b.collect;
    for (const gem of this.game.pickups.gems) {
      if (!gem.pulled && gem.mesh.position.distanceToSquared(b.mesh.position) < r) gem.pulled = true;
    }
  }

  /** Steamroller: a shot out of each side. */
  shedShots(b) {
    if (this.crowded) return;
    const c = b.shed;
    const side = new THREE.Vector3().crossVectors(UP, b.vel).normalize();
    const p = b.mesh.position.clone();
    p.y += 0.15;
    for (const sgn of [1, -1]) {
      const v = side.clone().multiplyScalar(sgn * c.speed);
      v.y = 1.5;
      this.spawn(b.team, p, v, { kind: c.kind, size: c.size, damage: c.damage, splatRadius: c.splat, gravity: 6, crit: b.crit, child: true });
    }
  }

  /**
   * Lets off a spray of smaller shots from `pos`, roughly along `vel`.
   * c: kind, count, speed, size, damage, splat, cone (0: straight on; 4: every
   * which way), and optionally gravity, drag, life, hitRadius, bounces, and a
   * fuse and children of their own (children.damage: a share of theirs). `skip`
   * is a rat they can't hit (the one they came out of).
   */
  scatterFrom(pos, vel, c, { crit = false, skip = null } = {}) {
    if (this.crowded) return;
    // spawn() reuses the module's temp vectors, so keep our own copies.
    const p = pos.clone();
    const fwd = vel.clone().normalize();
    const out = new THREE.Vector3();
    for (let i = 0; i < c.count; i++) {
      out.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(c.cone ?? 0.9);
      out.add(fwd).normalize().multiplyScalar(c.speed * (0.8 + Math.random() * 0.4));
      this.spawn(TEAM.PLAYER, p, out, {
        kind: c.kind,
        size: c.size,
        damage: c.damage,
        splatRadius: c.splat,
        gravity: c.gravity ?? 6,
        drag: c.drag,
        maxLife: c.life,
        hitRadius: c.hitRadius,
        bounces: c.bounces,
        fuse: c.fuse && c.fuse * (0.8 + Math.random() * 0.5),
        children: c.children && { ...c.children, damage: c.damage * c.children.damage },
        crit,
        skip,
        child: true,
      });
    }
  }

  /** Boomerangs: curve out, then home back to the player. Returns true when caught. */
  steerBoomerang(b, h) {
    const g = this.game;
    const out = 0.42;
    if (b.life < out) {
      // Curve out to the left.
      _side.crossVectors(UP, b.vel).normalize();
      b.vel.addScaledVector(_side, 9 * h);
      return false;
    }
    if (!b.returning) {
      b.returning = true;
      b.hits = null; // it can hit the same rats again on the way back
    }
    _want.copy(g.camera.position);
    _want.y -= 0.3;
    const toPlayer = _want.sub(b.mesh.position);
    const d = toPlayer.length();
    if (d < 0.9) {
      // Caught: the boomerang goes back in the launcher.
      g.gun.catchShot();
      return true;
    }
    toPlayer.multiplyScalar(b.speed / d);
    b.vel.lerp(toPlayer, Math.min(1, (5 + (b.life - out) * 12) * h));
    return false;
  }

  /** Pinatas: burst into candy shards flying out from where they are. */
  burstCluster(b) {
    const c = b.children;
    if (!c || b.burst) return;
    b.burst = true;
    const g = this.game;
    const p = b.mesh.position;
    this.scatterFrom(p, b.vel, c, { crit: b.crit });
    if (b.clusters) this.scatterFrom(p, b.vel, b.clusters, { crit: b.crit });
    const colors = [0xff4f9a, 0xffd23f, 0x3ff0ff, 0x43c463];
    for (const col of colors) g.particles.burst(p, new THREE.Color(col), c.count > 8 ? 8 : 3, 5, -1, g.world.floorBelow(p.x, p.y + 0.05, p.z));
    sfx.splat(p, c.count > 8);
  }

  /** A bubble that floats away pops in mid-air. */
  pop(b) {
    const g = this.game;
    const p = b.mesh.position;
    g.particles.burst(p, new THREE.Color('#cff4ff'), 10, 2, -1, g.world.floorBelow(p.x, p.y + 0.05, p.z));
    sfx.glub(p, 2.4);
  }
}
