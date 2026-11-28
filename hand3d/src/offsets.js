/**
 * offsets.mjs
 *
 * Panjang tulang saja tidak cukup: panjang adalah skalar, jadi keempat MCP
 * (telunjuk, tengah, manis, kelingking) kehilangan penyebaran lateral dan
 * bertumpuk di satu garis. Akibatnya telapak tampak seperti cakram dengan jari
 * menonjol dari satu titik.
 *
 * Modul ini menurunkan VEKTOR offset kanonik per bone dari data: rata-rata
 * arah × panjang pada kerangka telapak ternormalisasi. Hasilnya kerangka
 * istirahat (rest pose) yang punya lebar telapak sungguhan.
 */
import * as THREE from 'three';
import { LANDMARK_COUNT, PARENTS, WRIST, MIDDLE_MCP, INDEX_MCP, PINKY_MCP } from './hand-model.js';

/**
 * Hitung offset kanonik (vektor) tiap bone dari data.
 * @returns {{offsets: THREE.Vector3[], lengths: number[]}}
 */
export function computeCanonicalOffsets(bundle) {
  const sum = Array.from({ length: LANDMARK_COUNT }, () => new THREE.Vector3());
  let count = 0;

  const letters = bundle.letters || {};
  for (const key of Object.keys(letters)) {
    for (const variant of letters[key].variants || []) {
      for (const hand of variant.hands || []) {
        const kp = hand.keypoints;
        if (!kp || kp.length !== LANDMARK_COUNT) continue;

        const unit = dist3(kp[WRIST], kp[MIDDLE_MCP]);
        if (!(unit > 1e-9)) continue;

        // Konversi ke ruang Three.js, origin = pergelangan, skala = unit.
        const pts = kp.map((p) => new THREE.Vector3(
          p[0] - kp[WRIST][0],
          -(p[1] - kp[WRIST][1]),
          -(p[2] - kp[WRIST][2]),
        ).divideScalar(unit));

        // Selaraskan basis telapak agar offset konsisten antar gambar:
        //   +Y = pergelangan→MCP tengah
        //   +Z = normal telapak
        const basis = palmFrame(pts);
        if (!basis) continue;

        for (let i = 1; i < LANDMARK_COUNT; i++) {
          const parent = PARENTS[i];
          const local = pts[i].clone().sub(pts[parent]).applyQuaternion(basis);
          sum[i].add(local);
        }
        count += 1;
      }
    }
  }

  const offsets = sum.map((v) => (count ? v.divideScalar(count) : new THREE.Vector3()));
  const lengths = offsets.map((v) => v.length());
  return { offsets, lengths };
}

/**
 * Quaternion yang memutar basis telapak gambar ke basis kanonik, sehingga
 * offset bisa dirata-rata antar gambar dengan orientasi berbeda.
 */
function palmFrame(pts) {
  const y = pts[MIDDLE_MCP].clone().sub(pts[WRIST]).normalize();
  const a = pts[INDEX_MCP].clone().sub(pts[WRIST]);
  const b = pts[PINKY_MCP].clone().sub(pts[WRIST]);
  const z = new THREE.Vector3().crossVectors(a, b);
  if (z.lengthSq() < 1e-9) return null;
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();

  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m).invert();
}

function dist3(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}