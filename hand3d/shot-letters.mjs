/**
 * shot-letters.mjs
 *
 * Ambil screenshot pose A dan B untuk verifikasi visual bahwa pose
 * benar-benar berbeda dan berasal dari data.
 *
 * Jalankan (butuh vite preview di port 5199):
 *   node shot-letters.mjs
 */
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 900, height: 620 } });

await page.goto(process.env.APP_URL || 'http://localhost:5199/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => window.getPlayer?.()?.bundle, { timeout: 15000 });

for (const letter of ['A', 'B']) {
  // Putar satu huruf lalu hentikan setelah transisi selesai.
  await page.evaluate((l) => {
    const p = window.getPlayer();
    p.playSequence(l);
    p.setSpeed(1);
  }, letter);

  // Tunggu fase hold.
  await page.waitForFunction(
    () => window.getPlayer()?.phase === 'hold',
    { timeout: 5000 },
  );
  await page.evaluate(() => window.getPlayer().pause());
  await page.waitForTimeout(200);

  await page.locator('#viewport canvas').screenshot({ path: `shot-${letter}.png` });
  console.log(`shot-${letter}.png`);
}

await browser.close();