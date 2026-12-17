import { separateHands } from './hand-contact.js';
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

  const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 100);
  function frameView(center, height) {
    camera.top = height / 2;
    camera.bottom = -camera.top;
    camera.right = camera.top * camera.aspect;
    camera.left = -camera.right;
    camera.position.copy(center);
    camera.position.z += CAMERA_BASE_DISTANCE;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
  }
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

  /** Sesuaikan ukuran & jarak kamera supaya FIT_WIDTH selalu muat. */
  function fit(w, h) {
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    frameView(CAMERA_TARGET, Math.max(5, FIT_WIDTH / camera.aspect));
  }

  /**
   * Arahkan kamera (tetap dari depan) supaya kotak `box` muat di lebar DAN tinggi layar.
   * Dipakai video: tangan tidak boleh keluar bingkai.
   */
  function fitBox(box, margin = 1.16) {
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    frameView(center, Math.max(size.y, size.x / camera.aspect) * margin);
  }

  return { scene, camera, fit, fitBox, render: () => renderer.render(scene, camera) };
}

// Jari tangan berupa mesh yang lebih tebal dari titik sendinya.
const FINGER_PAD = 0.35;

// Posisi sentuh pada rig, bukan titik asal objek Blender. Angka mengikuti
// indeks MediaPipe. Gunakan sendi atau ujung jari yang bertemu di foto.
const CONTACTS = {
  A: [[8, 8]], D: [[8, 8]],
  E: [[8, 10]], H: [[12, 6]],
  P: [[8, 8]],
  S: [[4, 8]], W: [[4, 4]], X: [[6, 6], [7, 7]], Y: [[7, 2]],
};

function landmark(rig, i) {
  const joint = (j) => rig.bones[j].getWorldPosition(new THREE.Vector3());
  if (i % 4) return joint(i + 1);
  const tip = joint(i);
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(
    rig.bones[i].getWorldQuaternion(new THREE.Quaternion()),
  );
  return tip.addScaledVector(axis, tip.distanceTo(joint(i - 1)) * 0.83);
}

// Sejajarkan ujung jari tanpa mengubah panjang ruas atau posisi telunjuk R.
function aimTip(rig, tip, target) {
  const bone = rig.bones[tip - 2];
  const pivot = bone.getWorldPosition(new THREE.Vector3());
  const from = landmark(rig, tip).sub(pivot).normalize();
  const to = target.clone().sub(pivot).normalize();
  const rotation = new THREE.Quaternion().setFromUnitVectors(from, to);
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(rotation).multiply(parent));
  rig.group.updateMatrixWorld(true);
}

// Koreksi ruas sesudah retargeting karena proporsi jari GLB berbeda dari foto.
const POINTING_SIDE = { B: 'right', D: 'left', E: 'right', F: 'left', K: 'left', Q: 'left' };
const FINGER_BASES = [6, 10, 14, 18];

function aimBone(rig, index, direction) {
  const bone = rig.bones[index];
  const current = bone.getWorldQuaternion(new THREE.Quaternion());
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(current);
  const turn = new THREE.Quaternion().setFromUnitVectors(axis, direction.clone().normalize());
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parent.invert().multiply(turn).multiply(current));
  bone.updateWorldMatrix(false, true);
}

function finger(rig, base, directions) {
  directions.forEach((direction, i) => aimBone(rig, base + i, direction));
}

function palmAxes(hand, side) {
  const forward = hand.points[9].clone().normalize();
  const inward = hand.points[5].clone().cross(hand.points[17]).normalize()
    .multiplyScalar(side === 'right' ? 1 : -1);
  inward.addScaledVector(forward, -inward.dot(forward)).normalize();
  const across = inward.clone().cross(forward);
  if (across.dot(hand.points[17].clone().sub(hand.points[5])) < 0) across.negate();
  return { forward, inward, across };
}

// Tekuk dua ruas terakhir ibu jari sampai ujungnya mencapai target.
function reachThumb(rig, target, pole) {
  const base = rig.bones[3].getWorldPosition(new THREE.Vector3());
  const joint = rig.bones[4].getWorldPosition(new THREE.Vector3());
  const a = base.distanceTo(joint);
  const b = joint.distanceTo(landmark(rig, 4));
  const toward = target.clone().sub(base);
  const d = THREE.MathUtils.clamp(toward.length(), (a + b) * 0.88, (a + b) * 0.999); // tekukan lebih tajam merobek kulit mesh
  toward.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  const bend = pole.clone().addScaledVector(toward, -pole.dot(toward)).normalize();
  const elbow = base.clone().addScaledVector(toward, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, a * a - along * along)));
  aimBone(rig, 3, elbow.clone().sub(base));
  aimBone(rig, 4, base.addScaledVector(toward, d).sub(elbow));
}

// Genggam jari pada `bases`, lalu letakkan ibu jari di atas jari pertamanya.
function closeFingers(rig, axes, bases = FINGER_BASES.slice(1)) {
  const {forward, inward, across} = axes;
  for (const base of bases) {
    const curl = (angle) => forward.clone().multiplyScalar(Math.cos(angle))
      .addScaledVector(inward, Math.sin(angle));
    finger(rig, base, [curl(1.4), curl(3.05), curl(4.1)]);
  }
  // Mulai dari pose istirahat supaya puntiran dari landmark tidak merobek kulit.
  for (const i of [1, 2, 3, 4]) rig.bones[i].quaternion.copy(rig.restLocal[i]);
  rig.group.updateMatrixWorld(true);
  aimBone(rig, 2, forward.clone().addScaledVector(across, -0.5).addScaledVector(inward, 0.7));
  const rest = landmark(rig, bases[0]).lerp(landmark(rig, bases[0] + 1), 0.8)
    .addScaledVector(inward, 0.2);
  reachThumb(rig, rest, inward);
}

// Arah di layar (x kanan, y atas, z ke kamera), dibaca dari foto acuan.
const screen = (...directions) => directions.map((d) => new THREE.Vector3(...d));

function shapePhotoHands(right, left, pose, letter) {
  if (!'BDEFKQT'.includes(letter)) return;
  for (const [side, rig] of [['right', right], ['left', left]]) {
    const hand = pose[side];
    if (!hand) continue;
    const axes = palmAxes(hand, side);
    const {forward, inward, across} = axes;
    if (POINTING_SIDE[letter] === side || letter === 'T') {
      closeFingers(rig, axes);
      const direction = hand.points[8].clone().sub(hand.points[5]).normalize();
      if (letter === 'Q') {
        finger(rig, 6, [direction, direction.clone().addScaledVector(inward, 0.20),
          direction.clone().add(new THREE.Vector3(0, 0, -0.70))]);
      } else {
        // Telunjuk F tertutup tangan lain di foto, jadi landmark-nya tidak akurat.
        if (letter === 'F') direction.set(-0.25, 1, 0);
        finger(rig, 6, [direction, direction, direction]);
      }
    } else if (letter === 'K' && side === 'right') {
      closeFingers(rig, axes);
      finger(rig, 6, screen([1, -0.1, 0.2], [0.2, -1, 0.1], [-0.8, -0.6, 0]));
    } else if (letter === 'B' && side === 'left') {
      closeFingers(rig, axes, [18]);
      // Tiga jari berada di satu bidang, dengan sudut antarjari yang seragam.
      for (const [i, base] of FINGER_BASES.slice(0, 3).entries()) {
        const direction = forward.clone().addScaledVector(across, (i - 1) * 0.19)
          .addScaledVector(inward, 0.16);
        finger(rig, base, [direction, direction, direction]);
      }
    } else if (letter === 'Q' && side === 'right') {
      for (const [i, base] of FINGER_BASES.slice(1).entries()) {
        const direction = forward.clone().addScaledVector(across, i * 0.19 - 0.11)
          .addScaledVector(inward, -0.16);
        finger(rig, base, [direction, direction, direction]);
      }
      // Lubang "OK" menghadap kamera.
      finger(rig, 6, screen([1, 0.15, 0.2], [0.9, -0.5, 0.1], [0.25, -1, 0]));
      reachThumb(rig, landmark(rig, 8).add(new THREE.Vector3(-0.03, -0.1, 0)), new THREE.Vector3(0, -1, 0));
    }
  }
}

function alignContact(right, left, rightPoint, leftPoint) {
  const delta = leftPoint.clone().sub(rightPoint).multiplyScalar(0.5);
  delta.z = 0;
  right.group.position.add(delta);
  left.group.position.sub(delta);
  right.group.updateMatrixWorld(true);
  left.group.updateMatrixWorld(true);
}

function alignB(right, left) {
  // Ujung telunjuk, tengah, dan manis membagi rata telunjuk tegak, dari ujung ke pangkal.
  const base = landmark(right, 5);
  const direction = landmark(right, 8).sub(base).setZ(0);
  const spacing = direction.length() * 0.37;
  direction.normalize();
  const middle = landmark(left, 12);
  const reach = middle.clone().sub(landmark(left, 9)).setZ(0).normalize();
  const center = () => landmark(right, 5).lerp(landmark(right, 8), 0.6).addScaledVector(reach, -0.1);
  alignContact(right, left, center(), middle.addScaledVector(reach, -0.28));
  const middleOfFan = center();
  const depthSign = Math.sign(landmark(left, 12).z - left.bones[10].getWorldPosition(new THREE.Vector3()).z) || 1;
  for (const [i, tip] of [8, 12, 16].entries()) {
    const target = middleOfFan.clone().addScaledVector(direction, (1 - i) * spacing);
    const pivot = left.bones[tip - 2].getWorldPosition(new THREE.Vector3());
    const offset = landmark(left, tip).sub(pivot);
    const length = offset.length();
    const projected = target.sub(pivot).setZ(0);
    if (projected.lengthSq() > length ** 2) projected.setLength(length * 0.999);
    // Pertahankan panjang ruas saat menyamakan jarak ujung jari di layar.
    const depth = Math.sqrt(Math.max(0, length ** 2 - projected.lengthSq()));
    projected.z = depthSign * depth;
    aimTip(left, tip, pivot.add(projected));
  }
}

function alignPhoto(right, left, frame, pose) {
  const active = [right, left].filter((rig) => rig.group.visible);
  for (const rig of active) {
    // Z menekuk di pergelangan. Putar lengan bawah dan pertahankan
    // orientasi dunia tulang telapak dan semua jari.
    if (frame.letter === 'Z') {
      const wrist = rig.bones[0];
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -1.25);
      const undo = wrist.quaternion.clone().invert().multiply(turn.clone().invert()).multiply(wrist.quaternion);
      wrist.quaternion.premultiply(turn);
      for (const child of wrist.children) {
        if (child.isBone) child.quaternion.premultiply(undo);
      }
    }
    rig.group.updateMatrixWorld(true);
    // MediaPipe 0 adalah pergelangan, bukan pangkal lengan bawah GLB.
    const wrist = rig.bones[9].getWorldPosition(new THREE.Vector3());
    rig.group.position.add(rig.group.position.clone().sub(wrist));
    rig.group.position.z = 0;
    rig.group.updateMatrixWorld(true);
  }
  shapePhotoHands(right, left, pose, frame.letter);
  if ('OR'.includes(frame.letter) && right.group.visible) {
    const finger = frame.letter === 'R' ? 12 : 8;
    const midpoint = landmark(right, 4).lerp(landmark(right, finger), 0.5);
    aimTip(right, 4, midpoint);
    aimTip(right, finger, midpoint);
  }
  if (active.length === 2) {
    const pairs = CONTACTS[frame.letter];
    if (frame.letter === 'B') {
      alignB(right, left);
    } else if (frame.letter === 'Q') {
      const ring = landmark(right, 6).lerp(landmark(right, 3), 0.5);
      alignContact(right, left, ring, landmark(left, 8));
    } else if (frame.letter === 'F') {
      // Telunjuk tegak menyilang di belakang pangkal dua jari, ujungnya muncul di atas.
      const fork = landmark(right, 5).lerp(landmark(right, 9), 0.5)
        .lerp(landmark(right, 6).lerp(landmark(right, 10), 0.5), 0.6);
      alignContact(right, left, fork, landmark(left, 5).lerp(landmark(left, 8), 0.55));
    } else if (frame.letter === 'K') {
      // Punggung kait menempel di sisi telunjuk tegak, bukan di ujungnya.
      alignContact(right, left, landmark(right, 7),
        landmark(left, 5).lerp(landmark(left, 6), 0.8).add(new THREE.Vector3(-0.17, 0, 0)));
    } else if (frame.letter === 'T') {
      // Ujung telunjuk tegak menopang telunjuk mendatar dari bawah.
      alignContact(right, left, landmark(right, 8),
        landmark(left, 6).lerp(landmark(left, 8), 0.3).add(new THREE.Vector3(0, -0.07, 0)));
    } else if ('MN'.includes(frame.letter)) {
      // Dua/tiga ujung jari bertumpu pada permukaan tengah telapak.
      const palm = left.bones[9].getWorldPosition(new THREE.Vector3()).lerp(landmark(left, 9), 0.56);
      const tips = landmark(right, 8).lerp(landmark(right, 12), 0.5);
      if (frame.letter === 'M') tips.lerp(landmark(right, 16), 1 / 3);
      const delta = palm.sub(tips).multiplyScalar(0.5);
      delta.z = 0;
      right.group.position.add(delta);
      left.group.position.sub(delta);
    } else if (pairs) {
      const delta = new THREE.Vector3();
      for (const [a, b] of pairs) delta.add(landmark(left, b).sub(landmark(right, a)));
      delta.z = 0;
      delta.multiplyScalar(0.5 / pairs.length);
      right.group.position.add(delta);
      left.group.position.sub(delta);
    }
    separateHands(right, left, frame);
  }
  for (const rig of active) rig.group.position.y -= (frame.release || 0) * 0.25;
}


/** Kotak pembatas semua sendi kedua tangan di seluruh frame (rig dipose ulang per frame). */
export function jointBounds(rigRight, rigLeft, frames) {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  const measured = new Set();
  for (const frame of frames) {
    if (frame.photo && rigRight.isGlb && rigLeft.isGlb) {
      const key = frame.letter + ':' + frame.photo;
      if (measured.has(key)) continue;
      measured.add(key);
      applyFrame(rigRight, rigLeft, { ...frame, release: 0 });
      for (const rig of [rigRight, rigLeft]) {
        if (!rig.group.visible) continue;
        rig.group.updateMatrixWorld(true);
        for (const mesh of rig.meshParts) {
          mesh.skeleton.update();
          box.expandByObject(mesh, true);
        }
      }
      continue;
    }
    if (!applyFrame(rigRight, rigLeft, frame)) continue;
    for (const rig of [rigRight, rigLeft]) {
      if (!rig.group.visible) continue;
      rig.group.updateMatrixWorld(true);
      for (const bone of rig.bones) box.expandByPoint(bone.getWorldPosition(p));
    }
  }
  if (box.isEmpty()) return null;
  if (measured.size) {
    box.min.y -= 0.25; // penurunan saat transisi
    return box;
  }
  return box.expandByScalar(FINGER_PAD);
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
    rig.group.position.z = rawZ * HAND_SCALE;
  };
  if (pose.right) place(rigRight, pose.right, rawZRight);
  if (pose.left) place(rigLeft, pose.left, rawZLeft);

  rigRight.group.visible = Boolean(pose.right);
  rigLeft.group.visible = Boolean(pose.left);
  if (frame.photo && rigRight.isGlb && rigLeft.isGlb) alignPhoto(rigRight, rigLeft, frame, pose);
  return { pose, rawZRight, rawZLeft };
}
