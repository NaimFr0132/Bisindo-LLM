# Tugas untuk Hermes agent: buat, validasi, dan pasang hand.glb

Proyek: `D:\SEMPRO\BISINDO\hand3d` (Three.js + Vite, tampilan tangan BISINDO).
Model sumber: `public\Tangan 2.blend`. App memuat `public\hand.glb` lewat
`src/glb-hand.js`.

## Tujuan
Hasilkan GLB baru dari `.blend` terbaru, buktikan lolos validasi, lalu pasang
sebagai `public\hand.glb` HANYA jika semua uji lulus.

## Aturan keras (jangan dilanggar)
1. JANGAN ganti nama bone, objek `Rig.*`, `Skin.*`, `Nail *`. `src/glb-hand.js`
   memetakan 21 bone per sisi berdasarkan nama.
2. JANGAN edit `src/glb-hand.js`, `retarget.js`, atau `Tangan 2.blend`.
   Script ekspor tidak menyimpan `.blend` (jangan ditambahkan).
3. JANGAN menimpa `public\hand.glb` sebelum `validate-glb.mjs` mencetak
   `VALIDATE_OK`. Selalu buat cadangan `hand.prev.glb` dulu.
4. Ekspor TANPA animasi, selalu dari frame 1 (script sudah memaksanya). Klip
   tepuk menggerakkan objek armature dan akan membuat tangan jungkir di app.
5. Jika langkah mana pun gagal: berhenti, jangan lanjut ke langkah berikutnya,
   laporkan pesan error apa adanya.

## Prasyarat
- `.blend` sudah disimpan (Ctrl+S) dengan versi yang mau diekspor. Script
  membaca file di disk, bukan sesi Blender yang sedang terbuka.
- Blender 5.x: `C:\Program Files\Blender Foundation\Blender 5.3\blender.exe`
- Node.js dan `npm install` sudah pernah dijalankan di folder proyek.

## Langkah (PowerShell, dari folder hand3d)
```powershell
cd D:\SEMPRO\BISINDO\hand3d

# 1) Ekspor ke file sementara (tidak menyentuh hand.glb)
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background "public\Tangan 2.blend" `
  --python scripts\export-glb-v2.py -- --out public\hand.next.glb
#    Harus ada baris: EXPORT_OK: ...
#    Jika ada PREFLIGHT_GAGAL: berhenti dan laporkan.

# 2) Validasi kontrak GLB <-> glb-hand.js
node scripts\validate-glb.mjs public\hand.next.glb
#    Harus berakhir dengan: VALIDATE_OK   (WARN boleh, FAIL tidak boleh)

# 3) Cadangkan lalu pasang
Copy-Item public\hand.glb public\hand.prev.glb -Force
Copy-Item public\hand.next.glb public\hand.glb -Force

# 4) Jalankan uji yang sudah ada (cara jalannya ada di header tiap file)
node test-ab.mjs
node test-all.mjs
node test-browser.mjs
node test-viewports.mjs
node shot-all.mjs
```

## Kriteria lulus
- `EXPORT_OK` muncul dan `VALIDATE_OK` muncul.
- Semua `test-*.mjs` di langkah 4 lulus, `shot-all.mjs` 26/26 tile berisi tangan.
- Periksa `one-A.png` dan `sheet-alphabet.png` secara visual: tangan tidak
  jungkir, tidak terpotong, jempol tidak aneh.

## Rollback (jika ada uji gagal)
```powershell
Copy-Item public\hand.prev.glb public\hand.glb -Force
```
Lalu laporkan uji mana yang gagal dan pesannya.

## Hal yang perlu dicek mata (bukan otomatis)
- Model sekarang punya lengan bawah 13 cm. Jika pembingkaian kamera memakai
  bounding box mesh, tangan bisa tampak lebih kecil/terpotong. Periksa
  `FIT_WIDTH` di `src/main.js` dan hasil `test-viewports.mjs`.
- Jempol dipanjangkan (arah bone tidak berubah, hanya panjang). Pemetaan
  rotasi seharusnya sama, tapi lihat pose A, B, dan huruf yang memakai jempol.

## Opsi
- `-- --apply-modifiers` pada langkah 1 menerapkan Solidify kuku (kuku jadi
  bertebal tepi, +0,4 MB). Default mati agar sama dengan perilaku lama.

## Laporan yang diminta
Tempel: baris `EXPORT_OK`, seluruh keluaran `validate-glb.mjs`, ringkasan hasil
tiap uji (lulus/gagal), ukuran `hand.glb` lama vs baru, dan apakah rollback
dilakukan.
