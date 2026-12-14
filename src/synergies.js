import { WEAPONS } from './weapons.js';

// Two ways for things in your build to combine:
//
//   FUSIONS    gun + gun. Picking up a gun that fuses with the one you're
//              holding doesn't swap it: the two become a new gun.
//   SYNERGIES  gun + power-up. Switches on by itself while you hold the gun
//              and own the power-up (any rank).
//
// A fused gun counts as both of its parents, so it can use both of their
// synergies. Both lists lean towards the common guns on purpose: this is how a
// weak gun turns into a great one.

// ---------------------------------------------------------------- fusions
//
// Each fusion starts from a copy of one parent (`base`: its model, sights,
// scope and moving parts) and overrides what's different. `attach` straps the
// other parent's model on: pos in the base's model units, scale, rot (radians).

const FUSION_LIST = [
  {
    id: 'gumball',
    recoil: [0.55, 0.3],
    from: ['marker', 'bubble'],
    base: 'marker',
    attach: { model: 'gun_bubble', pos: [1.6, 0.1, -1.1], scale: 0.6 },
    name: 'Gumball Machine',
    role: 'Full-auto gumballs that bounce off everything up to 5 times and go straight through 2 rats. Fire into a room and shut the door.',
    shot: { kind: 'gum', size: 1.5, bounces: 5, bouncy: 0.92, life: 5, hitRadius: 0.08 },
    crosshair: 'bubbles',
    auto: true,
    interval: 0.12,
    damage: 2,
    pierce: 2,
    splat: 0.5,
    speed: 30,
    mag: 45,
  },
  {
    id: 'trickshot',
    recoil: [2.6, 0.5],
    from: ['marker', 'revolver'],
    base: 'revolver',
    attach: { model: 'marker', pos: [1.2, -0.75, -0.5], scale: 0.45 },
    name: 'Trick Shot',
    role: 'Every slug ricochets from rat to rat, up to 4 more, hitting 15% harder each time.',
    shot: { kind: 'slug', size: 1.1, ricochet: 4, pierceGain: 0.15 },
    interval: 0.24,
    damage: 7,
    pierce: 0,
    reload: 0.28,
  },
  {
    id: 'dribble',
    recoil: [0.4, 0.45],
    from: ['squirt', 'uzi'],
    base: 'uzi',
    attach: { model: 'gun_squirt', pos: [0.4, 0, -7], scale: 1 },
    name: 'Double Dribble',
    role: 'One in each hand: 22 jets a second, a huge hopper, and you run 15% faster.',
    shot: { kind: 'stream', size: 0.8 },
    dual: -0.29,
    interval: 0.045,
    damage: 1.25,
    splat: 0.45,
    mag: 80,
    reload: 1.2,
    moveMul: 1.15,
  },
  {
    id: 'hushbox',
    recoil: [0.4, 0.3],
    from: ['uzi', 'silenced'],
    base: 'uzi',
    attach: { model: 'gun_silenced', pos: [1.2, 0.2, -1.0], scale: 0.6 },
    name: 'Loud Whisper',
    role: '20 near-silent pellets a second, and 1 in 3 is a critical hit. Headshots ×3.',
    shot: { kind: 'pellet', size: 1.1 },
    sound: 'silenced',
    damage: 1.1,
    critBonus: 0.33,
    headMul: 3,
    spread: 0.03,
    bloomMax: 0.07,
    mag: 48,
  },
  {
    id: 'tidal',
    from: ['squirt', 'katana'],
    base: 'katana',
    attach: { model: 'gun_squirt', pos: [2.2, 0.2, -0.7], scale: 0.8 },
    name: 'Tidal Edge',
    role: 'Every slash also throws a wave of 7 jets that cut through 3 rats each. A sword with range.',
    shot: { kind: 'stream', size: 1.7, hitRadius: 0.12 },
    slashShot: { count: 7, fan: 0.09, damage: 0.18 },
    interval: 0.38,
    damage: 10,
    pierce: 3,
    speed: 26,
    gravity: 5,
    splat: 0.65,
  },
  {
    id: 'swamp',
    recoil: [0.12, 0.1],
    from: ['bubble', 'stink'],
    base: 'bubble',
    attach: { model: 'gun_stink', pos: [0.6, -0.7, 0.9], scale: 0.5 },
    name: 'Swamp Breath',
    role: 'Floating bubbles of stink gas. Each one bursts into a cloud that chokes and slows rats. Fill a doorway and wait.',
    shot: { kind: 'toxic', size: 2.8, drag: 0.8, lift: 0.5, life: 3, splash: 0.8, hitRadius: 0.2, popGas: { dps: 2.2, radius: 1.8, life: 5 } },
    crosshair: 'cloud',
    interval: 0.13,
    damage: 1.6,
    speed: 12,
    spread: 0.1,
  },
  {
    id: 'bathtime',
    recoil: [3, 0.5],
    from: ['bubble', 'duck'],
    base: 'duck',
    attach: { model: 'gun_bubble', pos: [0.6, 0.1, -1.3], scale: 0.6 },
    name: 'Bath Time',
    role: 'Rubber ducks that let off a puff of 6 bubbles on every bounce, and bounce 6 times.',
    shot: {
      kind: 'duck', size: 2.9, bounces: 6, bouncy: 0.82, life: 6, splash: 1.5, hitRadius: 0.2,
      bounceChildren: { kind: 'bubble', count: 6, speed: 4, size: 2.4, damage: 0.22, splat: 0.6, gravity: -0.8, drag: 0.8, life: 2.6, hitRadius: 0.2, cone: 4 },
    },
    interval: 0.6,
    damage: 9,
    mag: 6,
    reload: 2,
  },
  {
    id: 'washer',
    recoil: [0.6, 0.4],
    from: ['smg', 'shotgun'],
    base: 'smg',
    attach: { model: 'gun_shotgun', pos: [0.8, -0.85, 0], scale: 0.55 },
    name: 'Pressure Washer',
    role: 'A solid wall of spray at close range that shoves rats backwards. Nothing gets near you.',
    shot: { kind: 'spray', size: 0.9, drag: 1.1, knock: 1.6 },
    crosshair: 'shotgun',
    pellets: 4,
    cone: 0.08,
    closeTime: 0.2,
    closeMul: 1.5,
    interval: 0.08,
    damage: 0.65,
    mag: 70,
    reload: 1.9,
    kick: 0.8,
  },
  {
    id: 'popper',
    recoil: [0.8, 0.45],
    from: ['carbine', 'pinata'],
    base: 'carbine',
    attach: { model: 'gun_pinata', pos: [1.4, -0.8, 0], scale: 0.5 },
    name: 'Party Popper',
    role: 'Full-auto balloons packed with candy: each one bursts into 5 shards. Confetti everywhere.',
    shot: {
      kind: 'balloon', size: 1.6, splash: 1.1,
      children: { kind: 'shard', count: 5, speed: 15, size: 0.8, damage: 0.45, splat: 0.4 },
    },
    crosshair: 'star',
    interval: 0.14,
    damage: 2.4,
    mag: 32,
  },
  {
    id: 'steamroller',
    recoil: [3, 0.5],
    from: ['carbine', 'roller'],
    base: 'roller',
    attach: { model: 'gun_carbine', pos: [0.4, -0.8, 0.6], scale: 0.5 },
    name: 'Steamroller',
    role: 'A roller that flattens its whole lane and fires paint out of both sides as it goes.',
    shot: {
      kind: 'roller', size: 3.2, roll: true, life: 5, hitRadius: 0.45,
      shed: { every: 0.8, kind: 'shard', count: 2, speed: 17, size: 1, damage: 0.3, splat: 0.45 },
    },
    interval: 0.7,
    damage: 10,
    splat: 1.3,
    mag: 4,
    reload: 2.4,
  },
  {
    id: 'triple',
    recoil: [0.7, 0.3],
    from: ['burst', 'boomerang'],
    base: 'boomerang',
    attach: { model: 'gun_burst', pos: [0.4, -0.75, 0], scale: 0.5 },
    name: 'Triple Threat',
    role: 'Throws 3 boomerangs with every click. They all come back, and every one you catch is reloaded.',
    burst: 3,
    burstGap: 0.09,
    interval: 0.45,
    spread: 0.14,
    damage: 4.6,
    mag: 9,
    reload: 2.2,
  },
  {
    id: 'quiverful',
    recoil: [1.5, 0.3],
    from: ['burst', 'bow'],
    base: 'bow',
    attach: { model: 'gun_burst', pos: [-0.4, -0.5, -0.9], scale: 0.5 },
    name: 'Quiverful',
    role: 'Looses a fan of 5 arrows with every draw, for the price of one. Each pierces 2 rats. Headshots ×3.',
    charge: { ...WEAPONS.bow.charge, time: 0.65, minDamage: 0.4 },
    pellets: 5,
    fan: 0.05,
    damage: 9,
    pierce: 2,
  },
  {
    id: 'prism',
    recoil: [5, 0.8],
    from: ['burst', 'sniper'],
    base: 'sniper',
    attach: { model: 'gun_burst', pos: [2.6, -0.85, 0], scale: 0.5 },
    name: 'Prism',
    role: 'Splits the beam in three, and every beam reflects off the first wall it hits. Headshots ×3. Right-click to scope.',
    shot: { kind: 'beam', width: 0.4, range: 110, bounces: 1 },
    pellets: 3,
    fan: 0.045,
    interval: 0.9,
    damage: 12,
    mag: 6,
  },
  {
    id: 'bumblebee',
    recoil: [0.25, 0.3],
    from: ['sax', 'hive'],
    base: 'sax',
    attach: { model: 'gun_hive', pos: [1.2, -0.6, 0.8], scale: 0.45 },
    name: 'Flight of the Bumblebee',
    role: 'A frantic solo of notes that hunt rats down, passing through 2 each. Every 5th is a chord. No aiming, all talent.',
    shot: { kind: 'note', size: 1.8, homing: 6, wave: { amp: 30, freq: 14 }, chordEvery: 5, life: 4, hitRadius: 0.15 },
    interval: 0.09,
    damage: 2.7,
    mag: 60,
  },
];

export const FUSIONS = Object.fromEntries(
  FUSION_LIST.map(({ base, ...f }) => [f.id, { ...WEAPONS[base], ...f, fusion: true }]),
);
export const ALL_FUSIONS = Object.values(FUSIONS);

/** What two guns fuse into, or undefined. Fused guns don't fuse again. */
export const fusionOf = (a, b) => ALL_FUSIONS.find((f) => a !== b && f.from.includes(a) && f.from.includes(b));

/** Every gun that fuses with this one: [{ gun, fusion }]. */
export const partnersOf = (def) =>
  def.fusion ? [] : ALL_FUSIONS.filter((f) => f.from.includes(def.id)).map((f) => ({ gun: WEAPONS[f.from.find((x) => x !== def.id)], fusion: f }));

/** "Splat Marker + Bubble Wand" */
export const recipe = (f) => f.from.map((id) => WEAPONS[id].name).join(' + ');

// ---------------------------------------------------------------- synergies
//
// mod(d, s) changes the gun's stats `d` (a private copy, safe to edit, `d.shot`
// included) and the player's stats `s`. It may be running on a fusion, so it
// should only touch things that make sense for either gun.

export const SYNERGIES = [
  {
    gun: 'marker', up: 'rapid', name: 'Hair Trigger',
    desc: 'Fires full-auto and 15% faster',
    mod: (d) => { d.auto = true; d.interval *= 0.87; },
  },
  {
    gun: 'smg', up: 'pressure', name: 'Jet Stream',
    desc: 'The mist no longer slows down, and hits 40% harder',
    mod: (d) => { d.shot.drag = 0; d.damage *= 1.4; },
  },
  {
    gun: 'squirt', up: 'hopper', name: 'Backpack Tank',
    desc: 'Triple-size hopper, and jets go through 1 more rat',
    mod: (d) => { d.mag *= 3; d.pierce = (d.pierce ?? 0) + 1; },
  },
  {
    gun: 'carbine', up: 'splat', name: 'Water Balloon Fight',
    desc: 'Shots are much bigger and burst over twice the area',
    mod: (d) => { d.shot.size *= 1.3; d.shot.splash = (d.shot.splash ?? 0) + 1.1; d.damage *= 1.2; },
  },
  {
    gun: 'burst', up: 'scatter', name: 'Full House',
    desc: '2 more shots in every burst',
    mod: (d) => { if (d.burst > 1) d.burst += 2; else d.pellets += 2; },
  },
  {
    gun: 'bubble', up: 'cement', name: 'Foam Party',
    desc: 'Shots hit twice as hard and stick rats to the spot for a second',
    mod: (d) => { d.damage *= 2; d.shot.freeze = 1; },
  },
  {
    gun: 'uzi', up: 'feet', name: 'Drive-By',
    desc: 'No accuracy loss on the move, and 40% more damage and half the recoil while moving',
    mod: (d) => { d.moveSpread = 0; d.moveDamage = 0.4; d.moveRecoil = 0.5; },
  },
  {
    gun: 'pistol', up: 'heavy', name: 'Cannonball',
    desc: 'Globs burst over twice the area and send rats flying',
    mod: (d) => { d.shot.size *= 1.4; d.shot.splash = (d.shot.splash ?? 0) * 2; d.shot.knock = 9; },
  },
  {
    gun: 'shotgun', up: 'loader', name: 'Double Load',
    desc: 'Loads twice as fast and fires 35% faster',
    mod: (d) => { if (d.shellReload) d.shellCount = 2; else d.reload *= 0.5; d.interval *= 0.74; },
  },
  {
    gun: 'scout', up: 'luck', name: 'Third Eye',
    desc: 'Headshots hit twice as hard',
    mod: (d) => { d.headMul *= 2; },
  },
  {
    gun: 'duck', up: 'bank', name: 'Rubber Room',
    desc: '4 more bounces, and every bounce hits 25% harder',
    mod: (d) => { d.shot.bounces += 4; d.shot.bounceGain = 0.25; d.shot.bouncy = 0.95; },
  },
  {
    gun: 'boomerang', up: 'magnet', name: 'Magnetic Return',
    desc: 'Boomerangs bring back any XP they pass, and you carry 2 more',
    mod: (d) => { d.shot.collect = 2.5; d.mag += 2; },
  },
  {
    gun: 'katana', up: 'thirst', name: 'Vampire Edge',
    desc: 'Every rat you slash heals you 1, and you reach further',
    mod: (d) => { d.melee.heal = 1; d.melee.range *= 1.25; },
  },
  {
    gun: 'revolver', up: 'lastdrop', name: 'High Noon',
    desc: 'The last round does 3× damage and goes through everything',
    mod: (d) => { d.finalRound = 3; },
  },
  {
    gun: 'silenced', up: 'turfspeed', name: 'Ghost Walk',
    desc: 'The guaranteed crit is ready again after only 0.35 s',
    mod: (d) => { d.ambush = 0.35; },
  },
  {
    gun: 'stink', up: 'acid', name: 'Nerve Gas',
    desc: 'Clouds are 40% bigger and choke twice as fast',
    mod: (d) => {
      for (const k of ['gas', 'popGas']) {
        if (d.shot[k]) d.shot[k] = { ...d.shot[k], dps: d.shot[k].dps * 2, radius: d.shot[k].radius * 1.4 };
      }
    },
  },
  {
    gun: 'rifle', up: 'pierce', name: 'Kebab',
    desc: 'Goes through 2 more rats, hitting 40% harder after each one',
    mod: (d) => { d.pierce = (d.pierce ?? 0) + 2; d.shot.pierceGain = 0.4; },
  },
  {
    gun: 'aug', up: 'bigone', name: 'Zeroed In',
    desc: 'The Big One comes every 3rd shot',
    mod: (d, s) => { s.bigEvery = 3; },
  },
  {
    gun: 'roller', up: 'trail', name: 'Road Works',
    desc: 'Rollers are half as wide again and hit 30% harder',
    mod: (d) => { d.shot.size *= 1.4; d.shot.hitRadius *= 1.6; d.splat *= 1.4; d.damage *= 1.3; },
  },
  {
    gun: 'sax', up: 'frenzy', name: 'Crowd Pleaser',
    desc: 'Every 3rd note is a chord',
    mod: (d) => { d.shot.chordEvery = 3; },
  },
  {
    gun: 'bow', up: 'rapid', name: 'Quick Draw',
    desc: 'Draws twice as fast, and half-drawn arrows hit hard',
    mod: (d) => { d.charge.time *= 0.5; d.charge.minDamage = 0.65; },
  },
  {
    gun: 'spear', up: 'hopper', name: 'Golf Bag',
    desc: 'Carry 4 javelins at once',
    mod: (d) => { d.mag = 4; },
  },
  {
    gun: 'lmg', up: 'coat', name: 'Pillbox',
    desc: 'Spins up almost instantly, kicks half as much and no longer slows you down',
    mod: (d) => { d.spinUp = 0.3; d.moveMul = 1; d.recoil = d.recoil.map((x) => x * 0.5); },
  },
  {
    gun: 'sniper', up: 'splat', name: 'Wide Load',
    desc: 'The beam is more than twice as wide',
    mod: (d) => { d.shot.width *= 2.2; },
  },
  {
    gun: 'pinata', up: 'bounty', name: 'Sweet Tooth',
    desc: '60% more candy in every burst',
    mod: (d) => { d.shot.children.count = Math.round(d.shot.children.count * 1.6); },
  },
  {
    gun: 'hive', up: 'pierce', name: 'Killer Bees',
    desc: 'Bees survive their sting and go after 2 more rats',
    mod: (d) => { d.pierce = (d.pierce ?? 0) + 2; },
  },
  {
    gun: 'autosniper', up: 'scavenger', name: 'Drip Fed',
    desc: 'Every kill refills a third of the hopper',
    mod: (d) => { d.refillOnKill = 0.34; },
  },
];

/** A gun counts as itself, and a fusion counts as both its parents. */
export const gunIs = (def, id) => def.id === id || !!def.from?.includes(id);

/** The synergies a gun has, whether or not you own the power-ups. */
export const synergiesOf = (def) => SYNERGIES.filter((x) => gunIs(def, x.gun));

/** The synergies that are on for a gun and a set of power-up ranks. */
export const activeSynergies = (def, ranks) => synergiesOf(def).filter((x) => ranks[x.up] > 0);
