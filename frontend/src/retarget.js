/**
 * retarget.js
 *
 * Mengubah keypoint MediaPipe (21 titik per tangan) menjadi rotasi tulang.
 *
 * Sistem koordinat — ASUMSI EKSPLISIT:
 *   MediaPipe : x ke kanan, y ke BAWAH, z makin negatif = makin dekat kamera
 *   Three.js  : x ke kanan, y ke ATAS,  z makin besar = makin dekat kamera
 *   Konversi  : tx = x, ty = -y, tz = -z         (tanpa pencerminan)
 *
 * Normalisasi — sesuai syarat:
 *   - origin = pergelangan (landmark 0)
 *   - unit   = jarak landmark 0 → 9
 *   Untuk huruf dua tangan, kedua tangan memakai origin dan unit yang SAMA
 *   (diambil dari tangan acuan) agar jarak antar tangan tidak hilang.
 */
import * as THREE from 'three';
import { LANDMARK_COUNT, PARENTS, WRIST, MIDDLE_MCP, INDEX_MCP, PINKY_MCP } from './hand-model.js';

const UP = new THREE.Vector3(0, 1, 0);

/** Huruf yang datanya dua tangan. Sama dengan TWO_HAND_LETTERS di pipeline Python. */
export const TWO_HAND_LETTERS = new Set('ABDFGHKMNPQSTWXY'.split(''));

/** Ubah satu keypoint MediaPipe ke Vector3 ruang Three.js (belum dinormalisasi). */
function toVec(kp) {
  return new THREE.Vector3(kp[0], -kp[1], -kp[2]);
}

/** Jarak 3D dua keypoint mentah. */
function rawDist(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Hitung basis telapak: y = arah pergelangan→MCP tengah, z = normal telapak.
 * Dipakai untuk mengunci twist tulang supaya pose tidak berputar liar.
 */
function palmBasis(pts) {
  const y = pts[MIDDLE_MCP].clone().sub(pts[WRIST]).normalize();
  const a = pts[INDEX_MCP].clone().sub(pts[WRIST]);
  const b = pts[PINKY_MCP].clone().sub(pts[WRIST]);
  const z = new THREE.Vector3().crossVectors(a, b).normalize();
  if (z.lengthSq() < 1e-9) z.set(0, 0, 1);
  return { y, z };
}

/**
 * Quaternion dunia untuk satu bone: +Y lokal dipetakan ke arah bone,
 * sedangkan sumbu putar (twist) dikunci oleh normal telapak.
 */
function boneWorldQuat(dir, palmNormal) {
  const y = dir.clone().normalize();
  let z = palmNormal.clone().sub(y.clone().multiplyScalar(palmNormal.dot(y)));
  if (z.lengthSq() < 1e-9) {
    // Bone sejajar normal telapak: pakai sumbu bantu yang tidak sejajar.
    const alt = Math.abs(y.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    z = alt.sub(y.clone().multiplyScalar(alt.dot(y)));
  }
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);

  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Pose satu tangan dari 21 keypoint yang SUDAH ternormalisasi.
 * @param {THREE.Vector3[]} pts 21 titik, origin = pergelangan
 * @returns {{quats: THREE.Quaternion[], wrist: THREE.Vector3}}
 */
export function poseFromNormalized(pts) {
  const { z: palmNormal } = palmBasis(pts);

  const world = new Array(LANDMARK_COUNT);

  // Akar: orientasi telapak, pakai arah 0→9 sebagai +Y bone.
  world[0] = boneWorldQuat(pts[MIDDLE_MCP].clone().sub(pts[WRIST]), palmNormal);

  for (let i = 1; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    const dir = pts[i].clone().sub(pts[p]);
    if (dir.lengthSq() < 1e-12) {
      world[i] = world[p].clone();
      continue;
    }
    world[i] = boneWorldQuat(dir, palmNormal);
  }

  // Ubah quaternion dunia → lokal terhadap parent.
  const local = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    local[i] = p < 0
      ? world[i].clone()
      : world[p].clone().invert().multiply(world[i]);
  }

  return { quats: local, wrist: pts[WRIST].clone() };
}

/**
 * Hitung orientasi tangan dari keypoints (palm normal z-component).
 * Negatif = menghadap kamera (depan), positif = membelakangi (belakang).
 */
function handOrientation(keypoints) {
  if (!keypoints || keypoints.length < 21) return 0;
  
  const wrist = keypoints[WRIST];
  const indexMcp = keypoints[INDEX_MCP];
  const pinkyMcp = keypoints[PINKY_MCP];
  
  // Vector telapak
  const v1 = [
    indexMcp[0] - wrist[0],
    indexMcp[1] - wrist[1],
    indexMcp[2] - wrist[2]
  ];
  const v2 = [
    pinkyMcp[0] - wrist[0],
    pinkyMcp[1] - wrist[1],
    pinkyMcp[2] - wrist[2]
  ];
  
  // Cross product: normal telapak
  const nx = v1[1] * v2[2] - v1[2] * v2[1];
  const ny = v1[2] * v2[0] - v1[0] * v2[2];
  const nz = v1[0] * v2[1] - v1[1] * v2[0];
  
  const mag = Math.sqrt(nx * nx + ny * ny + nz * nz);
  return mag > 1e-9 ? nz / mag : 0;
}

/**
 * Score varian berdasarkan orientasi (prioritas menghadap depan).
 * Return: skor lebih tinggi = lebih baik.
 */
function scoreVariantOrientation(variant) {
  const hands = variant.hands || [];
  if (!hands.length) return -999;
  
  let totalScore = 0;
  let count = 0;
  
  for (const hand of hands) {
    const zNormal = handOrientation(hand.keypoints);
    // z_normal < -0.3: depan (skor tinggi)
    // z_normal -0.3..0.3: samping (skor medium)
    // z_normal > 0.3: belakang (skor rendah)
    
    if (zNormal < -0.3) {
      totalScore += 10; // Depan: best
    } else if (Math.abs(zNormal) < 0.3) {
      totalScore += 5; // Samping: acceptable
    } else {
      totalScore += 0; // Belakang: worst
    }
    count++;
  }
  
  return count > 0 ? totalScore / count : 0;
}

/**
 * Pilih satu set tangan terbaik untuk satu huruf dari bundle.
 * Prioritas:
 * 1. Varian dengan kedua tangan (untuk huruf dua tangan)
 * 2. Varian dengan orientasi terbaik (menghadap depan)
 * 3. Fallback ke varian pertama
 */
export function pickVariant(bundle, letter) {
  const entry = bundle?.letters?.[letter];
  if (!entry) return null;

  const variants = entry.variants || [];
  if (!variants.length) return null;
  
  const needsTwo = TWO_HAND_LETTERS.has(letter);

  // Filter varian dengan dua tangan jika dibutuhkan
  let candidates = variants;
  if (needsTwo) {
    const twoHandVariants = variants.filter(v => {
      const hands = v.hands || [];
      const hasR = hands.some((h) => h.handedness === 'Right');
      const hasL = hands.some((h) => h.handedness === 'Left');
      return hasR && hasL;
    });
    if (twoHandVariants.length > 0) {
      candidates = twoHandVariants;
    }
  }
  
  // Pilih varian dengan orientasi terbaik
  let best = candidates[0];
  let bestScore = scoreVariantOrientation(best);
  
  for (let i = 1; i < candidates.length; i++) {
    const score = scoreVariantOrientation(candidates[i]);
    if (score > bestScore) {
      bestScore = score;
      best = candidates[i];
    }
  }
  
  return best;
}

function handOf(variant, side) {
  return (variant?.hands || []).find((h) => h.handedness === side) || null;
}

/**
 * Ambil pose siap-pakai untuk satu huruf.
 *
 * Normalisasi dilakukan PER TANGAN, sesuai syarat:
 *   - origin  = pergelangan (landmark 0) tangan itu sendiri
 *   - unit    = jarak landmark 0 → 9 tangan itu sendiri
 * Konsekuensinya kedua tangan sama-sama berada di origin. Supaya huruf dua
 * tangan tidak saling menumpuk, offset pergelangan relatif terhadap tangan
 * acuan dihitung terpisah (`offset`) dan dipakai untuk memposisikan rig.
 *
 * @returns {{right: {quats, wrist, offset}|null, left: {quats, wrist, offset}|null,
 *            missing: string[], source: string, letter: string}|null}
 */
export function getLetterPose(bundle, letter) {
  const variant = pickVariant(bundle, letter);
  if (!variant) return null;

  const rawRight = handOf(variant, 'Right');
  const rawLeft = handOf(variant, 'Left');
  if (!rawRight && !rawLeft) return null;

  // Tangan acuan: kanan kalau ada, kalau tidak kiri.
  const ref = rawRight || rawLeft;
  const refKp = ref.keypoints;
  const refUnit = rawDist(refKp[WRIST], refKp[MIDDLE_MCP]) || 1;
  const refWrist = refKp[WRIST];

  const build = (hand) => {
    if (!hand) return null;
    const kp = hand.keypoints;
    if (!kp || kp.length !== LANDMARK_COUNT) return null;

    // Normalisasi per tangan: origin = pergelangan sendiri, unit = 0→9 sendiri.
    const unit = rawDist(kp[WRIST], kp[MIDDLE_MCP]) || 1;
    const origin = kp[WRIST];

    const pts = kp.map((p) => new THREE.Vector3(
      p[0] - origin[0],
      -(p[1] - origin[1]),
      -(p[2] - origin[2]),
    ).divideScalar(unit));

    const { quats, wrist } = poseFromNormalized(pts);

    // Offset pergelangan terhadap tangan acuan, dalam satuan unit acuan.
    const offset = new THREE.Vector3(
      (origin[0] - refWrist[0]) / refUnit,
      -(origin[1] - refWrist[1]) / refUnit,
      -(origin[2] - refWrist[2]) / refUnit,
    );

    return { quats, wrist, offset, points: pts };
  };

  const right = build(rawRight);
  const left = build(rawLeft);

  const missing = [];
  if (TWO_HAND_LETTERS.has(letter)) {
    if (!right) missing.push('kanan');
    if (!left) missing.push('kiri');
  }

  return {
    right,
    left,
    missing,
    source: variant.source || '',
    letter,
  };
}

/** Huruf yang benar-benar tersedia di bundle. */
export function availableLetters(bundle) {
  return Object.keys(bundle?.letters || {}).sort();
}

/**
 * Konversi langsung sepasang array 21 landmark MediaPipe (mis. dari WebSocket)
 * menjadi pose rig tangan kanan & kiri lengkap dengan offset & quaternion.
 * @param {number[][]|null} rawRightKp
 * @param {number[][]|null} rawLeftKp
 * @param {string} [letter]
 */
export function poseFromRawHands(rawRightKp, rawLeftKp, letter = '') {
  const validR = Array.isArray(rawRightKp) && rawRightKp.length === LANDMARK_COUNT ? rawRightKp : null;
  const validL = Array.isArray(rawLeftKp) && rawLeftKp.length === LANDMARK_COUNT ? rawLeftKp : null;
  if (!validR && !validL) return { right: null, left: null, letter };

  const refKp = validR || validL;
  const refUnit = rawDist(refKp[WRIST], refKp[MIDDLE_MCP]) || 1;
  const refWrist = refKp[WRIST];

  const build = (kp) => {
    if (!kp) return null;
    const unit = rawDist(kp[WRIST], kp[MIDDLE_MCP]) || 1;
    const origin = kp[WRIST];
    const pts = kp.map((p) => new THREE.Vector3(
      p[0] - origin[0],
      -(p[1] - origin[1]),
      -(p[2] - origin[2]),
    ).divideScalar(unit));

    const { quats, wrist } = poseFromNormalized(pts);
    const offset = new THREE.Vector3(
      (origin[0] - refWrist[0]) / refUnit,
      -(origin[1] - refWrist[1]) / refUnit,
      -(origin[2] - refWrist[2]) / refUnit,
    );
    return { quats, wrist, offset, points: pts };
  };

  return {
    right: build(validR),
    left: build(validL),
    letter,
  };
}