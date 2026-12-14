import * as THREE from 'three';
import { makePaintableMesh } from './assets.js';
import { sfx } from './audio.js';

// The space hangar's machinery (its layout is in levels/hangar.js):
//
//  - Two blast doors that slide down into the ground, and the saucer that flies
//    in through them. One bay at a time: the alarm sounds, the door drops, the
//    saucer flies in, beams its aliens down, lands for a while, and leaves.
//    You can paint the doors and the saucer, and climb on top of it.
//  - The lift. It's automatic: walk up and it comes, step in and it goes. Now
//    and then it turns up with aliens in it.
//  - The teleport beams the rest of the aliens arrive by.
//
// Everything solid here is a set of moving boxes in world.dynamic, like trains.

export const HANGAR_MODELS = ['blast_panel', 'blast_panel_top', 'saucer', 'saucer_ring', 'saucer_leg', 'lift_car', 'lift_door'];

// ---- Blast doors
const PANEL_H = 2.9; // each door is 2 panels wide and 3 high
const DOOR_H = PANEL_H * 3;
const DOOR_TIME = 3.2; // seconds to open or close
const ALARM_TIME = 2; // the alarm sounds this long before the door moves
const INSIDE_Z = -13.9; // clear of the doorway

// ---- Saucer (heights are of its rim)
const HOVER = 3.4;
const LANDED = 1.3;
const FAR_Z = -58; // where it appears, out in the dark
const VMAX = 18;
const BRAKE = 4;
const DWELL = 16; // seconds on the ground
const BELLY = 0.87; // the hatch, below the rim
const RADIUS = 3.87;
// Its shape as a stack of discs: [radius, bottom, top].
const DISCS = [
  [3.75, -0.22, 0.25],
  [2.9, -0.6, -0.22],
  [2.8, 0.25, 0.55],
  [1.6, -0.87, -0.6],
  [1.9, 0.55, 0.85],
  [1.2, 0.85, 1.85],
];
// Each disc is approximated by three overlapping boxes (half-sizes for radius 1).
const ROUND = [[0.95, 0.35], [0.74, 0.72], [0.35, 0.95]];

// ---- Lift
const CAR_HALF = 1.5;
const LEAF_W = 1.22;
const LIFT_DOOR_TIME = 0.8;
const LIFT_SPEED = 2.4;
const LIFT_ACCEL = 2.5;

const BEAM_GREEN = '#54ff9a';

const _p = new THREE.Vector3();
const smooth = (t) => t * t * (3 - 2 * t);
const box = () => ({ min: new THREE.Vector3(), max: new THREE.Vector3() });
const setBox = (b, x0, y0, z0, x1, y1, z1) => {
  b.min.set(x0, y0, z0);
  b.max.set(x1, y1, z1);
};

export class Hangar {
  constructor(game, scene, models, material, cfg) {
    this.game = game;
    this.scene = scene;
    this.cfg = cfg;
    this.t = 0;
    const mesh = (name, parent, shadow = true) => {
      const m = makePaintableMesh(models[name], material);
      m.castShadow = shadow;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.bays = cfg.bays.map((b) => this.buildBay(mesh, b));
    this.saucer = this.buildSaucer(mesh);
    this.lift = this.buildLift(mesh, cfg.lift);
    this.beams = []; // aliens on their way down: { e, hold, y, to, speed, column }
    this.columns = []; // spare beam meshes
    this.reset();
  }

  /** As you arrive, one bay stands open with a saucer already down, and the lift waits. */
  reset() {
    for (const { column } of this.beams) {
      if (!column) continue;
      this.scene.remove(column);
      this.columns.push(column);
    }
    this.beams.length = 0;

    for (const b of this.bays) b.open = 0;
    this.bay = this.bays[this.bays.length - 1];
    this.bay.open = 1;
    this.phase = 'parked';
    this.timer = 0;
    const s = this.saucer;
    s.pos.set(this.bay.x, LANDED, this.bay.z);
    s.legs = 1;
    s.speed = 0;
    s.tilt = 0;
    s.beam.visible = false;
    s.sound?.stop();
    s.sound = null;

    const l = this.lift;
    l.sound?.stop();
    l.sound = null;
    l.boarded.clear();
    Object.assign(l, {
      floor: 0,
      y: l.floors[0],
      v: 0,
      open: 0,
      state: 'idle',
      timer: 0,
      next: null, // the floor to leave for once the doors shut
      delivered: false, // you've arrived: it won't set off again until you step out
      job: null, // 'fetch' then 'deliver' when it's bringing aliens
      jobTimer: 35,
    });

    this.showSaucer(true);
    for (const b of this.bays) this.placeDoor(b);
    this.placeSaucer();
    this.placeLift();
  }

  // ==================================================================== build

  buildBay(mesh, b) {
    const { door } = this.cfg;
    const root = new THREE.Group();
    this.scene.add(root);
    const meshes = [];
    for (const dx of [-2, 2]) {
      for (let row = 0; row < 3; row++) {
        const m = mesh(row === 2 ? 'blast_panel_top' : 'blast_panel', root, false);
        m.position.set(dx, row * PANEL_H, 0);
        m.rotation.y = -Math.PI / 2; // facing into the hangar
        meshes.push(m);
      }
    }
    const set = this.game.world.addDynamic({ active: true, aabb: new THREE.Box3(), boxes: [box()], meshes });

    // The force field across the opening: a faint shimmering grid.
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(b.x1 - b.x0, door.top - door.bottom),
      new THREE.MeshBasicMaterial({
        map: fieldTexture((b.x1 - b.x0) / 2, (door.top - door.bottom) / 2),
        color: '#3fc8ff',
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    field.position.set(b.x, (door.top + door.bottom) / 2, door.sill + 0.02);
    field.renderOrder = 2;
    this.scene.add(field);

    // Alarm light over the door, dark until it's needed.
    const alarm = new THREE.PointLight('#ff2a14', 0, 18, 1.6);
    alarm.position.set(b.x, 7.2, -12.6);
    this.scene.add(alarm);
    return { ...b, root, meshes, set, field, alarm, open: 0 };
  }

  buildSaucer(mesh) {
    const root = new THREE.Group();
    this.scene.add(root);
    const body = mesh('saucer', root);
    const ring = mesh('saucer_ring', root, false);
    const legs = [];
    for (const a of [0.8, Math.PI - 0.8, Math.PI + 0.8, -0.8]) {
      const leg = mesh('saucer_leg', root);
      leg.position.set(Math.cos(a) * 2, -0.5, -Math.sin(a) * 2);
      leg.rotation.y = a;
      legs.push(leg);
    }
    const glow = new THREE.PointLight(BEAM_GREEN, 0, 11, 1.6);
    this.scene.add(glow);

    // The beam under the hatch.
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.5, 1, 32, 1, true).translate(0, -0.5, 0), beamMaterial());
    beam.visible = false;
    beam.renderOrder = 2;
    this.scene.add(beam);

    const meshes = [body, ring, ...legs];
    const set = this.game.world.addDynamic({
      active: false,
      aabb: new THREE.Box3(),
      boxes: DISCS.flatMap(() => ROUND.map(box)),
      meshes,
    });
    return { root, meshes, ring, legMeshes: legs, legs: 0, glow, beam, set, pos: new THREE.Vector3(), speed: 0, tilt: 0, sound: null };
  }

  buildLift(mesh, cfg) {
    const car = new THREE.Group();
    this.scene.add(car);
    const body = mesh('lift_car', car, false);
    body.rotation.y = Math.PI; // its open side faces the hangar
    const light = new THREE.PointLight('#eaf6ff', 7, 6, 1.6);
    light.position.y = 2.1;
    car.add(light);

    // Landing doors: two leaves on each floor, meeting in the middle.
    const doors = [];
    cfg.floors.forEach((y, floor) => {
      for (const side of [-1, 1]) {
        const m = mesh('lift_door', this.scene, false);
        m.position.set(cfg.doorX, y, 0);
        m.rotation.y = side < 0 ? 0 : Math.PI;
        doors.push({ mesh: m, floor, side });
      }
    });
    const meshes = [body, ...doors.map((d) => d.mesh)];
    const set = this.game.world.addDynamic({
      active: true,
      aabb: new THREE.Box3(new THREE.Vector3(cfg.doorX - 0.25, -1, cfg.z - 2.6), new THREE.Vector3(cfg.x + CAR_HALF + 0.5, 10, cfg.z + 2.6)),
      boxes: Array.from({ length: 5 + doors.length }, box),
      meshes,
    });
    return {
      ...cfg,
      car,
      doors,
      set,
      boarded: new Set(), // aliens waiting for the doors to open
    };
  }

  // =================================================================== update

  /** Before the run starts: the parked saucer's lights go round. */
  idle(dt) {
    this.t += dt;
    this.animate(dt);
  }

  update(dt) {
    this.t += dt;
    this.stepBay(dt);
    this.stepLift(dt);
    this.stepBeams(dt);
    this.animate(dt);

    // Nobody goes out of the airlock, whatever pushed them.
    const out = this.cfg.door.sill + 0.45;
    const { player, enemies } = this.game;
    if (player.pos.z < out) player.pos.z = out;
    for (const e of enemies.list) if (e.pos.z < out) e.pos.z = out;
  }

  animate(dt) {
    const s = this.saucer;
    s.ring.rotation.y += dt * (this.phase === 'dwell' || this.phase === 'parked' ? 0.8 : 2.6);
    const pulse = 0.75 + 0.25 * Math.sin(this.t * 7);
    s.glow.intensity = s.root.visible ? 22 * pulse : 0;
    for (const b of this.bays) {
      b.field.material.map.offset.y = this.t * 0.02;
      b.field.material.opacity = 0.17 + 0.05 * Math.sin(this.t * 1.7 + b.x);
      const ringing = b === this.bay && ['alarm', 'opening', 'clearing', 'closing'].includes(this.phase);
      b.alarm.intensity = ringing ? 90 * Math.max(0, Math.sin(this.t * 6)) : 0;
    }
  }

  // ===================================================== blast doors and saucer

  go(phase, timer = 0) {
    this.phase = phase;
    this.timer = timer;
  }

  stepBay(dt) {
    const { hud, enemies, time, level } = this.game;
    const bay = this.bay;
    const s = this.saucer;
    const before = _before.copy(s.pos);
    const doorAt = _door.set(bay.x, 2, this.cfg.door.z);
    this.timer -= dt;

    switch (this.phase) {
      case 'parked': // the run has just begun
        this.startUnloading(3);
        s.sound = sfx.saucerLoop();
        break;
      case 'wait':
        if (this.timer <= 0) {
          // The other bay's turn.
          this.bay = this.bays[(this.bays.indexOf(bay) + 1) % this.bays.length];
          hud.toast(`Saucer inbound: bay ${this.bay.n}`);
          this.go('alarm', ALARM_TIME);
        }
        break;
      case 'alarm':
        sfx.klaxon(doorAt);
        if (this.timer <= 0) {
          sfx.blastDoor(doorAt, DOOR_TIME);
          this.go('opening');
        }
        break;
      case 'opening':
        sfx.klaxon(doorAt);
        bay.open = Math.min(1, bay.open + dt / DOOR_TIME);
        this.placeDoor(bay);
        if (bay.open >= 1) {
          sfx.clunk(doorAt);
          for (const m of s.meshes) m.userData.paint.reset(); // a fresh saucer
          s.pos.set(bay.x, HOVER, FAR_Z);
          s.speed = VMAX;
          s.legs = 0;
          this.showSaucer(true);
          s.sound = sfx.saucerLoop();
          this.go('inbound');
        }
        break;
      case 'inbound': {
        const left = bay.z - s.pos.z;
        s.speed = Math.max(0.5, Math.min(VMAX, Math.sqrt(2 * BRAKE * Math.max(left, 0))));
        s.pos.z += Math.min(s.speed * dt, Math.max(left, 0));
        s.tilt = THREE.MathUtils.lerp(s.tilt, left < 40 && left > 1 ? -0.14 : 0, Math.min(1, dt * 2.5));
        if (left <= 0.01) {
          s.pos.z = bay.z;
          s.speed = 0;
          // More of them as the game goes on and you level up.
          this.startUnloading(Math.min(14, 4 + Math.floor(time / 45) + Math.floor(level / 6)));
        }
        break;
      }
      case 'unload':
        s.tilt = THREE.MathUtils.lerp(s.tilt, 0, Math.min(1, dt * 3));
        if (this.timer > 0) break;
        if (this.cargo > 0 && enemies.room > 0 && !this.game.dev?.noSpawn) {
          this.cargo--;
          this.timer = 0.45;
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * 0.8;
          _p.set(s.pos.x + Math.cos(a) * r, this.cfg.pit, s.pos.z + Math.sin(a) * r);
          this.beamDown(this.spawnAlien(_p), s.pos.y - BELLY - 0.9, 2.6);
        } else if (!this.beams.some((b) => b.saucer)) {
          s.beam.visible = false;
          this.go('landing');
        }
        break;
      case 'landing':
        s.legs = Math.min(1, s.legs + dt / 1.2);
        if (s.legs >= 1) s.pos.y = Math.max(LANDED, s.pos.y - dt * Math.min(1.6, 0.25 + (s.pos.y - LANDED) * 1.6));
        if (s.pos.y <= LANDED + 0.001) {
          sfx.clunk(s.pos);
          this.go('dwell', DWELL);
        }
        break;
      case 'dwell':
        if (this.timer <= 0) {
          hud.toast(`Saucer leaving: bay ${bay.n}`);
          this.go('takeoff');
        }
        break;
      case 'takeoff':
        s.pos.y = Math.min(HOVER, s.pos.y + dt * Math.min(1.8, 0.3 + (s.pos.y - LANDED) * 2));
        if (s.pos.y > LANDED + 0.6) s.legs = Math.max(0, s.legs - dt / 1);
        if (s.pos.y >= HOVER && s.legs <= 0) this.go('outbound');
        break;
      case 'outbound':
        s.speed = Math.min(VMAX, s.speed + BRAKE * dt);
        s.pos.z -= s.speed * dt;
        s.tilt = THREE.MathUtils.lerp(s.tilt, -0.16, Math.min(1, dt * 2));
        if (s.pos.z < FAR_Z) {
          this.showSaucer(false);
          s.speed = 0;
          s.sound?.stop();
          s.sound = null;
          this.go('clearing', 1.2);
        }
        break;
      case 'clearing':
        // The door won't close on anyone: the force field nudges them back in first.
        sfx.klaxon(doorAt);
        if (!this.clearDoorway(bay, dt) && this.timer <= 0) {
          sfx.blastDoor(doorAt, DOOR_TIME);
          this.go('closing');
        }
        break;
      case 'closing':
        sfx.klaxon(doorAt);
        this.clearDoorway(bay, dt);
        bay.open = Math.max(0, bay.open - dt / DOOR_TIME);
        this.placeDoor(bay);
        if (bay.open <= 0) {
          sfx.clunk(doorAt);
          this.go('wait', 10 + Math.random() * 12);
        }
        break;
    }

    if (s.root.visible) {
      this.placeSaucer();
      this.carry(before);
      if (this.phase === 'landing') this.downwash(dt);
      s.sound?.update(s.pos, s.speed);
    }
  }

  startUnloading(n) {
    const s = this.saucer;
    this.cargo = n;
    s.beam.visible = true;
    sfx.beam(s.pos);
    this.go('unload', 0.5);
  }

  /** Pushes anyone standing in a bay's doorway back inside. Returns true if there was someone. */
  clearDoorway(bay, dt) {
    const { player, enemies } = this.game;
    let found = false;
    const nudge = (pos) => {
      if (pos.z >= INSIDE_Z || pos.x < bay.x0 - 0.5 || pos.x > bay.x1 + 0.5) return;
      pos.z = Math.min(INSIDE_Z, pos.z + 5 * dt);
      found = true;
    };
    nudge(player.pos);
    for (const e of enemies.list) if (!e.dying) nudge(e.pos);
    return found;
  }

  placeDoor(bay) {
    const { door } = this.cfg;
    const y = door.bottom - DOOR_H * smooth(bay.open);
    bay.root.position.set(bay.x, y, door.z);
    const b = bay.set.boxes[0];
    setBox(b, bay.x0, y, door.z - 0.15, bay.x1, y + DOOR_H, door.z + 0.27);
    bay.set.aabb.min.copy(b.min);
    bay.set.aabb.max.copy(b.max);
    bay.root.visible = bay.open < 1;
  }

  showSaucer(on) {
    const s = this.saucer;
    s.root.visible = on;
    s.set.active = on;
    if (!on) s.beam.visible = false;
  }

  placeSaucer() {
    const s = this.saucer;
    const { x, z } = s.pos;
    const bob = this.phase === 'dwell' || this.phase === 'parked' ? 0 : Math.sin(this.t * 1.8) * 0.04;
    s.root.position.set(x, s.pos.y + bob, z);
    s.root.rotation.x = s.tilt;
    for (const leg of s.legMeshes) {
      leg.visible = s.legs > 0.02;
      leg.scale.y = Math.max(0.02, s.legs);
    }
    s.glow.position.set(x, s.pos.y - BELLY - 0.5, z);
    if (s.beam.visible) {
      const top = s.pos.y - BELLY + 0.03;
      s.beam.position.set(x, top, z);
      s.beam.scale.y = top - this.cfg.pit;
      s.beam.material.opacity = 0.3 + 0.08 * Math.sin(this.t * 11);
    }
    let i = 0;
    for (const [r, y0, y1] of DISCS) {
      for (const [hx, hz] of ROUND) setBox(s.set.boxes[i++], x - hx * r, s.pos.y + y0, z - hz * r, x + hx * r, s.pos.y + y1, z + hz * r);
    }
    s.set.aabb.min.set(x - RADIUS, s.pos.y - BELLY - 0.05, z - RADIUS);
    s.set.aabb.max.set(x + RADIUS, s.pos.y + 1.95, z + RADIUS);
    s.root.updateMatrixWorld();
  }

  /** Whatever is standing on the saucer moves with it (as far as the force field). */
  carry(before) {
    const s = this.saucer;
    const dy = s.pos.y - before.y;
    const dz = s.pos.z - before.z;
    if (dy === 0 && dz === 0) return;
    const on = (p, y) => Math.hypot(p.x - before.x, p.z - before.z) < RADIUS && y > before.y + 0.1 && y < before.y + 2.1;
    const { player, enemies } = this.game;
    if (player.onGround && on(player.pos, player.pos.y)) {
      player.pos.y += dy;
      player.eyeY += dy;
      player.pos.z += dz;
    }
    for (const e of enemies.list) {
      if (e.dying || e.boarded || !on(e.pos, e.baseY)) continue;
      e.baseY += dy;
      e.pos.z += dz;
    }
  }

  /** Coming down, the saucer blows anyone under its belly out of the way. */
  downwash(dt) {
    const s = this.saucer;
    const push = (pos, y) => {
      const dx = pos.x - s.pos.x;
      const dz = pos.z - s.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.3 || y > s.pos.y - BELLY) return;
      pos.x += (d > 0.01 ? dx / d : 0) * 4 * dt;
      pos.z += (d > 0.01 ? dz / d : 1) * 4 * dt;
    };
    push(this.game.player.pos, this.game.player.pos.y);
    for (const e of this.game.enemies.list) if (!e.dying) push(e.pos, e.baseY);
  }

  // ============================================================ teleport beams

  /** A new alien, as tough and fast as the time calls for. */
  spawnAlien(pos) {
    const { enemies, time } = this.game;
    return enemies.spawn(pos, 2 + Math.floor(time / 45), Math.min(5.4, 3.4 + time * 0.01) * (0.85 + Math.random() * 0.3));
  }

  /**
   * Lowers an alien to the ground (where it was spawned) in a beam of light,
   * from height `from`, growing as it goes. It can't act until it's down, but
   * it can be shot. Without `from`, it teleports in on the spot, in a beam of its own.
   */
  beamDown(e, from = null, speed = 1.5) {
    const to = e.baseY;
    const saucer = from !== null;
    e.baseY = Math.max(to, saucer ? from : to + 1.1);
    const hold = { open: 0, state: 'beam', boarded: new Set([e]) };
    e.boarded = hold;
    e.mesh.scale.setScalar(0.05);
    let column = null;
    if (!saucer) {
      column = this.columns.pop() || new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 2.7, 20, 1, true), beamMaterial());
      column.position.set(e.pos.x, to + 1.35, e.pos.z);
      column.renderOrder = 2;
      this.scene.add(column);
      sfx.beam(e.pos);
    }
    this.beams.push({ e, hold, to, start: e.baseY, speed, column, saucer, fade: 1, t: 0 });
  }

  stepBeams(dt) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      const { e } = b;
      b.t += dt;
      if (e.boarded === b.hold) {
        e.baseY = Math.max(b.to, e.baseY - b.speed * dt);
        e.pos.y = e.baseY;
        e.mesh.scale.setScalar(Math.min(1, 0.05 + b.t * 1.8));
        if (e.baseY <= b.to && b.t > 0.55) {
          e.mesh.scale.setScalar(1);
          b.hold.open = 1; // it lets go by itself (see Enemies.update)
          b.done = true;
        }
      } else {
        b.done = true; // shot on the way down
      }
      if (b.done) b.fade -= dt * 2.5;
      if (b.column) {
        b.column.material.opacity = 0.42 * Math.max(0, Math.min(1, b.t * 5, b.fade));
        b.column.rotation.y += dt * 2;
      }
      if (b.done && (b.fade <= 0 || !b.column)) {
        if (b.column) {
          this.scene.remove(b.column);
          this.columns.push(b.column);
        }
        this.beams.splice(i, 1);
      }
    }
  }

  // ===================================================================== lift

  /** Is this point inside the lift car? */
  inLift(p, y = p.y) {
    const l = this.lift;
    return p.x > l.x - CAR_HALF && Math.abs(p.x - l.x) < CAR_HALF && Math.abs(p.z - l.z) < CAR_HALF && y > l.y - 0.4 && y < l.y + 2.6;
  }

  /** Is this point in front of the lift's doors, on floor `f`? */
  atLanding(p, f, reach = 2.8) {
    const l = this.lift;
    return p.x < l.x - CAR_HALF && Math.hypot(p.x - 21, p.z - l.z) < reach && Math.abs(p.y - l.floors[f]) < 1.2;
  }

  stepLift(dt) {
    const { player, enemies, time, hud } = this.game;
    const l = this.lift;
    const riding = this.inLift(player.pos);
    const other = 1 - l.floor;
    if (!riding) l.delivered = false;
    const called = this.atLanding(player.pos, other);
    const here = this.atLanding(player.pos, l.floor);
    const y0 = l.y;
    _p.set(l.x, l.y + 1, l.z);

    switch (l.state) {
      case 'idle':
        l.jobTimer -= dt;
        if (riding || here) this.openLift();
        else if (called) this.sendLift(other);
        else if (l.jobTimer <= 0 && time > 25 && enemies.room >= 4 && !this.game.dev?.noSpawn) {
          // Bring some aliens to the floor you're on, from the other one.
          const yours = player.pos.y > 2.6 ? 1 : 0;
          if (l.floor === yours) {
            l.job = 'fetch';
            this.sendLift(other);
          } else {
            this.fillLift();
            this.sendLift(yours);
          }
        }
        break;
      case 'opening':
        l.open = Math.min(1, l.open + dt / LIFT_DOOR_TIME);
        if (l.open >= 1) {
          l.state = 'open';
          l.timer = 0;
        }
        break;
      case 'open':
        l.timer += dt;
        if (riding && !l.delivered) {
          if (l.timer > 1) this.closeLift(other);
        } else if (riding) {
          if (l.timer > 6) l.delivered = false; // still in there: back the other way
        } else if (called) this.closeLift(other);
        else if (l.timer > 3.5 && !here) this.closeLift(null);
        break;
      case 'closing':
        // Doors never shut on anyone; and they open again if you come back.
        if (this.doorwayBlocked() || (l.next === null && (here || riding))) {
          this.openLift();
          break;
        }
        l.open = Math.max(0, l.open - dt / LIFT_DOOR_TIME);
        if (l.open <= 0) {
          if (l.next === null) l.state = 'idle';
          else this.sendLift(l.next);
        }
        break;
      case 'moving': {
        const target = l.floors[l.next];
        const left = Math.abs(target - l.y);
        l.v = Math.max(0.15, Math.min(LIFT_SPEED, l.v + LIFT_ACCEL * dt, Math.sqrt(2 * LIFT_ACCEL * left)));
        l.y += Math.sign(target - l.y) * Math.min(left, l.v * dt);
        if (left > 0.004) break;
        l.y = target;
        l.v = 0;
        l.floor = l.next;
        l.next = null;
        l.sound?.stop();
        l.sound = null;
        if (l.job === 'fetch') {
          this.fillLift();
          this.sendLift(1 - l.floor);
          break;
        }
        if (l.job === 'deliver') {
          l.job = null;
          hud.toast('Aliens in the elevator!');
        }
        l.delivered = riding;
        sfx.chime(_p);
        this.openLift();
        break;
      }
    }

    const dy = l.y - y0;
    if (dy !== 0) {
      if (riding) {
        if (player.onGround) player.pos.y += dy;
        player.eyeY += dy;
        // Jumping in a lift that's going down: mind your head.
        if (player.pos.y > l.y + 0.75) {
          player.pos.y = l.y + 0.75;
          player.vel.y = Math.min(0, player.vel.y);
        }
      }
      for (const e of enemies.list) if (!e.dying && this.inLift(e.pos, e.baseY - dy)) e.baseY += dy;
      l.sound?.update(_p, l.v);
    }
    this.placeLift();
  }

  openLift() {
    if (this.lift.state !== 'opening') sfx.hiss(_p);
    this.lift.state = 'opening';
  }

  /** Shuts the doors, then leaves for floor `next` (null: waits here). */
  closeLift(next) {
    this.lift.next = next;
    this.lift.state = 'closing';
  }

  sendLift(floor) {
    const l = this.lift;
    l.next = floor;
    l.state = 'moving';
    l.v = 0;
    l.sound ||= sfx.liftLoop();
  }

  /** Loads the (closed) car with aliens. They wait until the doors open. */
  fillLift() {
    const l = this.lift;
    l.job = 'deliver';
    l.jobTimer = 45 + Math.random() * 30;
    const n = Math.min(this.game.enemies.room, 3 + ((Math.random() * 2) | 0) + Math.floor(this.game.time / 150), 6);
    for (let i = 0; i < n; i++) {
      _p.set(l.x - 0.6 + (i % 3) * 0.6, l.y, l.z - 0.5 + ((i / 3) | 0) * 1);
      const e = this.spawnAlien(_p);
      e.boarded = l;
      l.boarded.add(e);
    }
  }

  doorwayBlocked() {
    const l = this.lift;
    const inWay = (p, y) => Math.abs(p.x - l.doorX) < 0.65 && Math.abs(p.z - l.z) < 1.4 && Math.abs(y - l.y) < 1.5;
    const { player, enemies } = this.game;
    return inWay(player.pos, player.pos.y) || enemies.list.some((e) => !e.dying && inWay(e.pos, e.baseY));
  }

  placeLift() {
    const l = this.lift;
    const { x, y, z } = l;
    const H = CAR_HALF;
    l.car.position.set(x, y, z);
    const b = l.set.boxes;
    setBox(b[0], x - H - 0.04, y - 0.16, z - H, x + H, y, z + H);
    // (The walls are thicker than they look, so nothing squeezes out through them.)
    setBox(b[1], x + H - 0.12, y, z - H - 0.5, x + H + 0.5, y + 2.7, z + H + 0.5);
    setBox(b[2], x - H, y, z - H - 0.5, x + H, y + 2.7, z - H + 0.12);
    setBox(b[3], x - H, y, z + H - 0.12, x + H, y + 2.7, z + H + 0.5);
    setBox(b[4], x - H, y + 2.6, z - H, x + H, y + 2.9, z + H);
    l.doors.forEach((d, i) => {
      const open = d.floor === l.floor ? smooth(l.open) : 0;
      const dz = z + d.side * (LEAF_W / 2 + (LEAF_W - 0.04) * open);
      d.mesh.position.z = dz;
      const fy = l.floors[d.floor];
      setBox(b[5 + i], l.doorX - 0.2, fy, dz - LEAF_W / 2, l.doorX + 0.2, fy + 2.6, dz + LEAF_W / 2);
    });
  }

  /**
   * If getting from `from` to `to` means going through the lift's doors,
   * writes the next waypoint to `out` and returns true (as Trains.route).
   */
  route(from, to, out) {
    const l = this.lift;
    const a = this.inLift(from);
    if (l.open < 0.6 || a === this.inLift(to)) return false;
    const lined = Math.abs(from.z - l.z) < 0.7;
    if (a) out.set(lined ? 19.6 : l.x - 0.7, from.y, l.z);
    else if (this.atLanding(from, l.floor, 5)) out.set(lined ? l.x : 19.8, from.y, l.z);
    else return false;
    return true;
  }
}

const _before = new THREE.Vector3();
const _door = new THREE.Vector3();

/** See-through green light, brightest at the top. */
function beamMaterial() {
  beamMaterial.map ||= (() => {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.7, '#8a8a8a');
    g.addColorStop(1, '#3a3a3a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let x = 0; x < 64; x += 16) ctx.fillRect(x, 0, 6, 128);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.x = 3;
    return t;
  })();
  return new THREE.MeshBasicMaterial({
    map: beamMaterial.map,
    color: BEAM_GREEN,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

/** The force field's hexagon grid, repeated u x v times. */
function fieldTexture(u, v) {
  const c = document.createElement('canvas');
  c.width = 222; // two columns of hexagons
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#30323a';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  const R = 42.7; // corner radius: 1.5 R = 64 across, sqrt(3) R = 74 up
  for (let i = -1; i <= 4; i++) {
    for (let j = -1; j <= 4; j++) {
      const cx = j * 74 + (i & 1 ? 37 : 0);
      const cy = i * 64;
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      }
      ctx.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(u * 1.1, v);
  return t;
}
