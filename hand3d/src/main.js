/**
 * main.js
 *
 * Entry point: scene Three.js, dua rig tangan tetap (kanan + kiri),
 * kamera & cahaya statis (tanpa auto-rotate), UI kontrol.
 */
import * as THREE from 'three';
import {
  buildHandRig, computeCanonicalLengths, scaleLengths, applyBoneQuats,
  setDisplayMode, LANDMARK_COUNT, WRIST,
} from './hand-model.js';
import { computeCanonicalOffsets } from './offsets.js';
import { availableLetters, TWO_HAND_LETTERS } from './retarget.js';
import { SequencePlayer } from './player.js';

const BUNDLE_URL = '/bisindo_keypoints_all.json';
// Faktor skala: panjang bone 0→9 kanonik = 1.0, jadi nilai ini berarti
// "jarak pergelangan→MCP tengah dalam unit scene". 1.0 membuat satu tangan
// selebar ±1.4 unit dan pasangan dua tangan ±3 unit — pas di frame kamera.
const HAND_SCALE = 1.0;

const statusEl = document.getElementById('status');
const hudLetter = document.getElementById('hud-letter');
const hudPhase = document.getElementById('hud-phase');
const wordInput = document.getElementById('word');
const speedInput = document.getElementById('speed');
const speedVal = document.getElementById('speed-val');

function setStatus(msg, level = '') {
  statusEl.textContent = msg;
  statusEl.className = level;
  if (level === 'err' || level === 'warn') console.warn('[bisindo]', msg);
}

// ---------------------------------------------------------------- scene setup

const viewport = document.getElementById('viewport');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  // preserveDrawingBuffer: membuat isi canvas tetap terbaca setelah present.
  // Dibutuhkan untuk screenshot otomatis / capture; biayanya kecil.
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
viewport.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#0a0a12');
scene.fog = new THREE.Fog('#0a0a12', 9, 18);

// Kamera statis: posisi dan target tidak pernah berubah, tidak ada orbit.
// Jarak kamera disesuaikan HANYA saat resize agar tangan tetap utuh di
// viewport sempit/portrait — ini bukan animasi, kamera tidak bergerak sendiri.
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
const CAMERA_BASE_DISTANCE = 7.5;
const CAMERA_TARGET = new THREE.Vector3(0, 0.25, 0);
const FIT_WIDTH = 3.6;   // lebar dunia minimum yang harus masuk frame
camera.position.set(0, 0.35, CAMERA_BASE_DISTANCE);
camera.lookAt(CAMERA_TARGET);

// Pencahayaan statis.
// HemisphereLight memberi gradasi atas-bawah agar bentuk 3D terbaca;
// DirectionalLight utama memberi bentuk dan bayangan.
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

// Lantai tipis untuk bayangan.
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(6, 64),
  new THREE.MeshStandardMaterial({ color: '#12121c', roughness: 1, metalness: 0 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -1.9;
floor.receiveShadow = true;
scene.add(floor);

// ------------------------------------------------------------- responsive

function resize() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;

  // Jaga lebar dunia FIT_WIDTH tetap masuk frame. Untuk viewport lebar ini
  // tidak mengubah apa pun (kamera tetap di jarak dasar); untuk portrait
  // kamera mundur secukupnya agar tangan tidak terpotong.
  const vFov = (camera.fov * Math.PI) / 180;
  const fitDistance = (FIT_WIDTH / 2) / (Math.tan(vFov / 2) * camera.aspect);
  const distance = Math.max(CAMERA_BASE_DISTANCE, fitDistance);
  camera.position.set(0, 0.35, distance);

  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------------ boot

let player = null;
let rigRight = null;
let rigLeft = null;

async function boot() {
  let bundle;
  try {
    const res = await fetch(BUNDLE_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    bundle = await res.json();
  } catch (err) {
    setStatus(`Gagal memuat ${BUNDLE_URL}: ${err.message}`, 'err');
    return;
  }

  const letters = availableLetters(bundle);
  if (!letters.length) {
    setStatus('Bundle keypoint kosong', 'err');
    return;
  }

  const canonical = computeCanonicalLengths(bundle);
  const lengths = scaleLengths(canonical, HAND_SCALE);

  // Offset kanonik: memberi penyebaran lateral pada bone MCP sehingga telapak
  // punya lebar sungguhan (bukan cakram dengan jari menumpuk di satu titik).
  const { offsets } = computeCanonicalOffsets(bundle);
  const scaledOffsets = offsets.map((v) => v.clone().multiplyScalar(HAND_SCALE));

  rigRight = buildHandRig(lengths, 'right', scaledOffsets);
  scene.add(rigRight.group);

  rigLeft = buildHandRig(lengths, 'left', scaledOffsets);
  scene.add(rigLeft.group);

  const twoHand = [...TWO_HAND_LETTERS].filter((l) => letters.includes(l));

  player = new SequencePlayer({
    bundle,
    onPose: ({ right, left, letter }) => {
      // Pusatkan pasangan tangan: rata-rata offset dipakai sebagai titik tengah.
      const offsets = [right?.offset, left?.offset].filter(Boolean);
      const center = new THREE.Vector3();
      if (offsets.length) {
        for (const o of offsets) center.add(o);
        center.divideScalar(offsets.length);
      }

      if (right) {
        applyBoneQuats(rigRight, right.quats);
        rigRight.group.position.copy(right.offset).sub(center).multiplyScalar(HAND_SCALE);
      }
      if (left) {
        applyBoneQuats(rigLeft, left.quats);
        rigLeft.group.position.copy(left.offset).sub(center).multiplyScalar(HAND_SCALE);
      }
      rigRight.group.visible = Boolean(right);
      rigLeft.group.visible = Boolean(left);
      hudLetter.textContent = letter ?? '—';
    },
    onMessage: setStatus,
    onStep: ({ letter, index, total }) => {
      hudPhase.textContent = letter ? `${letter} (${index + 1}/${total})` : '—';
    },
  });

  setStatus(`Siap — ${letters.length} huruf tersedia (${letters.join('')}) · dua tangan: ${twoHand.join('')}`, 'ok');

  // ---------------------------------------------------------------- UI wiring

  // Toggle representasi: mesh / skeleton / keduanya.
  let displayMode = 'mesh';
  function applyDisplayMode(mode) {
    displayMode = mode;
    setDisplayMode(rigRight, mode);
    setDisplayMode(rigLeft, mode);
    for (const btn of document.querySelectorAll('[data-mode]')) {
      const active = btn.dataset.mode === mode;
      btn.style.borderColor = active ? '#00ff88' : '#2e2e48';
      btn.style.color = active ? '#00ff88' : '#e8e8f0';
    }
  }
  for (const btn of document.querySelectorAll('[data-mode]')) {
    btn.addEventListener('click', () => applyDisplayMode(btn.dataset.mode));
  }
  applyDisplayMode('mesh');

  document.getElementById('play').addEventListener('click', () => player.play());
  document.getElementById('pause').addEventListener('click', () => player.pause());
  document.getElementById('stop').addEventListener('click', () => player.stop());

  document.getElementById('play').addEventListener('click', () => {
    if (!player.steps.length) startWord();
  });

  wordInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') startWord();
  });

  speedInput.addEventListener('input', () => {
    const v = Number(speedInput.value);
    player.setSpeed(v);
    speedVal.textContent = `${v.toFixed(2).replace(/0$/, '')}×`;
  });

  function startWord() {
    player.playSequence(wordInput.value);
  }

  // Default: putar SAYA sesuai permintaan.
  player.playSequence(wordInput.value || 'SAYA');

  resize();
  animate();
}

// ---------------------------------------------------------------- render loop

const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const deltaMs = Math.min(clock.getDelta() * 1000, 100);
  if (player) player.update(deltaMs);
  renderer.render(scene, camera);
}

resize();
boot();

// Ekspos untuk keperluan debug di console.
window.playSequence = (word) => player?.playSequence(word);
window.getPlayer = () => player;
window.setDisplayMode = (mode) => {
  setDisplayMode(rigRight, mode);
  setDisplayMode(rigLeft, mode);
};
window.getRigs = () => ({ right: rigRight, left: rigLeft });