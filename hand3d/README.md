# BISINDO Hand 3D — fingerspelling Three.js

Avatar tangan 3D untuk menampilkan fingerspelling BISINDO (A–Z) dari dataset
keypoint MediaPipe yang sudah diekstrak. Satu model tangan tetap; pose hanya
diatur lewat rotasi 21 tulang, tidak ada mesh yang dibuat ulang per huruf.

Stack: Three.js (ES module) + Vite. Tanpa framework UI.

## Jalankan

```bash
cd D:/SEMPRO/BISINDO/hand3d
npm install
npm run dev
```

Buka URL yang dicetak Vite (biasanya http://localhost:5173).

Build produksi:

```bash
npm run build      # hasil di dist/
npm run preview    # sajikan hasil build
```

## Pemakaian

- Ketik kata di kolom input, tekan Enter atau tombol **Play**.
- **Pause** menghentikan animasi di frame saat itu, **Play** melanjutkan.
- **Stop** mengosongkan layar dan mereset rangkaian.
- Slider **kecepatan** 0.25×–3×, memengaruhi kecepatan transisi dan tahan.
- Default saat halaman dibuka: memutar `SAYA`.

Dari console browser:

```js
playSequence('HALO')       // putar rangkaian huruf
getPlayer().pause()        // jeda
getPlayer().play()         // lanjut
getPlayer().stop()         // reset
getPlayer().setSpeed(2)    // percepat
```

## File

```
hand3d/
├── index.html                      # UI: viewport, kontrol, HUD, status
├── package.json
├── public/
│   └── bisindo_keypoints_all.json  # bundle keypoint A–Z (sumber pose)
├── src/
│   ├── hand-model.js               # rig tetap 21 tulang + geometri
│   ├── retarget.js                 # keypoint → quaternion tulang
│   ├── player.js                   # playSequence, slerp, play/pause/speed
│   └── main.js                     # scene, kamera, cahaya, wiring UI
└── (skrip uji, lihat bagian Uji)
```

| File | Tanggung jawab |
|---|---|
| `src/hand-model.js` | Membangun satu rig 21 bone sekali. Panjang tulang dihitung dari rata-rata seluruh varian di bundle — bukan angka hardcode. Menyediakan `applyBoneQuats` / `readBoneQuats`. |
| `src/retarget.js` | Konversi sistem koordinat MediaPipe → Three.js, normalisasi per tangan, pemilihan varian, dan konversi keypoint menjadi quaternion lokal per tulang. |
| `src/player.js` | Mesin waktu: `playSequence()`, slerp antar huruf, fase hold, play/pause/stop, pengali kecepatan. Tidak tahu apa-apa soal geometri. |
| `src/main.js` | Scene, kamera & cahaya statis, dua rig (kanan/kiri), pemetaan pose ke rig, kontrol UI, render loop. |

## Cara kerja

### Satu model, pose lewat rotasi

`buildHandRig()` dipanggil **sekali** untuk masing-masing tangan. Hierarki bone
mengikuti 21 landmark MediaPipe:

```
bone[i]  = segmen dari landmark parent[i] ke landmark i
joint[i] = ujung bone[i], tempat bone anak menggantung
```

`PARENTS = [-1, 0,1,2,3, 0,5,6,7, 0,9,10,11, 0,13,14,15, 0,17,18,19]`

Karena setiap bone berputar pada sumbu +Y lokalnya (silinder default Three.js),
pose cukup diterapkan sebagai quaternion per bone lewat `applyBoneQuats()`.
Tidak ada geometri yang dibangun ulang saat huruf berganti.

### Normalisasi per frame

Untuk setiap tangan pada setiap huruf:

1. **Origin** = landmark 0 (pergelangan) tangan itu sendiri.
2. **Unit skala** = jarak 3D landmark 0 → 9 (MCP jari tengah) tangan itu sendiri.
3. Semua titik dikurangi origin lalu dibagi unit.

Karena tiap tangan dinormalisasi ke origin-nya sendiri, kedua tangan akan
menumpuk di titik nol. Offset pergelangan antar tangan karena itu dihitung
terpisah (`offset`, dalam satuan unit tangan acuan) dan dipakai untuk
memposisikan rig. Pasangan tangan dipusatkan lewat rata-rata offset agar tidak
bergeser ke satu sisi.

### Transisi

- Slerp quaternion per tulang, durasi **150 ms** (`SLERP_MS`).
- Setelah slerp, pose ditahan **600 ms** (`HOLD_MS`) sebelum huruf berikutnya.
- Easing smoothstep di dalam jendela slerp.
- Tangan yang muncul/hilang antar huruf tidak dipotong mendadak: blend memakai
  sisi yang tersedia, sehingga rig hanya berubah visibilitas.
- Huruf pertama di-slerp dari pose netral (identitas), bukan dari pose huruf lain.

## Uji

```bash
node test-ab.mjs          # A & B: rig, pose, quaternion, slerp, huruf tak dikenal
node test-all.mjs         # seluruh A–Z + SAYA + rangkaian penuh
```

Uji browser butuh server di port 5199:

```bash
npx vite build
npx vite preview --port 5199 --strictPort   # terminal terpisah
node test-browser.mjs     # Chromium + WebGL nyata: render, animasi, play/pause, speed
node test-viewports.mjs   # 6 ukuran viewport, termasuk portrait & sempit
node shot-all.mjs         # contact sheet 26 huruf → sheet-alphabet.png
node shot-one.mjs A       # satu huruf ukuran penuh → one-A.png
```

Status terakhir seluruh suite: lulus.

## Asumsi eksplisit

**Sistem koordinat.** MediaPipe memakai x ke kanan, y ke **bawah**, z makin
negatif makin dekat kamera. Three.js memakai y ke **atas**. Konversi yang dipakai:

```
tx =  x
ty = -y
tz = -z
```

Tanpa pencerminan pada sumbu mana pun. Kalau ternyata tampilan terbalik
kiri-kanan saat dipakai di produksi, penyebabnya konvensi ini — bukan bug data.

**Handedness.** Label `handedness` dari MediaPipe dipakai apa adanya, tanpa
dibalik. Catatan penting: MediaPipe memberi label relatif terhadap citra, dan
dataset ini berisi foto orang lain (bukan selfie), jadi label "Left"/"Right"
mengikuti konvensi dataset, bukan konvensi anatomis pengguna. Konsekuensi:
tangan yang ditampilkan sebagai "kanan" bisa jadi adalah tangan kiri anatomis.

Tiga huruf pernah punya data cacat dan sudah diperbaiki di tahap ekstraksi
(bukan ditambal di runtime):

- **A** — sebelumnya hanya 1 tangan, sekarang 12 varian dua tangan.
- **G** — sebelumnya tidak ada varian dua tangan, sekarang 10.
- **Q** — sebelumnya ada varian dengan dua tangan berlabel sama-sama "Right",
  sekarang 10 varian dengan label kanan + kiri.

**Normalisasi.** Per tangan, seperti dijelaskan di atas. Offset antar tangan
dihitung dalam satuan unit tangan acuan, jadi skalanya konsisten.

**Panjang tulang.** Rata-rata dari seluruh varian di bundle, dinormalisasi per
gambar. Tidak ada panjang tulang yang ditulis manual.

**Huruf satu tangan.** Huruf di luar
`ABDFGHKMNPQSTWXY` hanya memakai satu tangan; rig lainnya disembunyikan
(`visible = false`). Tidak ada pose pengganti yang dikarang.

**Durasi hold 600 ms.** Spesifikasi hanya menyebut slerp 150 ms. Hold dipilih
600 ms agar tiap huruf terbaca; ubah `HOLD_MS` di `src/player.js` bila perlu.

**Kamera.** Statis, tanpa orbit dan tanpa auto-rotate. Jarak kamera disesuaikan
hanya saat resize (bukan animasi) supaya tangan tetap utuh di viewport
portrait/sempit. Target dan FOV tidak berubah.

**Pencahayaan.** Tiga directional light + ambient, semuanya diam.

## Batasan

- Hanya huruf A–Z. Angka, tanda baca, dan spasi dibuang; `"HALO DUNIA"`
  menjadi `HALODUNIA`.
- Ini fingerspelling, bukan isyarat kata utuh.
- Satu varian per huruf dipilih dari yang tersedia di bundle (yang pertama
  memiliki kedua tangan untuk huruf dua tangan).
- Tidak ada IK, tidak ada simulasi fisika, tidak ada kulit/tekstur — hanya rig
  tulang.

## Troubleshooting

| Gejala | Sebab / solusi |
|---|---|
| Canvas hitam/kosong | WebGL context hilang. Di browser biasa, reload halaman. Di Chromium headless, jangan buka banyak halaman WebGL sekaligus — pakai satu halaman dan reload. |
| Tangan terpotong di layar HP | Seharusnya tidak terjadi; `resize()` menyesuaikan jarak kamera. Kalau terjadi, naikkan `FIT_WIDTH` di `src/main.js`. |
| Huruf dilewati | Huruf tidak ada di bundle. Pesan muncul di bar status. |
| Pose terlihat cermin | Lihat asumsi sistem koordinat dan handedness di atas. |
| `Cannot find module 'three'` | Jalankan `npm install` di `hand3d/`. |
