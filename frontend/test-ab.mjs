/**
 * test-ab.mjs
 *
 * Uji headless untuk dua huruf (A dan B) tanpa browser.
 * Memverifikasi:
 *   1. bundle termuat dan A/B ada
 *   2. pose A dan B bisa dibangun dari data
 *   3. semua 21 quaternion valid (finite, ternormalisasi)
 *   4. huruf dua tangan benar-benar menghasilkan dua tangan
 *   5. slerp antar A dan B menghasilkan rotasi kontinu (tidak melompat)
 *   6. huruf yang tidak ada di dataset dilewati tanpa crash
 *
 * Jalankan: node test-ab.mjs
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import { computeCanonicalLengths, scaleLengths, buildHandRig, applyBoneQuats } from './src/hand-model.js';
import { getLetterPose, availableLetters, TWO_HAND_LETTERS } from './src/retarget.js';
import { SequencePlayer, SLERP_MS, HOLD_MS } from './src/player.js';

const bundle = JSON.parse(readFileSync(new URL('./public/bisindo_keypoints_all.json', import.meta.url)));

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

// --- 1. bundle
const letters = availableLetters(bundle);
check('bundle memuat 26 huruf', letters.length === 26, `dapat ${letters.length}`);
check('A ada di bundle', letters.includes('A'));
check('B ada di bundle', letters.includes('B'));

// --- 2. rig dari data
const canonical = computeCanonicalLengths(bundle);
check('panjang tulang kanonik = 21', canonical.length === 21);
check('panjang tulang positif (1..20)', canonical.slice(1).every((v) => v > 0),
  `min=${Math.min(...canonical.slice(1)).toFixed(4)}`);
check('bone[0] panjang 0 (akar)', canonical[0] === 0);

const lengths = scaleLengths(canonical, 2.6);
const rig = buildHandRig(lengths, 'test');
check('rig punya 21 bone', rig.bones.length === 21);
check('rig punya 21 joint', rig.joints.length === 21);
check('hierarki: bone[4] anak dari joint[3]', rig.bones[4].parent === rig.joints[3]);
check('hierarki: bone[9] anak dari joint[0]', rig.bones[9].parent === rig.joints[0]);

// --- 3 & 4. pose A dan B
for (const letter of ['A', 'B']) {
  const pose = getLetterPose(bundle, letter);
  check(`${letter}: pose terbentuk`, pose !== null);

  const needsTwo = TWO_HAND_LETTERS.has(letter);
  check(`${letter}: butuh dua tangan`, needsTwo === true);

  check(`${letter}: tangan kanan ada`, pose.right !== null);
  check(`${letter}: tangan kiri ada`, pose.left !== null, needsTwo ? '(huruf dua tangan)' : '');
  check(`${letter}: tidak ada tangan hilang`, pose.missing.length === 0,
    pose.missing.length ? `hilang: ${pose.missing.join(',')}` : '');

  for (const side of ['right', 'left']) {
    const hand = pose[side];
    if (!hand) continue;
    check(`${letter}.${side}: 21 quaternion`, hand.quats.length === 21);
    const finite = hand.quats.every((q) =>
      Number.isFinite(q.x) && Number.isFinite(q.y) &&
      Number.isFinite(q.z) && Number.isFinite(q.w));
    check(`${letter}.${side}: semua quaternion finite`, finite);
    const unit = hand.quats.every((q) => Math.abs(q.length() - 1) < 1e-5);
    check(`${letter}.${side}: semua quaternion ternormalisasi`, unit,
      `maxdev=${Math.max(...hand.quats.map((q) => Math.abs(q.length() - 1))).toExponential(2)}`);
    check(`${letter}.${side}: wrist = origin (per tangan)`, hand.wrist.length() < 1e-6,
      `|wrist|=${hand.wrist.length().toExponential(2)}`);
    check(`${letter}.${side}: offset finite`, Number.isFinite(hand.offset.x) &&
      Number.isFinite(hand.offset.y) && Number.isFinite(hand.offset.z),
      `offset=(${hand.offset.x.toFixed(2)},${hand.offset.y.toFixed(2)},${hand.offset.z.toFixed(2)})`);
  }

  // Kedua tangan tidak boleh menumpuk: offset pergelangan harus berbeda.
  if (pose.right && pose.left) {
    const sep = pose.right.offset.distanceTo(pose.left.offset);
    check(`${letter}: kedua tangan terpisah`, sep > 0.5,
      `jarak pergelangan = ${sep.toFixed(2)} unit`);
  }
}

// --- pose A != pose B (memastikan pose benar-benar dari data, bukan default)
const poseA = getLetterPose(bundle, 'A');
const poseB = getLetterPose(bundle, 'B');
let maxDiff = 0;
for (let i = 0; i < 21; i++) {
  const d = poseA.right.quats[i].angleTo(poseB.right.quats[i]);
  if (d > maxDiff) maxDiff = d;
}
check('pose A berbeda dari pose B', maxDiff > 0.05,
  `sudut maksimum berbeda = ${(maxDiff * 180 / Math.PI).toFixed(1)}°`);

// --- terapkan ke rig nyata: ujung jari harus bergerak di ruang dunia
applyBoneQuats(rig, poseA.right.quats);
rig.group.updateMatrixWorld(true);
const tipA = new THREE.Vector3();
rig.joints[8].getWorldPosition(tipA);

applyBoneQuats(rig, poseB.right.quats);
rig.group.updateMatrixWorld(true);
const tipB = new THREE.Vector3();
rig.joints[8].getWorldPosition(tipB);

const tipMove = tipA.distanceTo(tipB);
check('ujung jari bergerak antara A dan B', tipMove > 0.05,
  `perpindahan = ${tipMove.toFixed(3)} unit scene`);

// --- 5. slerp A → B
const player = new SequencePlayer({
  bundle,
  onPose: () => {},
  onMessage: (m, lvl) => { if (lvl === 'err') console.log('   msg:', m); },
  onStep: () => {},
});

const steps = player.playSequence('AB');
check('playSequence("AB") menghasilkan 2 langkah', steps.length === 2,
  `dapat ${steps.length}`);

// Kumpulkan pose selama transisi A→B, cek kontinuitas.
const samples = [];
player.onPose = ({ right }) => {
  if (right) samples.push(right.quats.map((q) => q.clone()));
};

// Habiskan fase slerp awal (netral→A) lalu hold A.
let guard = 0;
while (player.phase === 'slerp' && guard++ < 1000) player.update(16);
while (player.phase === 'hold' && guard++ < 1000) player.update(16);

check('transisi A→B dimulai', player.phase === 'slerp', `phase=${player.phase}`);
check('durasi slerp 150 ms', SLERP_MS === 150, `${SLERP_MS} ms`);
check('durasi hold 600 ms', HOLD_MS === 600, `${HOLD_MS} ms`);

samples.length = 0;
// Satu langkah slerp penuh, sampling tiap 10 ms.
for (let t = 0; t < SLERP_MS + 10; t += 10) player.update(10);

check('slerp menghasilkan sampel', samples.length > 0, `${samples.length} sampel`);

// Kontinuitas: sudut antar sampel berurutan harus kecil.
let maxJump = 0;
for (let s = 1; s < samples.length; s++) {
  for (let i = 0; i < 21; i++) {
    const a = samples[s - 1][i].angleTo(samples[s][i]);
    if (a > maxJump) maxJump = a;
  }
}
check('slerp kontinu (tidak melompat)', maxJump < 0.35,
  `lompatan maksimum per 10 ms = ${(maxJump * 180 / Math.PI).toFixed(2)}°`);

// Sampel terakhir harus dekat pose B.
const last = samples[samples.length - 1];
let endDiff = 0;
for (let i = 0; i < 21; i++) {
  const a = last[i].angleTo(poseB.right.quats[i]);
  if (a > endDiff) endDiff = a;
}
check('akhir slerp mendekati pose B', endDiff < 0.2,
  `selisih maksimum = ${(endDiff * 180 / Math.PI).toFixed(2)}°`);

// --- 6. huruf tidak dikenal
const msgs = [];
const p2 = new SequencePlayer({
  bundle,
  onPose: () => {},
  onMessage: (m, lvl) => msgs.push({ m, lvl }),
  onStep: () => {},
});

let threw = null;
let skippedSteps = [];
try {
  skippedSteps = p2.playSequence('A1?B');  // 1 dan ? bukan huruf
} catch (e) {
  threw = e;
}
check('playSequence dengan karakter aneh tidak crash', threw === null,
  threw ? threw.message : '');
check('hanya huruf valid yang dimainkan', skippedSteps.length === 2,
  `dapat ${skippedSteps.length}: ${skippedSteps.map((s) => s.letter).join('')}`);

// Huruf yang benar-benar tidak ada di bundle (simulasi bundle tidak lengkap).
const partialBundle = { letters: { A: bundle.letters.A } };
const p3 = new SequencePlayer({
  bundle: partialBundle,
  onPose: () => {},
  onMessage: (m, lvl) => msgs.push({ m, lvl }),
  onStep: () => {},
});
let threw3 = null;
let steps3 = [];
try {
  steps3 = p3.playSequence('AZ');
} catch (e) {
  threw3 = e;
}
check('bundle tidak lengkap: tidak crash', threw3 === null, threw3 ? threw3.message : '');
check('bundle tidak lengkap: Z dilewati', steps3.length === 1 && steps3[0].letter === 'A',
  `dapat ${steps3.map((s) => s.letter).join('')}`);
check('bundle tidak lengkap: ada pesan lewati',
  msgs.some((x) => /Dilewati/.test(x.m) && /Z/.test(x.m)));

// --- kecepatan
const p4 = new SequencePlayer({ bundle, onPose: () => {}, onMessage: () => {}, onStep: () => {} });
p4.playSequence('AB');
p4.setSpeed(2);
check('setSpeed(2) diterima', p4.speed === 2);
p4.setSpeed(-1);
check('setSpeed negatif diabaikan', p4.speed === 2, `speed=${p4.speed}`);

console.log('');
if (failures) {
  console.log(`${failures} GAGAL`);
  process.exit(1);
}
console.log('SEMUA LULUS');
