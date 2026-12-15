import { recoilPerSecond, WEAPONS, WEAPON_LIST, weaponSummary } from './weapons.js';
import { activeSynergies, fusionOf, partnersOf, recipe, synergiesOf } from './synergies.js';

// The two words that matter:
//
//   RARITY  how hard something is to find. Fixed: Penetrator is always Rare,
//           the Firehose is always Epic. It's the colour of the card.
//   RANK    how strong your copy is. Everything starts at rank 1, and picking
//           it again takes it up one. It's the strip of numerals on the card.
//
// Your gun has a rank too. It belongs to you, not the gun: swapping or fusing
// keeps it.

// ---------------------------------------------------------------- rarity

export const RARITIES = [
  { id: 'common', name: 'Common', color: '#8fa3c8', weight: 50 },
  { id: 'uncommon', name: 'Uncommon', color: '#19c45a', weight: 28 },
  { id: 'rare', name: 'Rare', color: '#1fb6ff', weight: 14 },
  { id: 'epic', name: 'Epic', color: '#c44dff', weight: 6 },
  { id: 'legendary', name: 'Legendary', color: '#ffc400', weight: 2 },
];
/** Fused guns sit outside the ladder: you make them, you don't find them. */
export const FUSION = { id: 'fusion', name: 'Fusion', color: '#ff3d8b' };

/** A gun's rarity (or Fusion). */
export const gunRarity = (def) => (def.fusion ? FUSION : RARITIES[def.rarity]);

// ---------------------------------------------------------------- gun rank

/** Damage multiplier at each gun rank. */
export const GUN_RANKS = [1, 1.2, 1.45, 1.75, 2.1];
export const MAX_GUN_RANK = GUN_RANKS.length;
export const gunRankMul = (rank) => GUN_RANKS[rank - 1];
export const roman = (n) => ['', 'I', 'II', 'III', 'IV', 'V'][n];

const pct = (x) => `${Math.round(x * 100)}%`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- power-ups
//
//   desc       what it does, in words (no numbers)
//   value(n)   the numbers at rank n; cards show "value now → value next"
//   set(s, n)  applies rank n to fresh base stats. The whole build is worked
//              out again on every change, so this must give the total, not a step
//   onPick(g)  optional one-off when the card is picked
//   needs      'ammo' (has a hopper), 'shots' (fires something that flies) or
//              'recoil' (kicks enough to notice): not offered while your gun has no use for it

export const UPGRADES = [
  // ---- Common
  {
    id: 'rapid', name: 'Rapid Fire', rarity: 0, max: 5,
    desc: 'Fire faster.',
    value: (n) => `+${pct(0.2 * n)} fire rate`,
    set: (s, n) => (s.fireRate += 0.2 * n),
  },
  {
    id: 'heavy', name: 'Heavy Balls', rarity: 0, max: 5,
    desc: 'Everything you fire hits harder.',
    value: (n) => `+${pct(0.25 * n)} damage`,
    set: (s, n) => (s.damage += 0.25 * n),
  },
  {
    id: 'splat', name: 'Big Splats', rarity: 0, max: 5,
    desc: 'Bigger splats that splash nearby rats for half damage.',
    value: (n) => `+${pct(0.22 * n)} size, ${(0.7 * n).toFixed(1)} m splash`,
    set: (s, n) => {
      s.splat += 0.22 * n;
      s.splash += 0.7 * n;
    },
  },
  {
    id: 'feet', name: 'Swift Feet', rarity: 0, max: 4,
    desc: 'Move faster.',
    value: (n) => `+${pct(0.09 * n)} speed`,
    set: (s, n) => (s.speed *= 1 + 0.09 * n),
  },
  {
    id: 'coat', name: 'Thick Coat', rarity: 0, max: 5,
    desc: 'More max health, and a full heal right now.',
    value: (n) => `+${25 * n} health`,
    set: (s, n) => (s.maxHp += 25 * n),
    onPick: (g) => g.player.heal(1e9),
  },
  {
    id: 'hopper', name: 'Extended Hopper', rarity: 0, max: 5, needs: 'ammo',
    desc: 'Your hopper holds more paint.',
    value: (n) => `+${pct(0.3 * n)} hopper`,
    set: (s, n) => (s.mag += 0.3 * n),
  },
  {
    id: 'loader', name: 'Speed Loader', rarity: 0, max: 5, needs: 'ammo',
    desc: 'Reload faster.',
    value: (n) => `+${pct(0.2 * n)} reload speed`,
    set: (s, n) => (s.reload += 0.2 * n),
  },
  {
    id: 'pressure', name: 'High Pressure', rarity: 0, max: 3, needs: 'shots',
    desc: 'Shots fly faster and flatter.',
    value: (n) => `+${pct(0.25 * n)} shot speed`,
    set: (s, n) => (s.ballSpeed += 0.25 * n),
  },
  {
    id: 'magnet', name: 'Magnet Hopper', rarity: 0, max: 3,
    desc: 'Collect XP from further away.',
    value: (n) => `+${pct(0.5 * n)} reach`,
    set: (s, n) => (s.magnet *= 1 + 0.5 * n),
  },
  {
    id: 'bounty', name: 'Fat Rats', rarity: 0, max: 5,
    desc: 'Rats drop more XP.',
    value: (n) => `+${pct(0.3 * n)} XP`,
    set: (s, n) => (s.xpGain += 0.3 * n),
  },
  {
    id: 'soak', name: 'Soak It Up', rarity: 0, max: 3,
    desc: 'Heal faster while standing on your paint.',
    value: (n) => `+${pct(0.7 * n)} healing`,
    set: (s, n) => (s.paintRegen *= 1 + 0.7 * n),
  },
  {
    id: 'trail', name: 'Leaky Boots', rarity: 0, max: 3,
    desc: 'Leave a trail of your paint as you walk.',
    value: (n) => `${(0.7 + 0.5 * n).toFixed(1)} m wide trail`,
    set: (s, n) => (s.trail += 0.5 * n),
  },
  {
    id: 'luck', name: 'Lucky Charm', rarity: 0, max: 5,
    desc: 'Rarer cards, more crits and more health jugs. At 3 luck you get a 4th card.',
    value: (n) => `${n} luck, +${3 * n}% crits`,
    set: (s, n) => (s.luck += n),
  },
  {
    id: 'steady', name: 'Steady Hands', rarity: 0, max: 4, needs: 'recoil',
    desc: 'Your gun kicks less.',
    value: (n) => `-${15 * n}% recoil`,
    set: (s, n) => (s.recoil *= 1 - 0.15 * n),
  },

  // ---- Uncommon
  {
    id: 'sureshot', name: 'Sure Shot', rarity: 1, max: 4, needs: 'ammo',
    desc: 'Let your gun settle for 0.4 seconds and the next shot hits harder. Made for slow guns and short taps.',
    value: (n) => `+${pct(0.3 * n)} damage`,
    set: (s, n) => (s.sureShot += 0.3 * n),
  },
  {
    id: 'scatter', name: 'Scatter Shot', rarity: 1, max: 4, needs: 'shots',
    desc: 'Every shot fires extra shots in a fan.',
    value: (n) => `+${plural(n, 'shot')}`,
    set: (s, n) => (s.extraShots += n),
  },
  {
    id: 'bigone', name: 'The Big One', rarity: 1, max: 3,
    desc: 'Every 6th shot is enormous.',
    value: (n) => `${n + 1}× damage`,
    set: (s, n) => (s.bigOne += n + 1),
  },
  {
    id: 'cement', name: 'Wet Cement', rarity: 1, max: 3,
    desc: 'Your paint sets on rats: anything you hit is slowed for 2 seconds.',
    value: (n) => `${pct(0.1 + 0.15 * n)} slower`,
    set: (s, n) => (s.slow += 0.1 + 0.15 * n),
  },
  {
    id: 'bellyflop', name: 'Belly Flop', rarity: 1, max: 3,
    desc: 'Landing a jump slams paint out around you. The further you fall, the harder it hits.',
    value: (n) => `${4 * n} damage`,
    set: (s, n) => (s.slam += 4 * n),
  },
  {
    id: 'springs', name: 'Spring Soles', rarity: 1, max: 2,
    desc: 'Jump again in mid-air.',
    value: (n) => `+${plural(n, 'air jump')}`,
    set: (s, n) => (s.airJumps += n),
  },
  {
    id: 'scavenger', name: 'Scavenger', rarity: 1, max: 3, needs: 'ammo',
    desc: 'Every rat you splat puts paint back in your hopper.',
    value: (n) => `+${2 * n} ammo per kill`,
    set: (s, n) => (s.scavenge += 2 * n),
  },
  {
    id: 'thirst', name: 'Thirsty Coat', rarity: 1, max: 4,
    desc: 'Every rat you splat heals you.',
    value: (n) => `+${2 * n} health per kill`,
    set: (s, n) => (s.killHeal += 2 * n),
  },
  {
    id: 'acid', name: 'Acid Paint', rarity: 1, max: 3,
    // Softens rats up but can't kill them: it stops at a quarter of their health.
    desc: 'Rats standing in your paint corrode, down to a quarter of their health.',
    value: (n) => `${(0.7 * n).toFixed(1)} damage/s`,
    set: (s, n) => (s.acid += 0.7 * n),
  },
  // Your own paint. These only work while you stand on your paint, so the more
  // you paint, the more they're on.
  {
    id: 'turfdmg', name: 'Home Turf', rarity: 1, max: 5,
    desc: 'Hit harder while standing on your paint.',
    value: (n) => `+${pct(0.25 * n)} damage`,
    set: (s, n) => (s.turfDamage += 0.25 * n),
  },
  {
    id: 'turfspeed', name: 'Slipstream', rarity: 1, max: 3,
    desc: 'Skate along on your own paint. Adds to the usual boost.',
    value: (n) => `+${pct(0.15 * n)} speed`,
    set: (s, n) => (s.turfSpeed += 0.15 * n),
  },
  {
    id: 'turfarmor', name: 'Paint Armour', rarity: 1, max: 4,
    desc: 'Take less damage while standing on your paint.',
    value: (n) => `-${pct(0.14 * n)} damage taken`,
    set: (s, n) => (s.turfArmor += 0.14 * n),
  },
  {
    id: 'siphon', name: 'Paint Siphon', rarity: 1, max: 3, needs: 'ammo',
    desc: 'Your hopper refills itself while you stand on your paint.',
    value: (n) => `${pct(0.06 * n)} per second`,
    set: (s, n) => (s.siphon += 0.06 * n),
  },

  // ---- Rare
  {
    id: 'pierce', name: 'Penetrator', rarity: 2, max: 3, needs: 'shots',
    desc: 'Shots go through rats.',
    value: (n) => `+${plural(n, 'rat')}`,
    set: (s, n) => (s.pierce += n),
  },
  {
    id: 'bank', name: 'Bank Shot', rarity: 2, max: 3, needs: 'shots',
    desc: 'Shots bounce off walls and floors, splatting each one. Even beams.',
    value: (n) => `+${plural(n, 'bounce')}`,
    set: (s, n) => (s.bounce += n),
  },
  {
    id: 'split', name: 'Split Ends', rarity: 2, max: 3, needs: 'shots',
    desc: 'Shots that hit a rat break into shards that fly on for a third of the damage.',
    value: (n) => plural(n + 1, 'shard'),
    set: (s, n) => (s.split += n + 1),
  },
  {
    id: 'satellites', name: 'Paint Satellites', rarity: 2, max: 4,
    desc: 'Balls of paint orbit you. They batter rats and soak up incoming paintballs.',
    value: (n) => plural(n + 1, 'satellite'),
    set: (s, n) => (s.orbs += n + 1),
  },
  {
    id: 'frenzy', name: 'Feeding Frenzy', rarity: 2, max: 3,
    desc: 'Each kill makes you fire faster for 3 seconds. Stacks 6 times, and every kill resets the clock.',
    value: (n) => `up to +${pct(6 * (0.03 + 0.04 * n))} fire rate`,
    set: (s, n) => (s.frenzy += 0.03 + 0.04 * n),
  },
  {
    id: 'adrenaline', name: 'Adrenaline', rarity: 2, max: 3, needs: 'ammo',
    desc: 'Fire faster for 3 seconds after a reload.',
    value: (n) => `+${pct(0.5 * n)} fire rate`,
    set: (s, n) => (s.adrenaline += 0.5 * n),
  },
  {
    id: 'lastdrop', name: 'Last Drop', rarity: 2, max: 3, needs: 'ammo',
    desc: 'The last quarter of every hopper hits harder.',
    value: (n) => `+${pct(0.75 * n)} damage`,
    set: (s, n) => (s.lastDrop += 0.75 * n),
  },
  {
    id: 'landlord', name: 'Landlord', rarity: 2, max: 3,
    desc: "Earn XP every second for all the ground you've painted.",
    value: (n) => `${(0.1 * n).toFixed(1)} XP/s per 1% painted`,
    set: (s, n) => (s.landlord += 0.1 * n),
  },
  {
    id: 'territory', name: 'Territorial', rarity: 2, max: 3,
    desc: "Hit harder the more ground you've painted.",
    value: (n) => `+${pct(0.05 * n)} damage per 1%`,
    set: (s, n) => (s.territory += 0.05 * n),
  },
  {
    id: 'wildride', name: 'Wild Ride', rarity: 2, max: 3, needs: 'recoil',
    desc: 'Your gun kicks 20% harder per rank, and the longer it bucks the harder it hits. Hold on tight.',
    value: (n) => `up to +${pct(0.3 * n)} damage`,
    set: (s, n) => {
      s.recoil *= 1 + 0.2 * n;
      s.wildRide += 0.3 * n;
    },
  },
  {
    id: 'still', name: 'Still Life', rarity: 2, max: 3,
    desc: 'Stand still and your damage builds up over a second and a half. Move and it drains away. For people who like a good spot.',
    value: (n) => `up to +${pct(0.35 * n)} damage`,
    set: (s, n) => (s.still += 0.35 * n),
  },
  {
    id: 'hangtime', name: 'Hang Time', rarity: 2, max: 3,
    desc: 'Hit harder while your feet are off the ground, and jumping no longer spoils your aim.',
    value: (n) => `+${pct(0.3 * n)} damage in the air`,
    set: (s, n) => (s.air += 0.3 * n),
  },
  {
    id: 'personal', name: 'Personal Space', rarity: 2, max: 3,
    desc: 'Hit rats within 6 metres of you harder, and knock them back.',
    value: (n) => `+${pct(0.3 * n)} damage up close`,
    set: (s, n) => (s.near += 0.3 * n),
  },
  {
    id: 'longgame', name: 'The Long Game', rarity: 2, max: 3, needs: 'shots',
    desc: 'The further away a rat is, the harder you hit it, up to 40 metres.',
    value: (n) => `+${pct(0.15 * n)} damage per 10 m`,
    set: (s, n) => (s.far += 0.15 * n),
  },
  {
    id: 'numbers', name: 'Paint by Numbers', rarity: 2, max: 3,
    desc: 'Every 6th hit on the same rat bursts, hurting it and anything beside it. Made for fast guns.',
    value: (n) => `${5 * n} damage burst`,
    set: (s, n) => (s.combo += 5 * n),
  },
  {
    id: 'splashback', name: 'Splash Back', rarity: 2, max: 3,
    desc: 'When you get hit, shards of your paint fly out of you in every direction.',
    value: (n) => `${plural(6 + 6 * n, 'shard')}, 3 damage each`,
    set: (s, n) => (s.thorns += 6 + 6 * n),
  },

  // ---- Epic
  {
    id: 'rocket', name: 'Rocket Recoil', rarity: 3, max: 2, needs: 'recoil',
    desc: 'Your gun kicks you as well: every shot launches you backwards, and the harder it kicks the further you go. Fire at the floor to fly.',
    value: (n) => ['', 'a huge shove', 'cleared for launch'][n],
    set: (s, n) => (s.rocket += 0.5 + 0.5 * n),
  },
  {
    id: 'popcorn', name: 'Chain Reaction', rarity: 3, max: 3,
    desc: 'Splatted rats explode, hurting every rat nearby. Those can explode too.',
    value: (n) => `${pct(0.15 + 0.2 * n)} of its max health as damage`,
    set: (s, n) => (s.pop += 0.15 + 0.2 * n),
  },
  {
    id: 'static', name: 'Static Paint', rarity: 3, max: 3,
    desc: 'Every hit zaps the nearest rats for a third of the damage.',
    value: (n) => plural(n, 'extra rat'),
    set: (s, n) => (s.zap += n),
  },
  {
    id: 'smart', name: 'Smart Paint', rarity: 3, max: 2, needs: 'shots',
    desc: 'Shots bend towards rats near your crosshair.',
    value: (n) => ['', 'gentle curve', 'sharp curve'][n],
    set: (s, n) => (s.seek += 2.5 * n),
  },
  {
    id: 'geyser', name: 'Old Faithful', rarity: 3, max: 3,
    desc: 'Every 2.5 seconds your paint erupts under rats standing in it, throwing them in the air.',
    value: (n) => `${plural(n, 'geyser')}, 40% of max health each`,
    set: (s, n) => (s.geyser += n),
  },
  {
    id: 'spill', name: 'Spill Reload', rarity: 3, max: 2, needs: 'ammo',
    desc: 'Reloading dumps your hopper in a ring of paint around you.',
    value: (n) => `${5 * n} damage`,
    set: (s, n) => (s.spill += 5 * n),
  },
  {
    id: 'glass', name: 'Glass Cannon', rarity: 3, max: 3,
    desc: 'Enormous damage. Much less health. Your choice.',
    value: (n) => `+${pct(0.5 * n)} damage, -${20 * n}% health`,
    set: (s, n) => {
      s.damage += 0.5 * n;
      s.hpMul -= 0.2 * n;
    },
  },
  {
    id: 'overspray', name: 'Overspray', rarity: 3, max: 2,
    desc: 'Damage a rat didn\'t need jumps to the nearest one, and can keep jumping. Made for guns that hit far too hard.',
    value: (n) => `${pct(0.5 * n)} of what's left over`,
    set: (s, n) => (s.overkill += 0.5 * n),
  },
  {
    id: 'bubblewrap', name: 'Bubble Wrap', rarity: 3, max: 3,
    desc: 'A bubble takes a hit for you, then pops and blows nearby rats back. It grows again by itself.',
    value: (n) => `back in ${14 - 3 * n} s`,
    set: (s, n) => (s.bubble = 14 - 3 * n),
  },
  {
    id: 'goldleaf', name: 'Gold Leaf', rarity: 3, max: 3,
    desc: 'More critical hits, and they hit harder. Rats finished off by one drop an extra gem.',
    value: (n) => `+${8 * n}% crits, ${(2 + 0.5 * n).toFixed(1)}× damage`,
    set: (s, n) => {
      s.crit += 0.08 * n;
      s.critDamage += 0.5 * n;
    },
  },

  // ---- Legendary
  {
    id: 'ducks', name: 'Duck Squad', rarity: 4, max: 3,
    desc: 'An armed rubber duck hovers at your shoulder and shoots rats by itself. Gets better with your damage and gun rank.',
    value: (n) => plural(n, 'duck'),
    set: (s, n) => (s.ducks += n),
  },
  {
    id: 'plughole', name: 'Plughole', rarity: 4, max: 2,
    desc: 'Every so many kills, a plughole opens under the rat you splatted, drags everything nearby into it, then blows.',
    value: (n) => `every ${14 - 4 * n} kills`,
    set: (s, n) => (s.drain = 14 - 4 * n),
  },
  {
    id: 'echo', name: 'Echo Chamber', rarity: 4, max: 2,
    desc: 'Every shot fires again a moment later, for free.',
    value: (n) => `${pct(0.2 + 0.3 * n)} damage echo`,
    set: (s, n) => (s.echo += 0.2 + 0.3 * n),
  },
  {
    id: 'secondcoat', name: 'Second Coat', rarity: 4, max: 1,
    desc: 'Once per run, dying blows up everything around you and you get back up.',
    value: () => 'back at half health',
    set: (s) => (s.revive = 1),
  },
  {
    id: 'encore', name: 'Second Helping', rarity: 4, max: 2,
    desc: 'Pick two more cards, right now.',
    value: () => '+2 level-ups',
    set: () => {},
    onPick: (g) => (g.pendingLevels += 2),
  },
];

export const upgradeById = (id) => UPGRADES.find((u) => u.id === id);

export function baseStats() {
  return {
    // Multipliers on the gun's own stats.
    fireRate: 1,
    damage: 1,
    splat: 1,
    ballSpeed: 1,
    mag: 1,
    reload: 1,
    // Additions.
    extraShots: 0,
    splash: 0,
    pierce: 0,
    scavenge: 0,
    adrenaline: 0,
    lastDrop: 0,
    spill: 0,
    killHeal: 0,
    luck: 0,
    xpGain: 1,
    // Recoil (see Gun.kickView).
    recoil: 1, // multiplier
    sureShot: 0,
    wildRide: 0,
    rocket: 0,
    // The experimental ones (see src/effects.js).
    bigOne: 0, // damage multiplier of every `bigEvery`th shot (0 = off)
    bigEvery: 6,
    slow: 0,
    slam: 0,
    airJumps: 0,
    bounce: 0,
    split: 0,
    orbs: 0,
    frenzy: 0,
    pop: 0,
    zap: 0,
    seek: 0,
    geyser: 0,
    echo: 0,
    revive: 0,
    // Own-paint bonuses.
    turfDamage: 0,
    turfSpeed: 0,
    turfArmor: 0,
    siphon: 0,
    acid: 0,
    trail: 0,
    landlord: 0,
    territory: 0,
    // Ways to play (see src/effects.js and Gun.fire).
    still: 0, // damage, at full, for standing still
    air: 0, // damage in mid-air
    near: 0, // damage to rats close to you
    far: 0, // damage per 10 m of distance
    combo: 0, // damage of the burst on every 6th hit on the same rat
    thorns: 0, // shards let off when you're hit
    overkill: 0, // share of leftover damage passed on
    bubble: 0, // seconds for Bubble Wrap to grow back (0 = none)
    crit: 0, // extra chance
    critDamage: 0, // extra multiplier
    ducks: 0,
    drain: 0, // kills per plughole (0 = none)
    // Player.
    speed: 6.5,
    maxHp: 100,
    hpMul: 1,
    magnet: 3,
    paintRegen: 3,
  };
}

/**
 * Works out the whole build from scratch: your stats, the gun as modified by
 * its synergies, and which synergies are on. `ranks` is { powerUpId: rank }.
 */
export function computeBuild(ranks, gunDef) {
  const stats = baseStats();
  for (const u of UPGRADES) if (ranks[u.id] > 0) u.set(stats, ranks[u.id]);
  const synergies = activeSynergies(gunDef, ranks);
  let def = gunDef;
  if (synergies.length) {
    // A private copy for the synergies to edit.
    def = { ...gunDef, shot: structuredClone(gunDef.shot) };
    if (def.opener) def.opener = structuredClone(def.opener);
    if (def.melee) def.melee = { ...def.melee };
    if (def.charge) def.charge = { ...def.charge };
    for (const x of synergies) x.mod(def, stats);
  }
  stats.maxHp = Math.round(stats.maxHp * stats.hpMul);
  return { stats, def, synergies };
}

/** Critical-hit chance, from luck and Gold Leaf. */
export const critChance = (s) => 0.03 + s.luck * 0.03 + s.crit;

/** How many cards to offer. */
export const cardCount = (s) => (s.luck >= 3 ? 4 : 3);

// ---------------------------------------------------------------- level-up hands

/** Picks one of `items` at random, weighted by weight(item). */
function weighted(items, weight) {
  let x = Math.random() * items.reduce((a, it) => a + weight(it), 0);
  for (const it of items) if ((x -= weight(it)) <= 0) return it;
  return items.at(-1);
}

/** Picks a rarity index, with luck shifting the odds upward. */
export function rollRarity(luck) {
  const odds = RARITIES.map((r, i) => (i === 0 ? r.weight / (1 + luck * 0.3) : r.weight * (1 + luck * 0.25 * i)));
  return weighted([0, 1, 2, 3, 4], (i) => odds[i]);
}

const GUN_CARD_CHANCE = 0.3; // per card, at most one gun card a hand
const PARTNER_WEIGHT = [3, 2.4, 1.6, 1, 0.6]; // which fusing gun turns up, by its rarity
// Fusions start out unlikely and get likelier with every card you've taken, so
// the first few levels are about the gun you've got.
const fuseWeight = (cardsTaken) => Math.min(5, 0.3 + cardsTaken * 0.3);

/**
 * Builds the level-up hand. Each card rolls a rarity, then something of that
 * rarity (or the nearest one with anything left). Power-ups you already have,
 * or that would switch on a synergy with your gun, come up more often.
 */
export function rollHand(stats, ranks, gun) {
  const hand = [];
  const def = gun.base;
  const flies = !def.melee || !!def.slashShot;
  const useful = (u) => !(u.needs === 'ammo' && def.melee) && !(u.needs === 'shots' && !flies) && !(u.needs === 'recoil' && recoilPerSecond(def) < 1.5);
  const left = (r) => UPGRADES.filter((u) => u.rarity === r && (ranks[u.id] || 0) < u.max && useful(u) && !hand.some((c) => c.id === u.id));
  const likes = (u) => 1 + (ranks[u.id] ? 0.6 : 0) + (synergiesOf(def).some((x) => x.up === u.id) && !ranks[u.id] ? 1.5 : 0);
  let gunOffered = false;

  for (let k = cardCount(stats); k > 0; k--) {
    const rolled = rollRarity(stats.luck);
    if (!gunOffered && Math.random() < GUN_CARD_CHANCE) {
      const card = rollGunCard(rolled, ranks, gun);
      if (card) {
        hand.push(card);
        gunOffered = true;
        continue;
      }
    }
    // The rolled rarity, then lower ones, then higher ones.
    for (const r of [0, 1, 2, 3, 4].sort((a, b) => (a > rolled) - (b > rolled) || Math.abs(a - rolled) - Math.abs(b - rolled))) {
      const ups = left(r);
      if (!ups.length) continue;
      hand.push(upgradeCard(weighted(ups, likes), ranks, def));
      break;
    }
  }
  // All the power-ups are maxed, but the gun may not be.
  if (!hand.length) {
    const card = rollGunCard(rollRarity(stats.luck), ranks, gun);
    if (card) hand.push(card);
  }
  return hand;
}

/**
 * One of: rank up your gun, fuse it with another, or swap to a new one.
 * Swaps never offer a gun less rare than yours, or one you've already had.
 * Fusions ignore both rules: that's how the weak guns stay worth finding.
 */
function rollGunCard(rolled, ranks, gun) {
  const def = gun.base;
  const options = [];
  if (gun.rank < MAX_GUN_RANK) options.push({ w: 3, make: () => gunRankCard(gun) });
  const partners = partnersOf(def).map((x) => x.gun);
  if (partners.length) {
    const taken = gun.rank - 1 + Object.values(ranks).reduce((a, b) => a + b, 0);
    options.push({ w: fuseWeight(taken), make: () => gunCard(weighted(partners, (w) => PARTNER_WEIGHT[w.rarity]), ranks, gun) });
  }
  const floor = def.fusion ? 3 : def.rarity;
  const swaps = WEAPON_LIST.filter((w) => w.rarity === rolled && w.rarity >= floor && !gun.owned.has(w.id) && !fusionOf(def.id, w.id));
  if (swaps.length) options.push({ w: 4, make: () => gunCard(swaps[(Math.random() * swaps.length) | 0], ranks, gun) });
  return options.length ? weighted(options, (o) => o.w).make() : null;
}

// ---- Cards. Plain data for the HUD, plus pick(game).

export function upgradeCard(u, ranks, gunDef) {
  const rank = ranks[u.id] || 0;
  const syn = rank ? [] : synergiesOf(gunDef).filter((x) => x.up === u.id);
  return {
    id: u.id,
    kind: 'upgrade',
    rarity: RARITIES[u.rarity],
    tier: u.rarity,
    name: u.name,
    desc: u.desc,
    rank,
    max: u.max,
    now: rank ? u.value(rank) : null,
    next: u.value(rank + 1),
    gains: syn.map((x) => ({ name: x.name, desc: x.desc, with: gunDef.name })),
    pick: (g) => g.addRank(u),
  };
}

function gunRankCard(gun) {
  const def = gun.base;
  const bonus = (n) => `+${pct(gunRankMul(n) - 1)} damage`;
  return {
    id: 'gunrank',
    kind: 'gunrank',
    gun: def,
    rarity: gunRarity(def),
    tier: def.fusion ? 4 : def.rarity,
    name: def.name,
    desc: 'Tune up the gun in your hands. Gun rank stays with you when you swap or fuse.',
    rank: gun.rank,
    max: MAX_GUN_RANK,
    now: gun.rank > 1 ? bonus(gun.rank) : null,
    next: bonus(gun.rank + 1),
    pick: (g) => g.gun.rankUp(),
  };
}

/** A gun on offer: a fusion if it fuses with yours, otherwise a swap. */
export function gunCard(w, ranks, gun) {
  const held = gun.base;
  const fusion = held.fusion ? undefined : fusionOf(held.id, w.id);
  const result = fusion ?? w;
  const before = activeSynergies(held, ranks);
  const after = activeSynergies(result, ranks);
  return {
    id: `w:${w.id}`,
    kind: fusion ? 'fusion' : 'weapon',
    gun: result,
    rarity: gunRarity(result),
    tier: fusion ? 4 : w.rarity,
    name: result.name,
    recipe: fusion && recipe(fusion),
    desc: result.role,
    stats: weaponSummary(result),
    rank: gun.rank,
    max: MAX_GUN_RANK,
    keeps: true,
    foot: fusion ? 'Keeps your gun rank.' : `Swaps out your ${held.name}. Keeps your gun rank.`,
    gains: after.filter((x) => !before.includes(x)).map((x) => ({ name: x.name, desc: x.desc, with: upgradeById(x.up).name })),
    loses: before.filter((x) => !after.includes(x)).map((x) => x.name),
    pick: (g) => g.gun.pickUp(WEAPONS[w.id]),
  };
}
