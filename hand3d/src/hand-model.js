/**
 * hand-model.js
 *
 * Satu model tangan tetap (fixed rig), 21 tulang sesuai 21 landmark MediaPipe.
 * Geometri (panjang tulang, radius kapsul, telapak) dibangun SEKALI.
 * Pose hanya diatur lewat rotasi tulang — tidak ada mesh yang dibuat ulang
 * per huruf.
 *
 * Hierarki:
 *   bone[i] = segmen dari landmark parent[i] ke landmark i
 *   joint[i] = ujung dari bone[i], tempat bone-bone anak menggantung
 *
 * Semua bone berputar pada sumbu +Y lokalnya (kapsul default Three.js),
 * jadi bone world quaternion = rotasi yang memetakan +Y ke arah bone.
 *
 * Dua representasi visual, keduanya anak dari bone yang sama:
 *   - mesh  : kapsul + bola sendi + telapak, warna kulit
 *   - lines : tulang tipis + titik sendi, warna neon (untuk debug)
 * Toggle keduanya lewat setDisplayMode().
 */
import * as THREE from 'three';

export const LANDMARK_COUNT = 21;

/** Parent tiap landmark. -1 = akar (pergelangan). */
export const PARENTS = [-1, 0, 1, 2, 3, 0, 5, 6, 7, 0, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19];

export const WRIST = 0;
export const MIDDLE_MCP = 9;   // dipakai untuk skala normalisasi
export const INDEX_MCP = 5;    // dipakai untuk basis telapak
export const PINKY_MCP = 17;   // dipakai untuk basis telapak
export const TIPS = [4, 8, 12, 16, 20];

/**
 * Bone MCP: segmen pergelangan → pangkal jari. Ini wilayah telapak, bukan ruas
 * jari, sehingga tidak diberi kapsul (telapak yang menutupinya). Panjangnya
 * 0.9–1.1 unit, kalau diberi kapsul rasio 0.10 radiusnya jadi lebih besar
 * dari jari itu sendiri.
 */
export const MCP_BONES = [5, 9, 13, 17];

// --- warna -----------------------------------------------------------------
const SKIN_COLOR = '#e0ac8a';
const SKIN_ROUGHNESS = 0.6;
const BONE_COLOR = '#00e6a0';
const JOINT_COLOR = '#7dffce';

// --- proporsi --------------------------------------------------------------
// Radius kapsul = CAPSULE_RADIUS_RATIO × panjang ruas (spesifikasi: 0.08–0.12).
const CAPSULE_RADIUS_RATIO = 0.10;
const CAPSULE_RADIUS_MIN = 0.010;   // ruas pendek tidak jadi jarum
const CAPSULE_RADIUS_MAX = 0.060;

/**
 * Bangun satu rig tangan.
 * @param {number[]} lengths panjang tiap bone (21 nilai, indeks = landmark)
 * @param {string} name label rig
 * @param {THREE.Vector3[]} [offsets] offset kanonik per bone (opsional).
 *   Kalau diberikan, bone MCP diposisikan menyebar sesuai data sehingga telapak
 *   punya lebar sungguhan. Tanpa ini semua MCP bertumpuk di satu garis.
 * @returns {{group, bones, joints, lengths, meshParts, lineParts, palm, materials}}
 */
export function buildHandRig(lengths, name = 'hand', offsets = null) {
  if (lengths.length !== LANDMARK_COUNT) {
    throw new Error(`lengths harus ${LANDMARK_COUNT} nilai, dapat ${lengths.length}`);
  }

  const group = new THREE.Group();
  group.name = name;

  const bones = new Array(LANDMARK_COUNT);
  const joints = new Array(LANDMARK_COUNT);

  // Satu material kulit untuk seluruh mesh — sesuai spesifikasi.
  const skinMat = new THREE.MeshStandardMaterial({
    color: SKIN_COLOR,
    roughness: SKIN_ROUGHNESS,
    metalness: 0.02,
  });

  // Material untuk mode garis (debug).
  const boneLineMat = new THREE.MeshStandardMaterial({
    color: BONE_COLOR, roughness: 0.45, metalness: 0.05,
  });
  const jointLineMat = new THREE.MeshStandardMaterial({
    color: JOINT_COLOR, roughness: 0.35, metalness: 0.05,
  });

  // bone[0] = akar, membawa orientasi telapak. Tidak punya panjang.
  bones[0] = new THREE.Object3D();
  bones[0].name = 'bone[0]';
  group.add(bones[0]);

  joints[0] = new THREE.Object3D();
  joints[0].name = 'joint[0]';
  bones[0].add(joints[0]);

  /** Radius kapsul proporsional terhadap panjang ruas. */
  const radiusFor = (len) => THREE.MathUtils.clamp(
    len * CAPSULE_RADIUS_RATIO,
    CAPSULE_RADIUS_MIN,
    CAPSULE_RADIUS_MAX,
  );

  // --- telapak -------------------------------------------------------------
  // Mesh pipih menempel pada bone akar. Ukurannya diturunkan dari offset MCP
  // nyata (dari data), sehingga menutupi seluruh pangkal jari.
  const palm = buildPalmMesh(offsets, lengths, skinMat);
  bones[0].add(palm);

  // --- ruas jari -----------------------------------------------------------
  for (let i = 1; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    const len = Math.max(lengths[i], 1e-4);
    const radius = radiusFor(len);
    const isTip = TIPS.includes(i);

    const bone = new THREE.Object3D();
    bone.name = `bone[${i}]`;
    bone.userData.landmark = i;
    bone.userData.parentLandmark = p;
    bone.userData.length = len;
    bone.userData.radius = radius;
    bones[i] = bone;
    joints[p].add(bone);

    // Bone MCP (pergelangan→pangkal jari) diberi posisi menyebar dari data.
    // Tanpa ini keempat MCP bertumpuk di satu garis dan telapak jadi cakram.
    // Rotasinya diarahkan sepanjang offset itu sendiri, supaya bone benar-benar
    // membentang dari pergelangan ke pangkal jari.
    if (MCP_BONES.includes(i) && offsets && offsets[i]) {
      const off = offsets[i];
      bone.position.copy(off);
      const dir = off.clone().normalize();
      if (dir.lengthSq() > 1e-9) {
        bone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      }
    }

    // --- kapsul (mesh kulit) ---
    // CapsuleGeometry berporos +Y; parameter 'length' = bagian silinder saja.
    // Total tinggi = length + 2*radius, jadi silinder dipendekkan sedikit agar
    // ujung kapsul tidak melewati sendi berikutnya.
    // Bone MCP dilewati: wilayahnya sudah ditutup mesh telapak.
    const isMcp = MCP_BONES.includes(i);
    if (!isMcp) {
      const capLen = Math.max(len - radius * 2, len * 0.3);
      const capsule = new THREE.Mesh(
        new THREE.CapsuleGeometry(radius, capLen, 6, 12),
        skinMat,
      );
      // Digeser setengah panjang ruas agar membentang dari pangkal ke ujung.
      capsule.position.set(0, len / 2, 0);
      capsule.castShadow = true;
      capsule.receiveShadow = true;
      capsule.userData.rigPart = true;
      capsule.userData.kind = 'capsule';
      bone.add(capsule);
    }

    // --- garis tulang (debug) ---
    const lineMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.26, radius * 0.28, len, 8, 1),
      boneLineMat,
    );
    lineMesh.position.set(0, len / 2, 0);
    lineMesh.userData.rigPart = true;
    lineMesh.userData.kind = 'line';
    bone.add(lineMesh);

    // Ujung bone = joint tempat anak-anaknya menggantung.
    // Untuk bone MCP, posisinya sudah diberikan lewat offset di atas, jadi
    // joint anak harus berada di origin bone — bukan digeser lagi sepanjang
    // 'len' (kalau digeser, MCP jadi dobel tinggi: offset + panjang).
    const joint = new THREE.Object3D();
    joint.name = `joint[${i}]`;
    joint.position.set(0, isMcp ? 0 : len, 0);
    joints[i] = joint;
    bone.add(joint);

    // --- bola sendi (mesh kulit) ---
    // Radius sedikit di atas kapsul supaya sambungan tidak terlihat patah.
    // Untuk bone MCP (tanpa kapsul) bola sendi diperkecil agar tidak menonjol
    // keluar dari telapak.
    const jointRadius = radius * (isTip ? 1.0 : (isMcp ? 0.55 : 1.12));
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(jointRadius, 14, 12),
      skinMat,
    );
    sphere.castShadow = true;
    sphere.userData.rigPart = true;
    sphere.userData.kind = 'joint';
    joint.add(sphere);

    // --- titik sendi (debug) ---
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.5, 10, 8),
      jointLineMat,
    );
    dot.userData.rigPart = true;
    dot.userData.kind = 'line';
    joint.add(dot);
  }

  // Kumpulkan referensi mesh vs garis untuk toggle visibilitas.
  // PENTING: mesh TIDAK dipindahkan ke grup lain — dia harus tetap anak bone
  // agar ikut berotasi saat pose berubah. Kita hanya menyimpan daftarnya.
  const meshParts = [];
  const lineParts = [];
  group.traverse((o) => {
    if (!o.isMesh || !o.userData.kind) return;
    if (o.userData.kind === 'line') lineParts.push(o);
    else meshParts.push(o);
  });

  return {
    group, bones, joints, lengths,
    meshParts, lineParts, palm,
    materials: { skin: skinMat, boneLine: boneLineMat, jointLine: jointLineMat },
  };
}

/**
 * Telapak: bentuk pipih membulat (SphereGeometry di-scale) menempel pada bone
 * akar. Ukurannya dihitung dari offset MCP nyata:
 *   lebar  = rentang x MCP kelingking → telunjuk (ditambah margin)
 *   panjang= rata-rata jarak pergelangan → MCP
 *   tebal  = sebagian kecil panjang telapak
 * Semua angka berasal dari data; hanya margin dan tebal yang berupa proporsi.
 */
function buildPalmMesh(offsets, lengths, material) {
  // Tanpa offset (mode kompatibilitas), pakai perkiraan dari panjang saja.
  const mcpIdx = offsets?.[5];
  const mcpMid = offsets?.[9];
  const mcpPinky = offsets?.[17];

  let width, height, centerX, centerY;

  if (mcpIdx && mcpMid && mcpPinky) {
    const xs = [mcpIdx.x, mcpMid.x, mcpPinky.x];
    const ys = [mcpIdx.y, mcpMid.y, mcpPinky.y];
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);

    // Margin menutupi sisi luar pangkal jari (radius jari + sedikit lebih).
    const margin = 0.16;
    width = (maxX - minX) + margin * 2;
    height = (maxY - minY) + margin * 2;
    centerX = (minX + maxX) / 2;
    // Pusat digeser sedikit ke arah pergelangan agar pangkal jari tertutup.
    centerY = (minY + maxY) / 2 - 0.02;
  } else {
    const toMcpMiddle = lengths[9] || 1;
    width = toMcpMiddle * 1.15;
    height = toMcpMiddle * 1.3;
    centerX = 0;
    centerY = height * 0.42;
  }

  // Tebal telapak harus sedikit lebih besar dari diameter jari, kalau tidak
  // telapak tampak seperti cakram pipih yang lebih tipis dari jarinya.
  // Radius jari terbesar dihitung dari panjang ruas MCP (lihat radiusFor).
  const maxFingerRadius = THREE.MathUtils.clamp(
    (lengths[6] || 0.5) * CAPSULE_RADIUS_RATIO, CAPSULE_RADIUS_MIN, CAPSULE_RADIUS_MAX,
  );
  const thickness = Math.max(maxFingerRadius * 2.4, height * 0.28, 0.02);

  const geo = new THREE.SphereGeometry(1, 24, 18);
  const palm = new THREE.Mesh(geo, material);
  palm.scale.set(width * 0.5, height * 0.5, thickness * 0.5);
  palm.position.set(centerX, centerY, 0);
  palm.castShadow = true;
  palm.receiveShadow = true;
  palm.userData.rigPart = true;
  palm.userData.kind = 'palm';
  palm.userData.extent = { width, height, centerX, centerY };
  return palm;
}

/** Sembunyikan/tampilkan seluruh rig tanpa mengubah pose. */
export function setRigVisible(rig, visible) {
  rig.group.visible = visible;
}

/**
 * Pilih representasi visual.
 * Mesh tetap anak bone (tidak dipindah) — hanya visibilitasnya diatur, jadi
 * rotasi bone selalu ikut terpakai.
 * @param {'mesh'|'lines'|'both'} mode
 */
export function setDisplayMode(rig, mode) {
  const showMesh = mode === 'mesh' || mode === 'both';
  const showLines = mode === 'lines' || mode === 'both';
  for (const m of rig.meshParts) m.visible = showMesh;
  for (const l of rig.lineParts) l.visible = showLines;
}

/** Set quaternion semua bone dari array 21 quaternion. */
export function applyBoneQuats(rig, quats) {
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    rig.bones[i].quaternion.copy(quats[i]);
  }
}

/** Kembalikan quaternion bone saat ini (untuk slerp). */
export function readBoneQuats(rig) {
  return rig.bones.map((b) => b.quaternion.clone());
}

/**
 * Panjang tulang kanonik = rata-rata panjang segmen pada data yang sudah
 * dinormalisasi (wrist jadi origin, skala = jarak 0→9). Diturunkan dari data,
 * bukan angka hardcode.
 */
export function computeCanonicalLengths(bundle) {
  const sums = new Array(LANDMARK_COUNT).fill(0);
  const counts = new Array(LANDMARK_COUNT).fill(0);

  const letters = bundle.letters || {};
  for (const key of Object.keys(letters)) {
    for (const variant of letters[key].variants || []) {
      for (const hand of variant.hands || []) {
        const kp = hand.keypoints;
        if (!kp || kp.length !== LANDMARK_COUNT) continue;

        const scale = dist3(kp[WRIST], kp[MIDDLE_MCP]);
        if (!(scale > 1e-9)) continue;

        for (let i = 1; i < LANDMARK_COUNT; i++) {
          const p = PARENTS[i];
          sums[i] += dist3(kp[i], kp[p]) / scale;
          counts[i] += 1;
        }
      }
    }
  }

  const lengths = new Array(LANDMARK_COUNT).fill(0);
  for (let i = 1; i < LANDMARK_COUNT; i++) {
    lengths[i] = counts[i] ? sums[i] / counts[i] : 0.1;
  }
  return lengths;
}

/** Normalisasi panjang total agar tinggi tangan masuk akal di frame kamera. */
export function scaleLengths(lengths, factor) {
  return lengths.map((v, i) => (i === 0 ? 0 : v * factor));
}

function dist3(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}