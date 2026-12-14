import * as THREE from 'three';
import { makePaintableMesh } from './assets.js';
import { sfx } from './audio.js';

// Trains: each line (track) runs a two-car train through the station. It pulls
// in from the tunnel, opens its doors (letting out the rats riding it), waits,
// closes up and leaves into the far tunnel. You can walk through it, shoot
// through its windows, paint it, ride it, or get hit by it on the tracks.
//
// A train is built from modular IronSmith pieces (models/train_*.irsm). In the
// train's own frame, u runs along the track (world z) and v across it, with
// world x = line.x - v (the train group is turned -90 degrees about Y).

const PLATFORM_END = 30.5; // the platforms run to z = ±32 (see levels/subway.js)
const CONCOURSE_Z = 18; // past here the island platform is under the concourse and its stairs
const CAR_HALF = 7.6; // end wall to centre
const CAR_GAP = 0.6;
const CARS = [-(CAR_HALF + CAR_GAP / 2), CAR_HALF + CAR_GAP / 2]; // car centres (u)
const NOSE = 1.1; // cab nose beyond the car end
const HALF_LEN = CAR_HALF * 2 + CAR_GAP / 2 + NOSE; // centre to nose tip
const HALF_W = 1.7; // outer body
const WALL_IN = 1.52; // inner face of the side walls
const ROOF = 2.45; // ceiling height (floor is y = 0)
const LEAF_V = [1.7, 1.8]; // door leaves slide outside the body
const LEAF_W = 0.66;
const LEAF_SLIDE = 0.62;
// Bays along each car, by centre (u from the car centre): W = window, D = door.
const BAYS = [['W', -6.15], ['D', -4.1], ['W', -2.05], ['D', 0], ['W', 2.05], ['D', 4.1], ['W', 6.15]];

const VMAX = 15; // m/s
const BRAKE = 1.7; // m/s^2
const ACCEL = 1.3;
const APPROACH = 62; // metres from the stop where a train appears (in the tunnel)
const DEPART = 66; // metres past the stop where it vanishes again
const DWELL = 15; // seconds with doors open
const DOOR_TIME = 1.3;

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

export const TRAIN_MODELS = ['train_window', 'train_door', 'train_leaf', 'train_end', 'train_cab', 'train_bogie'];

export class Trains {
  constructor(game, scene, models, material, lines) {
    this.game = game;
    this.lines = lines.map((cfg) => this.build(scene, models, material, cfg));
  }

  build(scene, models, material, cfg) {
    const root = new THREE.Group();
    root.rotation.y = -Math.PI / 2;
    root.visible = false;
    scene.add(root);

    const meshes = [];
    const add = (name, u, v = 0, rotY = 0) => {
      const m = makePaintableMesh(models[name], material);
      m.position.set(u, 0, v);
      m.rotation.y = rotY;
      m.receiveShadow = true;
      root.add(m);
      meshes.push(m);
      return m;
    };

    const local = []; // static collision boxes in the train frame: [u0, y0, v0, u1, y1, v1]
    const box = (u0, y0, v0, u1, y1, v1) => local.push([u0, y0, v0, u1, y1, v1]);
    const doors = [];
    const seats = [];

    for (const cu of CARS) {
      const outer = Math.sign(cu); // which end of this car is the end of the train
      for (const [type, c] of BAYS) {
        const u = cu + c;
        if (type === 'W') {
          add('train_window', u);
          seats.push(u);
          for (const s of [1, -1]) {
            const [v0, v1] = s > 0 ? [WALL_IN, HALF_W] : [-HALF_W, -WALL_IN];
            box(u - 1.25, 0, v0, u - 0.8, ROOF, v1);
            box(u + 0.8, 0, v0, u + 1.25, ROOF, v1);
            box(u - 0.8, 0, v0, u + 0.8, 0.9, v1); // below the window
            box(u - 0.8, 1.9, v0, u + 0.8, ROOF, v1); // above it
            const sv = s > 0 ? [1.1, WALL_IN] : [-WALL_IN, -1.1];
            box(u - 1.1, 0, sv[0], u + 1.1, 0.46, sv[1]); // bench
          }
        } else {
          add('train_door', u);
          for (const s of [1, -1]) {
            const [v0, v1] = s > 0 ? [WALL_IN, HALF_W] : [-HALF_W, -WALL_IN];
            box(u - 0.8, 0, v0, u - 0.65, ROOF, v1);
            box(u + 0.65, 0, v0, u + 0.8, ROOF, v1);
            box(u - 0.65, 2.1, v0, u + 0.65, ROOF, v1); // header
            const v = s * (LEAF_V[0] + LEAF_V[1]) / 2;
            // Two leaves meeting in the middle; their sealed edges face each other.
            doors.push({ mesh: add('train_leaf', u - LEAF_W / 2, v, 0), u: u - LEAF_W / 2, dir: -1, s, box: [] });
            doors.push({ mesh: add('train_leaf', u + LEAF_W / 2, v, Math.PI), u: u + LEAF_W / 2, dir: 1, s, box: [] });
          }
        }
      }
      // Floor and roof of the whole car.
      box(cu - CAR_HALF, -0.85, -HALF_W, cu + CAR_HALF, 0, HALF_W);
      box(cu - CAR_HALF, ROOF, -HALF_W, cu + CAR_HALF, 2.9, HALF_W);
      // Inner end wall, and the cab at the outer end.
      const inner = cu - outer * (CAR_HALF - 0.1);
      add('train_end', inner);
      box(inner - 0.1, 0, -HALF_W, inner + 0.1, ROOF, HALF_W);
      const cabU = cu + outer * (CAR_HALF - 0.1);
      add('train_cab', cabU, 0, outer > 0 ? 0 : Math.PI);
      const [c0, c1] = outer > 0 ? [cabU - 0.1, cabU + NOSE] : [cabU - NOSE, cabU + 0.1];
      box(c0, -0.85, -HALF_W, c1, 2.75, HALF_W);
      for (const b of [-5.2, 5.2]) add('train_bogie', cu + b);
    }

    // Interior lights (one per car) and a headlight at the front.
    const lights = CARS.map((cu) => {
      const l = new THREE.PointLight('#e8f0ff', 0, 10, 1.6);
      l.position.set(cu, 2.1, 0);
      root.add(l);
      return l;
    });
    const head = new THREE.PointLight('#fff1c8', 0, 30, 1.5);
    head.position.set(cfg.dir * (HALF_LEN + 1.5), 1.0, 0);
    root.add(head);

    const toBox = () => ({ min: new THREE.Vector3(), max: new THREE.Vector3() });
    const set = this.game.world.addDynamic({
      active: false,
      aabb: new THREE.Box3(),
      boxes: [...local.map(toBox), ...doors.map(toBox)],
      meshes,
    });

    return {
      ...cfg,
      root,
      meshes,
      local,
      doors,
      seats,
      set,
      lights,
      head,
      state: 'idle',
      timer: cfg.first,
      z: 0,
      speed: 0,
      open: 0, // door position, 0 closed .. 1 open
      boarded: new Set(), // rats riding in
      sound: null,
    };
  }

  // ------------------------------------------------------------------ queries

  /** Is this point inside the train's cabin (between its walls, above the floor)? */
  inside(line, p) {
    if (line.state === 'idle') return false;
    return Math.abs(p.x - line.x) < WALL_IN && Math.abs(p.z - line.z) < CAR_HALF * 2 + CAR_GAP / 2 && p.y > -0.3 && p.y < ROOF;
  }

  /** Anything standing on the train (floor, seats or roof) at height y. */
  onBoard(line, p, y) {
    return Math.abs(p.x - line.x) < HALF_W + 0.05 && Math.abs(p.z - line.z) < HALF_LEN && y > -0.1;
  }

  /**
   * If getting from `from` to `to` means going through a train door, writes
   * the next waypoint to `out` and returns true. Rats use this to get off
   * (and on) trains instead of pressing against the walls.
   */
  route(from, to, out) {
    for (const line of this.lines) {
      const inA = this.inside(line, from);
      if (inA === this.inside(line, to)) continue;
      if (line.open < 0.6) return false;
      // Nearest door along the train, on the side facing the outside party.
      const uFrom = from.z - line.z;
      let best = 0;
      let bestD = Infinity;
      for (const cu of CARS) {
        for (const [type, c] of BAYS) {
          if (type !== 'D') continue;
          const d = Math.abs(cu + c - uFrom);
          if (d < bestD) {
            bestD = d;
            best = cu + c;
          }
        }
      }
      const outside = inA ? to : from;
      const s = Math.sign(line.x - outside.x) || 1; // v side
      // Line up with the door first, then go through it.
      const near = Math.abs(best - uFrom) < 0.45;
      const v = inA ? (near ? s * 2.6 : s * 0.7) : near ? s * 0.4 : s * 2.4;
      out.set(line.x - v, from.y, line.z + best);
      return true;
    }
    return false;
  }

  /** Sends every train away, until its first arrival. */
  reset() {
    for (const line of this.lines) {
      this.despawn(line);
      line.timer = line.first;
      line.open = 0;
    }
  }

  // ------------------------------------------------------------------- update

  update(dt) {
    for (const line of this.lines) this.step(line, dt);
  }

  step(line, dt) {
    const { player, hud } = this.game;
    const before = line.z;

    switch (line.state) {
      case 'idle':
        line.timer -= dt;
        if (line.timer <= 0) this.arrive(line);
        return;
      case 'arriving': {
        const remaining = (line.stopZ - line.z) * line.dir;
        line.speed = Math.max(0.4, Math.min(VMAX, Math.sqrt(2 * BRAKE * Math.max(remaining, 0))));
        if (remaining < 26 && !line.braked) {
          line.braked = true;
          sfx.brakes(this.nearestPoint(line, _q));
        }
        line.z += line.dir * Math.min(line.speed * dt, Math.max(remaining, 0));
        if (remaining <= 0.01) {
          line.z = line.stopZ;
          line.speed = 0;
          line.state = 'opening';
          sfx.chime(this.nearestPoint(line, _q));
          sfx.hiss(this.nearestPoint(line, _q));
        }
        break;
      }
      case 'opening':
        line.open = Math.min(1, line.open + dt / DOOR_TIME);
        if (line.open >= 1) {
          line.state = 'dwell';
          line.timer = DWELL;
          line.warned = false;
        }
        break;
      case 'dwell':
        line.timer -= dt;
        if (line.timer < 3 && !line.warned) {
          line.warned = true;
          sfx.chime(this.nearestPoint(line, _q), true);
        }
        if (line.timer <= 0) {
          line.state = 'closing';
          sfx.hiss(this.nearestPoint(line, _q));
        }
        break;
      case 'closing':
        line.open = Math.max(0, line.open - dt / DOOR_TIME);
        if (line.open <= 0) line.state = 'departing';
        break;
      case 'departing':
        line.speed = Math.min(VMAX, line.speed + ACCEL * dt);
        line.z += line.dir * line.speed * dt;
        if ((line.z - line.stopZ) * line.dir >= DEPART) {
          if (this.onBoard(line, player.pos, player.pos.y)) {
            // You rode it into the tunnel, where there's no room to get off, so it backs up into the station.
            line.state = 'returning';
            line.speed = 0;
            hud.toast('This train is returning to the platform');
          } else {
            this.despawn(line);
            return;
          }
        }
        break;
      case 'returning': {
        const remaining = (line.z - line.stopZ) * line.dir;
        line.speed = Math.max(0.4, Math.min(VMAX * 0.7, line.speed + ACCEL * dt, Math.sqrt(2 * BRAKE * Math.max(remaining, 0))));
        line.z -= line.dir * Math.min(line.speed * dt, Math.max(remaining, 0));
        if (remaining <= 0.01) {
          line.z = line.stopZ;
          line.speed = 0;
          line.state = 'opening';
          sfx.chime(this.nearestPoint(line, _q));
          sfx.hiss(this.nearestPoint(line, _q));
        }
        break;
      }
    }

    this.place(line);
    this.carry(line, line.z - before);
    if (line.speed > 1) this.runOver(line);
    if (line.sound) line.sound.update(this.nearestPoint(line, _q), line.speed);

    // Light up as it arrives, dim as it leaves.
    const fade = line.state === 'departing' ? Math.max(0, 1 - (line.z - line.stopZ) * line.dir / DEPART) : 1;
    for (const l of line.lights) l.intensity = 9 * fade;
    line.head.intensity = 30 * fade;
  }

  /** Brings a train into its tunnel, filled with rats, and starts it rolling in. */
  arrive(line) {
    const { enemies, time, hud } = this.game;
    line.state = 'arriving';
    line.z = line.stopZ - line.dir * APPROACH;
    line.speed = VMAX;
    line.open = 0;
    line.braked = false;
    line.root.visible = true;
    line.set.active = true;
    for (const m of line.meshes) m.userData.paint.reset();
    this.place(line);

    // Passengers. More of them as the game goes on and you level up.
    const n = Math.min(enemies.room, 3 + Math.floor(time / 50) + Math.floor(this.game.level / 7), 14);
    const hp = 2 + Math.floor(time / 45);
    for (let i = 0; i < n; i++) {
      const u = line.seats[(Math.random() * line.seats.length) | 0] + (Math.random() - 0.5) * 1.6;
      const v = (Math.random() - 0.5) * 1.6;
      _p.set(line.x - v, 0, line.z + u);
      const e = enemies.spawn(_p, hp, Math.min(5.4, 3.4 + time * 0.01) * (0.85 + Math.random() * 0.3));
      e.boarded = line;
      line.boarded.add(e);
    }
    line.sound = sfx.trainLoop();
    hud.toast(`Train approaching: ${line.x < 0 ? 'west' : 'east'} track`);
  }

  despawn(line) {
    line.state = 'idle';
    line.timer = 40 + Math.random() * 30;
    line.speed = 0;
    line.root.visible = false;
    line.set.active = false;
    for (const l of line.lights) l.intensity = 0;
    line.head.intensity = 0;
    line.sound?.stop();
    line.sound = null;
    // Rats still riding go with it.
    for (const e of line.boarded) this.game.enemies.remove(e);
    line.boarded.clear();
    for (const e of [...this.game.enemies.list]) {
      if (!e.dying && this.inside(line, e.pos)) this.game.enemies.remove(e);
    }
  }

  /** Moves the meshes and collision boxes to the train's position and door state. */
  place(line) {
    line.root.position.set(line.x, 0, line.z);
    const boxes = line.set.boxes;
    let i = 0;
    for (const [u0, y0, v0, u1, y1, v1] of line.local) this.setBox(line, boxes[i++], u0, y0, v0, u1, y1, v1);
    for (const d of line.doors) {
      const u = d.u + d.dir * LEAF_SLIDE * smooth(line.open);
      d.mesh.position.x = u;
      const [v0, v1] = d.s > 0 ? LEAF_V : [-LEAF_V[1], -LEAF_V[0]];
      this.setBox(line, boxes[i++], u - LEAF_W / 2, 0, v0, u + LEAF_W / 2, 2.1, v1);
    }
    line.set.aabb.min.set(line.x - LEAF_V[1] - 0.1, -1.2, line.z - HALF_LEN - 0.5);
    line.set.aabb.max.set(line.x + LEAF_V[1] + 0.1, 3.0, line.z + HALF_LEN + 0.5);
  }

  setBox(line, b, u0, y0, v0, u1, y1, v1) {
    b.min.set(line.x - v1, y0, line.z + u0);
    b.max.set(line.x - v0, y1, line.z + u1);
  }

  /** Whatever is standing on the train moves with it. */
  carry(line, dz) {
    if (dz === 0) return;
    const { player, enemies } = this.game;
    if (player.onGround && this.onBoard(line, player.pos, player.pos.y)) player.pos.z += dz;
    for (const e of enemies.list) {
      if (!e.dying && this.onBoard(line, e.pos, e.baseY)) e.pos.z += dz;
    }
  }

  /** Anything down on the tracks in front of a moving train gets hit. */
  runOver(line) {
    const { player, enemies, hud } = this.game;
    const way = line.state === 'returning' ? -line.dir : line.dir; // which end is leading
    const front = line.z + way * (HALF_LEN + 0.6);
    const rear = line.z - way * HALF_LEN;
    const lo = Math.min(front, rear);
    const hi = Math.max(front, rear);
    const onTrack = (p, y) => y < -0.4 && Math.abs(p.x - line.x) < 1.95;

    if (onTrack(player.pos, player.pos.y)) {
      const ahead = (player.pos.z - front) * way;
      if (ahead > 0 && ahead < 45) sfx.horn(this.nearestPoint(line, _q));
      if (player.pos.z > lo && player.pos.z < hi) {
        // Thrown clear onto the nearest platform. The concourse stands on the
        // island platform at the far end, so there it's always the outer one;
        // and from inside a tunnel, it's back out to the platform's end.
        const outer = Math.sign(line.x);
        const side = player.pos.z > CONCOURSE_Z ? outer : Math.sign(player.pos.x - line.x) || outer;
        player.pos.x = line.x + side * 2.4;
        player.pos.z = THREE.MathUtils.clamp(player.pos.z, -PLATFORM_END, PLATFORM_END);
        player.pos.y = 0.05;
        player.vel.set(side * 3, 4.5, way * line.speed * 0.4);
        player.onGround = false;
        player.damage(30);
        hud.screenSplat();
        hud.toast('Hit by a train!');
        sfx.hurt();
      }
    }
    for (const e of enemies.list) {
      if (!e.dying && onTrack(e.pos, e.baseY) && e.pos.z > lo && e.pos.z < hi) enemies.damage(e, 1e6);
    }
  }

  /** The point on the train closest to the camera (where its sound comes from). */
  nearestPoint(line, out) {
    const cam = this.game.camera.position;
    const z = THREE.MathUtils.clamp(cam.z, line.z - HALF_LEN, line.z + HALF_LEN);
    return out.set(line.x, 1.2, z);
  }
}

function smooth(t) {
  return t * t * (3 - 2 * t);
}
