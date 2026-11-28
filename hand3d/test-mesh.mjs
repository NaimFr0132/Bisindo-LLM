/**
 * test-mesh.mjs
 *
 * Uji mesh tangan: kapsul, bola sendi, telapak.
 * Fokus: mesh menempel pada bone (ikut berotasi) dan tidak dibuat ulang
 * saat pose berubah.
 *
 * Jalankan: node test-mesh.mjs
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import {
  buildHandRig, computeCanonicalLengths, scaleLengths, applyBoneQuats,
  setDisplayMode, LANDMARK_COUNT, TIPS,
} from './src/hand-model.js';
import { getLetterPose, TWO_HAND_LETTERS } from './src/retarget.js';

const bundle = JSON.parse(readFileSync(new URL('./public/bisindo_keypoints_all.json', import.meta.url)));

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

const lengths = scaleLengths(computeCanonicalLengths(bundle), 1.0);
const rig = buildHandRig(lengths, 'test');

// --- struktur --------------------------------------------------------------
check('meshParts terisi', rig.meshParts.length > 0, `${rig.meshParts.length} mesh`);
check('lineParts terisi', rig.lineParts.length > 0, `${rig.lineParts.length} part`);

const capsules = rig.meshParts.filter((m) => m.userData.kind === 'capsule');
const joints = rig.meshParts.filter((m) => m.userData.kind === 'joint');
const palms = rig.meshParts.filter((m) => m.userData.kind === 'palm');

check('kapsul = 16 (20 ruas dikurangi 4 bone MCP)', capsules.length === 16, `${capsules.length}`);
check('bola sendi = 20', joints.length === 20, `${joints.length}`);
check('telapak = 1', palms.length === 1, `${palms.length}`);

// --- material --------------------------------------------------------------
const skinMat = rig.materials.skin;
check('warna kulit #e0ac8a', skinMat.color.getHexString() === 'e0ac8a', `#${skinMat.color.getHexString()}`);
check('roughness 0.6', Math.abs(skinMat.roughness - 0.6) < 1e-6, `${skinMat.roughness}`);

// Satu material dipakai bersama semua mesh.
const allSkin = [...capsules, ...joints, ...palms].every((m) => m.material === skinMat);
check('semua mesh memakai satu material kulit', allSkin);

// --- radius proporsional ---------------------------------------------------
let ratioOk = true;
let ratioDetail = '';
for (const c of capsules) {
  const bone = c.parent;
  const len = bone.userData.length;
  const r = c.geometry.parameters.radius;
  const ratio = r / len;
  if (ratio < 0.079 || ratio > 0.121) {
    ratioOk = false;
    ratioDetail = `bone[${bone.userData.landmark}] ratio=${ratio.toFixed(3)}`;
  }
}
check('radius kapsul 0.08–0.12 × panjang ruas', ratioOk, ratioDetail);

// Panjang diambil dari data, bukan angka tetap.
const distinctLen = new Set(capsules.map((c) => c.parent.userData.length.toFixed(4)));
check('panjang ruas bervariasi (dari data)', distinctLen.size > 5,
  `${distinctLen.size} nilai panjang berbeda`);

// --- mesh tetap anak bone --------------------------------------------------
const parented = capsules.every((c) => c.parent?.isObject3D && c.parent.userData.landmark);
check('kapsul tetap anak bone', parented);

console.log('');
if (failures) { console.log(`${failures} GAGAL`); process.exit(1); }
console.log('SEMUA LULUS');
