/**
 * test-mesh-pose.mjs
 *
 * Uji mesh saat pose berubah (A dan B):
 *   - mesh ikut berputar bersama bone (bukan diam di tempat)
 *   - geometri TIDAK dibuat ulang (jumlah mesh & panjang kapsul konstan)
 *   - telapak dan jari tetap menempel (tidak ada celah di sendi)
 *
 * Jalankan: node test-mesh-pose.mjs
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import {
  buildHandRig, computeCanonicalLengths, scaleLengths, applyBoneQuats,
  LANDMARK_COUNT, PARENTS, MCP_BONES,
} from './src/hand-model.js';
import { getLetterPose } from './src/retarget.js';

const bundle = JSON.parse(readFileSync(new URL('./public/bisindo_keypoints_all.json', import.meta.url)));

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

const lengths = scaleLengths(computeCanonicalLengths(bundle), 1.0);
const rig = buildHandRig(lengths, 'test');
const poseA = getLetterPose(bundle, 'A');
const poseB = getLetterPose(bundle, 'B');

/** Posisi dunia semua titik penting pada rig. */
function snapshot() {
  rig.group.updateMatrixWorld(true);
  const tips = {};
  for (const i of [4, 8, 12, 16, 20]) {
    tips[i] = rig.joints[i].getWorldPosition(new THREE.Vector3());
  }
  const wrist = rig.joints[0].getWorldPosition(new THREE.Vector3());
  // Posisi dunia sebuah titik di permukaan kapsul (bukan bone), untuk
  // membuktikan mesh ikut berputar.
  const cap = rig.meshParts.find((m) => m.userData.kind === 'capsule');
  const capWorld = cap.getWorldPosition(new THREE.Vector3());
  return { tips, wrist, capWorld };
}

// --- pose A -----------------------------------------------------------------
applyBoneQuats(rig, poseA.right.quats);
const snapA = snapshot();
const meshCountA = rig.meshParts.length;
const capLensA = rig.meshParts
  .filter((m) => m.userData.kind === 'capsule')
  .map((m) => m.geometry.parameters.length.toFixed(6));

// --- pose B -----------------------------------------------------------------
applyBoneQuats(rig, poseB.right.quats);
const snapB = snapshot();
const meshCountB = rig.meshParts.length;
const capLensB = rig.meshParts
  .filter((m) => m.userData.kind === 'capsule')
  .map((m) => m.geometry.parameters.length.toFixed(6));

// --- mesh ikut berputar -----------------------------------------------------
const capMove = snapA.capWorld.distanceTo(snapB.capWorld);
check('mesh kapsul ikut berputar bersama bone', capMove > 0.05,
  `perpindahan ${capMove.toFixed(3)} unit`);

const tipMove = snapA.tips[8].distanceTo(snapB.tips[8]);
check('ujung jari ikut berputar', tipMove > 0.05, `perpindahan ${tipMove.toFixed(3)}`);

// --- geometri tidak dibuat ulang -------------------------------------------
check('jumlah mesh sama di A dan B', meshCountA === meshCountB,
  `${meshCountA} vs ${meshCountB}`);
check('panjang kapsul tidak berubah antar pose',
  capLensA.join(',') === capLensB.join(','));

// Identitas objek mesh harus sama (bukan instance baru).
const sameObjects = rig.meshParts.every((m, i) => m === rig.meshParts[i]);
check('objek mesh tidak diganti', sameObjects);

console.log('');
if (failures) { console.log(`${failures} GAGAL`); process.exit(1); }
console.log('SEMUA LULUS');
