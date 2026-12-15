import { TEAM } from './constants.js';
import { PAINTS, THEIRS, yourPaint } from './paintColor.js';
import { MAX_GUN_RANK, gunRankMul, gunRarity, RARITIES, roman, upgradeById } from './upgrades.js';
import { partnersOf, synergiesOf } from './synergies.js';
import { playerStats } from './stats.js';
import { gunIcon, icon } from './icons.js';
import { Crosshair } from './crosshair.js';

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const CARD_LOCK = 0.9; // seconds the level-up cards ignore clicks after opening
const END_LOCK = 1.3; // and the buttons on the game-over screen

/**
 * The rank strip: one numbered tab per rank, like the tints on a paint chip.
 * `rank` are painted, the next one is highlighted if `next`, the rest are blank.
 */
const strip = (rank, max, next = false) =>
  `<div class="strip">${Array.from({ length: max }, (_, i) => `<i class="${i < rank ? 'on' : next && i === rank ? 'next' : ''}">${roman(i + 1)}</i>`).join('')}</div>`;

/** "+50% damage", "+75% damage" → "+50%": drops the words a change has in common with what it becomes. */
function trimShared(now, next) {
  const a = now.split(' ');
  const b = next.split(' ');
  while (a.length > 1 && b.length > 1 && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  return a.join(' ');
}

const $ = (id) => document.getElementById(id);

function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export class Hud {
  constructor() {
    this.el = {
      hud: $('hud'),
      health: $('health'),
      hpFill: $('hp-fill'),
      hpText: $('hp-text'),
      xpFill: $('xp-fill'),
      level: $('level'),
      timer: $('timer'),
      kills: $('kills'),
      tray: $('tray'),
      turfPlayer: $('turf-player'),
      turfEnemy: $('turf-enemy'),
      turfYou: $('turf-you').querySelector('b'),
      turfThem: $('turf-them').querySelector('b'),
      ground: $('ground-hint'),
      splats: $('splats'),
      vignette: $('damage-vignette'),
      overlay: $('overlay'),
      levelup: $('levelup'),
      cards: $('cards'),
      toast: $('toast'),
      notes: $('notes'),
      gunPic: $('gun-pic'),
      gunName: $('gun-name').querySelector('b'),
      gunRank: $('gun-rank'),
      ammo: $('ammo'),
      ammoCur: $('ammo-cur'),
      ammoMax: $('ammo-max'),
      reloadFill: $('reload-fill'),
      crosshair: $('crosshair'),
    };
    this.el.hud.querySelectorAll('[data-icon]').forEach((e) => e.insertAdjacentHTML('afterbegin', icon(e.dataset.icon)));
    this.shown = {}; // what each part of the HUD last showed, so only changes touch the page
    this.crosshair = new Crosshair(this.el.crosshair);
    this.lastHp = null;
    this.hurt = 0;
    this.turfTimer = 0;
    this.levelUpOpen = false;

    addEventListener('keydown', (e) => {
      if (!this.levelUpOpen || this.cardsLocked) return;
      const n = Number(e.key);
      const card = this.el.cards.children[n - 1];
      if (card) card.click();
    });
  }

  /**
   * Card and menu text is written about rats. This swaps in whatever lives on
   * the current map ("Fat Rats" → "Fat Fish"), keeping capitals.
   */
  say(text) {
    const sp = this.game?.enemies.species;
    if (!sp || sp.name === 'rat') return text;
    const article = /^[aeiou]/.test(sp.name) ? 'an' : 'a';
    text = text.replace(/\b(a) (?=rat\b)/gi, (_, a) => `${a === 'A' ? cap(article) : article} `);
    return text.replace(/\b(rat)(s?)\b/gi, (word, _, many) => {
      const name = many ? sp.plural : sp.name;
      return word[0] === 'R' ? cap(name) : name;
    });
  }

  /** Ready for a new run: nothing left over from the last one. */
  reset() {
    this.shown = { foe: this.shown.foe }; // (the enemy on this map is still the same)
    this.lastHp = null;
    this.hurt = 0;
    this.turfTimer = 0;
    this.el.vignette.style.opacity = 0;
    this.el.splats.innerHTML = '';
    this.el.toast.className = '';
    this.hideLevelUp();
  }

  /** Opens a full-screen menu. `kind` picks its colours and layout. */
  open(kind, html) {
    const o = this.el.overlay;
    o.className = kind;
    o.innerHTML = html;
    o.scrollTop = 0;
    document.body.classList.toggle('no-hud', kind === 'select' || kind === 'start');
    removeEventListener('keydown', this.menuKey);
    this.menuKey = null;
    clearTimeout(this.endTimer);
    return (sel) => o.querySelector(sel);
  }

  /** Keys for the open menu; they go away with it. */
  onMenuKey(fn) {
    this.menuKey = (e) => {
      if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) fn(e);
    };
    addEventListener('keydown', this.menuKey);
  }

  /**
   * The map select screen: one lane per map. The last map you played is already
   * built, so its lane is a window onto the real thing.
   * onPick(level) is called when a map is chosen.
   */
  showMapSelect(levels, last, onPick) {
    this.open(
      'select',
      `<header><h1 class="wordmark"><span>Paint</span><span>Survivors</span></h1><p>Pick a map. Click one, or press its number.</p></header>
      <div class="maps">${levels
        .map(
          (l, i) => `
        <button class="map ${l.id}${l.id === last ? ' live' : ''}" data-i="${i}">
          <span class="art"${l.id === last ? '' : ` style="background-image:url(${import.meta.env.BASE_URL}maps/${l.id}.jpg)"`}></span>
          <span class="num">${i + 1}</span>
          <span class="plate">
            ${icon(l.id)}
            <span class="name">${l.name}</span>
            <span class="blurb">${l.blurb}</span>
            <span class="foe">${icon(l.enemy)}${l.foe}</span>
          </span>
        </button>`,
        )
        .join('')}</div>`,
    );
    this.onMenuKey((e) => levels[Number(e.key) - 1] && onPick(levels[Number(e.key) - 1]));
    this.el.overlay.querySelectorAll('.map').forEach((b) => (b.onclick = () => onPick(levels[Number(b.dataset.i)])));
  }

  /** The start screen: the controls, what paint does, and the colour of yours. */
  showMenu(level, { onStart, onMaps, onPaint }) {
    const keys = (...k) => k.map((x) => `<kbd>${x}</kbd>`).join('');
    const control = (how, what) => `<li><span class="how">${how}</span>${what}</li>`;
    const $$ = this.open(
      'start',
      `<div class="sheet">
        <h1>${level.name}</h1>
        <p class="tagline">${level.tagline}</p>
        <ul class="controls">
          ${control(keys('W', 'A', 'S', 'D'), 'Move')}
          ${control(icon('mouseMove'), 'Look')}
          ${control(icon('mouseLeft'), 'Shoot')}
          ${control(icon('mouseRight'), 'Aim')}
          ${control(keys('Space'), 'Jump and climb')}
          ${control(keys('R'), 'Reload')}
          ${control(keys('M'), 'Mute')}
          ${control(keys('Esc'), 'Pause')}
        </ul>
        <fieldset class="paints">
          <legend>Pick your paint</legend>
          ${PAINTS.map(
            (p) =>
              `<label style="--c:${p.hex}"><input type="radio" name="paint" value="${p.id}"${p === yourPaint ? ' checked' : ''} /><span>${p.name}</span></label>`,
          ).join('')}
        </fieldset>
        <div class="rule you">${icon('soak')}<p><b>Your paint</b> heals you and speeds you up.</p></div>
        <div class="rule them">${icon('cement')}<p><b>${cap(level.species.name)} paint</b> slows you down.</p></div>
        <div class="actions">
          <button class="btn go">${icon('play')}Play</button>
          <button class="btn quiet maps-btn">${icon('maps')}Change map</button>
        </div>
      </div>`,
    );
    $$('.go').onclick = onStart;
    $$('.maps-btn').onclick = onMaps;
    $$('.paints').onchange = (e) => onPaint(e.target.value);
    this.onMenuKey((e) => e.code === 'Enter' && document.activeElement !== $$('.maps-btn') && (e.preventDefault(), onStart()));
  }

  showPaused(onResume, onMaps) {
    const $$ = this.open(
      'report paused',
      this.reportHtml(
        'Paused',
        `<button class="btn go">${icon('play')}Resume</button><button class="btn quiet maps-btn">${icon('maps')}Quit to maps</button>`,
      ),
    );
    $$('.go').onclick = onResume;
    $$('.maps-btn').onclick = onMaps;
    this.onMenuKey((e) => e.code === 'Enter' && document.activeElement !== $$('.maps-btn') && (e.preventDefault(), onResume()));
  }

  /**
   * The end of a run. You were probably still firing, so the buttons ignore
   * everything until they've filled with paint (END_LOCK seconds), and only
   * they leave the screen: a click anywhere else does nothing.
   */
  showGameOver(onAgain, onMaps) {
    const $$ = this.open(
      'report over locked',
      this.reportHtml(
        'Splattered',
        `<button class="btn go" disabled>${icon('again')}Play again</button><button class="btn quiet maps-btn" disabled>${icon('maps')}Change map or paint</button>`,
      ),
    );
    this.el.overlay.style.setProperty('--lock', `${END_LOCK}s`);
    this.endTimer = setTimeout(() => {
      this.el.overlay.classList.remove('locked');
      for (const b of this.el.overlay.querySelectorAll('.btn')) b.disabled = false;
      $$('.go').onclick = onAgain;
      $$('.maps-btn').onclick = onMaps;
      this.onMenuKey((e) => e.code === 'Enter' && document.activeElement !== $$('.maps-btn') && (e.preventDefault(), onAgain()));
    }, END_LOCK * 1000);
  }

  /** The pause and game-over screens: this run, your stats, and your build. */
  reportHtml(title, actions) {
    const g = this.game;
    const cov = g.world.coverage();
    const run = [
      ['clock', fmtTime(g.time), 'Survived'],
      [g.enemies.species.name, g.kills, `${cap(g.enemies.species.plural)} splatted`],
      ['level', g.level, 'Level'],
      ['roller', `${Math.round(cov.player * 100)}%`, 'Arena painted'],
    ];
    const hp = Math.ceil(g.player.hp);
    const stats = playerStats(g);
    return `
      <section class="run">
        <h1>${title}</h1>
        <dl>${run.map(([i, v, l]) => `<div>${icon(i)}<dd>${v}</dd><dt>${l}</dt></div>`).join('')}</dl>
        <div class="actions">${actions}</div>
      </section>
      <section class="you">
        <h2>Your stats</h2>
        <div class="hp${g.player.hp < g.stats.maxHp / 2 ? ' low' : ''}"><i style="width:${(g.player.hp / g.stats.maxHp) * 100}%"></i>${icon('heart')}<b>${hp} / ${g.stats.maxHp}</b> health</div>
        <dl>${stats
          .map(
            (r) =>
              `<div class="${r.change > 0 ? 'up' : r.change < 0 ? 'down' : ''}">${icon(r.icon)}<dt>${r.label}</dt>` +
              `<dd>${r.value}${r.change ? `<span class="sr">${r.change > 0 ? ' (improved)' : ' (worse)'}</span>` : ''}</dd></div>`,
          )
          .join('')}</dl>
      </section>
      <section class="build">
        <h2>Your build</h2>
        ${this.buildHtml()}
      </section>`;
  }

  /**
   * Your build so far: the gun and its rank, your power-ups (rarest first),
   * the synergies that are on, and the ones a single pick away.
   */
  buildHtml() {
    const g = this.game;
    const { gun, ranks } = g;
    const def = gun.base;
    const rar = gunRarity(def);
    const say = (t) => this.say(t);
    const ups = Object.keys(ranks).map(upgradeById).sort((x, y) => y.rarity - x.rarity);
    const chip = (u) => `<span class="chip" style="--rar:${RARITIES[u.rarity].color}">${icon(u.id)}</span>`;
    const gunChip = (w) => `<span class="chip wide" style="--rar:${gunRarity(w).color}">${gunIcon(w)}</span>`;
    const tiles = ups.map((u) => {
      const n = ranks[u.id];
      return `<li title="${say(u.desc)}" style="--rar:${RARITIES[u.rarity].color}">${chip(u)}<div><b>${say(u.name)}</b><small>${say(u.value(n))}</small>${strip(n, u.max)}</div></li>`;
    });
    const on = g.synergies.map((x) => {
      const u = upgradeById(x.up);
      return `<li>${gunChip(def)}${chip(u)}<p><b>${x.name}</b> ${say(x.desc)}</p></li>`;
    });
    const near = [
      ...partnersOf(def).map(({ gun: w, fusion }) => `<li>${gunChip(w)}<p>Find the <b>${w.name}</b> to fuse a ${fusion.name}</p></li>`),
      ...synergiesOf(def)
        .filter((x) => !g.synergies.includes(x))
        .map((x) => `<li>${chip(upgradeById(x.up))}<p>Find <b>${say(upgradeById(x.up).name)}</b> for ${x.name}: ${say(x.desc[0].toLowerCase() + x.desc.slice(1))}</p></li>`),
    ];
    return (
      `<div class="held" style="--rar:${rar.color}"><div class="pic">${gunIcon(def)}</div><div class="what"><b>${def.name}</b>` +
      `<small>${rar.name}${gun.rank > 1 ? `, +${Math.round((gunRankMul(gun.rank) - 1) * 100)}% damage from rank` : ''}</small>${strip(gun.rank, MAX_GUN_RANK)}</div></div>` +
      (ups.length ? `<ul class="ups">${tiles.join('')}</ul>` : `<p class="none">${say('No power-ups yet. Splat rats and collect their gems to level up.')}</p>`) +
      (on.length ? `<h3>${icon('star')}Synergies on</h3><ul class="combos">${on.join('')}</ul>` : '') +
      (near.length ? `<h3>${icon('fusion')}One pick away</h3><ul class="combos">${near.join('')}</ul>` : '')
    );
  }

  hideOverlay() {
    this.open('hidden', '');
  }

  showLevelUp(level, choices, onPick) {
    this.levelUpOpen = true;
    this.el.levelup.querySelector('h2').textContent = `Level ${level}`;
    const n = choices.length;
    this.el.levelup.querySelector('p').textContent = n > 1 ? `Pick a card. Click it, or press 1 to ${n}.` : 'Click the card, or press 1.';
    this.el.cards.innerHTML = '';
    this.el.cards.style.setProperty('--lock', `${CARD_LOCK}s`);
    const say = (t) => this.say(t);
    choices.forEach((u, i) => {
      const card = document.createElement('button');
      const type = { gunrank: 'Rank up your gun', weapon: 'New gun' }[u.kind];
      card.className = `card ${u.kind} ${u.rarity.id}`;
      card.style.setProperty('--rar', u.rarity.color);
      // What picking it changes: "now → next" for ranks, the stat line for guns.
      const change = u.next ? `<p class="change">${u.now ? `<span>${say(trimShared(u.now, u.next))}</span> → ` : ''}<b>${say(u.next)}</b></p>` : '';
      card.innerHTML =
        `<div class="field"><span class="num">${i + 1}</span><span class="rarity">${u.rarity.name}${type ? `<b>${type}</b>` : ''}</span>${u.gun ? gunIcon(u.gun) : icon(u.id)}</div>` +
        strip(u.rank, u.max, !u.keeps) +
        `<div class="label"><h3>${say(u.name)}</h3>` +
        (u.recipe ? `<p class="recipe">${u.recipe}</p>` : '') +
        `<p>${say(u.desc)}</p>${change}` +
        (u.stats ? `<ul class="specs">${u.stats.split(' · ').map((x) => `<li>${cap(x)}</li>`).join('')}</ul>` : '') +
        (u.loses?.length ? `<p class="loses">Turns off ${u.loses.join(', ')}</p>` : '') +
        (u.foot ? `<p class="foot">${u.foot}</p>` : '') +
        `</div>` +
        (u.gains ?? []).map((x) => `<div class="syn">${icon('star')}<p><b>${x.name}</b> ${say(x.desc)}. Works with ${say(x.with)}.</p></div>`).join('');
      card.onclick = (e) => {
        e.stopPropagation();
        if (this.cardsLocked) return;
        onPick(u);
      };
      this.el.cards.appendChild(card);
    });
    this.el.levelup.classList.remove('hidden');

    // Lock the cards for a moment, so the clicks you were firing with don't
    // pick a card before you've seen them.
    this.cardsLocked = true;
    this.el.cards.classList.add('locked');
    clearTimeout(this.unlockTimer);
    this.unlockTimer = setTimeout(() => {
      this.cardsLocked = false;
      this.el.cards.classList.remove('locked');
    }, CARD_LOCK * 1000);
  }

  /** Flashes the crosshair on a hit: kind is 'hit', 'head' (headshot) or 'crit'. */
  hitMarker(kind) {
    this.crosshair.hit(kind);
  }

  /** Aiming down sights: the gun's own sights replace the crosshair. */
  setAim(on) {
    if (on === this.aimOn) return;
    this.aimOn = on;
    document.body.classList.toggle('aiming', on);
  }

  hideLevelUp() {
    this.levelUpOpen = false;
    this.el.levelup.classList.add('hidden');
  }

  /** A message in the middle of the screen. kind: '', 'synergy', 'fusion' or 'foe' (a new variant). */
  toast(text, kind = '') {
    const t = this.el.toast;
    t.textContent = this.say(text);
    t.className = kind;
    if (kind) t.insertAdjacentHTML('afterbegin', icon(kind === 'fusion' ? 'fusion' : kind === 'foe' ? this.game.enemies.species.name : 'star'));
    void t.offsetWidth; // restart the animation
    t.classList.add('show');
  }

  /** A splat of enemy paint on the "visor" when the player is hit. */
  screenSplat() {
    const s = document.createElement('div');
    s.className = 'screen-splat';
    const size = 140 + Math.random() * 180;
    const r = () => 35 + Math.random() * 30;
    Object.assign(s.style, {
      width: `${size}px`,
      height: `${size * (0.8 + Math.random() * 0.4)}px`,
      left: `${10 + Math.random() * 70}%`,
      top: `${10 + Math.random() * 65}%`,
      background: THEIRS.getStyle(),
      borderRadius: `${r()}% ${r()}% ${r()}% ${r()}% / ${r()}% ${r()}% ${r()}% ${r()}%`,
      transform: `translate(-50%, -50%) rotate(${Math.random() * 360}deg)`,
    });
    this.el.splats.appendChild(s);
    setTimeout(() => s.remove(), 2600);
  }

  update(g, dt) {
    const { player, stats } = g;
    const e = this.el;

    if (this.lastHp !== null && player.hp < this.lastHp) this.hurt = Math.min(1, this.hurt + (this.lastHp - player.hp) / 25);
    this.lastHp = player.hp;
    this.hurt = Math.max(0, this.hurt - dt * 1.5);
    e.vignette.style.opacity = this.hurt;

    const hp = player.hp / stats.maxHp;
    e.hpFill.style.width = `${hp * 100}%`;
    this.set('hp', Math.ceil(player.hp), (v) => (e.hpText.textContent = v));
    this.set('hpLow', hp <= 0.3, (v) => e.health.classList.toggle('low', v));
    e.xpFill.style.width = `${Math.min(1, g.xp / g.xpNext) * 100}%`;
    this.set('level', g.level, (v) => (e.level.textContent = v));
    this.set('time', fmtTime(g.time), (v) => (e.timer.textContent = v));
    this.set('foe', g.enemies.species.name, (v) => e.kills.insertAdjacentHTML('beforebegin', icon(v)));
    this.set('kills', g.kills, (v) => (e.kills.textContent = v));

    this.turfTimer -= dt;
    if (this.turfTimer <= 0) {
      this.turfTimer = 0.25;
      const cov = g.world.coverage();
      e.turfPlayer.style.width = `${cov.player * 100}%`;
      e.turfEnemy.style.width = `${cov.enemy * 100}%`;
      e.turfYou.textContent = `You ${Math.round(cov.player * 100)}%`;
      e.turfThem.textContent = `${cap(g.enemies.species.plural)} ${Math.round(cov.enemy * 100)}%`;
    }

    // Your power-ups, in the order you first picked them.
    this.set('tray', JSON.stringify(g.ranks), () => {
      e.tray.innerHTML = Object.keys(g.ranks)
        .map((id) => `<span class="chip" style="--rar:${RARITIES[upgradeById(id).rarity].color}">${icon(id)}<b>${g.ranks[id]}</b></span>`)
        .join('');
    });

    const gun = g.gun;
    const melee = !!gun.def.melee;
    this.set('gun', gun.base.id, () => {
      e.gunName.textContent = gun.def.name;
      e.gunPic.innerHTML = gunIcon(gun.base);
      e.gunPic.style.setProperty('--rar', gunRarity(gun.base).color);
    });
    this.set('gunRank', gun.rank, (v) => (e.gunRank.textContent = `Rank ${roman(v)}`));

    // Short-lived boosts, then the gun's synergies, stacked above it.
    const notes = [];
    if (gun.adrenaline > 0) notes.push(['adrenaline', 'Adrenaline']);
    if (stats.sureShot > 0 && gun.quiet >= 0.4 && !melee) notes.push(['sureshot', 'Sure Shot']);
    if (stats.wildRide > 0 && gun.heat > 0.1) notes.push(['wildride', `Wild Ride +${Math.round(stats.wildRide * gun.heat * 100)}%`]);
    if (g.effects.frenzy > 0) notes.push(['frenzy', `Frenzy ×${g.effects.frenzy}`]);
    if (stats.bigOne > 0 && gun.shots % stats.bigEvery === stats.bigEvery - 1) notes.push(['bigone', 'Big One ready']);
    if (gun.def.opener && gun.primed) notes.push(['popcorn', 'Piñata loaded']);
    if (stats.still > 0 && g.effects.still > 0.05) notes.push(['still', `Still Life +${Math.round(stats.still * g.effects.still * 20) * 5}%`]);
    if (stats.air > 0 && !player.onGround) notes.push(['hangtime', 'Hang Time']);
    if (stats.bubble > 0) notes.push(['bubblewrap', g.effects.bubbleIn > 0 ? `Bubble in ${Math.ceil(g.effects.bubbleIn)} s` : 'Bubble ready']);
    for (const x of g.synergies) notes.push(['star', x.name, 'synergy']);
    this.set('notes', notes.join('|'), () => {
      e.notes.innerHTML = notes.map(([i, text, kind = '']) => `<span class="note ${kind}">${icon(i)}${text}</span>`).join('');
    });

    const reloading = gun.reloading > 0;
    const low = !melee && gun.ammo <= Math.ceil(gun.mag * 0.25);
    this.set('ammo', melee ? '∞' : gun.ammo, (v) => (e.ammoCur.textContent = v));
    const hint = melee ? '' : reloading ? 'Reloading' : low ? '<kbd>R</kbd> Reload' : `of ${gun.mag}`;
    this.set('ammoMax', hint, (v) => (e.ammoMax.innerHTML = v));
    this.set('ammoState', reloading ? 'reloading' : gun.ammo === 0 && !melee ? 'empty' : low ? 'low' : '', (v) => (e.ammo.className = v));
    // The bar under the count: how full the hopper is, or how far through the reload.
    const full = melee ? 1 : reloading && !gun.def.shellReload ? 1 - gun.reloading / gun.reloadTotal : gun.ammo / gun.mag;
    e.reloadFill.style.width = `${full * 100}%`;

    const ground = player.ground;
    let under = '';
    if (ground === TEAM.PLAYER) {
      // List every bonus your paint is giving you right now.
      let text = 'Healing';
      if (stats.turfDamage > 0) text += `, +${Math.round(stats.turfDamage * 100)}% damage`;
      if (stats.turfArmor > 0) text += `, -${Math.round(stats.turfArmor * 100)}% hurt`;
      if (stats.siphon > 0) text += ', refilling';
      under = icon('soak') + text;
    } else if (ground === TEAM.ENEMY) under = `${icon('cement')}${cap(g.enemies.species.name)} paint: slowed`;
    else if (player.wading > 0.2) under = `${icon('cement')}Wading: slowed`;
    this.set('ground', under, (v) => {
      e.ground.innerHTML = v;
      e.ground.className = ground === TEAM.PLAYER ? 'mine' : ground === TEAM.ENEMY ? 'theirs' : v ? 'water' : '';
    });
  }

  /** Runs apply(value) only when the value has changed since last time. */
  set(key, value, apply) {
    if (this.shown[key] === value) return;
    this.shown[key] = value;
    apply(value);
  }
}
