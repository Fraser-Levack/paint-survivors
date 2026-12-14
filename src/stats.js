import { baseStats, critChance, gunRankMul } from './upgrades.js';

// The "Your stats" list on the pause and game-over screens: what your build adds
// up to, in real units, worked out the same way the game does it (see Gun.fire
// and Player.update). Each row uses the icon of the power-up that raises it, so
// you know what to look for on the next level-up.

const round = (x, places = 1) => String(+x.toFixed(places));
const pct = (x) => `${Math.round(x * 100)}%`;

/** Shots a second at full tilt, for a gun with a given fire-rate multiplier. */
function shotsPerSecond(def, fireRate) {
  // Holding a full draw each time; bursts count every shot in them.
  const wait = (def.spinInterval ?? def.interval) + (def.charge?.time ?? 0);
  return ((def.burst ?? 1) / wait) * fireRate;
}

/**
 * Rows of { icon, label, value, change }, where change is 1 (better than you
 * started with), -1 (worse) or 0. Gun rows compare against the same gun with no
 * rank or power-ups.
 */
export function playerStats(game) {
  const s = game.stats;
  const def = game.gun.def; // with its synergies
  const raw = game.gun.base;
  const start = baseStats();
  const rows = [];
  const row = (icon, label, now, before, show, lowerIsBetter = false) => {
    const diff = Math.abs(now - before) < 1e-6 ? 0 : Math.sign(now - before);
    rows.push({ icon, label, value: show(now), change: lowerIsBetter ? -diff : diff });
  };

  row('coat', 'Max health', s.maxHp, start.maxHp, (x) => round(x, 0));
  row('soak', 'Healing on your paint', s.paintRegen, start.paintRegen, (x) => `${round(x)}/s`);
  row('feet', 'Move speed', s.speed * (def.moveMul ?? 1), start.speed, (x) => `${round(x)} m/s`);
  const pellets = def.slashShot || def.pellets <= 1 ? '' : ` × ${def.pellets}`;
  row('heavy', 'Damage', def.damage * gunRankMul(game.gun.rank) * s.damage, raw.damage, (x) => round(x) + pellets);
  row('rapid', def.melee ? 'Swings' : 'Fire rate', shotsPerSecond(def, s.fireRate), shotsPerSecond(raw, 1), (x) => `${round(x)}/s`);
  row('sureshot', 'Critical hits', critChance(s) + (def.critBonus ?? 0), critChance(start), pct);
  if (!def.melee) {
    row('hopper', 'Hopper', game.gun.mag, raw.mag, (x) => round(x, 0));
    row('loader', def.shellReload ? 'Reload, each' : 'Reload', game.gun.reloadTime, raw.reload, (x) => `${round(x, 2)} s`, true);
  }
  if (raw.recoil[0] > 0) row('steady', 'Recoil', (def.recoil[0] / raw.recoil[0]) * s.recoil, 1, pct, true);
  row('magnet', 'Pickup reach', s.magnet, start.magnet, (x) => `${round(x)} m`);
  row('bounty', 'XP gain', s.xpGain, start.xpGain, pct);
  row('luck', 'Luck', s.luck, start.luck, (x) => round(x, 0));
  return rows;
}
