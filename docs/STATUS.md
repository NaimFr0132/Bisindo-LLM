# Status kerja — hand3d (BISINDO 3D)

Terakhir diperbarui: 2026-11-30 (Senin)

## Status: GLB mesh baru terpasang (44k tri, lengan bawah, jempol panjang)

Proyek React + Three.js + Vite di `frontend/` — model tangan 3D dari
`assets/hand3d/source/Tangan 2.blend` diekspor ke
`assets/hand3d/models/hand.glb` dan dimuat di Three.js.

Lihat juga `RENCANA-LLM.md` — rencana LLM (ditunda).

## Checkpoint GLB mesh baru (2026-11-30)

Mesh dirapikan di Blender (weight limit 4, decimate 145k→44k tri, lengan bawah
13 cm, jempol dipanjangkan), lalu diekspor ulang dan dipasang.

### Ekspor
- `scripts/export-glb-v2.py` (baru) — memaksa **frame 1** sebelum ekspor.
  Ini penting: `.blend` tersimpan di frame 233, dan di frame itu objek armature
  punya rotasi (90°, 0, ±90°) dari animasi tepuk. Tanpa paksa frame 1, rotasi
  itu ikut terekspor dan tangan jadi jungkir.
- Terukur per frame (Rig.L):
  ```
  frame    rotasi objek        lokasi              pose deviasi bone
    1      (0°, 0°, 0°)        (0.09, 0, 0)         0      ← rest bersih
  100      (0°, 0°, 0°)        (0.09, 0, 0)        16      ← jari berpose
  233      (90°, 0°, −90°)     (0.12107, 0, 0.06)   0      ← tercemar animasi
  260      (90°, 0°, 90°)      (0.04727, 0, 0.06)   0      ← tercemar animasi
  ```
- `scripts/validate-glb.mjs` (baru) — cek kontrak GLB ↔ `glb-hand.js`:
  rotasi node akar identitas, 21 bone per sisi, maks 4 influence, jumlah bobot 1.
- Hasil: `VALIDATE_OK`, 3.31 MB (dari 11.73 MB), 100.334 segitiga,
  50.831 vertex, 12 primitive.
- `public/hand.prev.glb` disimpan sebagai cadangan sebelum penimpaan.

### Kamera
- `FIT_WIDTH` 4.0 → **6.4** di `src/main.js`. Lengan bawah membuat bbox huruf A
  melebar ke x −1.40..+3.02. Karena kamera menargetkan x=0, sisi kanan butuh
  2 × 3.02 ditambah margin.
- `scene.fog` 9→18 diganti **14→30**. Di viewport portrait kamera mundur sampai
  ~13 unit; dengan fog lama tangan memudar ke warna latar dan terdeteksi
  "hilang" (30 piksel kulit).

### Verifikasi
```
validate-glb.mjs    VALIDATE_OK
test-ab.mjs         SEMUA LULUS
test-all.mjs        SEMUA LULUS
test-browser.mjs    SEMUA LULUS
test-viewports.mjs  SEMUA LULUS  (6/6 viewport, tidak terpotong)
shot-all.mjs        26/26 tile berisi tangan
one-A.png / one-B.png  tangan tegak, lengan menempel, tidak terpotong
```

### Catatan jujur
- Solidify kuku **tidak** ikut terekspor (sama seperti GLB lama). Kalau mau
  kuku bertebal, tambahkan `--apply-modifiers` saat ekspor (+0,4 MB).
- Lengan bawah hanya 5 ring (82 vertex/ring) → muncul garis vertikal panjang
  di render. Perlu tambah 3–5 edge loop di Blender.
- Ada step/cuff di pergelangan (radius menyempit 39,5% lalu melebar 65,9% pada
  y≈−0.037). Sisa edge loop lama.
- Huruf B: ujung lengan menyentuh tepi bawah frame.

## Checkpoint GLB Blender (2026-11-29)

1. `scripts/export-glb.py` — ekspor `Rig.L`, `Rig.R`, `Skin.*`, `Nail *` dari
   `public/Tangan 2.blend` ke `public/hand.glb` (11.73 MB, 14 objek, rest pose).
2. `src/glb-hand.js` — memuat `hand.glb` via `GLTFLoader`, memetakan 21 bone
   Blender (termasuk fallback nama yang di-sanitize glTF seperti `WristL`),
   menghitung skala otomatis dari panjang `Middle.Metacarpal`, dan mengonversi
   quaternion dunia `retarget.js` ke ruang rest bone Blender (`offsetQuat`).
3. `src/main.js` — memuat `hand.glb` sebagai rig utama, mempertahankan
   `buildHandRig()` (`hand-model.js`) sebagai fallback jika GLB gagal dimuat.
4. Verifikasi visual & build (semua lulus):
   - `test-ab.mjs` LULUS, `test-all.mjs` LULUS, `test-browser.mjs` LULUS
   - `test-viewports.mjs` LULUS 6/6 viewport (termasuk hp-portrait 390×844)
   - `shot-all.mjs` 26/26 tile berisi tangan → `sheet-alphabet.png`
   - `one-A.png`, `one-B.png` — tangan Blender tampil, pose benar dan berbeda.

### Perbaikan lanjutan di sesi yang sama

5. **Bone MCP dikunci ke rest lokal** (`src/glb-hand.js`): bone 5/9/13/17 kini
   memakai `restLocal` relatif terhadap Wrist, bukan hasil retarget penuh.
   Menghilangkan twist telapak yang parah pada pose ekstrem (B, dst).
   Konsekuensi: pangkal jari mengikuti telapak, bukan arah MCP dari dataset —
   secara anatomis lebih benar untuk telapak yang mesh-nya kontinu.
6. **`test-browser.mjs`** — hapus assert "piksel hijau" (mesh sekarang warna
   kulit, bukan skeleton neon); rangkaian uji animasi diperpanjang `ABCDEF`
   agar tidak selesai sebelum sampling.
7. **`test-viewports.mjs`** — perbaiki `ReferenceError: green is not defined`
   (variabel lama) menjadi `skin`.
8. **`FIT_WIDTH` 3.6 → 4.0** — tangan tidak lagi terpotong tepi di hp-portrait
   390×844 (sebelumnya bbox x[0..387] dari 390).
9. **`shot-all.mjs`** — tidak lagi reload halaman 26×; satu halaman dipakai
   ulang (mencegah WebGL context habis + memuat GLB 11 MB berulang). Deteksi
   piksel diubah dari hijau skeleton ke warna kulit.

## Hasil uji terakhir (semua lulus)

```
test-ab.mjs         SEMUA LULUS   (A & B, 54 assert)
test-all.mjs        SEMUA LULUS   (26 huruf + SAYA + rangkaian penuh)
test-browser.mjs    SEMUA LULUS   (Chromium + WebGL nyata)
test-mesh.mjs       SEMUA LULUS   (16 kapsul, 20 bola sendi, 1 telapak)
test-mesh-pose.mjs  SEMUA LULUS   (mesh ikut berputar, geometri tidak dibuat ulang)
test-viewports.mjs  SEMUA LULUS   (6 viewport, deteksi piksel kulit)
shot-all.mjs        26/26 tile berisi tangan, tanpa pose rusak
```

Verifikasi visual:
- `one-A.png` — dua tangan, mengepal, ibu jari terjulur. Pose A benar.
- `shot-B.png` — tangan kiri jari terbuka, tangan kanan menekuk. Berbeda dari A.
- `sheet-alphabet.png` — contact sheet A–Z, semua tile berisi skeleton, tidak
  ada pose rusak atau tangan terpotong.

## Yang dikerjakan di sesi ini

1. Verifikasi visual `shot-B.png` — selesai, pose B benar dan berbeda dari A.
2. `shot-all.mjs` — contact sheet 26 huruf, plus deteksi otomatis tile kosong.
3. Investigasi tile kosong: awalnya diduga race render, ternyata **WebGL context
   lost** karena Chromium headless kehabisan context saat membuka banyak halaman.
   Diperbaiki di harness: satu halaman + reload + pemanasan + satu retry.
4. `renderer` diberi `preserveDrawingBuffer: true` agar screenshot andal.
5. `test-viewports.mjs` — 6 ukuran viewport. Menemukan bug nyata: di HP portrait
   390×671 tangan terpotong tepi kiri (x=0). Diperbaiki di `resize()`: jarak
   kamera menyesuaikan aspek agar lebar dunia `FIT_WIDTH` selalu masuk frame.
   Kamera tetap statis (tidak auto-rotate); penyesuaian hanya saat resize.
6. `README.md` — dokumentasi lengkap: cara jalan, arsitektur, normalisasi,
   transisi, daftar uji, asumsi eksplisit, batasan, troubleshooting.

### Sesi mesh (2026-11-28)

7. **Mesh tangan ditambahkan** — kapsul + bola sendi + telapak, satu material
   kulit `#e0ac8a` roughness 0.6. HemisphereLight ditambahkan.
8. **`src/offsets.js` (baru)** — bug nyata ditemukan: panjang tulang adalah
   skalar, jadi keempat MCP bertumpuk di x=0 dan telapak tampak seperti cakram
   dengan jari menonjol dari satu titik. Modul ini menurunkan vektor offset
   kanonik dari data, memberi lebar telapak sungguhan (telunjuk x=+0.26,
   kelingking x=−0.46).
9. **Bug MCP dobel tinggi** — bone MCP punya posisi offset DAN joint anak di
   `(0, len, 0)`. Diperbaiki: joint anak bone MCP di origin.
10. **Toggle tampilan** — tombol Mesh / Skeleton / Keduanya di UI, plus
    `setDisplayMode()` dan `window.setDisplayMode()`.
11. **Verifikasi numerik alignment** — selisih panjang kapsul vs bone = 0.0000,
    semua sumbu sejajar +Y, ujung kapsul berimpit dengan joint (0.0000 unit).
12. **Video mesh dirender** — `output/20261128_hand3d_mesh_SELAMATDATANG.mp4`,
    288 frame, 0.38 MB, terverifikasi mesh berkulit (bukan skeleton).
13. **`RENCANA-LLM.md` dilampiri** — diskusi mesh/skinning/SignLLM dicatat
    2026-11-28 12:46.

## Catatan penting untuk sesi berikutnya

- Jangan buka banyak halaman WebGL sekaligus di Chromium headless — context
  hilang diam-diam dan canvas jadi kosong tanpa error. Pakai pola di
  `shot-all.mjs` dan `shot-one.mjs`.
- Model vision bisa salah membaca screenshot (pernah melaporkan tile berisi
  padahal kosong, dan sebaliknya; pernah menilai pose A "salah" padahal data
  dataset memang begitu). Selalu konfirmasi dengan hitungan piksel
  (`PNG.sync.read`) atau cek gambar dataset asli sebelum menyimpulkan.
- **Huruf A BISINDO**: telunjuk dan ibu jari terjulur, tiga jari lain mengepal.
  Rasio numerik: telunjuk 2.05, tengah 0.95, manis 0.78, kelingking 0.84. Ini
  benar menurut dataset — jangan "perbaiki" jadi kepalan penuh.
- Server preview port 5199 harus dimatikan setelah uji:
  `Get-NetTCPConnection -LocalPort 5199 | Stop-Process`.

## Cara menjalankan

```bash
cd frontend
npm install
npm run dev
```

Uji ulang semuanya:

```bash
node test-ab.mjs
node test-all.mjs
npx vite build
npx vite preview --port 5199 --strictPort   # terminal terpisah
node test-browser.mjs
node test-viewports.mjs
node shot-all.mjs
```