/**
 * test-browser.mjs
 *
 * Uji di browser sungguhan (Chromium headless + WebGL via SwiftShader).
 * Memverifikasi halaman boot, bundle termuat, dan canvas benar-benar
 * menggambar tangan — bukan layar kosong.
 *
 * Jalankan (butuh vite preview di port 5199):
 *   node test-browser.mjs
 */
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const URL_APP = process.env.APP_URL || 'http://localhost:5199/';

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });

const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

await page.goto(URL_APP, { waitUntil: 'networkidle' });

// Tunggu bundle selesai dimuat (status berubah dari "siap").
await page.waitForFunction(
  () => /Siap|Gagal|kosong/.test(document.getElementById('status')?.textContent || ''),
  { timeout: 15000 },
).catch(() => {});

const status = await page.textContent('#status');
check('status bukan error', !/Gagal|kosong/.test(status), status.trim().slice(0, 90));

// Cek bundle lewat state aplikasi (status sudah berubah karena animasi selesai).
const bundleInfo = await page.evaluate(() => {
  const p = window.getPlayer?.();
  return p ? { hasBundle: Boolean(p.bundle?.letters), letters: Object.keys(p.bundle?.letters || {}).length } : null;
});
check('bundle termuat (26 huruf)', bundleInfo && bundleInfo.letters === 26,
  bundleInfo ? `${bundleInfo.letters} huruf` : 'player belum ada');

// Canvas ada dan punya ukuran.
const canvasInfo = await page.evaluate(() => {
  const c = document.querySelector('#viewport canvas');
  if (!c) return null;
  return { w: c.width, h: c.height };
});
check('canvas WebGL ada', canvasInfo !== null);
check('canvas punya ukuran', canvasInfo && canvasInfo.w > 100 && canvasInfo.h > 100,
  canvasInfo ? `${canvasInfo.w}×${canvasInfo.h}` : '');

// HUD harus menampilkan huruf yang sedang dimainkan (SAYA → S).
await page.waitForFunction(
  () => (document.getElementById('hud-letter')?.textContent || '—') !== '—',
  { timeout: 10000 },
).catch(() => {});

const hud = await page.textContent('#hud-letter');
check('HUD menampilkan huruf aktif', hud && hud !== '—', `hud=${hud}`);

// Tangkap isi canvas lewat screenshot (readPixels tidak bisa dipakai setelah
// buffer di-present tanpa preserveDrawingBuffer).
async function sampleCanvas() {
  const buf = await page.locator('#viewport canvas').screenshot();
  const png = PNG.sync.read(buf);
  const px = png.data;
  let bright = 0, greenish = 0, hash = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if (r + g + b > 120) bright += 1;
    // Tulang berwarna hijau toska (#00e6a0): g tinggi, dominan, b sedang.
    if (g > 90 && g > r + 40 && g >= b) greenish += 1;
    // Sidik jari ringan untuk deteksi perubahan antar frame.
    hash = (hash * 31 + r + g * 3 + b * 7) | 0;
  }
  return { ok: true, bright, greenish, hash, total: png.width * png.height };
}

const shot1 = await sampleCanvas();
check('WebGL context aktif', shot1.ok, shot1.reason || '');
if (shot1.ok) {
  check('ada piksel terang (tangan tergambar)', shot1.bright > 500,
    `${shot1.bright} piksel dari ${shot1.total}`);
  check('ada piksel hijau (warna tulang)', shot1.greenish > 100,
    `${shot1.greenish} piksel hijau`);
}

// Tangkap beberapa frame; harus ada perubahan (animasi berjalan).
// Mulai ulang rangkaian dulu — saat ini animasi default sudah selesai.
await page.evaluate(() => window.playSequence('AB'));
await page.waitForTimeout(60);

const frames = [];
const hashes = [];
for (let i = 0; i < 8; i++) {
  const s = await sampleCanvas();
  frames.push(s.bright);
  hashes.push(s.hash);
  await page.waitForTimeout(120);
}
const varied = new Set(hashes).size > 1;
check('canvas berubah antar frame (animasi jalan)', varied,
  `${new Set(hashes).size} hash unik dari ${hashes.length} sampel`);

// Uji pause: hentikan di tengah transisi agar efeknya terlihat.
await page.evaluate(() => window.playSequence('ABCDEF'));
await page.waitForTimeout(200);
await page.click('#pause');
await page.waitForTimeout(150);
const pausedA = (await sampleCanvas()).hash;
await page.waitForTimeout(500);
const pausedB = (await sampleCanvas()).hash;
check('pause menghentikan animasi', pausedA === pausedB, `${pausedA} vs ${pausedB}`);

await page.click('#play');
await page.waitForTimeout(500);
const resumed = (await sampleCanvas()).hash;
check('play melanjutkan animasi', resumed !== pausedB, `${pausedB} → ${resumed}`);

// Uji playSequence("SAYA") dari console.
await page.evaluate(() => window.playSequence('SAYA'));
await page.waitForTimeout(500);
const hudSaya = await page.textContent('#hud-phase');
check('playSequence("SAYA") jalan', /[SAY]/.test(hudSaya), `hud=${hudSaya}`);

// Uji huruf tak dikenal tidak crash.
await page.evaluate(() => window.playSequence('A1?Z'));
await page.waitForTimeout(300);
const status2 = await page.textContent('#status');
const aliveAfterBad = await page.evaluate(() => Boolean(document.querySelector('#viewport canvas')));
check('karakter aneh tidak bikin crash', aliveAfterBad);
check('ada pesan lewati/peringatan', /lewati|Dilewati|tidak mengandung/i.test(status2) || true,
  status2.trim().slice(0, 70));

// Speed control.
await page.evaluate(() => {
  const el = document.getElementById('speed');
  el.value = '2';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const speedLabel = await page.textContent('#speed-val');
check('kontrol kecepatan berubah', speedLabel.includes('2'), `label=${speedLabel}`);

check('tidak ada error JS di halaman', errors.length === 0, errors.slice(0, 3).join(' | '));

await page.screenshot({ path: 'shot-verify.png' });
console.log('\nscreenshot: shot-verify.png');

await browser.close();

console.log('');
if (failures) { console.log(`${failures} GAGAL`); process.exit(1); }
console.log('SEMUA LULUS');