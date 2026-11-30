/**
 * player.js
 *
 * Pemutar urutan fingerspelling. Murni mengatur waktu dan transisi pose;
 * tidak tahu apa-apa soal geometri mesh.
 *
 * Transisi antar huruf memakai slerp quaternion dengan durasi 150 ms
 * (SLERP_MS), lalu ditahan selama HOLD_MS sebelum huruf berikutnya.
 *
 * Semua pose berasal dari data (getLetterPose), tidak ada pose hardcode.
 */
import * as THREE from 'three';
import { getLetterPose } from './retarget.js';

export const SLERP_MS = 150;
export const HOLD_MS = 600;

const ZERO_Q = new THREE.Quaternion();

/** Pose kosong untuk tangan yang tidak dipakai huruf tersebut. */
function emptyPose() {
  return {
    quats: new Array(21).fill(null).map(() => ZERO_Q.clone()),
    wrist: new THREE.Vector3(),
    offset: new THREE.Vector3(),
  };
}

export class SequencePlayer {
  /**
   * @param {object} opts
   * @param {object} opts.bundle         bundle keypoint
   * @param {(pose: object) => void} opts.onPose  dipanggil tiap tick dengan pose aktif
   * @param {(msg: string, level?: string) => void} [opts.onMessage]
   * @param {(info: {letter: string|null, index: number, total: number}) => void} [opts.onStep]
   */
  constructor({ bundle, onPose, onMessage, onStep }) {
    this.bundle = bundle;
    this.onPose = onPose;
    this.onMessage = onMessage || (() => {});
    this.onStep = onStep || (() => {});

    this.speed = 1;
    this.playing = false;

    this.steps = [];       // daftar huruf valid yang akan dimainkan
    this.index = 0;
    this.elapsed = 0;      // ms di dalam langkah sekarang
    this.phase = 'idle';   // 'slerp' | 'hold' | 'idle'

    this.fromPose = null;  // pose di awal transisi
    this.toPose = null;    // pose tujuan
  }

  setSpeed(x) {
    const v = Number(x);
    if (Number.isFinite(v) && v > 0) this.speed = v;
  }

  /**
   * Mulai memutar rangkaian huruf dari sebuah kata.
   * Huruf yang tidak ada di dataset dilewati dengan pesan, tidak crash.
   * @param {string} word
   */
  playSequence(word) {
    const raw = String(word ?? '');
    const letters = raw.toUpperCase().replace(/[^A-Z]/g, '').split('');

    if (!letters.length) {
      this.onMessage(`"${raw}" tidak mengandung huruf A-Z`, 'warn');
      return [];
    }

    const steps = [];
    const skipped = [];

    for (const letter of letters) {
      const pose = getLetterPose(this.bundle, letter);
      if (!pose) { skipped.push(letter); continue; }
      if (pose.missing?.length) {
        this.onMessage(`Huruf ${letter}: tangan ${pose.missing.join(' & ')} tidak ada di dataset — tetap dimainkan satu tangan`, 'warn');
      }
      steps.push({ letter, pose });
    }

    if (skipped.length) {
      this.onMessage(`Dilewati (tidak ada di dataset): ${skipped.join(', ')}`, 'warn');
    }
    if (!steps.length) {
      this.onMessage('Tidak ada huruf yang bisa dimainkan', 'err');
      return [];
    }

    this.steps = steps;
    this.index = 0;
    this.elapsed = 0;
    this.playing = true;

    // Mulai dari pose diam (netral), lalu slerp ke huruf pertama.
    this.fromPose = { right: emptyPose(), left: emptyPose() };
    this.toPose = this.steps[0].pose;
    this.phase = 'slerp';

    this.onStep({ letter: this.steps[0].letter, index: 0, total: this.steps.length });
    this.onMessage(`Memutar ${steps.map((s) => s.letter).join('')} (${steps.length} huruf)`, 'ok');

    this.emitPose(0);
    return steps;
  }

  play() {
    if (!this.steps.length) { this.onMessage('Belum ada rangkaian. Isi kata lalu Play.', 'warn'); return; }
    this.playing = true;
  }

  pause() {
    this.playing = false;
  }

  stop() {
    this.playing = false;
    this.phase = 'idle';
    this.steps = [];
    this.index = 0;
    this.elapsed = 0;
    this.fromPose = null;
    this.toPose = null;
    this.onStep({ letter: null, index: 0, total: 0 });
    this.onPose({ right: emptyPose(), left: emptyPose(), letter: null });
  }

  get isPlaying() { return this.playing; }

  /**
   * Majukan waktu. Dipanggil tiap frame dengan delta ms nyata.
   * @param {number} deltaMs
   */
  update(deltaMs) {
    if (!this.playing || this.phase === 'idle' || !this.steps.length) return;

    this.elapsed += deltaMs * this.speed;

    if (this.phase === 'slerp') {
      const t = Math.min(1, this.elapsed / SLERP_MS);
      this.emitPose(t);
      if (t >= 1) {
        this.phase = 'hold';
        this.elapsed = 0;
      }
      return;
    }

    if (this.phase === 'hold') {
      this.emitPose(1);
      if (this.elapsed >= HOLD_MS) {
        this.advance();
      }
    }
  }

  advance() {
    this.index += 1;
    if (this.index >= this.steps.length) {
      // Selesai: tetap menampilkan huruf terakhir.
      this.playing = false;
      this.phase = 'idle';
      this.onMessage('Selesai', 'ok');
      return;
    }

    this.fromPose = this.steps[this.index - 1].pose;
    this.toPose = this.steps[this.index].pose;
    this.phase = 'slerp';
    this.elapsed = 0;

    this.onStep({
      letter: this.steps[this.index].letter,
      index: this.index,
      total: this.steps.length,
    });
  }

  /**
   * Emit pose hasil interpolasi. t=0 → fromPose, t=1 → toPose.
   * Tangan yang tidak ada di salah satu sisi dipegang diam (tidak melompat).
   */
  emitPose(t) {
    const eased = t * t * (3 - 2 * t); // smoothstep
    const right = blendHand(this.fromPose?.right, this.toPose?.right, eased);
    const left = blendHand(this.fromPose?.left, this.toPose?.left, eased);
    this.onPose({ right, left, letter: this.steps[this.index]?.letter ?? null });
  }
}

/**
 * Slerp dua pose tangan. Kalau salah satu sisi kosong, pakai sisi yang ada
 * (tangan muncul/hilang tanpa rotasi liar).
 */
function blendHand(from, to, t) {
  const a = from || to;
  const b = to || from;
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;

  const quats = a.quats.map((qa, i) => qa.clone().slerp(b.quats[i], t));
  const wrist = a.wrist.clone().lerp(b.wrist, t);
  const offset = a.offset.clone().lerp(b.offset, t);
  return { quats, wrist, offset };
}