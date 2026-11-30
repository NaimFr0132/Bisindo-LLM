/**
 * glb-hand.js
 *
 * Memuat model tangan 3D hasil ekspor Blender (public/hand.glb) dan
 * memetakan 21 quaternion pose dari retarget.js ke bone Blender.
 *
 * Karena bone Blender punya rest matrix (roll & orientasi) berbeda dari
 * asumsi +Y/+Z di retarget.js, tiap bone menyimpan offsetQuat = B_rest⁻¹ * Q_rest.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LANDMARK_COUNT, PARENTS } from './hand-model.js';

/** Pemetaan indeks landmark MediaPipe (0..20) → nama bone Blender (tanpa .L/.R). */
export const BLENDER_BONE_NAMES = [
  'Wrist',              // 0
  'Thumb.Carpal',       // 1
  'Thumb.Metacarpal',   // 2
  'Thumb.Proximal',     // 3
  'Thumb.Distal',       // 4
  'Index.Metacarpal',   // 5
  'Index.Proximal',     // 6
  'Index.Middle',       // 7
  'Index.Distal',       // 8
  'Middle.Metacarpal',  // 9
  'Middle.Proximal',    // 10
  'Middle.Middle',      // 11
  'Middle.Distal',      // 12
  'Ring.Metacarpal',    // 13
  'Ring.Proximal',      // 14
  'Ring.Middle',        // 15
  'Ring.Distal',        // 16
  'Pinky.Metacarpal',   // 17
  'Pinky.Proximal',     // 18
  'Pinky.Middle',       // 19
  'Pinky.Distal',       // 20
];

/** Harus sama persis dengan boneWorldQuat di retarget.js. */
function boneWorldQuat(dir, palmNormal) {
  const y = dir.clone().normalize();
  let z = palmNormal.clone().sub(y.clone().multiplyScalar(palmNormal.dot(y)));
  if (z.lengthSq() < 1e-9) {
    const alt = Math.abs(y.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    z = alt.sub(y.clone().multiplyScalar(alt.dot(y)));
  }
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/**
 * Bungkus satu Rig (.L atau .R) dari GLB menjadi objek rig yang kompatibel
 * dengan main.js.
 */
function buildSideRig(armatureObj, suffix, handScale) {
  const group = new THREE.Group();
  group.name = `glb-${suffix}`;

  // Reset posisi ekspor (Rig.L di +0.09, Rig.R di -0.09) agar posisi diatur oleh group.
  armatureObj.position.set(0, 0, 0);
  armatureObj.rotation.set(0, 0, 0);
  armatureObj.scale.set(1, 1, 1);
  group.add(armatureObj);

  const byName = new Map();
  const meshParts = [];
  armatureObj.traverse((o) => {
    if (o.isBone) byName.set(o.name, o);
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      if (o.geometry?.attributes?.color && o.material) {
        o.material.vertexColors = true;
      }
      meshParts.push(o);
    }
  });

  const bones = BLENDER_BONE_NAMES.map((base) => {
    const rawName = `${base}.${suffix}`;
    const sanitizedName = `${base.replace(/\./g, '')}${suffix}`;
    const bone = byName.get(rawName) || byName.get(sanitizedName);
    if (!bone) throw new Error(`Bone ${rawName} tidak ditemukan di GLB`);
    return bone;
  });

  group.updateMatrixWorld(true);

  // Hitung skala otomatis dari panjang Middle.Metacarpal (landmark 0→9).
  const p0 = new THREE.Vector3();
  const p9 = new THREE.Vector3();
  bones[9].getWorldPosition(p0);   // pangkal Middle.Metacarpal = WRIST (tail Wrist)
  bones[10].getWorldPosition(p9);  // pangkal Middle.Proximal = MIDDLE_MCP
  const unitLen = p0.distanceTo(p9) || 0.0882;
  const scale = handScale / unitLen;
  armatureObj.scale.setScalar(scale);
  group.updateMatrixWorld(true);

  // Bangun overlay skeleton (21 sendi + segmen tulang) untuk mode 'lines' / 'both'.
  const lineParts = [];
  const boneLineMat = new THREE.MeshStandardMaterial({
    color: '#00e6a0', roughness: 0.45, metalness: 0.05,
  });
  const jointLineMat = new THREE.MeshStandardMaterial({
    color: '#7dffce', roughness: 0.35, metalness: 0.05,
  });
  const lineRadius = 0.012 / scale;
  const jointRadius = 0.022 / scale;
  const upVec = new THREE.Vector3(0, 1, 0);

  const rootDot = new THREE.Mesh(new THREE.SphereGeometry(jointRadius, 10, 8), jointLineMat);
  rootDot.visible = false;
  bones[0].add(rootDot);
  lineParts.push(rootDot);

  for (let i = 1; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    const childWorld = bones[i].getWorldPosition(new THREE.Vector3());
    const localEnd = bones[p].worldToLocal(childWorld.clone());
    const segLen = localEnd.length();
    if (segLen > 1e-6) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(lineRadius, lineRadius * 1.05, segLen, 8, 1),
        boneLineMat,
      );
      seg.position.copy(localEnd).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(upVec, localEnd.clone().normalize());
      seg.visible = false;
      bones[p].add(seg);
      lineParts.push(seg);
    }
    const dot = new THREE.Mesh(new THREE.SphereGeometry(jointRadius, 10, 8), jointLineMat);
    dot.visible = false;
    bones[i].add(dot);
    lineParts.push(dot);
  }

  // Hitung offsetQuat per bone di ruang dunia sebelum ada rotasi pose.
  const restWorld = bones.map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
  const up = new THREE.Vector3(0, 1, 0);
  const dirs = restWorld.map((q) => up.clone().applyQuaternion(q).normalize());
  dirs[0] = dirs[9].clone();

  const palmNormal = new THREE.Vector3().crossVectors(dirs[5], dirs[17]).normalize();
  if (palmNormal.lengthSq() < 1e-9) palmNormal.set(0, 0, 1);

  const offsetQuats = new Array(LANDMARK_COUNT);
  const restLocal = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const bRest = boneWorldQuat(dirs[i], palmNormal);
    offsetQuats[i] = bRest.invert().multiply(restWorld[i]);
    restLocal[i] = bones[i].quaternion.clone();
  }

  return {
    group,
    armature: armatureObj,
    bones,
    offsetQuats,
    restLocal,
    meshParts,
    lineParts,
    isGlb: true,
  };
}

const MCP_SET = new Set([5, 9, 13, 17]);

/**
 * Terapkan 21 quaternion lokal (dari retarget.js) ke rig GLB.
 * Bone MCP (5,9,13,17) dikunci ke restLocal terhadap Wrist agar telapak
 * mesh kontinu tidak terpelintir pada pose ekstrem; jari anak tetap mengarah
 * sesuai target dunia dari retarget.js.
 */
export function applyGlbBoneQuats(rig, localQuats) {
  const targetWorld = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    targetWorld[i] = p < 0
      ? localQuats[i].clone()
      : targetWorld[p].clone().multiply(localQuats[i]);
  }

  const newWorld = new Array(LANDMARK_COUNT);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    newWorld[i] = MCP_SET.has(i)
      ? newWorld[0].clone().multiply(rig.restLocal[i])
      : targetWorld[i].clone().multiply(rig.offsetQuats[i]);
  }

  const rootWorldInv = rig.armature.parent
    ? rig.armature.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
    : new THREE.Quaternion();

  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const p = PARENTS[i];
    const parentWorldInv = p < 0 ? rootWorldInv : newWorld[p].clone().invert();
    rig.bones[i].quaternion.copy(parentWorldInv.multiply(newWorld[i]));
  }
}

/**
 * Muat model tangan 3D hasil ekspor Blender
 * (assets/hand3d/models/hand.glb) dan bangun rig kanan + kiri.
 */
export async function loadGlbHands(url = '/assets/hand3d/models/hand.glb', handScale = 1.0) {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);

  const rigR = gltf.scene.getObjectByName('Rig.R') || gltf.scene.getObjectByName('RigR');
  const rigL = gltf.scene.getObjectByName('Rig.L') || gltf.scene.getObjectByName('RigL');
  if (!rigR || !rigL) {
    throw new Error('Rig.R atau Rig.L tidak ditemukan di hand.glb');
  }

  return {
    right: buildSideRig(rigR, 'R', handScale),
    left: buildSideRig(rigL, 'L', handScale),
  };
}
