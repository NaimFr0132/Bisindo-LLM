# ISYARA — Studio Bahasa Isyarat BISINDO

Aplikasi chat yang mengubah teks bahasa Indonesia menjadi video **fingerspelling BISINDO**
(abjad A–Z) dengan avatar tangan 3D. Pengguna mengetik, misalnya *"buatkan video hallo
selamat datang"*, lalu balasannya muncul di chat sebagai kartu video yang bisa diputar
di tempat atau diunduh sebagai MP4.

Ini **fingerspelling**: kata dieja huruf demi huruf. Dataset tidak berisi isyarat kata utuh.

## Cara kerja

1. **Chat.** Pesan dikirim ke `POST /api/chat` bersama API key LLM dari Pengaturan.
   Key hanya dikirim ke satu penyedia, tidak disimpan di server.
2. **LLM sebagai orkestrator.** LLM memperbaiki typo, memecah teks menjadi kata dan
   huruf A–Z, lalu menentukan durasi tiap huruf (`hold_ms`), jeda antarkata (`pause_ms`),
   dan durasi transisi (`transition_ms`). Balasannya berupa JSON (lihat `SYSTEM_PROMPT`
   di `backend/services/chat.py`).
3. **Validasi ketat.** `backend/services/plan.py` memeriksa JSON itu. Huruf di luar A–Z,
   angka di luar rentang, atau format rusak membuat permintaan **gagal**, dan pengguna
   diberi tahu di chat. Tidak ada rencana pengganti yang diam-diam dipakai.
4. **Keypoint.** Setiap huruf dipetakan ke 21 titik tangan MediaPipe dari dataset foto.
   Dipilih varian yang paling menghadap ke depan, termasuk varian hasil belajar
   (lihat di bawah). Transisi antarhuruf dibuat dengan interpolasi.
5. **Render 3D.** Remotion (`apps/renderer`, komposisi `Isyara3D`) merender avatar
   tangan 3D dengan panggung yang sama dengan viewer browser (`frontend/src/stage.js`).
   Kamera dari depan dibingkai ke seluruh gerakan, jadi tangan selalu terlihat utuh.
6. **Hasil.** MP4 disimpan di `storage/exports/` dan muncul sebagai pesan video di chat.

Setiap permintaan dicatat di pesan balasan (`log`): teks asli, respons mentah LLM,
rencana hasil parsing, penyedia dan model, varian dataset per huruf beserta skor
hadapnya, lokasi file video, dan status/error. Percakapan disimpan di
`storage/conversations/`, sehingga video lama bisa dibuka lagi dari **Riwayat** tanpa
membuat ulang.

## Struktur

```text
BISINDO/
├── frontend/                 # halaman chat (React + Vite)
│   └── src/
│       ├── AppChat.jsx       # halaman utama: chat, riwayat, kartu video, mode gelap
│       ├── stage.js          # panggung 3D bersama (viewer browser + video Remotion)
│       ├── retarget.js       # keypoint → rotasi tulang
│       ├── glb-hand.js       # rig dari assets/hand3d/models/hand.glb
│       └── App.jsx           # studio 3D lama (lihat "Studio lama")
├── backend/                  # FastAPI
│   ├── app.py                # entry point
│   ├── config.py             # semua path repo
│   ├── api/                  # routes.py, schemas.py, ws.py
│   ├── services/
│   │   ├── assistant.py      # alur satu pesan chat (LLM → validasi → video → log)
│   │   ├── chat.py           # panggilan LLM + prompt orkestrator
│   │   ├── plan.py           # validasi balasan LLM
│   │   ├── keypoints.py      # bundle + memori → frame
│   │   ├── exporter.py       # render Remotion
│   │   └── conversations.py  # riwayat chat
│   └── tests/                # unittest
├── apps/renderer/            # Remotion (komposisi Isyara3D + komposisi lama)
├── engines/signllm/          # pipeline MediaPipe
│   ├── bisindo_keypoints_all.json   # keypoint A–Z dari dataset
│   ├── hand_landmarker.task         # model MediaPipe
│   └── scripts/              # ekstraksi, interpolasi, learn_letters.py
├── assets/hand3d/models/hand.glb    # model tangan 3D
└── storage/
    ├── memory/               # hasil belajar pose (di-track git)
    ├── conversations/        # riwayat chat (tidak di-track)
    ├── exports/              # video MP4 (tidak di-track)
    └── temporary/
```

## Instalasi

Butuh **Python 3.11** dan **Node.js**.

```bash
# backend
py -3.11 -m pip install -r backend/requirements.txt

# frontend & renderer (keduanya wajib: renderer memakai modul 3D dari frontend)
npm --prefix frontend install
npm --prefix apps/renderer install
```

### Dataset foto

Dataset foto tidak ada di repo karena ukurannya 1,4 GB. Dataset hanya dibutuhkan untuk
**belajar pose baru**. Membuat video tetap bisa tanpa dataset, karena keypoint sudah ada
di `bisindo_keypoints_all.json` dan `storage/memory/`.

Taruh dataset *BISINDO Indonesian Sign Language Alphabet Image Data* dengan susunan:

```text
apps/renderer/public/bisindo/images/
├── train/A/*.jpg … train/Z/*.jpg
└── val/A/*.jpg   … val/Z/*.jpg
```

## Menjalankan

```bash
# terminal 1: backend (dari root repo)
npm run backend              # = py -3.11 scripts/run_backend.py → http://127.0.0.1:8000

# terminal 2: frontend
npm run dev                  # http://localhost:5173
```

Vite meneruskan `/api`, `/assets`, dan `/storage` ke backend. Untuk satu alamat saja:
jalankan `npm run build`, lalu buka `http://127.0.0.1:8000/`.

Buka **Pengaturan**, pilih penyedia (OpenAI, Gemini, Groq, DeepSeek, Anthropic, atau
OpenRouter), isi model dan API key, lalu tekan **Uji API**. Key disimpan di
`localStorage` browser sampai dihapus.

Contoh pesan:

- `buatkan video hallo selamat datang` menghasilkan video
- `apa itu BISINDO?` menghasilkan jawaban biasa
- `pelajari huruf G W` mencari pose yang lebih baik dari dataset foto

## Belajar pose dari dataset foto

Jika ada huruf yang tangannya belum menghadap ke depan, balasan video menyebutkannya
dan menyarankan "pelajari huruf …". Proses ini juga bisa dijalankan manual:

```bash
cd engines/signllm/scripts
py -3.11 learn_letters.py F N Y        # atau --all
```

Skrip mengekstrak keypoint dari foto dengan MediaPipe dan menilai arah hadap telapak
(10 = depan, 5 = samping, 0 = belakang). Varian terbaik disimpan ke
`storage/memory/learned_variants.json`, beserta catatan eksperimen dan daftar foto yang
sudah dicoba, jadi percobaan berikutnya lanjut ke foto baru. Memori ini dipakai di
setiap render dan **tidak terikat API key**, sehingga tetap berlaku ketika LLM atau key
diganti.

## API

| Endpoint | Fungsi |
|---|---|
| `POST /api/chat` | pesan chat → jawaban, video MP4, atau belajar huruf; disimpan ke percakapan |
| `POST /api/validate-key` | uji koneksi LLM tanpa membuat percakapan |
| `GET /api/conversations` | daftar percakapan (Riwayat) |
| `GET /api/conversations/{id}` | isi satu percakapan beserta log dan video |
| `GET /api/health` | status bundle dan huruf yang tersedia |

Endpoint studio lama: `POST /api/plan`, `WS /ws/keypoints`, `POST /api/export-video`,
`POST /api/compile-video`, `GET/POST /api/sessions`.

## Tes

```bash
py -3.11 -m unittest discover -s backend/tests   # validasi rencana, frame, memori, riwayat
node frontend/test-all.mjs                       # pose 3D A–Z
```

## Aturan dua tangan

Huruf dua tangan: `A B D F G H K M N P Q S T W X Y` (`TWO_HAND_LETTERS` di
`engines/signllm/scripts/02_interpolate_hand_sequence.py`). Setiap frame memuat
`right_hand` dan `left_hand`. Tangan yang tidak dipakai bernilai `null`, dan tangan
yang hadir selalu 21 titik.

## Batasan

- Hanya A–Z. Angka ditulis LLM sebagai kata, tanda baca dibuang.
- Fingerspelling, bukan isyarat kata.
- Huruf A, G, dan W belum punya foto yang sepenuhnya menghadap depan di dataset.
- Skor arah hadap tidak membedakan tangan kiri dan kanan, jadi varian dari foto yang
  dicerminkan (`flip*`) sering terpilih. Periksa hasilnya secara visual.
- Render memakan ±35 detik untuk video 19 detik, dan hanya satu render berjalan dalam
  satu waktu.

## Studio lama

`frontend/src/App.jsx` adalah studio 3D sebelumnya: panel rig, depth monitor, perekam
sesi, dan stream WebSocket. Halaman ini tidak dimuat lagi. Untuk membukanya, ganti
import di `frontend/src/main.jsx` dari `AppChat` ke `App`. CLI tanpa web juga masih ada:

```bash
cd engines/signllm
py -3.11 make_video.py "hallo selamat datang"
```

`engines/signllm/pipeline.py` dan `engines/signllm/README.md` adalah jalur DWPose/torch
yang lebih lama lagi dan tidak dipakai.
