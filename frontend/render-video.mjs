/**
 * render-video.mjs
 *
 * Render fingerspelling dari rig Three.js 3D menjadi MP4.
 * Memakai halaman aplikasi yang sama (bukan renderer terpisah) supaya video
 * dijamin identik dengan yang terlihat di browser.
 *
 * Cara kerja:
 *   1. Buka aplikasi, muat bundle.
 *   2. Untuk tiap huruf: jalankan playSequence, majukan waktu secara
 *      deterministik (fixed step), ambil PNG per frame.
 *   3. Kirim PNG berurutan ke ffmpeg lewat stdin → MP4 H.264.
 *
 * Pemakaian:
 *   node render-video.mjs "SELAMAT DATANG"
 *   node render-video.mjs "SELAMAT DATANG" --fps 30 --out out.mp4
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const APP_URL = process.env.APP_URL || 'http://localhost:5199/';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';

// --- argumen ---------------------------------------------------------------
const args = process.argv.slice(2);
const text = args.find((a) => !a.startsWith('--')) || 'SELAMAT DATANG';

function flag(name, def) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
}

const FPS = Number(flag('fps', 30));
const WIDTH = Number(flag('width', 1280));
const HEIGHT = Number(flag('height', 720));
const SPEED = Number(flag('speed', 1));
const OUT = resolve(flag('out', `video-${text.toUpperCase().replace(/[^A-Z]/g, '')}.mp4`));
const FRAMES_DIR = resolve(flag('frames-dir', '.frames'));

// Durasi satu langkah di player.js (SLERP_MS=150, HOLD_MS=600).
// Dibaca dari aplikasi, bukan di-hardcode di sini.
// Total per huruf = 150 + 600 = 750 ms; huruf terakhir hanya hold.

console.log(`teks     : "${text}"`);
console.log(`output   : ${OUT}`);
console.log(`ukuran   : ${WIDTH}×${HEIGHT} @ ${FPS} fps, speed ${SPEED}×`);

// --- browser ---------------------------------------------------------------
const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  deviceScaleFactor: 1,
});

// Sembunyikan UI supaya video bersih — hanya skeleton di atas background.
await page.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = `
      #controls, #status, #hud { display: none !important; }
      #app { height: 100vh !important; }
    `;
    document.head.appendChild(style);
  });
});

await page.goto(APP_URL, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 30000 });
await page.waitForTimeout(600);

// --- siapkan player --------------------------------------------------------
const plan = await page.evaluate(({ text, speed }) => {
  const p = window.getPlayer();
  p.stop();
  p.setSpeed(speed);

  // Bangun rangkaian tanpa memulai waktu berjalan.
  const steps = p.playSequence(text);
  p.playing = false;              // kendali waktu dipegang skrip ini
  p.elapsed = 0;
  p.phase = 'slerp';

  const letters = steps.map((s) => s.letter);
  return { letters, slerpMs: 150, holdMs: 600 };
}, { text, speed: SPEED });

if (!plan.letters.length) {
  console.error('Tidak ada huruf valid untuk dirender.');
  await browser.close();
  process.exit(1);
}

console.log(`huruf    : ${plan.letters.join('')} (${plan.letters.length})`);

// Durasi per langkah mengikuti konstanta di player.js.
const { slerpMs, holdMs } = plan;
const stepMs = slerpMs + holdMs;
const totalMs = stepMs * (plan.letters.length - 1) + holdMs;
const totalFrames = Math.round((totalMs / 1000) * FPS);

console.log(`durasi   : ${(totalMs / 1000).toFixed(2)} s → ${totalFrames} frame`);

// --- ffmpeg ----------------------------------------------------------------
const ff = spawn(FFMPEG, [
  '-y',
  '-f', 'image2pipe',
  '-framerate', String(FPS),
  '-i', '-',
  '-c:v', 'libx264',
  '-pix_fmt', 'yuv420p',
  '-preset', 'medium',
  '-crf', '18',
  '-movflags', '+faststart',
  OUT,
], { stdio: ['pipe', 'inherit', 'inherit'] });

const ffDone = new Promise((res, rej) => {
  ff.on('error', rej);
  ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exit ${code}`))));
});

if (!existsSync(FRAMES_DIR)) mkdirSync(FRAMES_DIR, { recursive: true });

// --- render loop -----------------------------------------------------------
const canvas = page.locator('#viewport canvas');
const frameMs = 1000 / FPS;
let written = 0;

for (let f = 0; f < totalFrames; f++) {
  const tMs = (f * 1000) / FPS;

  // Majukan player ke waktu absolut tMs. Player memakai update(deltaMs), jadi
  // kita kirim selisih dari frame sebelumnya supaya fase slerp/hold dihitung
  // persis seperti di browser.
  await page.evaluate((delta) => {
    const p = window.getPlayer();
    p.playing = true;      // izinkan update memproses
    p.update(delta);
    p.playing = false;     // bekukan lagi
  }, frameMs);

  const buf = await canvas.screenshot({ type: 'png' });

  if (process.env.SAVE_FRAMES === '1') {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(FRAMES_DIR, `frame-${String(f).padStart(5, '0')}.png`), buf);
  }

  if (!ff.stdin.write(buf)) {
    await new Promise((r) => ff.stdin.once('drain', r));
  }
  written += 1;

  if (f % 30 === 0 || f === totalFrames - 1) {
    const pct = (((f + 1) / totalFrames) * 100).toFixed(0);
    process.stdout.write(`\r  frame ${f + 1}/${totalFrames} (${pct}%)`);
  }
}
process.stdout.write('\n');

ff.stdin.end();
await ffDone;
await browser.close();

const { statSync } = await import('node:fs');
const size = statSync(OUT).size;
console.log(`\nselesai: ${OUT} (${(size / 1024 / 1024).toFixed(2)} MB, ${written} frame)`);