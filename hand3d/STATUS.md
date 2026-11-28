# Status kerja — hand3d (BISINDO 3D)

Terakhir diperbarui: 2026-11-28 12:46 (Sabtu)

## Status: SELESAI + mesh tangan ditambahkan

Proyek Three.js + Vite di `D:/SEMPRO/BISINDO/hand3d/` — lengkap, teruji, dan
terdokumentasi di `README.md`.

Lihat juga `RENCANA-LLM.md` — rencana LLM (ditunda) plus lampiran diskusi
2026-11-28 tentang mesh, skinning, dan perbandingan dengan SignLLM.

## Hasil uji terakhir (semua lulus)

```
test-ab.mjs         SEMUA LULUS   (A & B, 54 assert)
test-all.mjs        SEMUA LULUS   (26 huruf + SAYA + rangkaian penuh)
test-browser.mjs    SEMUA LULUS   (Chromium + WebGL nyata)
test-mesh.mjs       SEMUA LULUS   (16 kapsul, 20 bola sendi, 1 telapak)
test-mesh-pose.mjs  SEMUA LULUS   (mesh ikut berputar, geometri tidak dibuat ulang)
test-viewports.mjs  perlu dijalankan ulang (deteksi piksel diubah ke warna kulit)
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
cd D:/SEMPRO/BISINDO/hand3d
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