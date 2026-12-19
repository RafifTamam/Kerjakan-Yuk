# Kerjakan Yuk — Ekstensi Brave (Manifest V3)

Ekstensi Brave untuk mencatat tugas, menerima pengingat H-1 pukul 09.00, dan
mengelola History tanpa meninggalkan browser. Seluruh data disimpan lokal di
`chrome.storage.local` pada profil Brave yang dipakai, tanpa server dan tanpa
permintaan jaringan.

## Fitur

- **Popup 360×560** untuk akses cepat dari toolbar Brave.
- **Side Panel** yang dapat dibuka dari tombol di popup dan tetap tampil di
  samping halaman web.
- **Daftar tugas aktif** dengan tenggat opsional, penanda terlambat, tambah,
  ubah, selesai (dengan konfirmasi), dan hapus dengan **Undo 5 detik**.
- **Kalender pop-up** untuk memilih atau menghapus tenggat, termasuk navigasi
  bulan dan keyboard (panah, Enter, Esc).
- **Pengingat H-1 pukul 09.00** saat Brave berjalan, dengan notifikasi yang
  dapat diklik untuk membuka panel pengingat.
- **Panel pengingat** berisi aksi tunda 1/2 jam bila masih memenuhi syarat,
  tandai selesai, abaikan, dan pesan kegagalan notifikasi terakhir.
- **History** tujuh hari terakhir: pulihkan ke daftar aktif, hapus satu tugas,
  atau hapus semua dengan konfirmasi.
- **Pengaturan**: tema Ikuti sistem/Terang/Gelap, toggle pengingat H-1,
  ekspor/impor JSON, dan panduan impor `tasks.json` desktop.
- **Ekspor JSON** mengunduh `kerjakan-yuk-backup-YYYY-MM-DD.json` ke folder
  Unduhan melalui `Blob` + `URL.createObjectURL` (tanpa permission `downloads`).
- **Impor JSON** mendukung berkas ekspor Kerjakan Yuk dan `tasks.json` desktop
  (`{ "schemaVersion": 1, "tasks": [...] }`), menampilkan pratinjau, lalu
  mengganti seluruh data tugas setelah konfirmasi.

## Struktur singkat

```text
extension/
  public/manifest.json       Manifest MV3 ekstensi
  popup.html                 Permukaan popup 360×560
  sidepanel.html             Permukaan Side Panel
  src/background.ts          Service worker (wiring chrome.*)
  src/core/                  Logika murni: protokol, storage, scheduler, badge, History, schema
  src/ui/                    Klien pesan dan komponen UI ekstensi
  src/styles/extension.css   Tema dan seluruh gaya UI ekstensi
```

Logika murni tanggal, pengurutan, validasi, tema, Undo, dan tipe dipakai ulang
dari `src/core/` milik aplikasi desktop. UI ekstensi sama sekali tidak memakai
`innerHTML`, `outerHTML`, atau `insertAdjacentHTML` (ikon SVG dibangun memakai
`document.createElementNS`), tidak memuat skrip inline, dan tidak mengambil font
atau aset dari URL jaringan.

## Build dan memuat unpacked

Prasyarat: Node.js 20.19+ dan Brave dengan dukungan Side Panel (Chromium 116+).

```powershell
npm install
npm run build:ext
```

Hasil build ada di `dist-ext/`. Lalu:

1. Buka `brave://extensions`.
2. Aktifkan **Developer mode**.
3. Pilih **Load unpacked** dan arahkan ke folder `dist-ext/`.
4. Sematkan ikon Kerjakan Yuk di toolbar Brave.
5. Klik ikon untuk membuka popup, atau tekan tombol **Buka di Side Panel** di
   popup untuk membuka Side Panel.

Setiap kali kode diubah, jalankan `npm run build:ext` lalu klik **Reload** pada
kartu ekstensi di `brave://extensions`.

Pemeriksaan proyek:

```powershell
npm run check      # typecheck + ESLint + Vitest
npm run build:ext  # build produksi ke dist-ext/
```

## Migrasi data dari aplikasi desktop

1. Di aplikasi desktop, ekspor data JSON atau buka berkas
   `%APPDATA%\com.kerjakanyuk.desktop\tasks.json`.
2. Di ekstensi, buka **Pengaturan → Impor JSON** (sebaiknya dari Side Panel
   bila dialog berkas membuat popup tertutup).
3. Pilih berkas JSON. Ekstensi memeriksa batas ukuran 8 MB UTF-8 dan
   memvalidasi seluruh tugas sebelum mengirim apa pun ke service worker.
4. Periksa pratinjau jumlah tugas aktif dan History, lalu konfirmasi
   **Impor & ganti**. Seluruh data tugas di ekstensi diganti; tema dan
   pengaturan pengingat tidak berubah. History yang lebih tua dari tujuh hari
   dibuang otomatis oleh service worker.

Ekspor berkala disarankan sebagai cadangan. Data ekstensi terikat pada profil
Brave dan tidak tersinkron ke perangkat lain.

## Keterbatasan MV3 dan catatan keamanan

- Pengingat hanya berjalan selama Brave aktif. Jika Brave ditutup saat jadwal
  pengingat lewat, notifikasi dikirim saat Brave dijalankan kembali; alarm MV3
  juga dapat terlambat sesuai kebijakan browser.
- Tidak ada ikon system tray, autostart, always-on-top, atau tutup ke tray
  seperti aplikasi desktop.
- Popup dapat tertutup saat dialog berkas sistem terbuka. Gunakan Side Panel
  untuk impor/ekspor bila hal ini terjadi.
- Tidak ada permission `downloads`, `unlimitedStorage`, `tabs`, atau host
  permission. Ekspor memakai unduhan berkas lokal; impor hanya membaca berkas
  yang dipilih pengguna. Kuota `chrome.storage.local` tetap terbatas dan
  kesalahan kuota ditampilkan dengan pesan yang mudah dipahami.
- Service worker tidak pernah membuka akses berkas otomatis; path
  `%APPDATA%\com.kerjakanyuk.desktop\tasks.json` hanya ditampilkan sebagai
  panduan untuk dipilih manual lewat tombol impor.
- Field `key` di `manifest.json` adalah kunci publik untuk menjaga ID ekstensi.
  Jangan pernah menaruh kunci privat penandatanganan (misalnya berkas `.pem`)
  di dalam repositori, folder ekstensi, atau artefak build. Simpan kunci privat
  terpisah di lokasi aman di luar repo.
- Ikon di `public/icons/` dibuat lokal dan dibundel ke `dist-ext/`; tidak ada
  aset atau font eksternal yang dimuat saat ekstensi berjalan.

## Daftar uji manual singkat di Brave

- [ ] Popup terbuka berukuran 360×560 dan tidak ada scroll halaman di luar
      daftar.
- [ ] Tambah, ubah judul/tenggat lewat kalender, tandai selesai, dan hapus
      tugas; snackbar Undo memulihkan tugas dalam 5 detik.
- [ ] Tombol **Buka di Side Panel** membuka Side Panel di jendela Brave yang
      sama, lalu popup tertutup.
- [ ] Perubahan tema dan toggle pengingat tersimpan setelah popup ditutup dan
      dibuka lagi.
- [ ] Tugas bertenggat besok memicu notifikasi pada pukul 09.00 H-1; klik
      notifikasi membuka panel pengingat dengan item yang benar.
- [ ] Aksi tunda, tandai selesai, dan abaikan di panel pengingat memperbarui
      daftar, badge toolbar, dan History.
- [ ] History menampilkan tugas selesai, pulihkan/hapus/hapus semua bekerja,
      dan tugas lebih dari tujuh hari terhapus setelah History dibuka.
- [ ] Ekspor JSON mengunduh berkas `kerjakan-yuk-backup-YYYY-MM-DD.json` dan
      bisa diimpor kembali.
- [ ] Impor `tasks.json` desktop menampilkan pratinjau, meminta konfirmasi
      replace-all, dan menolak berkas rusak atau lebih dari 8 MB dengan pesan
      yang jelas.
