# frontend — halaman chat ISYARA

React + Vite. Halaman utamanya adalah chat (`src/AppChat.jsx`): pesan ke LLM, riwayat
percakapan dari backend, kartu video MP4 (putar di tempat / unduh), dan mode gelap.
Alur lengkap ada di README root.

## Jalankan

```bash
npm install
npm run dev          # http://localhost:5173, proxy /api /assets /storage ke backend :8000
npm run build        # dist/, lalu backend menyajikannya di http://127.0.0.1:8000/
```

Backend harus jalan lebih dulu (dari root repo): `npm run backend`.

`npm install` di folder ini juga wajib untuk render video, karena komposisi Remotion
(`apps/renderer/src/Isyara3D.jsx`) memakai modul 3D dari `src/` beserta `three` dari
`node_modules` di sini.

## File

```
src/
├── main.jsx                    # mount <AppChat />
├── AppChat.jsx                 # chat, riwayat, kartu video, tombol mode gelap
├── chat.css                    # gaya chat; mode gelap = html[data-theme='dark']
├── components/
│   ├── SettingsModal.jsx       # penyedia, model, API key (localStorage), Uji API
│   └── HandViewer.jsx          # viewer 3D interaktif (dipakai studio lama)
├── stage.js                    # panggung 3D bersama: kamera depan, lampu, applyFrame, jointBounds
├── retarget.js                 # keypoint → quaternion tulang, poseFromRawHands()
├── glb-hand.js                 # rig dari assets/hand3d/models/hand.glb
├── hand-model.js               # rig kapsul 21 tulang (cadangan)
├── offsets.js                  # offset kanonik telapak dari data
├── player.js                   # mesin waktu lokal (dipakai skrip uji)
├── App.jsx, styles.css         # studio 3D lama (tidak dimuat; lihat README root)
```

Skrip di root folder ini (`test-*.mjs`, `shot-*.mjs`, `render-video.mjs`) adalah alat uji
dan screenshot. `node test-all.mjs` memeriksa pose A–Z.

## Asumsi eksplisit

**Sistem koordinat.** MediaPipe: x ke kanan, y ke **bawah**, z makin negatif makin dekat
kamera. Three.js: y ke **atas**. Konversinya `tx = x`, `ty = -y`, `tz = -z`, tanpa pencerminan.

**Normalisasi.** Per tangan: origin = landmark 0, unit = jarak 0→9. Posisi tangan kedua
dihitung sebagai offset terhadap tangan acuan, supaya huruf dua tangan tidak menumpuk.
