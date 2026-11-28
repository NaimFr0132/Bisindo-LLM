/**
 * shot-all.mjs
 *
 * Screenshot seluruh alfabet A-Z menjadi satu contact sheet.
 *
 * Catatan lingkungan: Chromium headless (SwiftShader) terbatas jumlah WebGL
 * context-nya. Skrip ini memakai SATU halaman dan reload antar huruf, bukan
 * membuka halaman baru per huruf — kalau tidak, context bisa hilang dan
 * canvas jadi kosong tanpa error.
 *
 * Jalankan (butuh vite preview di port 5199):
 *   node shot-all.mjs
 */
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { writeFileSync } from 'node:fs';

const URL_APP = process.env.APP_URL || 'http://localhost:5199/';
const TILE_W = 420;
const TILE_H = 320;
const COLS = 6;
const GREEN_MIN = 400;   // di bawah ini dianggap tangan tidak tergambar

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});

const page = await browser.newPage({ viewport: { width: TILE_W, height: TILE_H } });

// Pemanasan: muat sekali dulu agar WebGL context terbentuk sebelum capture
// pertama. Tanpa ini huruf pertama bisa kena "context hilang".
await page.goto(URL_APP, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 20000 });
await page.waitForTimeout(600);

/** Muat ulang halaman lalu ambil satu tile huruf. */
async function captureLetter(letter) {
  await page.goto(URL_APP, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 20000 });

  const glAlive = await page.evaluate(() => {
    const c = document.querySelector('#viewport canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return gl ? !gl.isContextLost() : false;
  });
  if (!glAlive) return { letter, png: null, green: 0, reason: 'context hilang' };

  await page.evaluate(() => {
    const el = document.createElement('div');
    el.id = 'tile-label';
    el.style.cssText = `position:absolute;top:6px;left:10px;z-index:99;
      font:700 40px ui-monospace,monospace;color:#fff;
      text-shadow:0 0 12px #000,0 0 4px #000;pointer-events:none;`;
    document.getElementById('viewport').appendChild(el);
  });

  await page.evaluate((l) => {
    const p = window.getPlayer();
    p.playSequence(l);
    p.setSpeed(1);
  }, letter);

  await page.waitForFunction(() => window.getPlayer()?.phase === 'hold', { timeout: 6000 })
    .catch(() => {});
  await page.evaluate(() => window.getPlayer().pause());
  await page.evaluate((l) => { document.getElementById('tile-label').textContent = l; }, letter);

  // Dua animation frame + jeda kecil: pastikan canvas sudah digambar ulang
  // dengan pose huruf ini sebelum diambil.
  await page.evaluate(() => new Promise((r) => {
    requestAnimationFrame(() => requestAnimationFrame(r));
  }));
  await page.waitForTimeout(120);

  const buf = await page.locator('#viewport canvas').screenshot();
  const png = PNG.sync.read(buf);

  let green = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
    if (g > 90 && g > r + 40 && g >= b) green += 1;
  }
  return { letter, png, green };
}

const tiles = [];
for (const letter of LETTERS) {
  let t = await captureLetter(letter);
  if (!t.png || t.green <= GREEN_MIN) {
    // Satu percobaan ulang: context WebGL headless kadang belum siap.
    t = await captureLetter(letter);
  }
  tiles.push(t);
  process.stdout.write(t.green > GREEN_MIN ? letter : `${letter}(${t.reason || 'KOSONG'}) `);
}
console.log('');

await browser.close();

const blank = tiles.filter((t) => !t.png || t.green <= GREEN_MIN).map((t) => t.letter);
if (blank.length) console.log(`PERINGATAN tile kosong: ${blank.join(', ')}`);
else console.log('semua tile berisi tangan');

// Susun contact sheet.
const rows = Math.ceil(tiles.length / COLS);
const sheet = new PNG({ width: COLS * TILE_W, height: rows * TILE_H });

for (let i = 0; i < tiles.length; i++) {
  const t = tiles[i];
  const col = i % COLS;
  const row = Math.floor(i / COLS);
  const ox = col * TILE_W;
  const oy = row * TILE_H;

  if (t.png) {
    for (let y = 0; y < TILE_H; y++) {
      for (let x = 0; x < TILE_W; x++) {
        const si = (y * t.png.width + x) * 4;
        const di = ((oy + y) * sheet.width + (ox + x)) * 4;
        sheet.data[di] = t.png.data[si];
        sheet.data[di + 1] = t.png.data[si + 1];
        sheet.data[di + 2] = t.png.data[si + 2];
        sheet.data[di + 3] = 255;
      }
    }
  }

  // Garis pemisah tile.
  for (let x = 0; x < TILE_W; x++) {
    const di = (oy * sheet.width + ox + x) * 4;
    sheet.data[di] = 60; sheet.data[di + 1] = 60; sheet.data[di + 2] = 90; sheet.data[di + 3] = 255;
  }
  for (let y = 0; y < TILE_H; y++) {
    const di = ((oy + y) * sheet.width + ox) * 4;
    sheet.data[di] = 60; sheet.data[di + 1] = 60; sheet.data[di + 2] = 90; sheet.data[di + 3] = 255;
  }
}

writeFileSync('sheet-alphabet.png', PNG.sync.write(sheet));
console.log(`sheet-alphabet.png (${sheet.width}×${sheet.height}, ${tiles.length} huruf)`);