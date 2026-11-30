# frontend — frontend BISINDO 3D

React + Three.js. Menampilkan avatar tangan 3D dua sisi dan mengontrol gerakan
dari stream keypoint backend FastAPI. Satu model tangan tetap; pose hanya diatur
lewat rotasi 21 tulang, tidak ada mesh yang dibuat ulang per huruf.

## Jalankan

```bash
npm install
npm run dev          # http://localhost:5173, proxy ke backend :8000
npm run build        # dist/, lalu backend menyajikannya di :8000/
```

Backend harus jalan lebih dulu (dari root repo):

```bash
py -3.11 -m uvicorn backend.app:app --port 8000
```

## Panel

| Panel | File | Isi |
|---|---|---|
| Hand Viewer | `src/components/HandViewer.jsx` | scene Three.js, dua rig, kamera & cahaya statis |
| Hand Rig | `src/hand-model.js`, `src/glb-hand.js`, `src/retarget.js` | 21 landmark per tangan → quaternion tulang |
| Motion Controller | `src/App.jsx` | Play / Pause / Stop, kecepatan, mode tampilan |
| Depth Monitor | `src/components/HandViewer.jsx` | nilai Z + arah maju/mundur/stabil |
| Hand State | `src/components/HandViewer.jsx` | satu atau dua tangan, sudut wrist, sinkronisasi L/R |
| Session Recorder | `src/App.jsx` | rekam frame, replay, simpan JSON |
| Video Exporter | `src/App.jsx` | POST `/api/export-video` → MP4 |
| Pengaturan | `src/components/SettingsModal.jsx` | API key LLM, provider, model |

API key disimpan di `localStorage` (`bisindo_llm_settings`) dan bertahan sampai
tombol **Hapus API Key** ditekan.

## File

```
src/
├── main.jsx                    # mount React
├── App.jsx                     # state, WebSocket, panel, kontrol
├── styles.css
├── components/
│   ├── HandViewer.jsx          # scene + rig + telemetri
│   └── SettingsModal.jsx       # pengaturan API key LLM
├── hand-model.js               # rig kapsul 21 tulang (fallback)
├── glb-hand.js                 # rig dari assets/hand3d/models/hand.glb
├── retarget.js                 # keypoint → quaternion, poseFromRawHands()
├── offsets.js                  # offset kanonik telapak dari data
└── player.js                   # mesin waktu lokal (dipakai skrip uji)
```

## Asumsi eksplisit

**Sistem koordinat.** MediaPipe x ke kanan, y ke **bawah**, z makin negatif makin
dekat kamera. Three.js y ke **atas**. Konversi: `tx = x`, `ty = -y`, `tz = -z`,
tanpa pencerminan.

**Normalisasi.** Per tangan: origin = landmark 0, unit = jarak 0→9. Offset
pergelangan antar tangan dihitung terpisah agar dua tangan tidak menumpuk.

**Huruf satu tangan.** Di luar `ABDFGHKMNPQSTWXY`, rig yang tidak dipakai
disembunyikan — tidak ada pose karangan.

**Kamera.** Statis, tanpa orbit. Jarak hanya menyesuaikan saat resize.

## Uji

```bash
node test-ab.mjs            # rig, pose, quaternion, slerp
node test-all.mjs           # seluruh A–Z + rangkaian kata
node scripts/validate-glb.mjs ../../assets/hand3d/models/hand.glb
```

Uji browser (butuh server di :5199):

```bash
npx vite build
npx vite preview --port 5199 --strictPort
node test-browser.mjs
node test-viewports.mjs
node shot-all.mjs
```
