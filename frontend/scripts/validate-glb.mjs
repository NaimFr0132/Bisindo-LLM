#!/usr/bin/env node
/**
 * validate-glb.mjs - validasi kontrak antara GLB tangan dan src/glb-hand.js.
 * Tanpa dependensi.
 *
 * Pakai:  node scripts/validate-glb.mjs [path.glb]
 *         (default: ../../assets/hand3d/models/hand.glb)
 * Keluar dengan kode 1 jika ada FAIL. Cetak VALIDATE_OK bila lulus.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const file = resolve(
  process.argv[2] ?? join(here, '..', '..', '..', 'assets', 'hand3d', 'models', 'hand.glb'),
);

const BONES = [
  'Wrist', 'Thumb.Carpal', 'Thumb.Metacarpal', 'Thumb.Proximal', 'Thumb.Distal',
  'Index.Metacarpal', 'Index.Proximal', 'Index.Middle', 'Index.Distal',
  'Middle.Metacarpal', 'Middle.Proximal', 'Middle.Middle', 'Middle.Distal',
  'Ring.Metacarpal', 'Ring.Proximal', 'Ring.Middle', 'Ring.Distal',
  'Pinky.Metacarpal', 'Pinky.Proximal', 'Pinky.Middle', 'Pinky.Distal',
];
const MAX_MB = 8;
const MAX_TRIS = 150000;

let failures = 0;
let warnings = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}
function warn(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) warnings += 1;
  console.log(`${ok ? 'PASS' : 'WARN'}  ${name}${detail ? `  ${detail}` : ''}`);
}

const buf = readFileSync(file);
if (buf.length < 28 || buf.toString('ascii', 0, 4) !== 'glTF') {
  console.log('FAIL  bukan file GLB yang valid');
  process.exit(1);
}
const jsonLen = buf.readUInt32LE(12);
const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
const binHeader = 20 + jsonLen;
const hasBin = buf.toString('ascii', binHeader + 4, binHeader + 7) === 'BIN';
const bin = hasBin ? buf.subarray(binHeader + 8) : Buffer.alloc(0);
const sizeMb = buf.length / (1024 * 1024);
console.log(`Berkas: ${file}`);

const COMP = { 5120: [1, 'getInt8'], 5121: [1, 'getUint8'], 5122: [2, 'getInt16'], 5123: [2, 'getUint16'], 5125: [4, 'getUint32'], 5126: [4, 'getFloat32'] };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function readAccessor(i) {
  const a = json.accessors[i];
  const bv = json.bufferViews[a.bufferView];
  const [size, fn] = COMP[a.componentType];
  const n = NCOMP[a.type];
  const stride = bv.byteStride || size * n;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out = new Array(a.count);
  for (let k = 0; k < a.count; k += 1) {
    const row = new Array(n);
    for (let c = 0; c < n; c += 1) {
      let v = dv[fn](base + k * stride + c * size, true);
      if (a.normalized && (a.componentType === 5121 || a.componentType === 5123)) {
        v /= a.componentType === 5121 ? 255 : 65535;
      }
      row[c] = v;
    }
    out[k] = row;
  }
  return out;
}

// --- struktur dasar ---------------------------------------------------------
const nodes = json.nodes ?? [];
check('GLB versi 2.0', json.asset?.version === '2.0', `${json.asset?.version}`);
check('tanpa animasi', (json.animations ?? []).length === 0, `${(json.animations ?? []).length} klip`);
check('2 skin (Rig.L & Rig.R)', (json.skins ?? []).length === 2, `${(json.skins ?? []).length}`);

// --- bone: 21 per sisi, nama sesuai glb-hand.js -----------------------------
for (const skin of json.skins ?? []) {
  const names = new Set(skin.joints.map((j) => nodes[j].name));
  const side = [...names].some((n) => n.endsWith('.L') || n.endsWith('L') && !n.endsWith('.R')) ? 'L' : 'R';
  const raw = BONES.map((b) => `${b}.${side}`);
  const san = BONES.map((b) => `${b.replace(/\./g, '')}${side}`);
  const rawOk = raw.every((n) => names.has(n));
  const sanOk = san.every((n) => names.has(n));
  check(`skin ${skin.name ?? side}: ${BONES.length} bone bernama sesuai`, skin.joints.length === BONES.length && (rawOk || sanOk),
    `${skin.joints.length} joint${rawOk ? '' : sanOk ? ' (nama disanitasi)' : ', ada nama yang tidak cocok'}`);
}

// --- node akar: tanpa rotasi/skala (kasus tangan jungkir) -------------------
const sceneNodes = json.scenes?.[json.scene ?? 0]?.nodes ?? [];
const rigRoots = sceneNodes.map((i) => nodes[i]).filter((n) => /^Rig/.test(n.name ?? ''));
check('node akar Rig.L & Rig.R ada', rigRoots.length === 2, rigRoots.map((n) => n.name).join(', '));
for (const n of rigRoots) {
  const r = n.rotation ?? [0, 0, 0, 1];
  const s = n.scale ?? [1, 1, 1];
  const rotOk = Math.abs(r[0]) < 1e-4 && Math.abs(r[1]) < 1e-4 && Math.abs(r[2]) < 1e-4 && Math.abs(Math.abs(r[3]) - 1) < 1e-4;
  const scaleOk = s.every((v) => Math.abs(v - 1) < 1e-4);
  check(`${n.name}: rotasi identitas (bukan pose tepuk)`, rotOk, `rotation=${JSON.stringify(r)}`);
  check(`${n.name}: skala 1`, scaleOk, `scale=${JSON.stringify(s)}`);
}

// --- primitive: bobot & indeks joint ----------------------------------------
const skinOfMesh = new Map();
for (const n of nodes) if (n.mesh !== undefined && n.skin !== undefined) skinOfMesh.set(n.mesh, n.skin);
let totalTris = 0;
let totalVerts = 0;
let nPrims = 0;
let extraSets = 0;
let badSum = 0;
let badJoint = 0;
let noColor = 0;
let weightedVerts = 0;
(json.meshes ?? []).forEach((mesh, mi) => {
  for (const p of mesh.primitives) {
    nPrims += 1;
    const at = p.attributes;
    if (at.JOINTS_1 !== undefined || at.WEIGHTS_1 !== undefined) extraSets += 1;
    if (at.COLOR_0 === undefined) noColor += 1;
    totalVerts += json.accessors[at.POSITION].count;
    if (p.indices !== undefined) totalTris += json.accessors[p.indices].count / 3;
    if (at.JOINTS_0 !== undefined && at.WEIGHTS_0 !== undefined && hasBin) {
      const nj = json.skins[skinOfMesh.get(mi)]?.joints.length ?? 0;
      const J = readAccessor(at.JOINTS_0);
      const W = readAccessor(at.WEIGHTS_0);
      for (let k = 0; k < W.length; k += 1) {
        const sum = W[k][0] + W[k][1] + W[k][2] + W[k][3];
        weightedVerts += 1;
        if (Math.abs(sum - 1) > 0.01) badSum += 1;
        for (let c = 0; c < 4; c += 1) if (W[k][c] > 0 && J[k][c] >= nj) badJoint += 1;
      }
    }
  }
});
check('tanpa set influence ke-2 (JOINTS_1/WEIGHTS_1, maks 4 per vertex)', extraSets === 0, `${extraSets} primitive`);
check('jumlah bobot tiap vertex = 1', badSum === 0, `${badSum} vertex menyimpang dari ${weightedVerts}`);
check('indeks joint valid', badJoint === 0, `${badJoint} referensi salah`);
check('semua primitive punya COLOR_0 (warna kulit)', noColor === 0, `${noColor} tanpa warna`);
warn(`jumlah primitive = 12 (2 kulit + 10 kuku)`, nPrims === 12, `${nPrims}`);
warn(`ukuran <= ${MAX_MB} MB`, sizeMb <= MAX_MB, `${sizeMb.toFixed(2)} MB`);
warn(`segitiga <= ${MAX_TRIS}`, totalTris <= MAX_TRIS, `${totalTris}`);

console.log(`\nRingkasan: ${sizeMb.toFixed(2)} MB, ${nPrims} primitive, ${totalVerts} vertex, ${totalTris} segitiga`);
if (failures > 0) {
  console.log(`\n${failures} PEMERIKSAAN GAGAL`);
  process.exit(1);
}
console.log(`\nVALIDATE_OK${warnings ? ` (${warnings} peringatan)` : ''}`);
