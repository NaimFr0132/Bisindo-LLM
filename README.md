# BISINDO-LLM

Ekstraksi keypoint tangan dan pembuatan video Bahasa Isyarat Indonesia (BISINDO)
dengan pendekatan SignLLM-style: MediaPipe HandLandmarker untuk landmark, Remotion
untuk rendering video skeleton.

Proyek ini melakukan **fingerspelling** — mengeja huruf A–Z satu per satu. Dataset
tidak berisi isyarat kata utuh.

## 1. Pakai cepat

```bash
cd D:/SEMPRO/BISINDO/bisindo-signllm
py -3.11 make_video.py "hallo selamat datang"
```

Satu perintah, tiga tahap:

1. Interpolasi keypoint dari `bisindo_keypoints_all.json` → `remotion-bisindo/public/keypoints_<kata>.json`
2. Patch komposisi `SignLLM` di `remotion-bisindo/src/Root.jsx` (durasi + file keypoint)
3. Render via `npx remotion render` → salin hasil ke `output/`

Keluaran:

```
output/{YYYYMMDD_HHMMSS_KATA}.mp4              # video final
output/{YYYYMMDD_HHMMSS_KATA}_keypoints.json   # keypoint yang dipakai
```

Contoh: `output/20261127_230741_HALLOSALAMATDATANG.mp4`

Video **hanya menampilkan skeleton tangan** di atas background gradient — tanpa
judul, tanpa teks kata, tanpa overlay info.

Opsi `make_video.py`:

| Flag | Default | Fungsi |
|---|---|---|
| `--hold-frames` | 18 | frame ditahan per huruf (18 = 0,6 dtk @30fps) |
| `--transition-frames` | 14 | frame interpolasi antar huruf |
| `--mode` | `smooth` | easing: `linear` / `smooth` / `cubic` |
| `--prefer-hand` | `Right` | tangan utama untuk huruf satu-tangan |
| `--no-render` | off | hanya bangun JSON, lewati render |

Butuh Python 3.11 (numpy, mediapipe, opencv, tqdm) dan Node.js dengan dependensi
`remotion-bisindo/` terpasang. Interpreter di-hardcode `py -3.11` di `make_video.py`
karena `python` di PATH bisa menunjuk versi tanpa numpy.

## 2. Aturan dua tangan

Sebagian huruf BISINDO memerlukan **kedua tangan**:

```
A B D F G H K M N P Q S T W X Y
```

Aturan ini hidup di `TWO_HAND_LETTERS` (`scripts/02_interpolate_hand_sequence.py`)
dan diterapkan begini:

- Pemilihan varian: cari satu gambar yang sudah punya tangan kanan **dan** kiri.
  Kalau tidak ada, gabungkan dari varian berbeda.
- Setiap frame memuat `right_hand` dan `left_hand`. Huruf satu-tangan memakai
  `null` untuk tangan yang tidak ada.
- Saat transisi antar huruf, tangan yang hilang/muncul di-fade out/in pada separuh
  frame transisi, bukan dipotong mendadak.
- Setelah generate, skrip memverifikasi konsistensi: setiap tangan non-null harus
  tepat **21 titik**. Ada `WARN` kalau ada yang menyimpang.

Huruf lain (C, E, I, J, L, O, R, U, V, Z) hanya satu tangan.

## 3. Struktur proyek

```text
BISINDO/
├── bisindo-signllm/
│   ├── bisindo_keypoints_all.json   # bundle keypoint A-Z (source of truth)
│   ├── hand_landmarker.task         # model MediaPipe (7,8 MB)
│   ├── keypoints/{A..Z}/*.npy       # keypoint per gambar (mentah)
│   ├── keypoints/{A..Z}/0.json      # sampel JSON per huruf
│   ├── make_video.py                # generator video satu perintah
│   ├── pipeline.py                  # LEGACY — lihat bagian 8
│   ├── videos/                      # kosong (tidak dipakai)
│   ├── README.md                    # LEGACY — dependensi usang
│   └── scripts/
│       ├── 01_extract_hand_landmarks.py    # ekstraksi MediaPipe
│       ├── 02_interpolate_hand_sequence.py # interpolasi + emit JSON
│       ├── export_all_keypoints.py         # rebuild bundle gabungan
│       ├── backfill_letter_json.py         # isi 0.json bolong dari npy
│       ├── 01_extract_keypoints.py         # LEGACY (DWPose)
│       ├── 01_extract_keypoints_simple.py  # LEGACY
│       └── 02_interpolate_poses.py         # LEGACY
│
├── remotion-bisindo/
│   ├── src/
│   │   ├── index.jsx                # registerRoot
│   │   ├── Root.jsx                 # daftar komposisi — di-patch otomatis
│   │   ├── SignLLMVideo.jsx         # komposisi yang dipakai (skeleton)
│   │   ├── components/              # SkeletonRenderer, AnimatedBackground, ...
│   │   └── *StyleVideo.jsx          # komposisi alternatif (tidak dipakai pipeline)
│   ├── public/                      # keypoints_*.json + mp4 + {A..Z}/image.jpg
│   ├── remotion.config.json
│   └── package.json
│
├── output/                          # hasil final (git-ignored)
└── README.md
```

Folder `output/` masuk `.gitignore` — hasil render tidak ikut ter-commit.

## 4. Alur data

```
Dataset gambar BISINDO (D:/SEMPRO/Dataset/...)
        │
        │  scripts/01_extract_hand_landmarks.py
        │  MediaPipe HandLandmarker, num_hands=2, 21 titik/tangan
        ▼
keypoints/{A..Z}/{n}.npy
        │
        │  scripts/export_all_keypoints.py
        ▼
bisindo_keypoints_all.json          ← source of truth
        │
        │  scripts/02_interpolate_hand_sequence.py
        │  (pilih varian 2 tangan, normalisasi, hold + transisi)
        ▼
remotion-bisindo/public/keypoints_<kata>.json
        │
        │  make_video.py → patch Root.jsx → npx remotion render
        ▼
output/{uid}.mp4
```

### Normalisasi

Setiap tangan dinormalisasi agar interpolasi stabil: wrist (titik 0) jadi origin,
lalu diskalakan ke ukuran unit. Posisi asli wrist disimpan sebagai anchor dan
dipakai lagi saat denormalisasi, jadi posisi di frame tetap wajar.

### Skema JSON frame

```json
{
  "word": "HALO",
  "totalFrames": 114,
  "fps": 30,
  "twoHandLetters": ["H"],
  "letters": [{"letter": "H", "has_right": true, "has_left": true, "source": "1.npy"}],
  "frames": [
    {
      "right_hand": [[0.5, 0.5, 0.0], "... total 21 titik"],
      "left_hand":  [[0.2, 0.6, 0.0], "... total 21 titik"],
      "letter": "H",
      "phase": "hold"
    }
  ]
}
```

`left_hand` / `right_hand` bernilai `null` kalau tangan itu tidak ada di huruf
tersebut. Panjang array selalu 21 untuk tangan yang ada.

## 5. Ekstraksi keypoint (jarang dipakai)

Data A–Z sudah ada di bundle. Ekstraksi ulang hanya perlu kalau dataset berubah
atau satu huruf kekurangan tangan.

```bash
cd D:/SEMPRO/BISINDO/bisindo-signllm

# ekstrak huruf tertentu
py -3.11 scripts/01_extract_hand_landmarks.py --letters "A" --max-per-letter 20

# rebuild bundle gabungan setelah ekstraksi
py -3.11 scripts/export_all_keypoints.py --keypoints ./keypoints --output ./bisindo_keypoints_all.json
```

Catatan penting: `01_extract_hand_landmarks.py` mengambil gambar terurut dan
berhenti di `--max-per-letter`. Kalau huruf target butuh dua tangan tapi gambar
terurut awal kebetulan satu tangan, hasilnya tetap satu tangan. Untuk kasus itu,
saring dulu gambar yang benar-benar punya dua tangan, ekstrak hanya dari gambar
tersebut, lalu rebuild bundle.

Verifikasi cepat isi bundle:

```bash
py -3.11 -c "import json;b=json.load(open('bisindo_keypoints_all.json'));print([(l,sorted({len(h['keypoints']) for v in d['variants'] for h in v['hands']})) for l,d in sorted(b['letters'].items())])"
```

Setiap entri harus berisi 21, dan 42 untuk huruf dua tangan bila dijumlah
per varian.

## 6. Teknologi

- Python 3.11 — numpy, mediapipe, opencv, tqdm
- Remotion 4 + React 19 — rendering video dari JSON keypoint
- MediaPipe HandLandmarker — 21 landmark tangan, maksimal 2 tangan per frame

## 7. Batasan

- **Hanya A–Z.** Angka, tanda baca, dan spasi dibuang. `"hallo selamat datang"`
  menjadi `HALLOSALAMATDATANG`.
- **Fingerspelling, bukan isyarat kata.** Satu isyarat per huruf, tanpa gestur
  kata utuh.
- **Satu varian per huruf** dipilih dari beberapa varian yang tersedia.
- **Tanpa LLM eksternal.** Tidak ada panggilan ke Gemini/DeepSeek; tidak ada
  perencana bahasa di dalam pipeline.

## 8. Legacy — jangan dijadikan acuan

- `bisindo-signllm/pipeline.py` — `base_dir` masih `D:/SEMPRO/bisindo-signllm`
  (path lama sebelum pindah ke `BISINDO/`) dan memanggil `01_extract_keypoints.py`
  (DWPose), bukan pipeline MediaPipe. Pakai `make_video.py`.
- `bisindo-signllm/README.md` — menyebut `pip install torch torchvision` dan
  DWPose. Dependensi nyata proyek ini: numpy, mediapipe, opencv, tqdm, Remotion.
- `01_extract_keypoints.py`, `01_extract_keypoints_simple.py`,
  `02_interpolate_poses.py` — jalur DWPose yang sudah tidak dipakai.
- Komposisi `Enhanced`, `TikTok`, `WithDataset`, `WithoutDataset` di `Root.jsx`
  memakai gambar statis, bukan skeleton. Pipeline hanya memakai `SignLLM`.
- Folder `videos/` kosong.

## 9. Urutan baca source code

1. `bisindo-signllm/make_video.py` — orkestrasi tiga tahap, ID unik, patch Root.jsx
2. `bisindo-signllm/scripts/02_interpolate_hand_sequence.py` — aturan dua tangan,
   normalisasi, interpolasi
3. `bisindo-signllm/scripts/01_extract_hand_landmarks.py` — ekstraksi MediaPipe
4. `bisindo-signllm/scripts/export_all_keypoints.py` — bentuk bundle
5. `remotion-bisindo/src/Root.jsx` — registrasi komposisi
6. `remotion-bisindo/src/SignLLMVideo.jsx` — cara JSON keypoint dipakai
7. `remotion-bisindo/src/components/SkeletonRenderer.jsx` — penggambaran skeleton

## 10. Troubleshooting

| Gejala | Sebab / solusi |
|---|---|
| `ModuleNotFoundError: No module named 'numpy'` | `python` di PATH bukan 3.11. Pakai `py -3.11`, atau pastikan `PYTHON` di `make_video.py` benar. |
| `WARN: 2-hand letter missing one hand` | Bundle tidak punya varian dua tangan untuk huruf itu. Ekstrak ulang huruf tersebut dari gambar dua tangan, lalu rebuild bundle. |
| Remotion gagal render | `npx` di Windows adalah shim `.cmd`; `make_video.py` sudah memanggil dengan `shell=True`. Cek dependensi `remotion-bisindo/` terpasang. |
| Video tidak berubah setelah JSON diubah | Render memakai `keypointsFile` yang di-patch di `Root.jsx`. Pastikan `make_video.py` yang menjalankan patch, bukan render manual dengan props lama. |


