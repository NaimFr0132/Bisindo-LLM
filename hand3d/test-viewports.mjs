/**
 * test-viewports.mjs
 *
 * Uji tampilan di berbagai ukuran viewport, termasuk sempit dan portrait.
 * Memastikan canvas menyesuaikan diri dan tangan tetap terlihat utuh
 * (tidak terpotong frame).
 *
 * Jalankan (butuh vite preview di port 5199):
 *   node test-viewports.mjs
 */
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';

const URL_APP = process.env.APP_URL || 'http://localhost:5199/';

const VIEWPORTS = [
  { name: 'desktop-lebar', width: 1600, height: 900 },
  { name: 'laptop', width: 1280, height: 800 },
  { name: 'tablet', width: 820, height: 1180 },
  { name: 'hp-portrait', width: 390, height: 844 },
  { name: 'hp-landscape', width: 844, height: 390 },
  { name: 'sempit', width: 320, height: 480 },
];

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});

let failures = 0;
function check(name, cond, detail = '') {
  const ok = Boolean(cond);
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`);
}

const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
// Pemanasan context.
await page.goto(URL_APP, { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 20000 });
await page.waitForTimeout(500);

for (const vp of VIEWPORTS) {
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.waitForTimeout(400);

  const info = await page.evaluate(() => {
    const c = document.querySelector('#viewport canvas');
    const v = document.getElementById('viewport');
    return {
      cw: c.width, ch: c.height,
      vw: v.clientWidth, vh: v.clientHeight,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      overflowY: document.documentElement.scrollHeight > window.innerHeight,
    };
  });

  // Canvas harus mengisi viewport.
  const fillsW = Math.abs(info.cw - info.vw) <= 2;
  const fillsH = Math.abs(info.ch - info.vh) <= 2;
  check(`${vp.name} (${vp.width}×${vp.height}): canvas mengisi viewport`,
    fillsW && fillsH,
    `canvas ${info.cw}×${info.ch} vs viewport ${info.vw}×${info.vh}`);

  check(`${vp.name}: tidak ada scrollbar`,
    !info.overflowX && !info.overflowY,
    `overflowX=${info.overflowX} overflowY=${info.overflowY}`);

  // Ambil screenshot dan pastikan tangan terlihat + tidak menyentuh tepi.
  // Default tampilan sekarang mesh (warna kulit), jadi yang dihitung adalah
  // piksel kulit — bukan hijau.
  await page.evaluate(() => {
    const p = window.getPlayer();
    p.playSequence('A');
    p.setSpeed(1);
  });
  await page.waitForFunction(() => window.getPlayer()?.phase === 'hold', { timeout: 6000 })
    .catch(() => {});
  await page.evaluate(() => window.getPlayer().pause());
  await page.evaluate(() => new Promise((r) => {
    requestAnimationFrame(() => requestAnimationFrame(r));
  }));
  await page.waitForTimeout(120);

  const buf = await page.locator('#viewport canvas').screenshot();
  const png = PNG.sync.read(buf);

  // Piksel kulit: r tinggi, dominan merah, b lebih rendah (warna #e0ac8a).
  let skin = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const r = png.data[i], g = png.data[i + 1], b = png.data[i + 2];
      if (r > 130 && r > g + 20 && g > b && b < 200) {
        skin += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  check(`${vp.name}: tangan tergambar`, skin > 400, `${skin} piksel kulit`);

  // Tangan tidak boleh menyentuh tepi (tanda terpotong).
  const margin = 4;
  const clipped = green > 0 && (
    minX <= margin || minY <= margin ||
    maxX >= png.width - 1 - margin || maxY >= png.height - 1 - margin
  );
  check(`${vp.name}: tangan tidak terpotong tepi`, !clipped,
    green ? `bbox x[${minX}..${maxX}] y[${minY}..${maxY}] dari ${png.width}×${png.height}` : '');

  await page.locator('#viewport canvas').screenshot({ path: `vp-${vp.name}.png` });
}

await browser.close();

console.log('');
if (failures) { console.log(`${failures} GAGAL`); process.exit(1); }
console.log('SEMUA LULUS');