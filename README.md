# ISYARA — Studio Bahasa Isyarat BISINDO

> **Ubah teks bahasa Indonesia menjadi video fingerspelling BISINDO dengan avatar tangan 3D.**

<!-- TODO: tambahkan logo di sini, mis. assets/logo.png. Belum ada di repo. -->

## Overview

ISYARA adalah aplikasi chat. Pengguna mengetik kalimat bahasa Indonesia, misalnya
*"buatkan video hallo selamat datang"*, lalu balasannya muncul sebagai kartu video
yang bisa diputar langsung di chat atau diunduh sebagai MP4.

Video berisi **fingerspelling**: kata dieja huruf demi huruf (A–Z) dengan tangan 3D
berdasarkan pose dari dataset foto BISINDO. Dataset tidak berisi isyarat kata utuh,
jadi ISYARA tidak mengenali kata sebagai satu isyarat.

Sebuah LLM berperan sebagai orkestrator: ia memperbaiki typo, memecah teks menjadi huruf,
dan menentukan durasi tiap huruf. Hasilnya divalidasi ketat sebelum dirender.

## Features

- **Chat berbasis video.** Permintaan "buatkan video …" menghasilkan MP4 fingerspelling di chat.
- **Pemutaran di tempat.** Video dan avatar 3D bisa diputar di browser tanpa unduh.
- **Unduh MP4.** Hasil render disimpan di `storage/exports/`.
- **Riwayat percakapan.** Video lama bisa dibuka lagi tanpa render ulang.
- **Pilihan penyedia LLM.** OpenAI, Gemini, Groq, DeepSeek, Anthropic, atau OpenRouter.
  Uji koneksi lewat tombol **Uji API** di Pengaturan.
- **Validasi ketat.** Balasan LLM yang tidak valid membuat permintaan gagal dan pengguna diberi
  tahu. Tidak ada rencana cadangan yang diam-diam dipakai.
- **Belajar pose.** `learn_letters.py` mencari pose huruf yang lebih menghadap ke depan dari
  dataset foto. Hasilnya dipakai di setiap render.
- **Mode gelap** dan log per permintaan (teks asli, respons LLM, rencana, varian yang dipakai, status).

## Preview

![alt text](image.png)

Contoh video yang sudah dirender ada di `apps/renderer/public/` (mis. `halo_signllm.mp4`).

## Tech Stack

| Bagian | Teknologi |
|---|---|
| Frontend chat | React 19, Vite 5, Three.js 0.170 |
| Backend | Python 3.11, FastAPI, Uvicorn, httpx, Pydantic |
| Video render | Remotion 4 (React), `apps/renderer` |
| Pose dan keypoint | MediaPipe (hand landmarker), NumPy, OpenCV |
| Model 3D | GLB (`assets/hand3d/models/hand.glb`), sumber Blender di `assets/hand3d/source/` |
| LLM | OpenAI, Gemini, Groq, DeepSeek, Anthropic, OpenRouter |

## Architecture

```text
Browser (React, AppChat.jsx)
   │  POST /api/chat  (API key dikirim ke satu penyedia, tidak disimpan di server)
   ▼
FastAPI (backend/)
   ├─ chat.py       panggilan LLM + SYSTEM_PROMPT orkestrator
   ├─ plan.py       validasi JSON balasan LLM (huruf A–Z, rentang durasi, format)
   ├─ keypoints.py  bundle keypoint + memori pose → frame per huruf
   ├─ exporter.py   render MP4 via Remotion
   └─ conversations.py  riwayat chat di storage/conversations/
   │
   ▼
Remotion (apps/renderer, komposisi Isyara3D)
   └─ panggung 3D yang sama dengan viewer browser (frontend/src/stage.js)
   │
   ▼
storage/exports/<id>.mp4  →  kartu video di chat
```

Alur satu pesan:

1. Pesan masuk dan dikirim ke LLM untuk dipecah menjadi huruf dengan durasi.
2. `plan.py` memvalidasi JSON. Jika gagal, permintaan dihentikan dan pesan error dikirim.
3. Tiap huruf dipetakan ke 21 titik tangan MediaPipe. Dipilih varian yang paling menghadap
   ke depan, termasuk hasil belajar. Transisi antarhuruf diinterpolasi.
4. Remotion merender video (±35 detik untuk video 19 detik). Hanya satu render berjalan
   dalam satu waktu.
5. Balasan dengan video dan log disimpan ke percakapan.

Aturan dua tangan: huruf `A B D F G H K M N P Q S T W X Y` memakai dua tangan
(`TWO_HAND_LETTERS`). Tangan yang tidak dipakai bernilai `null`.

## Installation

Butuh **Python 3.11** dan **Node.js** (LTS).

```powershell
# 1. Backend
py -3.11 -m pip install -r backend/requirements.txt

# 2. Frontend dan renderer (keduanya wajib, renderer memakai modul 3D dari frontend)
npm --prefix frontend install
npm --prefix apps/renderer install
```

`backend/requirements.txt` berisi dependensi inti (FastAPI, Uvicorn, httpx, Pydantic, NumPy).
MediaPipe, OpenCV, dan tqdm hanya dibutuhkan untuk belajar pose baru (`learn_letters.py`).

### Dataset foto (opsional)

Dataset tidak disertakan di repo karena ukurannya ±1,4 GB. Dataset hanya diperlukan untuk
**belajar pose baru**. Video tetap bisa dibuat tanpa dataset, karena keypoint sudah tersimpan di
`engines/signllm/bisindo_keypoints_all.json` dan `storage/memory/`.

Dataset yang dipakai: *BISINDO Indonesian Sign Language Alphabet Image Data*. Letakkan dengan
susunan:

```text
apps/renderer/public/bisindo/images/
├── train/A/*.jpg … train/Z/*.jpg
└── val/A/*.jpg   … val/Z/*.jpg
```

## Configuration

ISYARA tidak memakai file `.env`. Semua pengaturan ada di dua tempat:

**1. Pengaturan di browser (API key LLM).**
Buka **Pengaturan**, pilih penyedia, isi model dan API key, lalu tekan **Uji API**. Key disimpan
di `localStorage` browser sampai dihapus. Key hanya dikirim ke penyedia yang dipilih.

Model default per penyedia (bisa diganti di Pengaturan):

| Penyedia | Model default |
|---|---|
| OpenAI | `gpt-4o-mini` |
| Gemini | `gemini-2.0-flash` |
| DeepSeek | `deepseek-chat` |
| Groq | `llama-3.3-70b-versatile` |
| OpenRouter | `openai/gpt-4o-mini` |
| Anthropic | `claude-3-5-haiku-latest` |

Jika penyedia dipilih `auto`, backend menebak penyedia dari awalan key (`sk-ant-`, `AIza`,
`sk-or-`, `gsk_`). Jika tidak cocok, dipakai OpenAI.

**2. Path dan konstanta (`backend/config.py`).**
Semua path repo didefinisikan di sini: folder `storage/`, bundle keypoint, dan dataset foto.
Folder `storage/sessions`, `exports`, `temporary`, `conversations`, dan `memory` dibuat otomatis
saat backend jalan.

Proxy Vite (`frontend/vite.config.js`) meneruskan `/api`, `/assets`, `/storage`, dan `/ws` ke backend
`127.0.0.1:8000`.

## Usage

### Menjalankan

```powershell
# Terminal 1: backend (dari root repo)
npm run backend              # http://127.0.0.1:8000

# Terminal 2: frontend (mode pengembangan)
npm run dev                  # http://localhost:5173
```

Untuk satu alamat saja, build frontend lalu buka backend:

```powershell
npm run build
# buka http://127.0.0.1:8000/
```

### Contoh pesan

| Pesan | Hasil |
|---|---|
| `buatkan video hallo selamat datang` | video fingerspelling |
| `apa itu BISINDO?` | jawaban teks biasa |
| `pelajari huruf G W` | mencari pose yang lebih baik dari dataset foto |

### Belajar pose manual

```powershell
cd engines/signllm/scripts
py -3.11 learn_letters.py F N Y        # atau --all
```

Skrip mengekstrak keypoint dari foto dengan MediaPipe dan menilai arah hadap telapak
(10 = depan, 5 = samping, 0 = belakang). Varian terbaik disimpan ke
`storage/memory/learned_variants.json`, bersama catatan eksperimen dan daftar foto yang sudah
dicoba. Memori ini tidak terikat API key.

### CLI tanpa web

```powershell
cd engines/signllm
py -3.11 make_video.py "hallo selamat datang"
```

Hasilnya tersimpan di `storage/exports/<ID>.mp4`.

## Project Structure

```text
BISINDO/
├── frontend/                  # halaman chat (React + Vite)
│   ├── src/AppChat.jsx        # halaman utama: chat, riwayat, kartu video
│   ├── src/stage.js           # panggung 3D bersama (viewer browser + Remotion)
│   ├── src/retarget.js        # keypoint → rotasi tulang
│   ├── src/glb-hand.js        # rig dari hand.glb
│   ├── src/App.jsx            # studio 3D lama (tidak dimuat)
│   └── test-*.mjs             # tes pose dan viewer (Node + Playwright)
├── backend/                   # FastAPI
│   ├── app.py                 # entry point
│   ├── config.py              # path dan konstanta
│   ├── api/                   # routes.py, schemas.py, ws.py
│   ├── services/              # chat, plan, keypoints, exporter, conversations
│   ├── sessions/              # store untuk studio lama
│   └── tests/                 # unittest
├── apps/renderer/             # Remotion (komposisi Isyara3D dan komposisi lama)
├── engines/signllm/           # pipeline MediaPipe dan keypoint
│   ├── bisindo_keypoints_all.json
│   ├── hand_landmarker.task
│   ├── make_video.py          # CLI video tanpa web
│   └── scripts/               # ekstraksi, interpolasi, learn_letters.py
├── assets/hand3d/             # model GLB dan sumber Blender
├── scripts/run_backend.py     # menjalankan backend dari root repo
└── storage/
    ├── memory/                # hasil belajar pose (di-track git)
    ├── conversations/         # riwayat chat (tidak di-track)
    ├── exports/               # video MP4 (tidak di-track)
    └── temporary/
```

## API Integration

Backend memanggil LLM lewat satu fungsi di `backend/services/chat.py`. Format permintaan
mengikuti standar *chat completions* (OpenAI-compatible) untuk semua penyedia kecuali Anthropic,
yang memakai endpoint Messages sendiri.

| Endpoint | Fungsi |
|---|---|
| `POST /api/chat` | pesan chat → jawaban, video MP4, atau belajar huruf; disimpan ke percakapan |
| `POST /api/validate-key` | uji koneksi LLM tanpa membuat percakapan |
| `GET /api/conversations` | daftar percakapan (Riwayat) |
| `GET /api/conversations/{id}` | isi satu percakapan beserta log dan video |
| `GET /api/health` | status bundle dan huruf yang tersedia |
| `WS /ws/keypoints` | stream keypoint untuk studio lama |

Endpoint studio lama: `POST /api/plan`, `POST /api/export-video`, `POST /api/compile-video`,
`GET/POST /api/sessions`, `GET /api/sessions/{uid}`.

## Troubleshooting

| Gejala | Penyebab dan solusi |
|---|---|
| Balasan "rencana tidak valid" | LLM mengembalikan JSON rusak atau huruf di luar A–Z. Coba ulang, atau ganti model di Pengaturan. |
| **Uji API** gagal | Key salah, model tidak tersedia di penyedia itu, atau kuota habis. Periksa key dan model. |
| Video tangan A, G, atau W terlihat aneh | Dataset tidak punya foto yang sepenuhnya menghadap depan untuk huruf itu. Jalankan `pelajari huruf A G W` atau `learn_letters.py`. |
| Varian tangan terbalik (kiri dan kanan tertukar) | Skor arah hadap tidak membedakan tangan kiri dan kanan, jadi varian `flip*` bisa terpilih. Periksa hasil secara visual. |
| Render lama atau gagal | Hanya satu render berjalan dalam satu waktu. Tunggu render sebelumnya selesai. |
| `learn_letters.py` error `ModuleNotFoundError` | Dependensi MediaPipe/OpenCV belum terpasang. Jalankan `py -3.11 -m pip install mediapipe opencv-python tqdm`. |
| CLI `make_video.py` error encoding di Windows | Sudah ditangani (`PYTHONUTF8=1`). Jika tetap muncul, jalankan dari terminal yang mendukung UTF-8. |
| Frontend tidak bisa memanggil `/api` | Backend belum jalan di `127.0.0.1:8000`. Jalankan `npm run backend` dulu. |

## Roadmap

Rencana dari `alur.txt` dan status sejauh ini:

- [x] Keypoint processor: baca bundle A–Z, normalisasi, pisah tangan kiri dan kanan
- [x] Renderer 3D tangan: mesh dan rig GLB, orientasi kiri dan kanan
- [x] Retargeting: keypoint → rotasi tulang
- [x] Animation player: fingerspelling dengan slerp dan hold per huruf, dengan pause
- [x] Integrasi LLM: beberapa penyedia, validasi JSON, pemetaan ke keypoint
- [x] Aplikasi web: chat, riwayat, kartu video, pengaturan API
- [ ] Eksperimen dan evaluasi: perbandingan akurasi urutan huruf, ketepatan pemetaan, keberhasilan render, waktu proses
- [ ] Dashboard evaluasi dan riwayat eksperimen (belum ditemukan di repo)
- [ ] Perbaikan pose huruf A, G, dan W dari dataset (masih ada varian yang tidak menghadap depan)
- [ ] Angka dan tanda baca (saat ini ditulis sebagai kata atau dibuang)
- [ ] Isyarat kata utuh (di luar cakupan fingerspelling saat ini)

## License

Proyek ini dilisensikan di bawah [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0). Hanya untuk penggunaan nonkomersial. Lihat [LICENSE](LICENSE).
Dataset BISINDO mengikuti lisensinya sendiri dan tidak disertakan di repo.
