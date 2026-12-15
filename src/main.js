import * as THREE from 'three';
import './style.css';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SHARED_MODELS, loadModels, createModelMaterial } from './assets.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Projectiles } from './projectiles.js';
import { Beams } from './beams.js';
import { Melee } from './melee.js';
import { Clouds } from './clouds.js';
import { Effects } from './effects.js';
import { Enemies, SPECIES } from './enemies.js';
import { enemyModels } from './variants.js';
import { Trains, TRAIN_MODELS } from './trains.js';
import { Hangar, HANGAR_MODELS } from './hangar.js';
import { Pickups } from './pickups.js';
import { Particles } from './particles.js';
import { Weapon } from './weapon.js';
import { Hud } from './hud.js';
import { baseStats, computeBuild, rollHand } from './upgrades.js';
import { Gun } from './gun.js';
import { TEAM } from './constants.js';
import { setYourPaint, TEAM_COLOR } from './paintColor.js';
import { SUBWAY } from './levels/subway.js';
import { POOL } from './levels/pool.js';
import { HANGAR } from './levels/hangar.js';
import { sfx } from './audio.js';
import { DevConsole } from './devconsole.js';
import { Splash } from './splash.js';
import { GunIcons } from './gunIcons.js';
import { setGunPhotographer } from './icons.js';

const LEVELS = [SUBWAY, POOL, HANGAR];

const PREVIEW = [[0.3, -0.42, TEAM.PLAYER], [0.12, -0.2, TEAM.ENEMY]]; // where on the screen (-1..1) the start screen tries your paint out
const MAX_RESERVES = 80;
const RELOCK_TIME = 1600; // ms to keep trying to catch the mouse: browsers refuse for a moment after Esc
const CRIT_GOLD = new THREE.Color('#ffc23f');
const HEAD_RED = new THREE.Color('#ff4040');
const VISOR_SPLAT = 6; // damage per splat on your visor (one ordinary paintball)
const STEEL = new THREE.Color('#c7ccd4');

const _spawn = new THREE.Vector3();
const _ray = new THREE.Vector3();

/** Every model a level needs: the shared ones, plus its props, enemies and machinery. */
function modelsFor(level) {
  return [
    ...new Set([
      ...SHARED_MODELS,
      ...level.props.map((p) => p.model),
      ...level.instanced.map((g) => g.model),
      ...enemyModels(SPECIES[level.enemy], level.enemy),
      ...(level.trains.length ? TRAIN_MODELS : []),
      ...(level.hangar ? HANGAR_MODELS : []),
    ]),
  ];
}

class Game {
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.autoClear = false;
    document.getElementById('app').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // The far plane sits just past where the fog goes fully opaque, so nothing invisible is drawn.
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 66);

    // A soft environment map gives wet paint something to reflect.
    // (Background, fog and lights come from the level.)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.15;

    this.hud = new Hud();
    this.splash = new Splash();
    this.state = 'loading';
    this.clock = new THREE.Clock();
    addEventListener('resize', () => this.resize());
    this.init();
  }

  async init() {
    if (import.meta.env.DEV && (await this.devStart())) return;

    // The last map played is built straight away and idles behind the map
    // select screen. Picking a different map reloads the page into that one
    // (a fresh page is the simplest way to swap out a whole level), and skips
    // what you've already clicked through. Runs on the same map never reload.
    const pending = sessionStorage.getItem('ps-start'); // straight to this map's start screen
    sessionStorage.removeItem('ps-start');
    const id = pending || localStorage.getItem('ps-map') || LEVELS[0].id;
    const level = LEVELS.find((l) => l.id === id) || LEVELS[0];
    await this.build(level);
    await this.splash.finish();
    if (!pending) {
      await this.splash.waitForStart();
      sfx.unlock(); // that was a user gesture
      sfx.select();
    }
    if (pending) this.showStart();
    else this.showMaps();
    this.splash.leave();
  }

  showMaps() {
    this.state = 'select';
    this.hud.showMapSelect(LEVELS, this.map.id, (picked) => {
      sfx.unlock(); // the click is a user gesture
      sfx.select();
      localStorage.setItem('ps-map', picked.id);
      if (picked.id === this.map.id) return this.showStart();
      sessionStorage.setItem('ps-start', picked.id);
      location.reload();
    });
  }

  /** Clears the arena and puts everything back to how a run begins. */
  newRun() {
    this.started = false;
    this.state = 'menu';
    this.resetProgress();
    this.enemies.reset(); // before the trains and lift they ride in
    for (const part of [this.world, this.player, this.projectiles, this.beams, this.melee, this.clouds]) part.reset();
    for (const part of [this.effects, this.trains, this.pickups, this.particles, this.gun]) part.reset();
    this.hangar?.reset();
    this.devConsole.reset();
    this.hud.reset();
  }

  /** Straight into another run on this map. */
  playAgain() {
    this.newRun();
    this.hud.hideOverlay();
    this.hud.update(this, 0);
    this.lock();
    // If the browser won't give us the mouse, there's always the start screen.
    setTimeout(() => this.state === 'menu' && !this.started && this.showStart(), 600);
  }

  quitToMaps() {
    this.newRun();
    this.showMaps();
  }

  /** Loads the level's models, shows "building..." for a frame, then builds it (synchronously). */
  async build(level) {
    this.models = await loadModels(modelsFor(level), (p) => this.splash.progress(p));
    const gunIcons = new GunIcons(this.models);
    setGunPhotographer((def) => gunIcons.get(def));
    this.material = createModelMaterial(level.glow);
    this.splash.progress(1, `Building the ${level.name.toLowerCase()}`);
    await new Promise((r) => setTimeout(r, 30));
    this.buildLevel(level);
  }

  /** The start screen (controls, click to play) for the level that's built. */
  showStart() {
    this.state = 'menu';
    this.hud.showMenu(
      { ...this.map, species: this.enemies.species },
      {
        onStart: () => this.lock(),
        onMaps: () => this.showMaps(),
        onPaint: (id) => {
          setYourPaint(id);
          this.previewPaint();
        },
      },
    );
    this.previewPaint();
  }

  /** Splats your paint and theirs where you're looking, to try a colour out. (The run starts clean.) */
  previewPaint() {
    for (const [x, y, team] of PREVIEW) {
      _ray.set(x, y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      _spawn.copy(this.camera.position);
      let d = 0;
      for (; d < 30 && !this.world.isSolid(_spawn); d += 0.1) _spawn.addScaledVector(_ray, 0.1);
      this.world.splat(_spawn, 0.7 + d * 0.06, team, null, 1.4);
    }
  }

  /**
   * Dev only: ?map=pool skips map select. Add &demo to start playing straight
   * away (invulnerable, no pointer lock), and &cam=x,y,z,yaw,pitch (degrees) to
   * place the camera. Handy for screenshots and headless checks.
   */
  async devStart() {
    const q = new URLSearchParams(location.search);
    const level = LEVELS.find((l) => l.id === q.get('map'));
    if (!level) return false;
    await this.build(level);
    this.showStart();
    this.splash.leave();
    if (q.has('demo')) {
      this.begin();
      this.state = 'playing';
      this.hud.hideOverlay();
      this.player.damage = () => {};
      const cam = q.get('cam')?.split(',').map(Number);
      if (cam) {
        this.player.pos.set(cam[0], cam[1], cam[2]);
        this.camera.rotation.set(THREE.MathUtils.degToRad(cam[4] ?? 0), THREE.MathUtils.degToRad(cam[3] ?? 0), 0, 'YXZ');
      }
    }
    return true;
  }

  /** Builds a level and everything in it, and starts rendering it (idling). */
  buildLevel(level) {
    const { models, material } = this;
    this.map = level; // (this.level is the XP level)
    sfx.setAmbience(level.ambience);

    this.resetProgress();

    this.world = new World(this.scene, models, material, level);
    this.player = new Player(this, this.camera, this.renderer.domElement, level.playerSpawn);
    this.projectiles = new Projectiles(this, this.scene);
    this.beams = new Beams(this, this.scene);
    this.melee = new Melee(this, this.scene);
    this.clouds = new Clouds(this, this.scene);
    this.effects = new Effects(this, this.scene);
    this.enemies = new Enemies(this, this.scene, models, material, level.enemy);
    this.trains = new Trains(this, this.scene, models, material, level.trains);
    this.hangar = level.hangar ? new Hangar(this, this.scene, models, material, level.hangar) : null;
    this.pickups = new Pickups(this, this.scene, models.paint_tank, material);
    this.particles = new Particles(this.scene);
    this.weapon = new Weapon(this, models, material);
    this.gun = new Gun(this);
    this.hud.game = this; // the pause and game-over screens show your build
    this.devConsole = new DevConsole(this); // ` during a run

    const controls = this.player.controls;
    controls.addEventListener('lock', () => {
      if (this.state === 'dead' || this.hud.levelUpOpen) return;
      this.begin();
      this.state = 'playing';
      this.hud.hideOverlay();
      this.clock.getDelta();
    });
    controls.addEventListener('unlock', () => {
      this.firing = false;
      if (this.state === 'playing') {
        this.pause();
      }
    });
    document.addEventListener('pointerlockerror', () => {
      if (this.state === 'dead' || this.hud.levelUpOpen) return;
      if (performance.now() - this.lockAsked < RELOCK_TIME) setTimeout(() => this.state !== 'dead' && controls.lock(), 200);
      else if (this.state === 'paused') this.pause();
    });
    // Browsers only allow audio after a user gesture.
    addEventListener('pointerdown', () => sfx.unlock());
    addEventListener('keydown', (e) => {
      sfx.unlock();
      if (e.code === 'KeyM') this.hud.toast(sfx.muted ? 'Sound off (M)' : 'Sound on (M)');
    });
    addEventListener('mousedown', (e) => {
      if (e.button === 0 && controls.isLocked) this.firing = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.firing = false;
    });

    this.idleT = 0;
    this.state = 'select';
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resetProgress() {
    this.stats = baseStats();
    this.ranks = {}; // your power-ups: { id: rank }
    this.synergies = []; // the ones switched on (see rebuild)
    this.time = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNext = 4; // the first level-up comes quickly
    this.coverage = 0; // share of the station you've painted (0..1), refreshed twice a second
    this.coverageTimer = 0;
    this.pendingLevels = 0;
    this.firing = false;
    this.spawnTimer = 1;
    this.reserves = 0; // enemies waiting for room (only so many can be alive at once)
    this.reserveTimer = 0;
    this.visor = 0; // damage since the last splat on your visor
  }

  /** Asks for the mouse. The run starts or resumes once we have it (see the 'lock' listener). */
  lock() {
    this.lockAsked = performance.now();
    this.player.controls.lock();
  }

  pause() {
    this.state = 'paused';
    this.hud.showPaused(() => this.lock(), () => this.quitToMaps());
  }

  /** Back into the run after a card or the dev console. If the browser won't give us the mouse, pause instead. */
  resume() {
    this.state = 'paused';
    this.lock();
    setTimeout(() => this.state === 'paused' && this.pause(), 350);
  }

  /** The run starts: the first pack arrives. (Only once; later locks are resumes.) */
  begin() {
    if (this.started) return;
    this.started = true;
    this.world.reset(); // wipe the start screen's splats
    this.spawnPack(3);
  }

  /**
   * Before the run starts (map select and start screen), you stand at the
   * spawn and idle: a slow look around, breathing, the water rippling.
   */
  idle(dt) {
    this.idleT += dt;
    const t = this.idleT;
    const yaw = THREE.MathUtils.degToRad(this.map.spawnYaw ?? 0) + Math.sin(t * 0.13) * 0.45;
    const pitch = -0.05 + Math.sin(t * 0.21) * 0.05;
    this.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.camera.position.y = this.player.eyeY + Math.sin(t * 1.4) * 0.012;
    this.weapon.update(dt, { moving: true, bob: t * 0.9 });
    this.hangar?.idle(dt);
    this.world.update(dt, this.renderer);
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    if (this.state === 'playing') this.update(dt);
    else if (this.state === 'select' || this.state === 'menu') this.idle(dt);
    if (this.gun) this.hud.crosshair.draw(this, dt);
    this.weapon.renderScope(this.renderer, this.scene, this.camera);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.weapon.scene, this.weapon.camera);
    sfx.update(this.camera);
  }

  update(dt) {
    this.time += dt;
    this.trains.update(dt); // before the player, so riding a train carries you
    this.hangar?.update(dt); // (likewise the lift and the saucer)
    this.player.update(dt);

    this.gun.update(dt, this.firing);
    this.gun.updateRecoil(dt);

    this.coverageTimer -= dt;
    if (this.coverageTimer <= 0) {
      this.coverageTimer = 0.5;
      this.coverage = this.world.coverage().player;
    }
    // Landlord: XP for the share of the station you've painted.
    if (this.stats.landlord > 0) this.addXp(this.stats.landlord * this.coverage * 100 * dt);

    // Packs arrive more often as time goes on, and get bigger as you level up.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && !this.dev.noSpawn) {
      this.spawnPack();
      this.spawnTimer = Math.max(1.6, 6 - this.time * 0.03);
    }
    // Enemies there was no room for come in as soon as there is.
    this.reserveTimer -= dt;
    if (this.reserves > 0 && this.reserveTimer <= 0 && !this.dev.noSpawn && this.enemies.room >= 3) {
      const n = Math.min(this.reserves, this.enemies.room, 6);
      this.reserves -= n;
      this.reserveTimer = 0.8;
      this.spawnPack(n);
    }

    this.enemies.update(dt);
    this.projectiles.update(dt);
    this.beams.update(dt);
    this.melee.update(dt);
    this.clouds.update(dt);
    this.effects.update(dt);
    this.pickups.update(dt);
    this.particles.update(dt);
    this.paintLandedDroplets();
    this.world.update(dt, this.renderer);
    this.weapon.update(dt, this.player);
    this.hud.update(this, dt);
  }

  /**
   * Sends a pack of rats out of one tunnel (preferring tunnels away from the
   * player). Packs toughen and speed up with time, and grow with time and with
   * your level, so a strong build draws a bigger crowd. `kind` (from the dev
   * console) makes them all one variant.
   */
  spawnPack(size, kind) {
    const room = this.enemies.room;
    const want = size ?? 2 + ((Math.random() * 2) | 0) + Math.floor(this.time / 80) + Math.floor(this.level / 7);
    const n = Math.min(room, want);
    this.reserves = Math.min(MAX_RESERVES, this.reserves + want - n);
    if (n <= 0) return;
    const spawns = this.world.level.enemySpawns;
    const far = spawns.filter(([x, , z]) => Math.hypot(x - this.player.pos.x, z - this.player.pos.z) > 14);
    const pick = far.length ? far : spawns;
    const [x, y, z] = pick[(Math.random() * pick.length) | 0];
    for (let i = 0; i < n; i++) {
      _spawn.set(x + (Math.random() - 0.5) * 3, y, z + (Math.random() - 0.5) * 4);
      const e = this.enemies.recruit(_spawn, kind);
      this.hangar?.beamDown(e); // aliens teleport in
    }
  }

  // ---- Hit callbacks from Projectiles ----

  onWorldHit(b) {
    const p = b.mesh.position;
    sfx.splat(p);
    this.world.splat(p, b.radius, b.team, b.vel);
    this.particles.burst(p, TEAM_COLOR[b.team], 10, 3, b.team, this.world.floorBelow(p.x, p.y + 0.05, p.z));
    if (b.splash > 0) this.splashDamage(p, b);
  }

  onEnemyHit(enemy, b) {
    const p = b.mesh.position;
    this.enemies.paint(enemy, p, 0.35 + b.radius * 0.35, TEAM.PLAYER, 1.2);
    this.particles.burst(p, TEAM_COLOR[TEAM.PLAYER], 12, 3.5, TEAM.PLAYER, enemy.baseY);
    const head = this.enemies.headshot;
    const through = head ? 1 : this.enemies.guard(enemy, p.y, b.vel); // less than 1 off a shield
    if (through < 1) {
      sfx.clang(p);
      this.particles.burst(p, STEEL, 6, 4, -1, enemy.baseY);
    } else sfx.splat(p);
    enemy.goldHit = !!b.crit; // if this is what finishes it off (Gold Leaf)
    const close = b.life < b.closeTime ? b.closeMul : 1; // point-blank bonus (shotgun)
    this.enemies.damage(enemy, b.damage * (head ? b.headMul : 1) * close * through * this.effects.reachMul(enemy));
    this.effects.onHit(enemy, b, p);
    if (b.crit || head) this.particles.burst(p, b.crit ? CRIT_GOLD : HEAD_RED, 14, 5, -1, enemy.baseY);
    if (head) sfx.headshot(p);
    this.hud.hitMarker(b.crit ? 'crit' : head ? 'head' : 'hit');
    if (b.splash > 0) this.splashDamage(p, b, enemy);
  }

  splashDamage(p, b, except) {
    for (const e of this.enemies.near(p, b.splash)) {
      if (e !== except) this.enemies.damage(e, b.damage * 0.5);
    }
  }

  onPlayerHit(b) {
    this.hurtPlayer(b.damage, b.mesh.position, b.vel);
  }

  /** Enemy paint gets you, at `pos`, travelling along `vel`. */
  hurtPlayer(damage, pos, vel) {
    if (!this.dev.god && this.player.safe <= 0 && this.effects.popBubble()) return;
    this.effects.splashBack();
    this.player.damage(damage * (this.player.onPaint ? 1 - this.stats.turfArmor : 1));
    // A splat on the visor for every few points of damage, so rapid fire and
    // lasers don't blind you with a full-sized one per hit.
    this.visor += damage;
    if (this.visor >= VISOR_SPLAT) {
      this.visor = 0;
      this.hud.screenSplat();
    }
    sfx.hurt();
    // The paint still lands at the player's feet.
    _spawn.set(pos.x, this.player.pos.y, pos.z);
    this.world.splat(_spawn, 0.5, TEAM.ENEMY, vel);
  }

  onEnemyKilled(e) {
    this.kills++;
    _spawn.set(e.pos.x, e.baseY, e.pos.z);
    this.world.splat(_spawn, 1.3, TEAM.PLAYER, null, 1.5);
    this.pickups.dropGem(_spawn, (this.time > 150 ? 2 : 1) * e.kind.xp * this.stats.xpGain);
    // Luck makes health jugs (and crits) more common.
    if (Math.random() < 0.06 * (1 + this.stats.luck * 0.35)) this.pickups.dropJug(_spawn);
    this.gun.onKill();
    this.effects.onKill(e);
    if (this.stats.killHeal > 0) this.player.heal(this.stats.killHeal);
    _spawn.y += 0.7;
    this.particles.burst(_spawn, TEAM_COLOR[TEAM.PLAYER], 40, 6, TEAM.PLAYER, e.baseY);
    this.particles.burst(_spawn, e.kind.furColor, 20, 5, -1, e.baseY);
    sfx.splat(_spawn, true);
  }

  /** Splash droplets that hit the ground leave small speckles of paint. */
  paintLandedDroplets() {
    for (const d of this.particles.landed) {
      _spawn.set(d.x, d.y, d.z);
      this.world.splatSurfaces(_spawn, 0.05 + Math.random() * 0.05, d.team, null, 0.8);
    }
    this.particles.landed.length = 0;
  }

  // ---- Progression ----

  /** XP to get from this level to the next. The squared part keeps pace with the extra enemies higher levels bring. */
  xpFor(level) {
    return Math.round(3 + level * 2.3 + level * level * 0.08);
  }

  addXp(v) {
    this.xp += v;
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = this.xpFor(this.level);
      this.pendingLevels++;
    }
    if (this.pendingLevels > 0 && this.state === 'playing') this.openLevelUp();
  }

  /** Takes a power-up up n ranks. */
  addRank(u, n = 1) {
    this.ranks[u.id] = Math.min(u.max, (this.ranks[u.id] || 0) + n);
    this.rebuild();
    u.onPick?.(this);
  }

  /**
   * Works out your stats and gun again from your power-ups' ranks and the gun
   * you're holding. Call after either changes. Announces any new synergies.
   */
  rebuild() {
    const oldMag = this.gun.mag;
    const { stats, def, synergies } = computeBuild(this.ranks, this.gun.base);
    Object.assign(this.stats, stats);
    this.gun.setDef(def, oldMag);
    this.player.hp = Math.min(this.player.hp, stats.maxHp);
    const fresh = synergies.filter((x) => !this.synergies.includes(x));
    this.synergies = synergies;
    if (fresh.length) {
      sfx.synergy();
      this.hud.toast(`Synergy! ${fresh.map((x) => x.name).join(' + ')}`, 'synergy');
    }
  }

  openLevelUp() {
    const choices = rollHand(this.stats, this.ranks, this.gun);
    if (choices.length === 0) {
      // Everything is maxed: just heal.
      this.pendingLevels = 0;
      this.player.heal(50);
      return;
    }
    if (this.state !== 'levelup') sfx.levelUp();
    sfx.rarity(Math.max(...choices.map((c) => c.tier)));
    this.gun.setScope(false);
    this.state = 'levelup';
    this.firing = false;
    this.hud.showLevelUp(this.level - this.pendingLevels + 1, choices, (u) => {
      sfx.select();
      u.pick(this);
      this.pendingLevels--;
      this.hud.hideLevelUp();
      if (this.pendingLevels > 0) {
        this.openLevelUp();
      } else {
        this.resume();
      }
    });
    this.player.controls.unlock();
  }

  gameOver() {
    this.state = 'dead';
    sfx.gameOver();
    this.firing = false;
    this.hud.update(this, 0);
    this.hud.hideLevelUp(); // you can level up and die in the same frame
    this.hud.showGameOver(() => this.playAgain(), () => this.quitToMaps());
    this.player.controls.unlock();
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.weapon?.resize(this.camera.aspect);
    this.renderer.setSize(innerWidth, innerHeight);
  }
}

const game = new Game();
if (import.meta.env.DEV) window.game = game; // handy for poking at it from the console
