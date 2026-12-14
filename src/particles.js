import * as THREE from 'three';

const N = 2000;
const HIDDEN = -1000;
const MAX_LANDED = 24; // speckle splats per frame, at most

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(16, 16, 15, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

/**
 * Paint droplets that spray out of every impact. One draw call for all of them.
 * Droplets that land are reported in `landed` so they can speckle the floor.
 */
export class Particles {
  constructor(scene) {
    this.pos = new Float32Array(N * 3).fill(HIDDEN);
    this.col = new Float32Array(N * 3);
    this.vel = new Float32Array(N * 3);
    this.life = new Float32Array(N);
    this.team = new Int8Array(N).fill(-1);
    this.floor = new Float32Array(N); // height each droplet lands at
    this.landed = [];
    this.cursor = 0;
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const points = new THREE.Points(
      this.geo,
      new THREE.PointsMaterial({ size: 0.08, vertexColors: true, map: dotTexture(), alphaTest: 0.5 }),
    );
    points.frustumCulled = false;
    scene.add(points);
  }

  /**
   * `team` (optional) makes droplets paint where they land; `floorY` is the
   * ground height below the burst.
   */
  burst(p, color, count = 14, speed = 4, team = -1, floorY = 0) {
    for (let k = 0; k < count; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % N;
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const s = speed * (0.3 + Math.random() * 0.7);
      const h = Math.sqrt(1 - up * up);
      this.pos.set([p.x, p.y + 0.02, p.z], i * 3);
      this.vel.set([Math.cos(a) * h * s, up * s, Math.sin(a) * h * s], i * 3);
      this.col.set([color.r, color.g, color.b], i * 3);
      this.life[i] = 0.6 + Math.random() * 0.5;
      this.floor[i] = floorY;
      // Only some droplets leave a mark, to keep the speckle count sensible.
      this.team[i] = team >= 0 && Math.random() < 0.5 ? team : -1;
    }
  }

  reset() {
    this.life.fill(0);
    this.pos.fill(HIDDEN);
    this.landed.length = 0;
    this.geo.attributes.position.needsUpdate = true;
  }

  update(dt) {
    const { pos, vel, life } = this;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      const j = i * 3;
      vel[j + 1] -= 12 * dt;
      pos[j] += vel[j] * dt;
      pos[j + 1] += vel[j + 1] * dt;
      pos[j + 2] += vel[j + 2] * dt;
      if (pos[j + 1] < this.floor[i] + 0.01) {
        // Landed: speckle the floor and disappear into it.
        if (this.team[i] >= 0 && this.landed.length < MAX_LANDED) {
          this.landed.push({ x: pos[j], y: this.floor[i], z: pos[j + 2], team: this.team[i] });
        }
        life[i] = 0;
      }
      if (life[i] <= 0) pos[j + 1] = HIDDEN;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
