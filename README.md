# Bisindo-LLM
BISINDO SignLLM is a project focused on BISINDO sign language keypoint extraction and video generation using the SignLLM pipeline and Remotion. It includes keypoint processing scripts, video datasets, and video composition workflows.

# BISINDO-LLM

Repository ini berisi implementasi ekstraksi keypoint dan pembuatan video Bahasa Isyarat Indonesia (BISINDO) menggunakan pipeline SignLLM dan Remotion.

Proyek ini berfokus pada dua proses utama:
1. Ekstraksi keypoint dari gerakan bahasa isyarat.
2. Pembuatan dan penyusunan video bahasa isyarat menggunakan pipeline SignLLM.

## 1. Struktur Proyek

```text
BISINDO/
│
├── bisindo-signllm/
│   ├── keypoints/
│   ├── scripts/
│   ├── videos/
│   ├── bisindo_keypoints_all.json
│   ├── hand_landmarker.task
│   ├── make_video.py
│   ├── pipeline.py
│   └── README.md
│
├── remotion-bisindo/
│   ├── public/
│   ├── src/
│   │   ├── components/
│   │   └── index.jsx
│   ├── extract-keypoints-sample.py
│   ├── prepare-dataset.js
│   ├── prepare-multiframe.js
│   ├── remotion.config.json
│   └── package.json
│
└── .gitignore
```

## 2. Memahami Setiap Direktori

### A. bisindo-signllm

Direktori ini menangani proses ekstraksi keypoint dan pembuatan video melalui pipeline SignLLM.

| File/Folder | Fungsi |
|---|---|
| `keypoints/` | Penyimpanan hasil ekstraksi keypoint |
| `scripts/` | Kumpulan skrip pendukung |
| `videos/` | Penyimpanan video sumber |
| `bisindo_keypoints_all.json` | File data keypoint gabungan |
| `hand_landmarker.task` | Model pendukung deteksi landmark tangan |
| `make_video.py` | Skrip pembuatan video |
| `pipeline.py` | Implementasi pipeline pemrosesan utama |
| `README.md` | Dokumentasi komponen SignLLM |

### B. remotion-bisindo

Direktori ini menangani pengolahan dan komposisi video menggunakan Remotion.

| File/Folder | Fungsi |
|---|---|
| `public/` | Aset publik yang digunakan dalam proyek |
| `src/components/` | Komponen untuk penyusunan dan rendering video |
| `src/index.jsx` | Entry point komponen Remotion |
| `extract-keypoints-sample.py` | Skrip ekstraksi keypoint sampel |
| `prepare-dataset.js` | Skrip persiapan dataset |
| `prepare-multiframe.js` | Skrip persiapan data multi-frame |
| `remotion.config.json` | Konfigurasi Remotion |
| `package.json` | Konfigurasi proyek dan dependensi Node.js |

## 3. Alur Kerja Proyek

Secara umum, alur kerja proyek terdiri dari dua bagian utama.

**Tahap 1. Ekstraksi Keypoint**

- Video bahasa isyarat menjadi data masukan.
- Sistem melakukan ekstraksi keypoint untuk merepresentasikan posisi dan gerakan tubuh.
- Hasil ekstraksi disimpan dalam format data yang dapat diproses lebih lanjut.

**Tahap 2. Pembuatan Video**

- Data dan proses SignLLM digunakan dalam pipeline pembuatan video.
- Hasil video diproses melalui komponen yang tersedia.
- Remotion digunakan untuk menyusun dan melakukan rendering video.

## 4. Teknologi yang Digunakan

- Python
- SignLLM
- Keypoint Extraction
- Hand Landmarker
- Remotion
- JavaScript / JSX

## 5. Cara Memahami Source Code

Untuk memahami implementasi proyek, disarankan membaca file dengan urutan berikut:

1. `bisindo-signllm/README.md`  
   Pelajari dokumentasi komponen SignLLM.

2. `bisindo-signllm/pipeline.py`  
   Pelajari alur pemrosesan utama.

3. `bisindo-signllm/make_video.py`  
   Pelajari proses pembuatan video.

4. `remotion-bisindo/prepare-dataset.js`  
   Pelajari persiapan dataset untuk Remotion.

5. `remotion-bisindo/src/index.jsx`  
   Pelajari entry point komposisi video.

6. `remotion-bisindo/src/components/`  
   Pelajari implementasi komponen visual dan animasi.

## 6. Catatan

Repository ini berisi kode implementasi dan komponen pemrosesan BISINDO. Dataset, model, serta dependensi yang diperlukan perlu disiapkan sesuai kebutuhan masing-masing komponen.

