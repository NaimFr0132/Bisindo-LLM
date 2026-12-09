/**
 * test-all.mjs
 *
 * Uji seluruh alfabet A-Z setelah A dan B lulus.
 * Memverifikasi tiap huruf menghasilkan pose valid, dan melaporkan
 * huruf dua tangan yang datanya cuma satu tangan.
 *
 * Jalankan: node test-all.mjs
 */
import { readFileSync } from 'node:fs';
import { getLetterPose, availableLetters, TWO_HAND_LETTERS } from './src/retarget.js';
import { computeCanonicalLengths, scaleLengths, buildHandRig, applyBoneQuats } from './src/hand-model.js';
import { SequencePlayer } from './src/player.js';

const bundle = JSON.parse(readFileSync(new URL('./public/bisindo_keypoints_all.json', import.meta.url)));

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

const letters = availableLetters(bundle);
const lengths = scaleLengths(computeCanonicalLengths(bundle), 2.6);
const rig = buildHandRig(lengths, 'test');

const oneHandOnly = [];
const problems = [];

console.log('huruf | tangan | quat | ujung jari (scene) | sumber');
console.log('------|--------|------|--------------------|-------');

for (const letter of letters) {
  const pose = getLetterPose(bundle, letter);
  if (!pose) { problems.push(`${letter}: pose null`); continue; }

  const sides = [pose.right ? 'R' : '-', pose.left ? 'L' : '-'].join('');
  const needsTwo = TWO_HAND_LETTERS.has(letter);

  if (needsTwo && (!pose.right || !pose.left)) oneHandOnly.push(letter);

  // Validasi semua quaternion yang ada.
  let bad = 0;
  for (const side of ['right', 'left']) {
    const hand = pose[side];
    if (!hand) continue;
    if (hand.quats.length !== 21) bad += 1;
    for (const q of hand.quats) {
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y) ||
          !Number.isFinite(q.z) || !Number.isFinite(q.w)) bad += 1;
      if (Math.abs(q.length() - 1) > 1e-4) bad += 1;
    }
    if (hand.wrist.length() > 1e-6) bad += 1;
    if (!Number.isFinite(hand.offset.x)) bad += 1;
  }
  if (bad) problems.push(`${letter}: ${bad} nilai tidak valid`);

  // Terapkan ke rig dan ukur sebaran ujung jari (deteksi pose degenerate).
  const hand = pose.right || pose.left;
  applyBoneQuats(rig, hand.quats);
  rig.group.updateMatrixWorld(true);

  let spread = 0;
  const pts = [];
  for (const tip of [4, 8, 12, 16, 20]) {
    const v = { x: 0, y: 0, z: 0 };
    const pos = rig.joints[tip].getWorldPosition(new (rig.joints[tip].position.constructor)());
    pts.push(pos);
  }
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = pts[i].distanceTo(pts[j]);
      if (d > spread) spread = d;
    }
  }
  if (spread < 0.15) problems.push(`${letter}: ujung jari menumpuk (spread=${spread.toFixed(3)})`);

  console.log(`${letter.padEnd(5)} | ${sides.padEnd(6)} | ${String(hand.quats.length).padEnd(4)} | ${spread.toFixed(3).padEnd(18)} | ${pose.source}`);
}

console.log('');

check('semua 26 huruf menghasilkan pose', problems.length === 0,
  problems.length ? problems.join('; ') : '');

if (oneHandOnly.length) {
  console.log(`INFO  huruf dua tangan yang datanya cuma satu tangan: ${oneHandOnly.join(', ')}`);
  console.log('      (dimainkan satu tangan, bukan crash)');
} else {
  console.log('INFO  semua huruf dua tangan punya data kanan + kiri');
}

// Putar seluruh alfabet sekaligus.
const player = new SequencePlayer({
  bundle,
  onPose: () => {},
  onMessage: (m, lvl) => { if (lvl === 'err') console.log('   err:', m); },
  onStep: () => {},
});
const steps = player.playSequence(letters.join(''));
check('playSequence(A-Z) memutar 26 huruf', steps.length === 26, `dapat ${steps.length}`);

// Jalankan seluruh rangkaian sampai selesai tanpa error.
let guard = 0;
while (player.playing && guard++ < 100000) player.update(16);
check('seluruh rangkaian selesai tanpa error', guard < 100000, `${guard} tick`);

// Kata nyata.
const p2 = new SequencePlayer({
  bundle, onPose: () => {}, onMessage: () => {}, onStep: () => {},
});
const saya = p2.playSequence('SAYA');
check('playSequence("SAYA") = 4 huruf', saya.length === 4,
  saya.map((s) => s.letter).join(''));

console.log('');
if (failures) { console.log(`${failures} GAGAL`); process.exit(1); }
console.log('SEMUA LULUS');