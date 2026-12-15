import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { GRAVITY, TEAM } from './constants.js';
import { YOURS } from './paintColor.js';
import { sfx } from './audio.js';

const EYE = 1.6;
const HEIGHT = 1.8;
const STEP = 0.65; // walk up anything this high (the body reaches two stair steps ahead)
const CLIMB = 1.6; // jump-climb onto ledges up to this high (platform edges)
const FALL_GRAVITY = GRAVITY * 1.6;
const MAX_HOP = 0.15; // metres moved between collision checks
const SLIDE_EYE = 1.05; // sitting down on the slide
const SPLASH = new THREE.Color('#d8f4ff');
const _fwd = new THREE.Vector3();
const _trail = new THREE.Vector3();

export class Player {
  constructor(game, camera, dom, spawn) {
    this.game = game;
    this.camera = camera;
    this.controls = new PointerLockControls(camera, dom);
    this.spawn = spawn;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.footing = new THREE.Vector3(); // where you last stood
    this.radius = 0.4;
    this.keys = {};
    this.reset();

    addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !e.repeat) this.jumpPressed = true;
      this.keys[e.code] = true;
    });
    addEventListener('keyup', (e) => (this.keys[e.code] = false));
    addEventListener('blur', () => (this.keys = {}));
  }

  /** Puts you at the spawn, fresh. */
  reset() {
    const { game, camera } = this;
    this.pos.set(...this.spawn);
    this.vel.set(0, 0, 0);
    this.footing.copy(this.pos);
    this.onGround = true;
    this.slide = null; // the water slide you're riding
    this.hp = game.stats.maxHp;
    this.ground = TEAM.NONE;
    this.onPaint = false;
    this.bob = 0;
    this.eyeY = this.pos.y + EYE; // smoothed, so stepping up stairs isn't jerky
    camera.position.set(this.pos.x, this.eyeY, this.pos.z);
    camera.rotation.set(0, THREE.MathUtils.degToRad(game.map?.spawnYaw ?? 0), 0, 'YXZ');

    this.airJumps = 0; // used since leaving the ground (Spring Soles)
    this.jumpPressed = false; // a fresh press of Space, for jumping in mid-air
    this.slideOut = 0; // seconds until the slide you just left is solid to you again
    this.safe = 0; // seconds of taking no damage (Second Coat)
  }

  get moving() {
    return Math.hypot(this.vel.x, this.vel.z) > 0.5 && this.onGround;
  }

  update(dt) {
    const { stats, world } = this.game;
    const k = this.keys;
    this.safe = Math.max(0, this.safe - dt);

    // Water slides: walk into the mouth of one to ride it, or drop into it
    // anywhere along the way.
    if (this.slide) return this.updateSlide(dt);
    this.slideOut = Math.max(0, this.slideOut - dt);
    for (const s of world.slides) {
      let at = -1;
      if (Math.hypot(this.pos.x - s.start.x, this.pos.z - s.start.z) < 0.75 && Math.abs(this.pos.y - s.start.y) < 0.5) at = 0;
      else if (!this.onGround && this.vel.y <= 0 && this.slideOut <= 0) at = s.landing(this.pos, -this.vel.y * dt);
      if (at < 0) continue;
      this.slide = s;
      this.slideS = at;
      this.slideV = 4;
      this.onGround = false;
      this.ground = TEAM.NONE;
      this.onPaint = false;
      sfx.slide((s.length - at) / 8);
      return this.updateSlide(dt);
    }

    // Your own paint underfoot speeds you up and heals you; enemy paint slows you down.
    this.ground = this.onGround ? world.ownerAt(this.pos) : TEAM.NONE;
    let speedMul = 1;
    this.onPaint = this.ground === TEAM.PLAYER;
    if (this.onPaint) {
      speedMul = 1.2 + stats.turfSpeed;
      this.heal(stats.paintRegen * dt);
    } else if (this.ground === TEAM.ENEMY) {
      speedMul = 0.7;
    }
    // Wading: water drags at your legs, more the deeper it is.
    this.wading = world.waterDepth(this.pos);
    if (this.wading > 0.2) speedMul *= this.wading > 1 ? 0.55 : 0.72;

    this.camera.getWorldDirection(_fwd);
    _fwd.y = 0;
    _fwd.normalize();
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0);
    const r = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0);
    let wx = _fwd.x * f - _fwd.z * r;
    let wz = _fwd.z * f + _fwd.x * r;
    const len = Math.hypot(wx, wz);
    const speed = stats.speed * speedMul * (this.game.gun.def.moveMul ?? 1) * (this.game.gun.aiming ? 0.75 : 1);
    if (len > 0) {
      wx = (wx / len) * speed;
      wz = (wz / len) * speed;
    }
    // Going much faster than you can run (Rocket Recoil), the air drags at you more.
    const rush = Math.max(0, Math.hypot(this.vel.x, this.vel.z) - 12);
    const accel = Math.min(1, (this.onGround ? 14 : 3 + rush * 0.15) * dt);
    this.vel.x += (wx - this.vel.x) * accel;
    this.vel.z += (wz - this.vel.z) * accel;

    if (this.onGround) this.airJumps = 0;
    else if (this.jumpPressed && this.airJumps < stats.airJumps) {
      this.airJumps++;
      this.vel.y = 5.5;
      this.game.particles.burst(this.pos, YOURS, 14, 3, TEAM.PLAYER, world.floorBelow(this.pos.x, this.pos.y + 0.05, this.pos.z));
    }
    this.jumpPressed = false;
    if (k.Space && this.onGround) {
      // Facing a ledge you can't step onto? Jump high enough to climb it.
      const ahead = world.standHeight(this.pos.x + _fwd.x * 0.8, this.pos.z + _fwd.z * 0.8, this.pos.y, CLIMB, HEIGHT);
      const rise = ahead - this.pos.y;
      this.vel.y = rise > STEP ? Math.sqrt(2 * FALL_GRAVITY * (rise + 0.3)) : 5.5;
      this.onGround = false;
    }

    // Horizontal move, then collide (anything taller than a step blocks).
    const { x: fromX, z: fromZ } = this.pos;
    this.underGlass(); // before the walls: they end at the roof, so you mustn't be above them
    // In short hops, so that going fast (or a slow frame) can't take you through a thin wall.
    const hops = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / MAX_HOP));
    for (let i = 0; i < hops; i++) {
      this.pos.x += (this.vel.x * dt) / hops;
      this.pos.z += (this.vel.z * dt) / hops;
      world.moveCircle(this.pos, this.radius, HEIGHT, STEP, this.slideOut <= 0);
    }
    // Never end up outside the level (nothing at all below you).
    if (world.groundHeight(this.pos.x, this.pos.z, this.pos.y, STEP) === -Infinity) {
      this.pos.x = fromX;
      this.pos.z = fromZ;
      this.vel.x = this.vel.z = 0;
    }

    // Vertical: gravity, landing, stepping up and down stairs.
    const wasOnGround = this.onGround;
    this.vel.y -= FALL_GRAVITY * dt;
    // Bump your head rather than jumping up through a ceiling (short hops again).
    const lifts = this.vel.y > 0 ? Math.max(1, Math.ceil((this.vel.y * dt) / MAX_HOP)) : 1;
    const lift = (this.vel.y * dt) / lifts;
    for (let i = 0; i < lifts; i++) {
      this.pos.y += lift;
      if (lift > 0 && world.isSolid(_trail.set(this.pos.x, this.pos.y + HEIGHT, this.pos.z))) {
        this.pos.y -= lift;
        this.vel.y = 0;
        break;
      }
    }
    this.underGlass();
    const fall = -this.vel.y;
    const ground = world.standHeight(this.pos.x, this.pos.z, this.pos.y - Math.min(0, this.vel.y * dt), STEP, HEIGHT);
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.onGround = true;
      if (!wasOnGround) this.game.effects.onLand(fall);
    } else if (wasOnGround && this.vel.y <= 0 && this.pos.y - ground < STEP) {
      this.pos.y = ground; // walking down a step
      this.vel.y = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // Last resort: if you've somehow dropped out of the level, back to solid ground.
    if (this.onGround) this.footing.copy(this.pos);
    else if (this.pos.y < world.bounds.min.y) {
      this.pos.copy(this.footing);
      this.vel.set(0, 0, 0);
    }

    if (this.moving) this.bob += dt * Math.hypot(this.vel.x, this.vel.z) * 1.6;
    const targetEye = this.pos.y + EYE;
    this.eyeY = this.onGround ? THREE.MathUtils.lerp(this.eyeY, targetEye, Math.min(1, dt * 14)) : targetEye;
    this.camera.position.set(this.pos.x, this.eyeY + Math.sin(this.bob) * 0.04, this.pos.z);

    this.trailStep(stats, world, dt);
  }

  /**
   * Riding a slide: you're carried along its curve, faster on the steep bits,
   * free to look round and shoot, then thrown out into the pool at the end.
   */
  updateSlide(dt) {
    const s = this.slide;
    s.curve.getTangentAt(Math.min(1, this.slideS / s.length), _fwd);
    this.slideV = THREE.MathUtils.clamp(this.slideV + (-_fwd.y * 18 - 0.8) * dt, 4, 13);
    this.slideS += this.slideV * dt;
    if (this.slideS >= s.length) {
      // Out the end and into the water.
      this.slide = null;
      this.slideOut = 0.6;
      s.curve.getPointAt(1, this.pos);
      s.curve.getTangentAt(1, _fwd);
      this.vel.copy(_fwd).multiplyScalar(this.slideV * 0.7);
      this.vel.y = 1.5;
      _trail.set(this.pos.x + _fwd.x, this.pos.y, this.pos.z + _fwd.z);
      this.game.particles.burst(_trail, SPLASH, 26, 5, -1, _trail.y - 0.3);
      sfx.splash(_trail);
    } else {
      s.curve.getPointAt(this.slideS / s.length, this.pos);
      this.vel.copy(_fwd).multiplyScalar(this.slideV);
    }
    this.bob += dt * 3;
    this.eyeY = this.pos.y + SLIDE_EYE;
    this.camera.position.set(this.pos.x, this.eyeY, this.pos.z);
  }

  /** Keeps your head under a glass dome (the water park's roof). */
  underGlass() {
    const top = this.game.world.domeCeiling(this.pos.x, this.pos.z) - HEIGHT;
    if (this.pos.y <= top) return;
    this.pos.y = top;
    this.vel.y = Math.min(0, this.vel.y);
  }

  trailStep(stats, world, dt) {
    // Leaky Boots: drip a trail of paint while walking.
    if (stats.trail > 0 && this.moving) {
      this.trailTimer = (this.trailTimer || 0) - dt;
      if (this.trailTimer <= 0) {
        this.trailTimer = 0.12;
        _trail.set(this.pos.x - this.vel.x * 0.05, this.pos.y, this.pos.z - this.vel.z * 0.05);
        world.splat(_trail, 0.35 + stats.trail * 0.5, TEAM.PLAYER, null, 1);
      }
    }
  }

  /** True if a point is inside the player's body (a 0.45 m radius, 1.85 m tall cylinder). */
  hitTest(p) {
    const dx = p.x - this.pos.x;
    const dz = p.z - this.pos.z;
    return dx * dx + dz * dz < 0.45 * 0.45 && p.y > this.pos.y && p.y < this.pos.y + 1.85;
  }

  heal(amount) {
    this.hp = Math.min(this.game.stats.maxHp, this.hp + amount);
  }

  damage(amount) {
    if (this.hp <= 0 || this.safe > 0 || this.game.dev?.god) return;
    this.hp -= amount;
    if (this.hp <= 0 && !this.game.effects.tryRevive()) {
      this.hp = 0;
      this.game.gameOver();
    }
  }
}
