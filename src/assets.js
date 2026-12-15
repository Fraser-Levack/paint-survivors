import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyMeshPaint } from './paint/materials.js';
import { MeshPaint, getTopology } from './paint/meshPaint.js';

// GLB models exported from IronSmith (see models/*.irsm and `npm run models`).
// These are used on every map: the guns (src/weapons.js) and pickups. Each
// map's own models are worked out from its level file (see modelsFor in main.js),
// so a map only loads what it shows.
export const SHARED_MODELS = [
  'marker', 'paint_tank',
  'gun_pistol', 'gun_smg', 'gun_shotgun', 'gun_rifle', 'gun_sniper', 'gun_lmg',
  'gun_squirt', 'gun_carbine', 'gun_burst', 'gun_kar98', 'gun_kar98_bolt', 'gun_aug', 'gun_autosniper',
  'gun_bubble', 'gun_duck', 'gun_pinata', 'gun_boomerang', 'gun_roller', 'gun_hive',
  'gun_katana', 'gun_sax', 'gun_spear', 'gun_revolver', 'gun_revolver_cyl',
  'gun_revolver_hammer', 'gun_silenced', 'gun_uzi', 'gun_stink',
  // Fusions (src/synergies.js).
  'gun_gumball', 'gun_trickshot', 'gun_trickshot_cyl', 'gun_dribble', 'gun_hushbox', 'gun_tidal', 'gun_swamp',
  'gun_bathtime', 'gun_washer', 'gun_popper', 'gun_popper_drum', 'gun_steamroller', 'gun_steamroller_drum',
  'gun_triple', 'gun_prism', 'gun_bumblebee', 'gun_partyfoul', 'gun_partyfoul_nade', 'gun_subwoofer',
  'gun_stickup', 'gun_stickup_drum', 'gun_stickup_dart', 'gun_duckhunt', 'gun_duckhunt_bolt', 'gun_whisper',
  'gun_bfg', 'gun_bfg_ring', 'gun_trench', 'gun_trench_pan', 'gun_dessert',
];

/** Loads models by name and returns { name: BufferGeometry } with colours baked into vertices. */
export async function loadModels(names, onProgress) {
  const loader = new GLTFLoader();
  const out = {};
  let done = 0;
  await Promise.all(
    names.map(async (name) => {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`);
      out[name] = bakeModel(gltf.scene);
      onProgress?.(++done / names.length);
    }),
  );
  return out;
}

// IronSmith exports one primitive per paint/material. Merge them into a single
// geometry and store each material's colour per vertex, so the mesh can be
// re-painted vertex by vertex when paintballs hit it.
function bakeModel(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    // Compacted exports (scripts/compact-glb.mjs) store 16-bit positions and
    // 8-bit normals: back to floats before baking the node transform in.
    const src = o.geometry.clone();
    for (const name of ['position', 'normal']) {
      const a = src.attributes[name];
      if (a && !(a.array instanceof Float32Array)) {
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) {
          f[i * 3] = a.getX(i);
          f[i * 3 + 1] = a.getY(i);
          f[i * 3 + 2] = a.getZ(i);
        }
        src.setAttribute(name, new THREE.BufferAttribute(f, 3));
      }
    }
    src.applyMatrix4(o.matrixWorld);
    if (!src.attributes.normal) src.computeVertexNormals();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position);
    g.setAttribute('normal', src.attributes.normal);
    g.setIndex(src.index);

    const m = o.material;
    const neon = m.emissive && m.emissive.getHex() !== 0;
    const c = neon ? m.emissive.clone() : m.color.clone();
    const n = src.attributes.position.count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    // 1 on neon parts, which glow on levels that ask for it (see createModelMaterial).
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(neon ? 1 : 0), 1));
    parts.push(g);
  });
  const geo = mergeGeometries(parts, false);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  // Paint state per vertex (see paint/materials.js), all zero = unpainted.
  geo.setAttribute('paint', new THREE.BufferAttribute(new Uint8Array(geo.attributes.position.count * 4), 4, true));
  return geo;
}

/**
 * The shared material for every IronSmith model: vertex colours plus fluid
 * paint. With `glow`, neon parts light up (until they're painted over).
 */
export function createModelMaterial(glow = 0) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  applyMeshPaint(material, glow);
  return material;
}

/**
 * A mesh that shares the model's shape but owns its paint, so it can be
 * painted alone. `mesh.userData.paint` is its fluid sim.
 */
export function makePaintableMesh(baseGeo, material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', baseGeo.attributes.position);
  g.setAttribute('normal', baseGeo.attributes.normal);
  g.setAttribute('color', baseGeo.attributes.color);
  if (baseGeo.attributes.glow) g.setAttribute('glow', baseGeo.attributes.glow);
  g.setIndex(baseGeo.index);
  g.setAttribute('paint', baseGeo.attributes.paint.clone());
  g.boundingBox = baseGeo.boundingBox;
  g.boundingSphere = baseGeo.boundingSphere;
  g.userData.topo = getTopology(baseGeo); // built once per model, shared by instances
  const mesh = new THREE.Mesh(g, material);
  mesh.userData.paint = new MeshPaint(mesh);
  return mesh;
}
