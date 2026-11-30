# Rencana: LLM sebagai perencana gestur

Status: **DITUNDA** — belum dikerjakan. Disimpan untuk nanti.

Dibuat : 2026-11-28
Diperbarui: 2026-11-28 13:09 (Sabtu) — ditambah Lampiran 2: Blender vs Three.js.
Lampiran 1 (mesh/skinning/SignLLM) dicatat 2026-11-28 12:46.

**Eksekusi Blender ditunda ke besok.** Jangan mulai tanpa konfirmasi.

## Masalah yang dipecahkan

Tiga titik di kode sekarang buta terhadap makna teks:

1. `make_video.py` → `clean_word()`: hanya `''.join(c for c in raw.upper() if c.isalpha())`.
   Spasi dibuang, ejaan salah dibiarkan.
2. `player.js` → `playSequence()`: `raw.toUpperCase().replace(/[^A-Z]/g, '').split('')`.
   Buta terhadap batas kata.
3. `player.js` → `SLERP_MS = 150`, `HOLD_MS = 600`.
   Semua huruf dapat durasi identik, tanpa jeda antar kata.

## Bentuk solusi

Satu panggilan LLM di AWAL, bukan di render loop. Hasilnya artefak JSON yang
bisa diperiksa dan di-cache.

```
teks mentah → [planner LLM, 1x] → jadwal.json → render (deterministik)
```

## Kontrak JSON

```json
{
  "original": "hallo salamat datang",
  "corrected": "halo selamat datang",
  "tokens": [
    { "type": "spell", "text": "HALO", "letters": ["H","A","L","O"] },
    { "type": "pause", "ms": 400 },
    { "type": "spell", "text": "SELAMAT", "letters": ["S","E","L","A","M","A","T"] }
  ],
  "timing": { "slerpMs": 150, "holdMs": 600, "holdPerLetter": { "M": 800, "N": 800 } }
}
```

Yang diputuskan LLM: koreksi ejaan, segmentasi kata, jeda antar kata,
durasi per huruf (huruf mirip seperti M/N ditahan lebih lama).

## File yang disentuh

- BARU: `apps/web/src/planner.js` — satu-satunya file yang tahu soal LLM
- `apps/web/src/player.js` — `playSequence(schedule)` menggantikan `playSequence(word)`
- `apps/web/render-video.mjs` — panggil planner, simpan jadwal ke `storage/exports/`
- `engines/signllm/make_video.py` — sama, untuk jalur Remotion

Tidak disentuh: `hand-model.js`, `retarget.js`, `SkeletonRenderer.jsx` — tidak
peduli teks.

## Klaim yang boleh dan tidak boleh

BOLEH: "LLM dipakai untuk perencanaan gestur — koreksi teks, segmentasi kata,
penjadwalan durasi."

TIDAK BOLEH: "LLM menghasilkan pose." Pose tetap dari dataset MediaPipe.

## Batasan yang harus jujur

Dataset hanya A–Z. Seluruh kalimat tetap dieja huruf per huruf. LLM tidak
mengubah itu — hanya membuat ejaan lebih benar dan ritme lebih wajar.
Isyarat kata utuh butuh kamus gestur kata, data yang belum ada.

## Keputusan yang dibutuhkan sebelum mulai

- API mana: [OI] / Gemini / DeepSeek / model lokal
- Boleh ada panggilan jaringan saat render?
- Perlu fallback deterministik kalau API gagal?

---

# Lampiran 1: diskusi mesh, skinning, dan SignLLM

Dicatat 2026-11-28 12:46. Bagian ini bukan rencana yang akan dikerjakan —
ini catatan penalaran supaya keputusan berikutnya tidak perlu diulang dari nol.

## Pertanyaan yang muncul

1. Kalau nanti digabung dengan LLM, apakah mesh tangan bisa jadi sempurna?
2. Bagaimana SignLLM menciptakan "orang" — apakah lewat LLM?
3. Bisakah membangun mesh sendiri sampai menyerupai dataset?

## Jawaban 1: LLM tidak menyentuh mesh

LLM dan geometri berada di lapisan berbeda dan tidak saling memengaruhi:

```
teks ──[LLM]──> jadwal.json ──> renderer ──> MP4
                                    │
                                    └── geometri tangan (rig + mesh)
                                        dibangun sekali, tidak tahu ada LLM
```

Keluaran LLM adalah JSON (huruf, durasi tahan, jeda). Renderer membaca JSON itu
lalu memutar quaternion bone. Bentuk tangan dibangun di `hand-model.js` dan tidak
pernah menerima input teks.

Kesimpulan: menambah LLM tidak membuat tangan lebih bagus. Yang berubah hanya
ejaan, jeda antar kata, dan durasi per huruf.

## Jawaban 2: SignLLM tidak membangun tangan 3D

Arsitektur SignLLM dua tahap, dan LLM hanya di tahap pertama:

```
teks ──[Tahap 1: LLM]──> pose sequence ──[Tahap 2: model video]──> video orang
```

- **Tahap 1 (SLPT)** — LM decoder-only di-fine-tune untuk menghasilkan token pose.
  Supaya pose bisa jadi token, keypoint didiskretisasi (vector quantization).
  Dataset Prompt2Sign dibentuk dari dataset video isyarat yang sudah ada.
- **Tahap 2 (SLVT)** — model generatif video yang dikondisikan pada pose.
  Di sinilah "orang" muncul: piksel manusia disintesis, bukan dirender dari mesh.

Jadi LLM tidak menciptakan orang. LLM hanya menghasilkan kerangka; yang
menciptakan orang adalah model video generatif di tahap kedua.

Catatan kejujuran: arsitektur dua tahap ini diingat dari pengetahuan umum.
Backbone persis tahap 2 belum diverifikasi — perlu dicek ke paper
(arXiv 2405.10718) kalau detail itu dipakai di proposal.

Perbandingan kategori:

```
Proyek ini : teks → huruf → quaternion → render rig 3D  (deterministik)
SignLLM    : teks → token pose → difusi video → piksel  (generatif)
```

Yang pertama bisa di-debug, diulang, dan dipertanggungjawabkan. Yang kedua butuh
GPU besar, bisa halusinasi, dan tidak deterministik.

Biaya meniru SignLLM: dataset pose skala besar, LM text-to-pose terlatih, model
video pose-conditioned. Itu penelitian setahun dengan beberapa GPU.

## Jawaban 3: membangun mesh sendiri — tiga tingkat

**Tingkat 1 — proporsi menyerupai dataset. Realistis.**
Bahan sudah ada: 165 varian × 21 landmark. Bangun mesh tangan utuh (jari menyatu
dengan telapak, selaput antar jari, bantalan ujung jari), lalu skin ke 21 bone.
Hasil: terbaca sebagai tangan manusia, melipat mulus di sendi.

**Tingkat 2 — siluet sama dengan gambar dataset. Bisa, tapi kurang berguna.**
Ini fitting: deform mesh supaya landmark mesh berimpit dengan landmark satu
gambar. Gunanya kecil karena yang dibutuhkan adalah satu mesh generik yang bisa
diposekan ke 26 huruf, bukan 165 mesh per foto.

**Tingkat 3 — tidak bisa dibedakan dari foto. Tidak realistis.**
Dataset berisi foto tangan sungguhan: tekstur, kuku, kerutan, urat, bayangan.
Mesh tanpa tekstur tidak akan menyamainya. Rekonstruksi 3D dari 2D juga ambigu
(satu foto tidak memberi kedalaman sebenarnya).

## Batas bentuk tangan sekarang

Bukan LLM yang membatasi. Ini penyebabnya:

1. **Rigid parenting, bukan skinning.** Tiap kapsul menempel kaku ke satu bone;
   di sendi dua silinder bertemu dan sudutnya terlihat patah. Bola sendi hanya
   tambalan.
2. **Telapak tidak berdeformasi.** Telapak elipsoid kaku; saat mengepal, telapak
   manusia menggembung dan mengerut, punya kita diam.
3. **Tidak ada selaput antar jari.** Jari manusia disambung selaput di pangkal.
4. **Proporsi dirata-rata** dari 165 varian — tangan generik, bukan satu orang.
5. **Tidak ada pergelangan/lengan.** Tangan melayang.
6. **Tidak ada penanganan tabrakan.** Jari bisa saling tembus, terutama huruf
   dua tangan yang offsetnya dari rata-rata.

Poin 1–3 yang membuatnya masih terbaca primitif.

## Tiga jalur perbaikan mesh

| Jalur | Isi | Biaya | Hasil |
|---|---|---|---|
| **A. Poles kosmetik** | taper kapsul, bantalan ujung jari, kuku tipis, telapak lebih rata. Tetap rigid. | beberapa jam | lebih rapi, masih jelas "sosis" |
| **B. SkinnedMesh sendiri** | satu mesh utuh + bobot skin ke 21 bone, dibangun dari data. | beberapa hari | tangan menyatu, sendi melipat mulus |
| **C. Model rigged pihak ketiga** | ambil GLB tangan ber-skeleton, retarget 21 quaternion ke hierarki bone-nya. | paling cepat | bagus, tapi bergantung aset & lisensi |

Risiko jalur B ada di bobot skin: kalau salah, sendi melipat aneh dan hasilnya
lebih buruk daripada kapsul sekarang.

## Langkah jalur B (kalau dipilih)

1. Definisikan mesh istirahat dari data: panjang tulang + offset MCP + radius ruas.
2. Generator membangun geometri: jari menyatu telapak, selaput, telapak bervariasi
   ketebalan.
3. Bobot skin: tiap vertex terikat ke 1–2 bone terdekat, bobot campuran di sekitar
   sendi. Ini kunci lipatan mulus.
4. Ekspor GLB sekali, muat sebagai `SkinnedMesh`.
5. Pose tetap dari 21 quaternion yang sudah ada — `retarget.js` tidak berubah.

## Rekomendasi

- Untuk skala SEMPRO: jalur A dulu (murah, tanpa dependensi baru), atau B kalau
  target visualnya "harus terbaca sebagai tangan sungguhan".
- Mesh dan LLM bisa dikerjakan paralel karena tidak saling bergantung, tapi mesh
  lebih terlihat dampaknya di demo.
- Jangan tiru SignLLM untuk SEMPRO.

## Framing yang jujur untuk laporan

Proyek ini adalah **keypoint-driven fingerspelling animation**, bukan SignLLM.
Kalau ditulis "mengadopsi SignLLM", penguji yang tahu paper itu akan bertanya
soal tahap generatifnya — dan di situ tidak ada jawabannya.

Klaim yang bisa dipertahankan:
- Ekstraksi keypoint MediaPipe 21 titik, dua tangan untuk 16 huruf.
- Animasi rig deterministik dari data, tanpa pose hardcode.
- Mesh tangan dari proporsi data.
- (kalau LLM ditambahkan) perencanaan gestur: koreksi teks, segmentasi kata,
  penjadwalan durasi.

## Keputusan yang masih terbuka

- Target visual: "cukup jelas ini tangan" atau "harus realistis"?
- Boleh pakai aset 3D pihak ketiga, atau harus dibangun sendiri?
- Perlu pergelangan/lengan, atau tangan melayang cukup?
- Kalau jalur B: bangun geometri langsung di Three.js, atau lewat Blender + GLB?

---

# Lampiran 2: Blender vs Three.js — dicatat 2026-11-28 13:09

Status: **BELUM DIKERJAKAN — eksekusi besok, bukan sekarang.**
Ini catatan diskusi, bukan instruksi untuk mulai.

## Pertanyaan

Kalau proyek disambungkan ke Blender, apakah agent bisa mengedit dari sana
langsung dan hasilnya dipakai di sini? Atau cukup Three.js saja?

## Tiga skenario

**Skenario 1 — agent mengendalikan Blender lewat Python (`bpy`)**

Blender bisa jalan headless:

```bash
blender --background --python script.py
```

Agent bisa menulis skrip yang membangun mesh, mengatur bobot skin, membuat
armature, lalu mengekspor GLB — tanpa user membuka Blender.

Batas: agent tidak melihat viewport Blender, tidak bisa menggeser objek dengan
mouse, tidak bisa menilai estetika dari dalam Blender. Agent menulis kode,
Blender menjalankannya, agent memeriksa lewat render PNG.

**Skenario 2 — user edit manual, agent verifikasi**

User membuka Blender, membentuk mesh dengan tangan, ekspor GLB ke
`assets/hand3d/models/`. Agent memuat GLB di Three.js, retarget 21 quaternion ke
bone-nya, verifikasi lewat screenshot.

Ini pembagian paling waras untuk tangan yang benar-benar bagus: modeling manual
adalah pekerjaan mata dan tangan, tidak bisa digantikan kode. Agent menyiapkan
spesifikasi (nama bone, hierarki, skala, orientasi) lalu memverifikasi hasilnya.

**Skenario 3 — Three.js saja, prosedural**

Mesh dibangun dari data yang sudah ada (panjang tulang, offset MCP, radius ruas).
Ini "jalur B" di atas. Bisa tanpa dependensi baru, tapi membangun geometri
organik lewat kode melelahkan dan hasilnya cenderung kaku. Blender memberi
sculpting, subdivision, dan preview real-time.

## Rekomendasi

Kombinasi:

- **Blender untuk bentuk** — entah user manual atau agent lewat skrip `bpy` untuk
  bagian yang bisa diprogram (tabung jari, telapak, armature 21 bone, bobot skin).
- **Three.js untuk pose** — `retarget.js` tidak berubah. Yang berubah hanya cara
  mesh dimuat: dari `buildHandRig()` menjadi `GLTFLoader` + `SkinnedMesh`.

## Yang harus dicek sebelum eksekusi besok

1. Apakah Blender terpasang di mesin ini? Versi berapa?
   Kalau belum, apakah boleh install?
2. Kalau pakai Blender: siapa yang modeling — agent lewat `bpy`, atau user manual?
3. Konvensi armature: 21 bone dengan nama apa? (`bone[0..20]` atau nama anatomis
   seperti `wrist`, `index_mcp`, dst.)
4. Format ekspor: GLB (satu file, praktis) atau glTF + bin terpisah?
5. Apakah bobot skin dihitung otomatis (`bpy` armature automatic weights) atau
   manual per vertex?
6. Kalau Blender tidak tersedia: lanjut jalur A (poles kosmetik) atau jalur B
   prosedural di Three.js?

## Rencana eksekusi besok (belum dijalankan)

1. Cek ketersediaan Blender: `blender --version`.
2. Kalau ada: tulis skrip `bpy` untuk armature 21 bone sesuai `PARENTS` di
   `hand-model.js`, ekspor GLB kosong ber-armature sebagai fondasi.
3. Kalau tidak ada: mulai jalur A dulu — taper kapsul, bantalan ujung jari,
   telapak lebih rata — sambil menunggu keputusan aset.
4. Setelah ada GLB: ganti pemuatan mesh di `main.js` ke `GLTFLoader`, verifikasi
   bahwa 21 quaternion masih mempose dengan benar.
5. Uji ulang `test-mesh.mjs`, `test-mesh-pose.mjs`, lalu render video pembanding.

## Catatan

Jangan hapus `hand-model.js` saat migrasi ke GLB — pertahankan sebagai fallback
kalau GLB gagal dimuat, dan sebagai sumber panjang tulang/offset yang dipakai
untuk verifikasi.
