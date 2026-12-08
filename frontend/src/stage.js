/**
 * stage.js
 *
 * Panggung 3D bersama untuk HandViewer (browser) dan komposisi Remotion Isyara3D
 * (ekspor MP4), supaya video identik dengan yang terlihat di layar:
 * kamera tetap dari depan, lampu, lantai, dan cara satu frame keypoint
 * diterapkan ke rig tangan.
 */
import * as THREE from 'three';
import { applyBoneQuats } from './hand-model.js';
import { applyGlbBoneQuats } from './glb-hand.js';
import { poseFromRawHands } from './retarget.js';

export const HAND_SCALE = 1.0;
export { THREE };

const CAMERA_BASE_DISTANCE = 7.5;
const CAMERA_TARGET = new THREE.Vector3(0, 0.25, 0);
// Lebar adegan yang selalu muat di layar, supaya kedua tangan terlihat utuh.
const FIT_WIDTH = 6.4;

/** Bangun adegan di atas renderer yang sudah ada. */
export function createStage(renderer) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0a0a12');
  scene.fog = new THREE.Fog('#0a0a12', 14, 30);

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.35, CAMERA_BASE_DISTANCE);
  camera.lookAt(CAMERA_TARGET);

  const hemi = new THREE.HemisphereLight('#ffffff', '#3a2a22', 1.1);
  hemi.position.set(0, 8, 0);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight('#ffffff', 0.25));

  const keyLight = new THREE.DirectionalLight('#ffffff', 1.9);
  keyLight.position.set(3.5, 6, 5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 20;
  keyLight.shadow.camera.left = -5;
  keyLight.shadow.camera.right = 5;
  keyLight.shadow.camera.top = 5;
  keyLight.shadow.camera.bottom = -5;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#8ab4ff', 0.55);
  fillLight.position.set(-5, 1.5, 3);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#ffffff', 0.35);
  rimLight.position.set(0, -2, -5);
  scene.add(rimLight);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 64),
    new THREE.MeshStandardMaterial({ color: '#12121c', roughness: 1, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.9;
  floor.receiveShadow = true;
  scene.add(floor);

  /** Sesuaikan ukuran & jarak kamera supaya FIT_WIDTH selalu muat. */
  function fit(w, h) {
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const vFov = (camera.fov * Math.PI) / 180;
    const fitDistance = (FIT_WIDTH / 2) / (Math.tan(vFov / 2) * camera.aspect);
    camera.position.set(0, 0.35, Math.max(CAMERA_BASE_DISTANCE, fitDistance));
    camera.updateProjectionMatrix();
  }

  /**
   * Arahkan kamera (tetap dari depan) supaya kotak `box` muat di lebar DAN tinggi layar.
   * Dipakai video: tangan tidak boleh keluar bingkai.
   */
  function fitBox(box, margin = 1.3) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const dist = Math.max(
      (size.y * margin) / 2 / tanHalf,
      (size.x * margin) / 2 / (tanHalf * camera.aspect),
      CAMERA_BASE_DISTANCE * 0.6,
    ) + size.z / 2;
    camera.position.set(center.x, center.y, center.z + dist);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
  }

  return { scene, camera, fit, fitBox, render: () => renderer.render(scene, camera) };
}

// Jari tangan berupa mesh yang lebih tebal dari titik sendinya.
const FINGER_PAD = 0.35;

/** Kotak pembatas semua sendi kedua tangan di seluruh frame (rig dipose ulang per frame). */
export function jointBounds(rigRight, rigLeft, frames) {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  for (const frame of frames) {
    if (!applyFrame(rigRight, rigLeft, frame)) continue;
    for (const rig of [rigRight, rigLeft]) {
      if (!rig.group.visible) continue;
      rig.group.updateMatrixWorld(true);
      for (const bone of rig.bones) box.expandByPoint(bone.getWorldPosition(p));
    }
  }
  return box.isEmpty() ? null : box.expandByScalar(FINGER_PAD);
}

/**
 * Terapkan satu frame (right_hand/left_hand: 21 landmark MediaPipe atau null) ke rig.
 * Mengembalikan { pose, rawZRight, rawZLeft } untuk telemetri, atau null kalau frame kosong.
 */
export function applyFrame(rigRight, rigLeft, frame) {
  if (!frame) {
    rigRight.group.visible = false;
    rigLeft.group.visible = false;
    return null;
  }

  const pose = poseFromRawHands(frame.right_hand, frame.left_hand, frame.letter || '');
  const applyQuats = (rig, quats) =>
    rig.isGlb ? applyGlbBoneQuats(rig, quats) : applyBoneQuats(rig, quats);

  const offsets = [pose.right?.offset, pose.left?.offset].filter(Boolean);
  const center = new THREE.Vector3();
  if (offsets.length) {
    for (const o of offsets) center.add(o);
    center.divideScalar(offsets.length);
  }

  // Raw wrist Z (MediaPipe: negatif = lebih dekat). Dibalik supaya +Z = maju ke kamera.
  const rawZRight = frame.right_hand?.[0]?.[2] != null ? -frame.right_hand[0][2] : 0;
  const rawZLeft = frame.left_hand?.[0]?.[2] != null ? -frame.left_hand[0][2] : 0;

  const place = (rig, hand, rawZ) => {
    applyQuats(rig, hand.quats);
    rig.group.position.copy(hand.offset).sub(center).multiplyScalar(HAND_SCALE);
    rig.group.position.z += THREE.MathUtils.clamp(rawZ * 4.0, -1.2, 1.2);
  };
  if (pose.right) place(rigRight, pose.right, rawZRight);
  if (pose.left) place(rigLeft, pose.left, rawZLeft);

  rigRight.group.visible = Boolean(pose.right);
  rigLeft.group.visible = Boolean(pose.left);
  return { pose, rawZRight, rawZLeft };
}
