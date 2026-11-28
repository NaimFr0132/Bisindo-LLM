/**
 * shot-one.mjs <huruf> [mode]
 *
 * Ambil satu tile huruf pada ukuran penuh untuk pemeriksaan visual.
 * mode: mesh (default) | lines | both
 *
 * Catatan: Chromium headless terbatas WebGL context. Skrip ini memakai satu
 * halaman dengan pemanasan sebelum capture pertama.
 *
 * Jalankan: node shot-one.mjs A
 *           node shot-one.mjs A both
 */
import { chromium } from 'playwright-core';

const letter = (process.argv[2] || 'A').toUpperCase();
const mode = process.argv[3] || 'mesh';
const URL_APP = process.env.APP_URL || 'http://localhost:5199/';

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });

// Pemanasan: context WebGL terbentuk sebelum capture.
await page.goto(URL_APP, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 20000 });
await page.waitForTimeout(600);

const glOk = await page.evaluate(() => {
  const c = document.querySelector('#viewport canvas');
  const gl = c.getContext('webgl2') || c.getContext('webgl');
  return gl ? !gl.isContextLost() : false;
});
if (!glOk) {
  console.error('WebGL context hilang, coba jalankan ulang.');
  await browser.close();
  process.exit(1);
}

await page.evaluate((m) => window.setDisplayMode(m), mode);

await page.evaluate((l) => {
  const p = window.getPlayer();
  p.playSequence(l);
  p.setSpeed(1);
}, letter);

await page.waitForFunction(() => window.getPlayer()?.phase === 'hold', { timeout: 6000 })
  .catch(() => {});
await page.evaluate(() => window.getPlayer().pause());
await page.evaluate(() => new Promise((r) => {
  requestAnimationFrame(() => requestAnimationFrame(r));
}));
await page.waitForTimeout(150);

const out = `one-${letter}${mode === 'mesh' ? '' : '-' + mode}.png`;
await page.locator('#viewport canvas').screenshot({ path: out });
console.log(out);

await browser.close();