import * as THREE from 'three';
import { WEAPONS } from './weapons.js';
import { makeEyepiece, ScopeView } from './scope.js';

const REST = new THREE.Vector3(0.2, -0.2, -0.42);
const MODEL_SCALE = 0.042; // IronSmith units -> metres
const GLASS = new THREE.SphereGeometry(1, 32, 20);
const MAX_KICK = 2.8; // how hard the biggest guns can throw the model about
const _pose = new THREE.Vector3();
const _lens = new THREE.Vector3();
const SCOPE_FILL = 0.74; // looking through a scope, the lens fills this much of the screen height
const LENS_INSET = -0.03; // the lens sits just behind the model's eyepiece (model units), so no coarse mesh is in front of it

/** A gun's see-through parts (`glass` in src/weapons.js): domes, tanks and tubes. */
export function makeGlass(def) {
  return (def.glass ?? []).map(({ at, size, color, opacity = 0.3 }) => {
    const m = new THREE.Mesh(GLASS, new THREE.MeshStandardMaterial({ color, transparent: true, opacity, roughness: 0.08, depthWrite: false }));
    m.position.set(...at);
    m.scale.set(...size);
    return m;
  });
}

/** A rotor's separate rounds (`rounds: { model, count }`): copies of one model, spaced round its axis. */
export function makeRounds(part, models, material) {
  return Array.from({ length: part.rounds?.count ?? 0 }, (_, i) => {
    const turn = new THREE.Group();
    turn.rotation[part.axis] = -i * part.step;
    const m = new THREE.Mesh(models[part.rounds.model], material);
    m.position.set(-part.at[0], -part.at[1], -part.at[2]);
    turn.add(m);
    return turn;
  });
}

/**
 * The first-person gun model. It lives in its own scene, drawn after the
 * world with a cleared depth buffer, so it never clips into walls. Animates
 * recoil, walking bob, reloads and swapping guns.
 */
export class Weapon {
  constructor(game, models, material) {
    this.game = game;
    this.models = models;
    this.material = material;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
    this.scene.add(new THREE.HemisphereLight('#dff2ff', '#6b5b4b', 1.6));
    const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
    sun.position.set(1, 2, 1);
    this.scene.add(sun);

    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.meshes = {}; // one mesh per gun, made on first use
    this.scopeView = new ScopeView();
    this.muzzle = new THREE.Vector3(); // relative to the camera, for spawning paintballs
    this.kick = 0;
    this.kickStrength = 1;
    this.raise = 0; // 1 = just swapped in (lowered), eases to 0
    this.ads = 0; // 0 = at the hip, 1 = aimed down the sights
    this.swing = 0; // katana: 1 at the start of a swing, eases to 0
    this.swingDir = 1;
    this.swingTime = 0.4;
    this.bolting = 0; // 0..1: how far the bolt is open after a shot
    this.setModel(WEAPONS.marker);
  }

  setModel(def) {
    if (this.current) this.current.visible = false;
    let mesh = this.meshes[def.id];
    if (!mesh) {
      mesh = new THREE.Mesh(this.models[def.model], this.material);
      mesh.scale.setScalar(MODEL_SCALE);
      mesh.rotation.y = Math.PI / 2 + 0.04; // barrel (+X in IronSmith) points down -Z, toed in slightly
      this.holder.add(mesh);
      this.meshes[def.id] = mesh;
      if (def.parts) this.addParts(mesh, def);
      if (def.twin) {
        const other = new THREE.Mesh(this.models[def.model], this.material);
        other.position.z = def.twin;
        mesh.add(other);
      }
      for (const g of makeGlass(def)) mesh.add(g);
      if (def.scope) {
        const [x, y, r] = def.scope.eye;
        const eyepiece = makeEyepiece(r, def.scope, this.scopeView.target.texture);
        eyepiece.position.set(x + LENS_INSET, y, 0);
        mesh.add(eyepiece);
        mesh.userData.lens = eyepiece.userData.lens;
      }
    }
    mesh.visible = true;
    this.current = mesh;
    this.rest = def.view ? new THREE.Vector3(...def.view) : REST.clone();
    // Aimed: the gun centred and raised so its sight line runs through the
    // eye, with the rear sight (or optic) a short way in front of it.
    this.aimed = null;
    if (def.sight) {
      const [x, y, z] = def.sight.line;
      const relief = def.sight.relief ?? (def.sight.optic ? 0.24 : 0.17);
      this.aimed = new THREE.Vector3(-z * MODEL_SCALE, -y * MODEL_SCALE, -relief + x * MODEL_SCALE);
    } else if (def.scope) {
      // Scoped: the lens centred on the eye, close enough to fill SCOPE_FILL of the view.
      const [x, y, r] = def.scope.eye;
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      const relief = (r * MODEL_SCALE) / (SCOPE_FILL * tanHalf);
      this.aimed = new THREE.Vector3(0, -y * MODEL_SCALE, -relief + (x + LENS_INSET) * MODEL_SCALE);
    }
    this.def = def;
    this.ads = 0;
    this.raise = 1;
  }

  /**
   * Moving parts, as separate IronSmith models in the gun's own coordinates:
   * a revolver cylinder (spins per shot, swings out to reload), a hammer
   * (cocks back), a rifle bolt (worked after each shot) and rotors (turn per shot).
   */
  addParts(mesh, def) {
    for (const part of def.parts) {
      const m = new THREE.Mesh(this.models[part.model], this.material);
      if (part.role === 'cylinder') {
        // crane (swings out about part.swing) > spin (about part.axis) > mesh
        const crane = new THREE.Group();
        crane.position.set(...part.swing);
        const spin = new THREE.Group();
        spin.position.set(part.axis[0] - part.swing[0], part.axis[1] - part.swing[1], part.axis[2] - part.swing[2]);
        m.position.set(-part.axis[0], -part.axis[1], -part.axis[2]);
        spin.add(m);
        crane.add(spin);
        mesh.add(crane);
        mesh.userData.cylinder = { crane, spin, angle: 0 };
      } else if (part.role === 'hammer') {
        const pivot = new THREE.Group();
        pivot.position.set(...part.pivot);
        m.position.set(-part.pivot[0], -part.pivot[1], -part.pivot[2]);
        pivot.add(m);
        mesh.add(pivot);
        mesh.userData.hammer = pivot;
      } else if (part.role === 'bolt') {
        const g = new THREE.Group();
        const [y, z] = part.axis;
        g.position.set(0, y, z);
        m.position.set(0, -y, -z);
        g.add(m);
        mesh.add(g);
        mesh.userData.bolt = { group: g, throw: part.throw, open: 0 };
      } else if (part.role === 'rotor') {
        const g = new THREE.Group();
        g.position.set(...part.at);
        m.position.set(-part.at[0], -part.at[1], -part.at[2]);
        g.add(m);
        mesh.add(g);
        const rounds = makeRounds(part, this.models, this.material);
        for (const x of rounds) g.add(x);
        (mesh.userData.rotors ||= []).push({ group: g, axis: part.axis, step: part.step, spin: part.spin ?? 0, turned: 0, angle: 0, rounds });
      } else if (part.role === 'opener') {
        mesh.add(m);
        mesh.userData.opener = m;
      }
    }
  }

  /** Animates the moving parts for this frame. */
  animateParts(dt, gun) {
    const ud = this.current.userData;
    if (ud.cylinder) {
      const c = ud.cylinder;
      const target = (gun.shots + gun.loaded) * (Math.PI / 3);
      c.angle += (target - c.angle) * Math.min(1, dt * 20);
      c.spin.rotation.x = c.angle;
      // Swings out to the left for the whole reload (rounds go in one by one).
      c.out = (c.out ?? 0) + ((gun.reloading > 0 ? 1 : 0) - (c.out ?? 0)) * Math.min(1, dt * 12);
      c.crane.rotation.x = -1.3 * c.out;
    }
    if (ud.hammer) ud.hammer.rotation.z = 0.6 * (1 - Math.min(1, this.kick * 1.4)); // cocked; snaps down on a shot
    if (ud.bolt) {
      // After a shot: up, back, forward, down. Reloading, it stays open.
      const t = gun.cooldown > 0 ? 1 - gun.cooldown / gun.cooldownTotal : 1;
      const ramp = (a, b) => THREE.MathUtils.smoothstep(t, a, b);
      const target = gun.reloading > 0 ? 1 : 0;
      const b = ud.bolt;
      b.open += (target - b.open) * Math.min(1, dt * 14);
      const turn = Math.max(b.open, ramp(0.22, 0.34) - ramp(0.78, 0.9));
      const slide = Math.max(b.open, ramp(0.34, 0.5) - ramp(0.6, 0.78));
      b.group.rotation.x = -1.35 * turn;
      b.group.position.x = -b.throw * slide;
      this.bolting = Math.max(0, turn - b.open);
    } else this.bolting = 0;
    if (ud.opener) ud.opener.visible = gun.primed;
    for (const r of ud.rotors ?? []) {
      r.turned += r.spin * dt;
      r.angle += (gun.shots * r.step + r.turned - r.angle) * Math.min(1, dt * 10);
      // Rounds you can see: the next one to fire is at the top, and spent ones are gone.
      const n = r.rounds.length;
      r.rounds.forEach((x, i) => (x.visible = (((i - gun.shots) % n) + n) % n < gun.ammo));
      r.group.rotation[r.axis] = r.angle;
    }
  }

  /** Katana: start a swing (dir 1 = right to left) lasting `time` seconds. */
  slash(dir, time) {
    this.swing = 1;
    this.swingDir = dir;
    this.swingTime = Math.max(0.15, time * 0.9);
  }

  /**
   * The katana's pose: at rest the blade is held up and to the right; a swing
   * winds up, sweeps across and recovers. Sets the holder's position and rotation.
   */
  meleePose(dt, bob) {
    this.swing = Math.max(0, this.swing - dt / this.swingTime);
    const d = this.swingDir;
    const rest = [0.24, -0.26, -0.4, 0.7, -0.1, 0.25];
    const wind = [0.36 * d, -0.16, -0.42, 0.2, -1.0 * d, 0.7 * d];
    const end = [-0.3 * d, -0.32, -0.45, 0.05, 1.15 * d, -0.45 * d];
    let pose = rest;
    if (this.swing > 0) {
      const p = 1 - this.swing;
      const lerp = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
      const ease = (t) => t * t * (3 - 2 * t);
      if (p < 0.15) pose = lerp(rest, wind, ease(p / 0.15));
      else if (p < 0.55) pose = lerp(wind, end, ease((p - 0.15) / 0.4));
      else pose = lerp(end, rest, ease((p - 0.55) / 0.45));
    }
    const b = this.swing > 0 ? 0 : 1;
    this.holder.position.set(pose[0] + Math.cos(bob * 0.5) * 0.012 * b, pose[1] + Math.abs(Math.sin(bob * 0.5)) * 0.012 * b - this.raise * this.raise * 0.3, pose[2]);
    this.holder.rotation.set(pose[3], pose[4], pose[5]);
    // Turn the blade on its long axis so you see its flat, not just its edge.
    this.current.rotation.set(1.1, Math.PI / 2, 0, 'YXZ');
  }

  fire(strength = 1) {
    this.kick = 1;
    this.kickStrength = strength;
  }

  update(dt, player) {
    const gun = this.game.gun;
    this.kick = Math.max(0, this.kick - dt * (9 / Math.sqrt(this.kickStrength)));
    this.raise = Math.max(0, this.raise - dt * 3);
    const bob = player.moving ? player.bob : 0;
    // Reloading: dip and tilt the gun, with a shake mid-way (shaking the hopper).
    const t = gun.reloading > 0 ? 1 - gun.reloading / gun.reloadTotal : 0;
    const dip = gun.reloading > 0 ? Math.sin(Math.min(1, t * 1.15) * Math.PI) : 0;
    const shake = gun.reloading > 0 ? Math.sin(t * 40) * 0.03 * dip : 0;
    const raise = this.raise * this.raise;
    const k = this.kick * Math.min(MAX_KICK, this.kickStrength);
    // Aiming down sights: ease the gun to its aimed pose (and back).
    const target = gun.aiming && this.aimed && gun.reloading <= 0 ? 1 : 0;
    this.ads += (target - this.ads) * Math.min(1, dt * 14);
    const a = this.ads * this.ads * (3 - 2 * this.ads); // smoothstep
    const steady = 1 - a * (this.def.scope ? 0.95 : 0.85); // aimed: much less bob and kick
    const kickKeep = 1 - a * (this.def.scope ? 0.92 : 0.5);
    const base = this.aimed ? _pose.lerpVectors(this.rest, this.aimed, a) : this.rest;
    this.holder.position.set(
      base.x + Math.cos(bob * 0.5) * 0.012 * steady,
      base.y + Math.abs(Math.sin(bob * 0.5)) * 0.012 * steady - dip * 0.08 - raise * 0.3,
      base.z + k * 0.05 * kickKeep,
    );
    this.holder.rotation.set(k * 0.12 * kickKeep + (-dip * 0.35 + shake - raise * 0.6) * (1 - a * 0.7), 0, dip * 0.5);
    if (this.bolting) {
      // Tipped over to work the bolt (you keep your eye in the scope).
      const tip = this.bolting * (1 - a);
      this.holder.rotation.z += tip * 0.35;
      this.holder.rotation.x += tip * 0.1;
      this.holder.position.y += tip * 0.02;
    }
    this.current.rotation.y = Math.PI / 2 + 0.04 * (1 - a); // toed in at the hip, straight when aimed
    const def = this.def;
    if (def.melee) this.meleePose(dt, bob);
    if (def.charge?.pullBack) {
      // Winding up a throw: pulled back and up.
      this.holder.position.z += gun.draw * def.charge.pullBack;
      this.holder.position.y += gun.draw * def.charge.pullBack * 0.35;
      this.holder.rotation.x += gun.draw * 0.15;
    }
    this.current.visible = !(def.hideEmpty && gun.ammo <= 0); // thrown: nothing in your hand
    this.animateParts(dt, gun);
    // Where paintballs leave from (relative to the camera): the muzzle as held now.
    const p = this.holder.position;
    this.muzzle.set(p.x, p.y + this.def.muzzle[1] * MODEL_SCALE, p.z - this.def.muzzle[0] * MODEL_SCALE);
  }

  /**
   * Scoped guns: render the magnified view for the lens (only while looking
   * through it; otherwise the lens shows plain glass).
   */
  renderScope(renderer, scene, camera) {
    const lens = this.current.userData.lens;
    if (!lens) return;
    const live = this.game.gun.scoped && this.ads > 0.3;
    lens.material.uniforms.live.value = live ? 1 : 0;
    if (!live) return;
    // How big the lens is on screen: its radius over its distance from the eye.
    lens.getWorldPosition(_lens);
    const dist = Math.max(0.01, -_lens.z);
    const radius = this.def.scope.eye[2] * MODEL_SCALE;
    const screen = radius / dist / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const lensTan = screen * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const px = screen * renderer.domElement.height;
    this.scopeView.render(renderer, scene, camera, lensTan, this.def.scope.mag, px);
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
