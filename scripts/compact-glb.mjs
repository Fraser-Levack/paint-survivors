// Shrinks IronSmith GLB exports (KHR_mesh_quantization): positions become
// 16-bit integers (dequantized by the node's scale/translation), normals 8-bit,
// and indices 16-bit where they fit. Typically under half the size, with no
// visible difference. Files that are already compact are left alone.
//
// Usage: node scripts/compact-glb.mjs              (every public/models/*.glb)
//        node scripts/compact-glb.mjs a.glb b.glb  (just those)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FLOAT = 5126;
const SHORT = 5122;
const BYTE = 5120;
const USHORT = 5123;
const UINT = 5125;

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const dir = join(root, 'public', 'models');
const files = process.argv.length > 2 ? process.argv.slice(2) : readdirSync(dir).filter((f) => f.endsWith('.glb')).map((f) => join(dir, f));

function readGlb(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const binLen = buf.readUInt32LE(20 + jsonLen);
  return { json, bin: buf.subarray(binStart, binStart + binLen) };
}

function writeGlb(json, bin) {
  let jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);
  const binPad = (4 - (bin.length % 4)) % 4;
  const binBuf = Buffer.concat([bin, Buffer.alloc(binPad)]);
  const total = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(jsonBuf.length, 0);
  jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(binBuf.length, 0);
  bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([head, jh, jsonBuf, bh, binBuf]);
}

/** An accessor's data as a typed array (tightly packed source views only). */
function readAccessor(json, bin, i) {
  const a = json.accessors[i];
  const v = json.bufferViews[a.bufferView];
  const n = a.count * { SCALAR: 1, VEC3: 3 }[a.type];
  const off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const ab = bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * (a.componentType === USHORT ? 2 : 4));
  if (a.componentType === FLOAT) return new Float32Array(ab);
  if (a.componentType === UINT) return new Uint32Array(ab);
  if (a.componentType === USHORT) return new Uint16Array(ab);
  throw new Error(`unsupported componentType ${a.componentType}`);
}

function compact(file) {
  const src = readFileSync(file);
  const { json, bin } = readGlb(src);
  if (json.extensionsUsed?.includes('KHR_mesh_quantization')) return null;
  if (json.meshes.length !== 1 || json.nodes.length !== 1) throw new Error('expected one mesh on one node');
  const prims = json.meshes[0].primitives;
  // One bounding box for the whole mesh: the node's transform maps
  // [-1, 1] (normalized shorts) back onto it.
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const data = prims.map((p) => {
    const pos = readAccessor(json, bin, p.attributes.POSITION);
    for (let i = 0; i < pos.length; i++) {
      min[i % 3] = Math.min(min[i % 3], pos[i]);
      max[i % 3] = Math.max(max[i % 3], pos[i]);
    }
    return { p, pos, nrm: readAccessor(json, bin, p.attributes.NORMAL), idx: readAccessor(json, bin, p.indices) };
  });
  const centre = min.map((m, k) => (m + max[k]) / 2);
  const half = Math.max(...max.map((m, k) => (m - min[k]) / 2), 1e-6);

  const chunks = [];
  let offset = 0;
  const views = [];
  const accessors = [];
  const push = (bytes, extra) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      offset += pad;
    }
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...extra });
    chunks.push(bytes);
    offset += bytes.length;
    return views.length - 1;
  };

  for (const d of data) {
    const n = d.pos.length / 3;
    // Positions: SHORT x3, padded to 8 bytes per vertex.
    const pb = Buffer.alloc(n * 8);
    const qmin = [32767, 32767, 32767];
    const qmax = [-32767, -32767, -32767];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) {
        const q = Math.max(-32767, Math.min(32767, Math.round(((d.pos[i * 3 + k] - centre[k]) / half) * 32767)));
        pb.writeInt16LE(q, i * 8 + k * 2);
        qmin[k] = Math.min(qmin[k], q);
        qmax[k] = Math.max(qmax[k], q);
      }
    }
    const pv = push(pb, { byteStride: 8, target: 34962 });
    accessors.push({ bufferView: pv, componentType: SHORT, normalized: true, count: n, type: 'VEC3', min: qmin, max: qmax });
    d.p.attributes.POSITION = accessors.length - 1;
    // Normals: BYTE x3, padded to 4 bytes per vertex.
    const nb = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) nb.writeInt8(Math.max(-127, Math.min(127, Math.round(d.nrm[i * 3 + k] * 127))), i * 4 + k);
    }
    const nv = push(nb, { byteStride: 4, target: 34962 });
    accessors.push({ bufferView: nv, componentType: BYTE, normalized: true, count: n, type: 'VEC3' });
    d.p.attributes.NORMAL = accessors.length - 1;
    // Indices: 16-bit when the primitive has few enough vertices.
    const small = n <= 65535;
    const ib = small ? Buffer.from(new Uint16Array(d.idx).buffer) : Buffer.from(new Uint32Array(d.idx).buffer);
    const iv = push(ib, { target: 34963 });
    accessors.push({ bufferView: iv, componentType: small ? USHORT : UINT, count: d.idx.length, type: 'SCALAR' });
    d.p.indices = accessors.length - 1;
  }

  json.accessors = accessors;
  json.bufferViews = views;
  const newBin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: newBin.length }];
  json.nodes[0].translation = centre;
  json.nodes[0].scale = [half, half, half];
  json.extensionsUsed = [...new Set([...(json.extensionsUsed || []), 'KHR_mesh_quantization'])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired || []), 'KHR_mesh_quantization'])];
  const out = writeGlb(json, newBin);
  writeFileSync(file, out);
  return [src.length, out.length];
}

let before = 0;
let after = 0;
for (const f of files) {
  const r = compact(f);
  if (!r) continue;
  before += r[0];
  after += r[1];
  console.log(`${f.split(/[\\/]/).pop()}: ${(r[0] / 1e6).toFixed(2)} MB -> ${(r[1] / 1e6).toFixed(2)} MB`);
}
if (before) console.log(`total ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`);
