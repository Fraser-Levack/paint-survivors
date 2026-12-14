import { WEAPONS, WEAPON_LIST } from './weapons.js';
import { gunRarity, MAX_GUN_RANK, RARITIES, roman, UPGRADES, upgradeById } from './upgrades.js';
import { ALL_FUSIONS, FUSIONS, recipe, SYNERGIES } from './synergies.js';

// A dev console for testing: press ` (backquote) during a run. It pauses the
// game and shows every gun and fusion (click to equip), your gun rank, quick
// toggles, and a command line (type `help`). Close with ` or Esc.

const HELP = [
  ['give <gun> [rank]', 'equip a gun or fusion (id or name, e.g. "give long 3")'],
  ['pickup <gun>', 'pick a gun up as if from a card: fuses if it can'],
  ['rank <1-5>', 'set your gun rank'],
  ['weapons', 'list the guns'],
  ['fusions', 'list the gun fusions'],
  ['upgrade <id> [ranks]', 'add ranks of a power-up (e.g. "upgrade pierce 2")'],
  ['upgrades', 'list the power-ups'],
  ['synergies', 'list the gun + power-up synergies'],
  ['reset', 'lose every power-up and go back to a rank I Splat Marker'],
  ['god', 'toggle taking no damage'],
  ['ammo', 'toggle infinite ammo (no reloads)'],
  ['spawns', 'toggle enemy spawning'],
  ['spawn [n] [kind]', 'send a pack of n enemies, or n of one variant (e.g. "spawn 3 sniper")'],
  ['time <seconds>', 'skip to a point in the run: later is tougher, with more variants'],
  ['kill', 'splat every enemy'],
  ['level [n]', 'gain n levels (cards open when you close the console)'],
  ['heal', 'full health'],
  ['clear', 'clear this log'],
];

export class DevConsole {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.history = [];
    this.historyAt = 0;
    this.reset();

    const el = (this.el = document.createElement('div'));
    el.id = 'devconsole';
    el.innerHTML = `
      <div class="dc-head"><b>DEV CONSOLE</b><span>\` or Esc to close · type <i>help</i></span></div>
      <div class="dc-row dc-ranks"></div>
      <div class="dc-row dc-guns"></div>
      <div class="dc-row dc-fusions"></div>
      <div class="dc-row dc-toggles"></div>
      <div class="dc-log"></div>
      <input class="dc-input" spellcheck="false" autocomplete="off" placeholder="give sniper 3">`;
    document.body.appendChild(el);
    this.log$ = el.querySelector('.dc-log');
    this.input = el.querySelector('.dc-input');

    const ranks = el.querySelector('.dc-ranks');
    for (let r = 1; r <= MAX_GUN_RANK; r++) {
      const b = document.createElement('button');
      b.textContent = `Gun rank ${roman(r)}`;
      b.onclick = () => this.run(`rank ${r}`);
      ranks.appendChild(b);
    }
    const addGuns = (list, row) => {
      for (const w of list) {
        const b = document.createElement('button');
        b.textContent = w.name;
        b.title = w.fusion ? `${w.id}: ${recipe(w)}` : w.id;
        b.style.setProperty('--rar', gunRarity(w).color);
        b.onclick = () => this.give(w);
        el.querySelector(row).appendChild(b);
      }
    };
    addGuns(WEAPON_LIST, '.dc-guns');
    addGuns(ALL_FUSIONS, '.dc-fusions');
    const toggles = el.querySelector('.dc-toggles');
    this.toggleButtons = {};
    for (const [label, cmd] of [['God mode', 'god'], ['Infinite ammo', 'ammo'], ['Spawns off', 'spawns'], ['Spawn pack', 'spawn 6'], ...game.enemies.variants.map((v) => [`${v.name} x3`, `spawn 3 ${v.id}`]), ['Kill all', 'kill'], ['Heal', 'heal'], ['+1 level', 'level']]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => this.run(cmd);
      toggles.appendChild(b);
      this.toggleButtons[cmd] = b;
    }

    // Keys typed into the console stay out of the game (movement, R, M...).
    this.input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.code === 'Backquote' || e.code === 'Escape') {
        e.preventDefault();
        this.close(e.code === 'Escape');
      } else if (e.code === 'Enter') {
        const cmd = this.input.value.trim();
        this.input.value = '';
        if (cmd) {
          this.history.push(cmd);
          this.historyAt = this.history.length;
          this.run(cmd);
        }
      } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
        e.preventDefault();
        this.historyAt = Math.max(0, Math.min(this.history.length, this.historyAt + (e.code === 'ArrowUp' ? -1 : 1)));
        this.input.value = this.history[this.historyAt] ?? '';
      }
    });
    this.input.addEventListener('keyup', (e) => e.stopPropagation());
    addEventListener('keydown', (e) => {
      if (e.code !== 'Backquote' || this.open) return;
      if (game.state !== 'playing' && game.state !== 'paused') return;
      e.preventDefault();
      this.show();
    });
    this.print('Click a gun or fusion (pink) to equip it. Type help for commands.');
  }

  /** A new run starts without cheats. */
  reset() {
    this.game.dev = { god: false, ammo: false, noSpawn: false }; // read by the game
  }

  show() {
    const g = this.game;
    this.open = true;
    this.resumeState = g.state;
    g.state = 'console'; // set first, so losing pointer lock doesn't open the pause screen
    g.firing = false;
    g.gun.aiming = false;
    g.gun.setScope(false);
    for (const k in g.player.keys) g.player.keys[k] = false;
    g.hud.hideOverlay();
    g.player.controls.unlock();
    this.el.classList.add('on');
    this.refresh();
    setTimeout(() => this.input.focus(), 0);
  }

  /** Close and resume. Pending level-ups open their cards. */
  close(toPause = false) {
    const g = this.game;
    this.open = false;
    this.el.classList.remove('on');
    this.input.blur();
    if (toPause) g.pause();
    else if (g.pendingLevels > 0) g.openLevelUp();
    else g.resume(); // a key press counts as a gesture; if refused, the pause screen comes up
  }

  refresh() {
    const d = this.game.dev;
    [...this.el.querySelector('.dc-ranks').children].forEach((b, i) => b.classList.toggle('on', i + 1 === this.game.gun.rank));
    this.toggleButtons.god.classList.toggle('on', d.god);
    this.toggleButtons.ammo.classList.toggle('on', d.ammo);
    this.toggleButtons.spawns.classList.toggle('on', d.noSpawn);
  }

  print(text, kind = '') {
    const line = document.createElement('div');
    line.className = kind;
    line.textContent = this.game.hud.say(text);
    this.log$.appendChild(line);
    while (this.log$.children.length > 200) this.log$.firstChild.remove();
    this.log$.scrollTop = this.log$.scrollHeight;
  }

  give(w) {
    this.game.gun.equip(w);
    this.game.hud.update(this.game, 0);
    this.print(`Equipped ${w.name} ${roman(this.game.gun.rank)}.`, 'ok');
  }

  findGun(q) {
    q = q.toLowerCase();
    const all = [...WEAPON_LIST, ...ALL_FUSIONS];
    return (
      WEAPONS[q] ||
      FUSIONS[q] ||
      all.find((w) => w.name.toLowerCase() === q) ||
      all.find((w) => w.id.startsWith(q) || w.name.toLowerCase().startsWith(q)) ||
      all.find((w) => w.name.toLowerCase().includes(q))
    );
  }

  run(line) {
    const g = this.game;
    this.print(`> ${line}`, 'cmd');
    const [cmd, ...args] = line.trim().split(/\s+/);
    const d = g.dev;
    switch (cmd.toLowerCase()) {
      case 'help':
        for (const [c, text] of HELP) this.print(`${c.padEnd(30)} ${text}`);
        break;
      case 'weapons':
        for (const w of WEAPON_LIST) this.print(`${w.id.padEnd(12)} ${w.name}`);
        break;
      case 'fusions':
        for (const f of ALL_FUSIONS) this.print(`${f.id.padEnd(12)} ${f.name.padEnd(26)} ${recipe(f)}`);
        break;
      case 'synergies':
        for (const x of SYNERGIES) this.print(`${x.name.padEnd(20)} ${WEAPONS[x.gun].name} + ${upgradeById(x.up).name}: ${x.desc}`);
        break;
      case 'give':
      case 'pickup': {
        // The gun rank may be the last word: "give long drip 3".
        const rank = /^[1-5]$/.test(args.at(-1)) ? +args.pop() : 0;
        const name = args.join(' ');
        const w = name && this.findGun(name);
        if (!w) return this.print(`No gun matches "${name}". Try: weapons, fusions`, 'err');
        if (rank) g.gun.rank = rank;
        if (cmd.toLowerCase() === 'give' || w.fusion) this.give(w);
        else {
          g.gun.pickUp(w);
          this.print(`Picked up ${w.name}: you have ${g.gun.def.name}.`, 'ok');
        }
        break;
      }
      case 'rank':
        g.gun.rank = Math.max(1, Math.min(MAX_GUN_RANK, +args[0] || 1));
        this.print(`Gun rank ${roman(g.gun.rank)}.`, 'ok');
        break;
      case 'upgrades':
        for (const u of UPGRADES) this.print(`${u.id.padEnd(12)} ${u.name.padEnd(18)} ${RARITIES[u.rarity].name}, ${u.max} rank${u.max > 1 ? 's' : ''}`);
        break;
      case 'upgrade': {
        const q = (args[0] || '-').toLowerCase();
        const u = upgradeById(q) || UPGRADES.find((x) => x.name.toLowerCase().startsWith(q));
        if (!u) return this.print(`No power-up "${args[0] ?? ''}". Try: upgrades`, 'err');
        g.addRank(u, Math.max(1, +args[1] || 1));
        const n = g.ranks[u.id];
        this.print(`${u.name} rank ${n} / ${u.max}: ${u.value(n)}`, 'ok');
        break;
      }
      case 'reset':
        g.ranks = {};
        g.gun.rank = 1;
        this.give(WEAPONS.marker);
        break;
      case 'god':
        d.god = !d.god;
        this.print(`God mode ${d.god ? 'on' : 'off'}.`, 'ok');
        break;
      case 'ammo':
        d.ammo = !d.ammo;
        this.print(`Infinite ammo ${d.ammo ? 'on' : 'off'}.`, 'ok');
        break;
      case 'spawns':
        d.noSpawn = !d.noSpawn;
        this.print(`Enemy spawning ${d.noSpawn ? 'off' : 'on'}.`, 'ok');
        break;
      case 'spawn': {
        const n = Math.max(1, Math.min(40, +args[0] || 6));
        const kinds = [g.enemies.ordinary, ...g.enemies.variants];
        const kind = args[1] && kinds.find((k) => k.id === args[1].toLowerCase());
        if (args[1] && !kind) return this.print(`No "${args[1]}" on this map. Try: ${kinds.map((k) => k.id).join(', ')}`, 'err');
        g.spawnPack(n, kind);
        this.print(`Sent a pack of up to ${n} (${g.enemies.list.length} enemies now).`, 'ok');
        break;
      }
      case 'time':
        if (!(+args[0] >= 0)) return this.print('How many seconds in? e.g. "time 300"', 'err');
        g.time = +args[0];
        this.print(`${g.time} seconds into the run.`, 'ok');
        break;
      case 'kill': {
        const n = g.enemies.list.length;
        for (const e of [...g.enemies.list]) g.enemies.damage(e, 1e9);
        this.print(`Splatted ${n} enemies.`, 'ok');
        break;
      }
      case 'level': {
        const n = Math.max(1, Math.min(20, +args[0] || 1));
        g.level += n;
        g.pendingLevels += n;
        g.xpNext = g.xpFor(g.level);
        this.print(`+${n} level${n > 1 ? 's' : ''}: the cards open when you close the console.`, 'ok');
        break;
      }
      case 'heal':
        g.player.heal(1e9);
        this.print('Healed.', 'ok');
        break;
      case 'clear':
        this.log$.innerHTML = '';
        break;
      default:
        this.print(`Unknown command "${cmd}". Type help.`, 'err');
    }
    this.refresh();
    g.hud.update(g, 0); // the game is paused: show the new gun, ammo and health now
  }
}
