import * as THREE from 'three';
import { WEAPONS } from './weapons.js';
import { critChance, gunRankMul, roman, MAX_GUN_RANK } from './upgrades.js';
import { fusionOf } from './synergies.js';
import { TEAM } from './constants.js';
import { YOURS } from './paintColor.js';
import { sfx } from './audio.js';

const ADRENALINE_TIME = 3;
const DEFAULT_FOV = 75;
const SETTLED = 0.4; // seconds without a shot before Sure Shot is ready
const CLIMB_SHOTS = 10; // a burst climbs hard for this many shots, then sways more than it climbs
const CLIMB_TAPER = 0.65; // share of the climb left after that
const HEAT_FULL = 20; // degrees of recent kick for the full Wild Ride bonus
// Rocket Recoil: the shove from one shot, in m/s, for a gun that climbs `deg` degrees a shot.
// Flattened a little at the top, so full-auto guns shove you too.
const shoveOf = (deg) => Math.min(70, 8 * deg ** 0.85);
const MAX_SHOVE = 75; // m/s sideways, and
const MAX_LIFT = 20; // upwards (Player moves in short hops, so this can't take you through a wall)
const FRAME_FAST = 0.04; // guns with a shorter interval than this can fire more than once a frame
const MAX_PITCH = 1.5; // radians: just short of straight up
const SCOPED_FOV = 66;

const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _shot = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3();
const _vis = new THREE.Vector3();
const _beamDir = new THREE.Vector3();

/**
 * The gun you're holding: its hopper, reloading, firing and the reload
 * power-ups. The model on screen is the Weapon (src/weapon.js).
 */
export class Gun {
  constructor(game) {
    this.game = game;
    this.reset();

    addEventListener('keydown', (e) => {
      if (e.code === 'KeyR' && game.state === 'playing') this.startReload();
    });
    addEventListener('mousedown', (e) => {
      if (e.button === 0 && game.player.controls.isLocked) this.queued = true;
    });
    // Right-click: scoped guns look through the scope; the rest aim down their sights.
    addEventListener('mousedown', (e) => {
      if (e.button !== 2 || !game.player.controls.isLocked) return;
      if (this.def.scope) this.setScope(true);
      this.aiming = !!(this.def.sight || this.def.scope);
    });
    addEventListener('mouseup', (e) => {
      if (e.button !== 2) return;
      this.setScope(false);
      this.aiming = false;
    });
    addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Back to a full, rank I Splat Marker. */
  reset() {
    const { camera, weapon, player } = this.game;
    this.base = WEAPONS.marker; // the gun as it comes
    this.def = this.base; // the gun with its synergies applied (see Game.rebuild)
    this.rank = 1; // 1..5: yours to keep when you swap or fuse guns
    this.owned = new Set(['marker']); // every gun you've held, fused guns included
    this.ammo = this.def.mag;
    this.cooldown = 0;
    this.cooldownTotal = 1;
    this.reloading = 0; // seconds left; 0 = not reloading
    this.reloadTotal = 1;
    this.spin = 0; // 0..1, for spin-up guns
    this.adrenaline = 0;
    this.scoped = false;
    this.bloom = 0; // extra spread from recent shots
    this.burstLeft = 0; // shots still to come in the current burst
    this.burstTimer = 0;
    this.primed = true; // a fresh hopper: the next shot is the gun's `opener`, if it has one
    this.emptyClick = 0;
    this.draw = 0; // 0..1: how far a spear is drawn back
    this.shots = 0; // shots fired with this gun (the revolver's cylinder turns per shot)
    this.loaded = 0; // rounds loaded one by one (the cylinder turns per round too)
    this.quiet = 99; // seconds since the last shot (the silenced pistol's ambush)
    this.riff = 0; // the saxophone's place in its riff
    // Recoil, in radians. `kick` is still to be added to the view (it's eased in
    // over a few frames); `climbed` is what's been added and not yet settled.
    this.kick = { x: 0, y: 0 };
    this.climbed = { x: 0, y: 0 };
    this.lastView = null; // where the view was left, to tell your mouse from our kick
    this.streak = 0; // shots in this burst of fire
    this.heat = 0; // 0..1: how hard the gun's been bucking (Wild Ride)
    this.sure = false; // this trigger pull gets the Sure Shot bonus
    this.swingDir = 1; // the katana swings alternate direction
    // Semi-automatic guns fire once per click. Clicks are queued so a click
    // during the cooldown still fires (a quick tap between frames isn't lost).
    this.queued = false;
    this.aiming = false;

    weapon.setModel(this.def);
    camera.fov = DEFAULT_FOV;
    camera.updateProjectionMatrix();
    player.controls.pointerSpeed = 1;
    this.game.hud.setAim(false);
  }

  get mag() {
    return Math.max(1, Math.round(this.def.mag * this.game.stats.mag));
  }

  get reloadTime() {
    return this.def.reload / this.game.stats.reload;
  }

  /** Has a bolt to work after every shot (the model shows it; see Weapon.animateParts). */
  get boltAction() {
    return !!this.def.parts?.some((p) => p.role === 'bolt');
  }

  /** How many rats an auto-locking beam can chain through (Penetrator and Bank Shot add to it). */
  get locks() {
    const { def, game } = this;
    return def.shot?.locks ? def.shot.locks + (def.pierce ?? 0) + game.stats.pierce + game.stats.bounce : 0;
  }

  get rankMul() {
    return gunRankMul(this.rank);
  }

  /** Everything that makes you fire faster right now. */
  get rate() {
    const s = this.game.stats;
    return s.fireRate * (this.adrenaline > 0 ? 1 + s.adrenaline : 1) * (1 + this.game.effects.frenzyBonus);
  }

  /** Picks a gun up: fuses it with yours if the two fuse, otherwise swaps. */
  pickUp(def) {
    this.owned.add(def.id);
    const fusion = this.base.fusion ? undefined : fusionOf(this.base.id, def.id);
    this.equip(fusion ?? def);
    if (fusion) {
      sfx.synergy();
      this.game.hud.toast(`Fusion! ${fusion.name}`, 'fusion');
    }
  }

  /** Swaps to another gun, with a full hopper. Your gun rank carries over. */
  equip(def) {
    this.owned.add(def.id);
    this.base = def;
    this.def = def;
    this.reloading = 0;
    this.spin = 0;
    this.burstLeft = 0;
    this.primed = true;
    this.bloom = 0;
    this.draw = 0;
    this.shots = 0;
    this.loaded = 0;
    this.riff = 0;
    this.kick = { x: 0, y: 0 };
    this.climbed = { x: 0, y: 0 };
    this.streak = 0;
    this.heat = 0;
    this.setScope(false);
    this.aiming = false;
    this.game.weapon.setModel(def);
    sfx.equip();
    this.game.hud.toast(`${def.name}!`);
    this.game.rebuild(); // power-ups may have a synergy with the new gun
    this.ammo = this.mag;
  }

  rankUp() {
    this.rank = Math.min(MAX_GUN_RANK, this.rank + 1);
    this.game.hud.toast(`${this.def.name} ${roman(this.rank)}`);
  }

  /** Swaps in the gun's stats after a change to the build; a bigger hopper arrives full. */
  setDef(def, oldMag) {
    this.def = def;
    this.ammo = Math.min(this.mag, this.ammo + Math.max(0, this.mag - oldMag));
  }

  startReload() {
    if (this.reloading > 0 || this.ammo >= this.mag) return;
    this.reloadTotal = this.reloadTime;
    this.reloading = this.reloadTotal;
    sfx.reload(this.def.shellReload);
    const { stats } = this.game;
    if (stats.spill > 0 && this.ammo < this.mag) this.spillHopper(stats.spill);
  }

  /** Spill Reload: dump what's left in a ring of paint that hurts nearby rats. */
  spillHopper(damage) {
    const { player, world, enemies, particles } = this.game;
    const y = player.pos.y;
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + Math.random() * 0.3;
      const r = 1.4 + Math.random() * 1.2;
      _p.set(player.pos.x + Math.cos(a) * r, y, player.pos.z + Math.sin(a) * r);
      _p.y = world.floorBelow(_p.x, y + 0.5, _p.z);
      world.splat(_p, 0.55, TEAM.PLAYER, null, 1.3);
    }
    _p.set(player.pos.x, y + 0.5, player.pos.z);
    particles.burst(_p, YOURS, 50, 7, TEAM.PLAYER, y);
    for (const e of enemies.near(_p, 3.5)) enemies.damage(e, damage);
    sfx.splat(_p, true);
  }

  /** Seconds after a shot before the gun starts to settle (longer than the gap between shots). */
  get settleTime() {
    const { def } = this;
    return Math.min(0.2, ((def.spinInterval ?? def.interval) / this.rate) * 1.5 + 0.04);
  }

  /**
   * One shot's recoil: pushes your aim up, and side to side in a pattern that's
   * the same every burst, so it can be learnt. The first shots climb hardest.
   */
  kickView(big, def = this.def) {
    const { game } = this;
    const { stats, player } = game;
    const [up, sway] = def.recoil;
    if (!up) return;
    let k = THREE.MathUtils.degToRad(stats.recoil * (big ? 2 : 1));
    if (def.moveRecoil && Math.hypot(player.vel.x, player.vel.z) > 2) k *= def.moveRecoil;
    // Aiming steadies it; through a scope it would look huge, so it's cut further.
    if (this.aiming) k *= this.scoped ? 0.7 / Math.sqrt(def.scope.mag) : 0.7;
    const climb = up * (this.streak < CLIMB_SHOTS ? 1 : CLIMB_TAPER);
    this.kick.x += k * climb * (0.9 + Math.random() * 0.2);
    this.kick.y += k * sway * (Math.sin(this.streak * 0.42 + 0.6) * 1.2 + (Math.random() - 0.5) * 0.5);
    this.streak++;
    this.heat = Math.min(1, this.heat + (up * (big ? 2 : 1)) / HEAT_FULL);
    if (stats.rocket > 0 && !player.slide) {
      // Rocket Recoil: you're pushed the opposite way to the shot.
      game.camera.getWorldDirection(_dir);
      const push = shoveOf(up * (big ? 2 : 1)) * stats.rocket;
      player.vel.addScaledVector(_dir, -push);
      player.vel.y = Math.min(player.vel.y, MAX_LIFT);
      const flat = Math.hypot(player.vel.x, player.vel.z);
      if (flat > MAX_SHOVE) {
        player.vel.x *= MAX_SHOVE / flat;
        player.vel.z *= MAX_SHOVE / flat;
      }
    }
  }

  /**
   * Moves the view for recoil. Kicks ease in over a few frames; once you stop
   * firing, the view settles back to where you were aiming. Whatever you pulled
   * down by hand is taken off that, so settling never drags you below your aim.
   */
  updateRecoil(dt) {
    const rot = this.game.camera.rotation; // YXZ: x is pitch, y is yaw
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const { climbed, kick } = this;
    if (this.lastView) {
      // How far the mouse moved the view since last time, against the climb.
      const moved = { x: rot.x - this.lastView.x, y: wrap(rot.y - this.lastView.y) };
      for (const a of ['x', 'y']) {
        if (moved[a] * climbed[a] < 0) climbed[a] = Math.sign(climbed[a]) * Math.max(0, Math.abs(climbed[a]) - Math.abs(moved[a]));
      }
    }
    const ease = 1 - Math.exp(-dt * 35);
    const settle = this.quiet > this.settleTime ? 1 - Math.exp(-dt * 8) : 0;
    for (const a of ['x', 'y']) {
      const add = kick[a] * ease;
      kick[a] -= add;
      const back = climbed[a] * settle;
      climbed[a] += add - back;
      rot[a] += add - back;
    }
    if (rot.x > MAX_PITCH) {
      climbed.x = Math.max(0, climbed.x - (rot.x - MAX_PITCH));
      rot.x = MAX_PITCH;
    }
    if (settle) this.streak = 0;
    if (this.quiet > this.settleTime) this.heat = Math.max(0, this.heat - dt * 1.5);
    this.lastView = { x: rot.x, y: rot.y };
  }

  setScope(on) {
    on = on && !!this.def.scope;
    if (on === this.scoped) return;
    this.scoped = on;
  }

  update(dt, held) {
    const { stats } = this.game;
    const def = this.def;
    if (this.game.dev?.ammo) {
      this.ammo = this.mag; // dev console: infinite ammo
      this.reloading = 0;
    }
    // Full-auto fires while the button is held; semi-auto needs a click per shot.
    const firing = def.auto ? held : this.queued;
    this.cooldown -= dt;
    this.adrenaline = Math.max(0, this.adrenaline - dt);
    this.bloom *= Math.exp(-dt * (def.recover ?? 5));
    this.emptyClick = Math.max(0, this.emptyClick - dt);
    this.quiet += dt;
    this.spin = def.spinUp && held && this.ammo > 0 ? Math.min(1, this.spin + dt / def.spinUp) : Math.max(0, this.spin - dt);
    const cam = this.game.camera;
    if (!this.game.player.controls.isLocked) this.aiming = false;
    const aimed = this.aiming && this.reloading <= 0;
    this.game.hud.setAim(aimed);
    // Scoped, the room around the scope zooms a little; the lens itself
    // shows the scope's magnification (see Weapon.renderScope).
    const fov = aimed ? (this.scoped ? SCOPED_FOV : def.sight.fov ?? 62) : DEFAULT_FOV;
    // Slow the mouse down in proportion to the zoom, so aim feels the same.
    this.game.player.controls.pointerSpeed = aimed && this.scoped ? 1 / def.scope.mag : fov / DEFAULT_FOV;
    if (Math.abs(cam.fov - fov) > 0.1) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 14);
      cam.updateProjectionMatrix();
    }

    // Paint Siphon: the hopper slowly refills while you stand on your paint.
    if (stats.siphon > 0 && this.game.player.onPaint && this.ammo < this.mag && !(this.reloading > 0 && !def.shellReload)) {
      this.siphoned = (this.siphoned || 0) + stats.siphon * this.mag * dt;
      if (this.siphoned >= 1) {
        const n = Math.floor(this.siphoned);
        this.siphoned -= n;
        this.ammo = Math.min(this.mag, this.ammo + n);
      }
    }

    // Burst guns fire the rest of their burst on their own, a beat apart.
    if (this.burstLeft > 0) {
      this.burstTimer -= dt;
      if (this.reloading > 0 || this.ammo <= 0) this.burstLeft = 0;
      else if (this.burstTimer <= 0) {
        this.fire();
        this.ammo--;
        this.burstLeft--;
        this.burstTimer = def.burstGap;
        if (this.ammo === 0) setTimeout(() => this.startReload(), 150);
      }
    }

    if (this.reloading > 0) this.draw = 0;
    if (this.reloading > 0) {
      // A shotgun can be fired mid-reload, as long as there's a shell in it.
      if (def.shellReload && firing && this.ammo > 0) {
        this.reloading = 0;
      } else {
        this.queued = false; // clicks while reloading don't carry over
        this.reloading -= dt;
        if (this.reloading <= 0) {
          if (def.shellReload) {
            const n = Math.min(def.shellCount ?? 1, this.mag - this.ammo);
            this.ammo += n;
            this.loaded += n;
            sfx.shell();
            if (this.ammo < this.mag) {
              this.reloading = this.reloadTotal;
              return;
            }
          } else {
            this.ammo = this.mag;
            sfx.reloaded();
          }
          this.primed = true;
          if (def.hideEmpty) this.game.weapon.raise = 1; // a fresh spear comes up into view
          this.reloading = 0;
          if (stats.adrenaline > 0) this.adrenaline = ADRENALINE_TIME;
        }
        return;
      }
    }

    if (def.charge) {
      this.updateCharge(dt, held);
      return;
    }
    if (!firing || this.cooldown > 0) {
      // Only keep a queued click briefly, so a click doesn't fire long after.
      if (this.queued && this.cooldown > 0.25) this.queued = false;
      return;
    }
    this.queued = false;
    if (this.ammo <= 0) {
      if (this.emptyClick <= 0) {
        sfx.empty();
        this.emptyClick = 0.4;
      }
      this.startReload();
      return;
    }
    const opening = this.primed && def.opener;
    this.fire();
    if (!def.melee) this.ammo--; // a sword never runs out
    if (def.burst > 1) {
      this.burstLeft = def.burst - 1;
      this.burstTimer = def.burstGap;
    }
    const interval = opening ? def.opener.interval : def.spinInterval ? THREE.MathUtils.lerp(def.interval, def.spinInterval, this.spin) : def.interval;
    const late = Math.min(dt, -this.cooldown); // how long ago this shot was due
    this.cooldown = this.cooldownTotal = interval / this.rate;
    if (def.interval < FRAME_FAST) {
      // Faster than the screen refreshes: keep time exactly, with several shots in a frame if need be.
      for (this.cooldown -= late; this.cooldown <= 0 && this.ammo > 0; this.cooldown += this.cooldownTotal) {
        this.fire();
        this.ammo--;
      }
    }
    if (this.boltAction && this.ammo > 0) sfx.bolt(this.cooldown);
    if (this.ammo === 0) setTimeout(() => this.startReload(), 150);
  }

  /**
   * Spears: hold to wind up, release to throw. A quick tap barely winds up, so
   * it flies slow and weak; a full wind-up hits hard and true.
   */
  updateCharge(dt, held) {
    const def = this.def;
    const c = def.charge;
    this.queued = false;
    if (held && this.cooldown <= 0) {
      if (this.ammo <= 0) {
        if (this.emptyClick <= 0) {
          sfx.empty();
          this.emptyClick = 0.4;
        }
        this.startReload();
        return;
      }
      if (this.draw === 0) sfx.draw();
      this.draw = Math.min(1, this.draw + (dt * this.rate) / c.time);
      return;
    }
    if (!held && this.draw > 0) {
      if (this.draw >= (c.min ?? 0.15)) {
        this.fire();
        this.ammo--;
        this.cooldown = def.interval / this.rate;
        if (this.ammo === 0) setTimeout(() => this.startReload(), 150);
      }
      this.draw = 0;
    }
  }

  /**
   * The aim error for the next shot: the gun's base spread, plus recoil bloom
   * from recent shots, plus moving and jumping penalties. Aiming down sights
   * tightens it; a scope makes it pinpoint, as long as you stand still.
   */
  get spreadNow() {
    const def = this.def;
    const p = this.game.player;
    const a = this.game.weapon.ads;
    const move = Math.min(1, Math.hypot(p.vel.x, p.vel.z) / 5.5);
    const air = p.onGround || this.game.stats.air > 0 ? 0 : 1; // Hang Time: steady in mid-air
    const penalty = def.spread * (move * (def.moveSpread ?? 1.2) + air * 2.5);
    const aimedBase = this.scoped ? def.spread * (def.scopeSpread ?? 0) : def.spread * (1 - (def.pellets > 1 ? 0.25 : 0.55));
    let base = def.spread + (aimedBase - def.spread) * a;
    if (def.charge) base += (def.charge.spread ?? 0) * (1 - this.draw); // a half-drawn throw wobbles
    return base + this.bloom * (1 - a * 0.5) + penalty * (1 - a * 0.3);
  }

  /**
   * Fires one shot. `echo` is the share of damage an Echo Chamber repeat does
   * (0 for a real shot); `draw` is how far a spear was drawn; `opener`: this is
   * the special first shot of a fresh hopper.
   */
  fire({ echo = 0, draw = this.draw, opener = this.primed && !!this.def.opener } = {}) {
    const g = this.game;
    const s = g.stats;
    const def = opener ? { ...this.def, ...this.def.opener } : this.def;
    if (!echo) this.primed = false;
    const shotDef = def.shot ?? { kind: 'ball' };
    const cam = g.camera;
    cam.getWorldDirection(_dir);
    _origin.copy(g.weapon.muzzle).applyQuaternion(cam.quaternion).add(cam.position);
    // A gun in each hand: shots alternate between the two.
    if (def.dual && this.shots % 2) _origin.add(_p.set(def.dual, 0, 0).applyQuaternion(cam.quaternion));
    if (def.drop) _origin.add(_p.set(0, -def.drop, 0).applyQuaternion(cam.quaternion)); // from under the barrel
    // Aim the barrel at what the crosshair is pointing at, ~25 m out. Scoped,
    // fire straight down the sight line.
    if (this.scoped) _origin.copy(cam.position).addScaledVector(_dir, 0.3);
    _aim.copy(cam.position).addScaledVector(_dir, 25).sub(_origin).normalize();

    // Damage: gun x gun rank x power-ups, then whatever's on at the moment, and crits.
    let damage = def.damage * this.rankMul * s.damage;
    let pierce = (def.pierce || 0) + s.pierce;
    if (g.player.onPaint) damage *= 1 + s.turfDamage;
    damage *= 1 + s.territory * g.coverage * 100;
    damage *= 1 + s.still * g.effects.still;
    if (!g.player.onGround) damage *= 1 + s.air;
    if (def.moveDamage && Math.hypot(g.player.vel.x, g.player.vel.z) > 2) damage *= 1 + def.moveDamage;
    if (s.lastDrop > 0 && !def.melee && this.ammo <= Math.ceil(this.mag * 0.25)) damage *= 1 + s.lastDrop;
    if (def.finalRound && !echo && this.ammo === 1) {
      damage *= def.finalRound;
      pierce = 99;
    }
    // Sure Shot: the first shot (and the rest of its burst) after letting the gun settle.
    if (!echo && this.burstLeft === 0) this.sure = s.sureShot > 0 && this.quiet >= SETTLED;
    if (this.sure && !def.melee) damage *= 1 + s.sureShot;
    damage *= 1 + s.wildRide * this.heat;
    // Silenced pistol: the first shot after a quiet moment is a guaranteed crit.
    const ambush = !echo && def.ambush && this.quiet >= def.ambush;
    const crit = ambush || Math.random() < critChance(s) + (def.critBonus ?? 0);
    if (crit) damage *= 2 + s.critDamage;
    // The Big One: every few shots, a monster.
    let big = false;
    if (echo) damage *= echo;
    else {
      this.quiet = 0;
      this.shots++;
      big = s.bigOne > 0 && this.shots % s.bigEvery === 0;
      if (big) damage *= s.bigOne;
      if (s.echo > 0) {
        const same = this.base;
        g.effects.later(0.13, () => this.base === same && this.fire({ echo: s.echo, draw, opener }));
      }
    }
    if (def.melee) {
      // Swords: slash everything in an arc in front of you.
      const m = def.melee;
      g.melee.slash({ damage, range: m.range * Math.sqrt(s.splat) * (big ? 1.4 : 1), arc: m.arc, crit, dir: this.swingDir, heal: m.heal });
      if (!echo) g.weapon.slash(this.swingDir, def.interval / this.rate);
      this.swingDir *= -1;
      sfx.swish();
      if (!def.slashShot) return;
      damage *= def.slashShot.damage; // and the wave it throws
    }
    let speedMul = 1;
    if (def.charge) {
      // A fuller draw: harder and faster.
      const c = def.charge;
      damage *= THREE.MathUtils.lerp(c.minDamage ?? 0.3, 1, draw);
      speedMul = THREE.MathUtils.lerp(c.minSpeed ?? 0.45, 1, draw);
    }
    if (!echo) this.riff++;
    const chord = !echo && shotDef.chordEvery && this.riff % shotDef.chordEvery === 0;
    const spread = this.spreadNow;
    // Recoil bloom: each shot opens the spread a little more (it recovers over time).
    const bloomMax = def.bloomMax ?? def.spread * 2.5;
    if (!echo) this.bloom = Math.min(bloomMax, this.bloom + (def.bloom ?? def.spread * 0.4));
    const speed = def.speed * s.ballSpeed * speedMul;
    const opts = {
      kind: shotDef.kind,
      size: (shotDef.size ?? 1) * (big ? 2 : 1),
      drag: shotDef.drag ?? 0,
      hitRadius: (shotDef.hitRadius ?? 0) + (big ? 0.2 : 0),
      damage,
      splatRadius: def.splat * s.splat * (crit ? 1.4 : 1) * (big ? 1.6 : 1),
      splash: s.splash + (shotDef.splash ?? 0) + (big ? 1.2 : 0),
      gravity: def.gravity / Math.max(1, s.ballSpeed),
      pierce,
      headMul: def.headMul ?? 2,
      closeTime: def.closeTime ?? 0, // point-blank window (seconds of flight)
      closeMul: def.closeMul ?? 1, // and the damage multiplier inside it
      drip: def.drip ?? 0,
      dripRadius: (def.dripRadius ?? 0.3) * s.splat,
      crit,
      width: (shotDef.width ?? 0.35) * (big ? 2 : 1),
      range: shotDef.range ?? 150,
      locks: this.locks,
      // The weird shots (see projectiles.js).
      maxLife: shotDef.life,
      bounces: (shotDef.bounces ?? 0) + s.bounce,
      bouncy: shotDef.bouncy ?? (shotDef.bounces ? 0.72 : 0.85),
      bounceGain: shotDef.bounceGain,
      bounceChildren: shotDef.bounceChildren && { ...shotDef.bounceChildren, damage: damage * shotDef.bounceChildren.damage },
      shed: shotDef.shed && { ...shotDef.shed, damage: damage * shotDef.shed.damage },
      ricochet: shotDef.ricochet,
      pierceGain: shotDef.pierceGain,
      knock: shotDef.knock,
      freeze: shotDef.freeze,
      collect: shotDef.collect,
      // Smart Paint; bees, rollers and boomerangs already know where they're going.
      seek: shotDef.homing || shotDef.roll || shotDef.boomerang ? 0 : s.seek,
      roll: shotDef.roll,
      fuse: shotDef.fuse,
      children: shotDef.children && { ...shotDef.children, damage: damage * shotDef.children.damage },
      clusters: shotDef.clusters && { ...shotDef.clusters, damage: damage * shotDef.clusters.damage },
      boost: shotDef.boost,
      blast: shotDef.blast,
      contact: shotDef.contact,
      dose: shotDef.dose && { ...shotDef.dose, dps: (shotDef.dose.dps * damage) / def.damage }, // grows with everything damage does
      boomerang: shotDef.boomerang,
      homing: shotDef.homing,
      wave: shotDef.wave,
      wavePhase: (this.riff % 2) * Math.PI, // alternate notes weave opposite ways
      stick: shotDef.stick,
      gas: shotDef.gas && { ...shotDef.gas, dps: damage * shotDef.gas.dps },
      popGas: shotDef.popGas && { ...shotDef.popGas, dps: damage * shotDef.popGas.dps },
    };
    if (shotDef.lift) opts.gravity = -shotDef.lift; // bubbles float up
    const jitter = (dir) => {
      _shot.copy(dir);
      _shot.x += (Math.random() - 0.5) * spread;
      _shot.y += (Math.random() - 0.5) * spread;
      _shot.z += (Math.random() - 0.5) * spread;
      return _shot.normalize();
    };
    let shot;
    if (shotDef.kind === 'beam') {
      // A beam is instant: cast from the eye (so it lands on the crosshair),
      // drawn from the muzzle (scoped: from just under the eye).
      _vis.copy(_origin);
      if (this.scoped) _vis.copy(cam.position).addScaledVector(_dir, 0.6).y -= 0.12;
      const taken = new Set(); // extra beams lock on to other rats
      shot = (dir) => {
        jitter(dir);
        if (shotDef.locks) g.beams.chain(cam.position, _beamDir.copy(_shot), _vis, opts, taken);
        else g.beams.fire(cam.position, _beamDir.copy(_shot), _vis, opts);
      };
      _aim.copy(_dir);
    } else {
      shot = (dir) => {
        jitter(dir);
        g.projectiles.spawn(TEAM.PLAYER, _origin, _shot.multiplyScalar(speed * (def.pellets > 1 ? 0.9 + Math.random() * 0.2 : 1)), opts);
      };
    }
    // The gun's own pellets (a random cone or an even fan), then Scatter Shot's extra shots in a fan.
    const pellets = def.slashShot?.count ?? def.pellets;
    const fan = def.slashShot?.fan ?? def.fan ?? 0;
    for (let k = 0; k < pellets; k++) {
      if (fan) {
        shot(_p.copy(_aim).applyAxisAngle(_up, (k - (pellets - 1) / 2) * fan));
      } else if (pellets > 1) {
        _p.copy(_aim);
        _p.x += (Math.random() - 0.5) * def.cone * 2;
        _p.y += (Math.random() - 0.5) * def.cone * 1.4;
        _p.z += (Math.random() - 0.5) * def.cone * 2;
        shot(_p.normalize());
      } else {
        shot(_aim);
      }
    }
    const extra = s.extraShots + (chord ? 2 : 0); // the sax: every few notes, a chord
    for (let k = 0; k < extra; k++) {
      const side = (k % 2 ? -1 : 1) * (Math.floor(k / 2) + 1);
      shot(_p.copy(_aim).applyAxisAngle(_up, side * 0.07 + Math.sign(side) * ((pellets - 1) / 2) * fan));
    }
    if (def.melee) return; // the swing has already moved the sword and made its noise
    if (!echo) {
      g.weapon.fire(def.kick * (big ? 1.8 : 1));
      this.kickView(big, def);
    }
    if (big) sfx.shoot('boom', crit);
    else if (def.sound === 'blare') sfx.blare(this.riff, crit);
    else if (def.sound === 'sax') sfx.sax(this.riff, chord);
    else sfx.shoot(def.sound, crit);
  }

  /** A boomerang came back: it goes back in the launcher. */
  catchShot() {
    if (this.reloading > 0) return;
    this.ammo = Math.min(this.mag, this.ammo + 1);
    sfx.shell();
  }

  /** A rat splatted: Scavenger (and Drip Fed) refill the hopper. */
  onKill() {
    const n = this.game.stats.scavenge + Math.ceil((this.def.refillOnKill ?? 0) * this.mag);
    if (n > 0 && !(this.reloading > 0 && !this.def.shellReload)) this.ammo = Math.min(this.mag, this.ammo + n);
  }
}
