import * as THREE from 'three';
import { sfx } from './audio.js';
import { makePaintableMesh } from './assets.js';

const GEM_GEO = new THREE.OctahedronGeometry(0.14);
const GEM_MAT = new THREE.MeshStandardMaterial({
  color: '#3ff0ff',
  emissive: '#14b8c8',
  emissiveIntensity: 1.2,
  roughness: 0.2,
});
const JUG_HEIGHT = 0.55;

const _target = new THREE.Vector3();

/** XP gems dropped by enemies, and the occasional health jug. */
export class Pickups {
  constructor(game, scene, jugGeo, material) {
    this.game = game;
    this.scene = scene;
    this.jugGeo = jugGeo;
    this.material = material;
    this.jugScale = JUG_HEIGHT / jugGeo.boundingBox.max.y;
    this.gems = [];
    this.jugs = [];
    this.time = 0;
  }

  reset() {
    for (const g of this.gems) this.scene.remove(g.mesh);
    for (const j of this.jugs) {
      this.scene.remove(j.mesh);
      j.mesh.userData.paint.dispose();
    }
    this.gems.length = this.jugs.length = 0;
  }

  dropGem(pos, value = 1) {
    const mesh = new THREE.Mesh(GEM_GEO, GEM_MAT);
    mesh.position.set(pos.x, pos.y + 0.35, pos.z);
    this.scene.add(mesh);
    this.gems.push({ mesh, value, pulled: false, speed: 0, phase: Math.random() * 6, y: pos.y + 0.35 });
  }

  dropJug(pos) {
    const mesh = makePaintableMesh(this.jugGeo, this.material);
    mesh.scale.setScalar(this.jugScale);
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.castShadow = true;
    this.scene.add(mesh);
    this.jugs.push({ mesh });
  }

  update(dt) {
    const { player, stats } = this.game;
    this.time += dt;
    _target.set(player.pos.x, player.pos.y + 0.8, player.pos.z);

    for (let i = this.gems.length - 1; i >= 0; i--) {
      const g = this.gems[i];
      const m = g.mesh;
      m.rotation.y += dt * 3;
      const d = m.position.distanceTo(_target);
      if (!g.pulled && d < stats.magnet) g.pulled = true;
      if (g.pulled) {
        g.speed = Math.min(20, g.speed + dt * 30);
        m.position.lerp(_target, Math.min(1, (g.speed * dt) / Math.max(d, 0.01)));
      } else {
        m.position.y = g.y + Math.sin(this.time * 3 + g.phase) * 0.08;
      }
      if (d < 0.6) {
        this.scene.remove(m);
        this.gems.splice(i, 1);
        sfx.pickup();
        this.game.addXp(g.value);
      }
    }

    for (let i = this.jugs.length - 1; i >= 0; i--) {
      const j = this.jugs[i];
      j.mesh.rotation.y += dt * 1.5;
      const jp = j.mesh.position;
      if (Math.hypot(jp.x - player.pos.x, jp.z - player.pos.z) < 0.9 && Math.abs(jp.y - player.pos.y) < 1) {
        this.scene.remove(j.mesh);
        j.mesh.userData.paint.dispose();
        this.jugs.splice(i, 1);
        player.heal(35);
        sfx.heal();
        this.game.hud.toast('+35 health');
      }
    }
  }
}
