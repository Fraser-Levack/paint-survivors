import * as THREE from 'three';
import { WEAPONS } from './weapons.js';
import { makeEyepiece, ScopeView } from './scope.js';

const REST = new THREE.Vector3(0.2, -0.2, -0.42);
const MODEL_SCALE = 0.042; // IronSmith units -> metres
const _pose = new THREE.Vector3();
const _lens = new THREE.Vector3();
const SCOPE_FILL = 0.74; // looking through a scope, the lens fills this much of the screen height
const LENS_INSET = -0.03; // the lens sits just behind the model's eyepiece (model units), so no coarse mesh is in front of it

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
      if (def.attach) {
        // A fused gun: the other parent strapped on.
        const { model, pos, scale = 0.5, rot = [0, 0, 0] } = def.attach;
        const extra = new THREE.Mesh(this.models[model], this.material);
        extra.position.set(...pos);
        extra.rotation.set(...rot);
        extra.scale.setScalar(scale);
        mesh.add(extra);
      }
      if (def.scope) {
        const [x, y, r] = def.scope.eye;
        const eyepiece = makeEyepiece(r, def.scope.reticle, this.scopeView.target.texture);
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
   * (cocks back), a bow's arrow (drawn back) and its string.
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
      } else if (part.role === 'arrow') {
        const g = new THREE.Group();
        g.add(m);
        mesh.add(g);
        mesh.userData.arrow = g;
      }
    }
    if (def.bowString) {
      const mat = new THREE.MeshBasicMaterial({ color: '#f4f1ea' });
      const geo = new THREE.CylinderGeometry(0.035, 0.035, 1, 5);
      const a = new THREE.Mesh(geo, mat);
      const b = new THREE.Mesh(geo, mat);
      mesh.add(a, b);
      mesh.userData.string = [a, b];
    }
  }

  /** Lays one string segment from p to q (model units, in the XY plane). */
  stringSegment(seg, p, q, z) {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    seg.position.set((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, z);
    seg.scale.set(1, Math.hypot(dx, dy), 1);
    seg.rotation.z = Math.atan2(-dx, dy);
  }

  /** Animates the moving parts for this frame. */
  animateParts(dt, gun) {
    const ud = this.current.userData;
    const def = this.def;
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
    if (ud.arrow || ud.string) {
      const bs = def.bowString;
      const nockX = bs.nock - gun.draw * bs.pull;
      if (ud.arrow) {
        ud.arrow.position.x = -gun.draw * bs.pull;
        ud.arrow.visible = gun.ammo > 0 && gun.reloading <= 0 && gun.cooldown <= 0.05;
      }
      if (ud.string) {
        const nock = [nockX, bs.nockY];
        this.stringSegment(ud.string[0], bs.top, nock, bs.z);
        this.stringSegment(ud.string[1], nock, bs.bottom, bs.z);
      }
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
    const k = this.kick * Math.min(1.6, this.kickStrength);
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
      base.z + k * 0.06 * kickKeep,
    );
    this.holder.rotation.set(k * 0.12 * kickKeep + (-dip * 0.35 + shake - raise * 0.6) * (1 - a * 0.7), 0, dip * 0.5);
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
