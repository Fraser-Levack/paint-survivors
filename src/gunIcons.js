import * as THREE from 'three';

// Gun icons, photographed from the real models: side on, flat lit, on a
// transparent ground, with a black edge like a die-cut sticker so they sit
// with the black pictograms on any colour. Made the first time each one is shown, then kept, so new guns and
// fusions get an icon for free.

const W = 512;
const H = 256;
const EDGE = 8; // width of the black edge, px

export class GunIcons {
  constructor(models) {
    this.models = models;
    this.cache = new Map();
  }

  /** The icon's data URL, or null if it can't be made. */
  get(def) {
    if (!this.cache.has(def.id)) {
      let url = null;
      try {
        url = this.photograph(def);
      } catch (e) {
        console.warn(`No icon for ${def.id}`, e);
      }
      this.cache.set(def.id, url);
    }
    return this.cache.get(def.id);
  }

  setup() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H);
    this.renderer.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#8a90b8', 1.9));
    const key = new THREE.DirectionalLight('#ffffff', 1.9);
    key.position.set(-1, 3, 4);
    this.scene.add(key);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  }

  /** The gun as it's built in the first-person view (see Weapon.setModel), at rest. */
  assemble(def) {
    const root = new THREE.Group();
    const add = (model) => {
      const m = new THREE.Mesh(this.models[model], this.material);
      root.add(m);
      return m;
    };
    add(def.model);
    for (const part of def.parts ?? []) add(part.model);
    if (def.bowString) {
      const { top, bottom } = def.bowString;
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, top[1] - bottom[1], 6), new THREE.MeshBasicMaterial({ color: '#222' }));
      string.position.set(top[0], (top[1] + bottom[1]) / 2, 0);
      root.add(string);
    }
    if (def.attach) {
      const { model, pos, scale = 0.5, rot = [0, 0, 0] } = def.attach;
      const extra = add(model);
      extra.position.set(...pos);
      // Strapped on behind the gun from this side? Lift it out so it can be seen.
      if (pos[2] < -0.5) extra.position.y += 1.3;
      extra.rotation.set(...rot);
      extra.scale.setScalar(scale);
    }
    return root;
  }

  photograph(def) {
    if (!this.renderer) this.setup();
    const gun = this.assemble(def);
    // Long thin things (the sword, the spear, the bow) fill the frame better at a slant.
    const size = new THREE.Box3().setFromObject(gun).getSize(new THREE.Vector3());
    if (size.x / size.y > 4.5) gun.rotation.z = 0.3;
    else if (size.y > size.x) gun.rotation.z = -1.1;
    gun.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gun, true);
    const c = box.getCenter(new THREE.Vector3());
    box.getSize(size);
    const pad = 1 - (EDGE * 2 + 4) / H;
    const half = Math.max(size.y / 2, size.x / 2 / (W / H)) / pad;
    const cam = this.camera;
    cam.left = (-half * W) / H;
    cam.right = (half * W) / H;
    cam.top = half;
    cam.bottom = -half;
    cam.position.set(c.x, c.y, c.z + 60);
    cam.lookAt(c);
    cam.updateProjectionMatrix();

    this.scene.add(gun);
    this.renderer.render(this.scene, cam);
    this.scene.remove(gun);

    // The sticker's edge: the silhouette in black, stamped round in a ring, then the gun on top.
    const shape = document.createElement('canvas');
    shape.width = W;
    shape.height = H;
    const s = shape.getContext('2d');
    s.drawImage(this.renderer.domElement, 0, 0);
    s.globalCompositeOperation = 'source-in';
    s.fillStyle = '#000';
    s.fillRect(0, 0, W, H);
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const o = out.getContext('2d');
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      o.drawImage(shape, Math.cos(a) * EDGE, Math.sin(a) * EDGE);
    }
    o.drawImage(this.renderer.domElement, 0, 0);
    return out.toDataURL('image/png');
  }
}
