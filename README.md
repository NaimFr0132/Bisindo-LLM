# BISINDO 3D Studio

Fingerspelling BISINDO (A–Z) real-time: frontend React + Three.js menampilkan
avatar tangan 3D dua sisi, backend FastAPI menyediakan pipeline, perencana gestur
LLM opsional, dan ekspor MP4 lewat Remotion.

Proyek ini **fingerspelling** — mengeja huruf satu per satu. Dataset tidak berisi
isyarat kata utuh.

## Struktur

```text
BISINDO/
├── frontend/                 # frontend React + Three.js (Vite)
│   ├── public/               # bundle keypoint A-Z + hand.glb
│   ├── src/                  # App, HandViewer, retarget, hand-model, player
│   ├── scripts/              # validate-glb.mjs
│   └── package.json
├── backend/
│   ├── app.py                # entry point FastAPI
│   ├── config.py             # semua path repo
│   ├── api/                  # routes.py, ws.py, schemas.py
│   ├── services/             # keypoints.py, planner.py, exporter.py
│   ├── sessions/             # store.py (Session Recorder)
│   └── requirements.txt
├── engines/
│   └── signllm/              # pipeline MediaPipe
│       ├── keypoints/        # {A..Z}/*.npy
│       ├── scripts/          # ekstraksi, interpolasi, ekspor bundle
│       ├── videos/
│       ├── bisindo_keypoints_all.json
│       ├── hand_landmarker.task
│       ├── make_video.py
│       └── pipeline.py       # legacy
├── assets/
│   └── hand3d/
│       ├── models/hand.glb   # model yang dipakai frontend
│       └── source/           # .blend, skrip ekspor Blender
├── storage/
│   ├── sessions/             # rekaman gerakan (JSON)
│   ├── exports/              # hasil MP4 + keypoints
│   └── temporary/
├── docs/                     # catatan desain & rencana
├── scripts/
├── .gitignore
└── README.md
```

## Menjalankan

Butuh Python 3.11 (numpy, mediapipe, fastapi, uvicorn) dan Node.js.

```bash
# 1. dependensi backend
py -3.11 -m pip install -r backend/requirements.txt

# 2. dependensi frontend & renderer
cd frontend && npm install && cd ..
cd apps/renderer && npm install && cd ../..

# 3. backend (dari root repo)
py -3.11 -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
# atau
cd scripts && py -3.11 run_backend.py && cd ..

# 4. frontend (terminal lain)
npm run dev    # dari root repo, jalankan frontend
```

Vite meneruskan `/api`, `/ws`, `/assets`, dan `/storage` ke backend di `:8000`.
Untuk satu origin saja: `npm run build` dari root, lalu buka `http://127.0.0.1:8000/`.

## Fitur frontend

| Panel | Isi |
|---|---|
| Hand Viewer | model 3D kedua tangan (GLB dari `assets/hand3d/models/hand.glb`, fallback kapsul) |
| Hand Rig | 21 landmark per tangan — gerakan jari, posisi telapak, rotasi wrist |
| Motion Controller | Play / Pause / Stop, kecepatan 0,25×–3×, mode Mesh / Skeleton / Keduanya |
| Depth Monitor | nilai Z per tangan + arah maju / mundur / stabil |
| Hand State | deteksi satu atau dua tangan, sudut rotasi wrist, sinkronisasi L/R |
| Session Recorder | rekam urutan frame, replay, simpan JSON |
| Video Exporter | render MP4 lewat Remotion |
| Pengaturan | API key LLM + provider + model, disimpan di `localStorage` sampai dihapus |

## API

| Endpoint | Fungsi |
|---|---|
| `GET /api/health` | status bundle, huruf tersedia, kesiapan renderer |
| `POST /api/plan` | perencana gestur LLM (fallback deterministik tanpa key) |
| `WS /ws/keypoints` | stream frame 21 landmark (`stream`/`pause`/`resume`/`speed`/`stop`) |
| `POST /api/export-video` | render MP4 ke `storage/exports/` |
| `GET/POST /api/sessions` | daftar & simpan rekaman sesi |
| `GET /api/sessions/{uid}` | muat satu rekaman |

Contoh perencanaan gestur:

```bash
curl -X POST http://127.0.0.1:8000/api/plan \
  -H "Content-Type: application/json" \
  -d '{"text":"hallo selamat datang"}'
```

Tanpa `api_key`, hasilnya rencana deterministik (ejaan dirapikan, jeda 400 ms
antar kata). Dengan key, LLM hanya mengoreksi ejaan, memecah kata, dan mengatur
durasi — **pose tetap berasal dari dataset MediaPipe**.

## CLI tanpa web

```bash
cd engines/signllm
py -3.11 make_video.py "hallo selamat datang"
```

Hasil: `storage/exports/{YYYYMMDD_HHMMSS_KATA}.mp4` dan `..._keypoints.json`.

## Aturan dua tangan

Huruf yang butuh kedua tangan: `A B D F G H K M N P Q S T W X Y`
(`TWO_HAND_LETTERS` di `engines/signllm/scripts/02_interpolate_hand_sequence.py`).
Setiap frame memuat `right_hand` dan `left_hand`; tangan yang tidak dipakai bernilai
`null` dan selalu 21 titik untuk tangan yang hadir.

## Batasan

- Hanya A–Z. Angka, tanda baca, dan spasi dibuang saat membentuk frame.
- Fingerspelling, bukan isyarat kata.
- Satu varian per huruf dari beberapa varian di bundle.
- LLM opsional dan hanya untuk perencanaan, bukan pembentukan pose.

## Legacy

`engines/signllm/pipeline.py` dan `README.md` di dalamnya masih menyebut jalur
DWPose/torch. Jalur yang dipakai: `make_video.py` + `scripts/02_interpolate_hand_sequence.py`.
