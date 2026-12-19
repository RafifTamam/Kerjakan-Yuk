# Kerjakan Yuk

**Kerjakan Yuk** adalah ekstensi browser **Brave (Manifest V3)** untuk manajemen tugas harian secara lokal tanpa cloud. Seluruh data tugas disimpan langsung di `chrome.storage.local` pada profil browser Anda — tanpa akun, tanpa server, tanpa telemetri, dan tanpa koneksi jaringan.

## Fitur Utama

- **Popup `360×560` & Side Panel**: Akses cepat dari ikon toolbar Brave atau buka berdampingan dengan halaman web melalui Side Panel.
- **Badge Angka Toolbar**: Menampilkan jumlah tugas aktif yang jatuh tempo hari ini atau sudah terlambat langsung pada ikon ekstensi.
- **Pengingat H-1 Pukul 09.00**: Notifikasi lokal untuk tugas bertenggat besok (beserta panel pengingat untuk tunda 1/2 jam, tandai selesai, atau abaikan).
- **History & Auto-Purge > 7 Hari**: Tugas yang selesai masuk ke History, dapat dipulihkan kembali ke daftar aktif, dan dibersihkan otomatis setelah melewati 7 hari.
- **Undo 5 Detik**: Urungkan penghapusan tugas aktif dengan cepat melalui snackbar dalam 5 detik, dilengkapi pengurutan tenggat otomatis dan kalender pop-up.
- **Tema Terang, Gelap, & Sistem**: Menyesuaikan tampilan mengikuti tema sistem secara bawaan, atau pilih mode Terang/Gelap secara manual.
- **Ekspor & Impor JSON**: Cadangkan dan pulihkan seluruh tugas melalui berkas JSON tervalidasi (mendukung pula migrasi `tasks.json` dari versi desktop lama).

## Build & Pasang di Brave

**Prasyarat:** Node.js ≥ 20.19 dan browser Brave (Chromium 116+ dengan dukungan Side Panel).

1. Pasang dependensi dan jalankan build ekstensi:

   ```powershell
   npm install
   npm run build:ext
   ```

2. Buka `brave://extensions` di browser Brave.
3. Aktifkan **Developer mode** di pojok kanan atas.
4. Klik **Load unpacked**, lalu pilih folder `dist-ext/` hasil build.
5. Sematkan ikon **Kerjakan Yuk** di toolbar Brave untuk mulai menggunakan Popup atau Side Panel.

Untuk menjalankan pemeriksaan tipe, linter, dan unit test:

```powershell
npm run check
```

Panduan lengkap mengenai arsitektur ekstensi, migrasi data, batasan Manifest V3, serta daftar uji manual tersedia di [**`extension/README.md`**](extension/README.md).

## Arsip Versi Desktop (Tauri)

Kode aplikasi desktop Windows generasi awal berbasis **Tauri v2** (di folder `src-tauri/`, beserta skrip PowerShell dan konfigurasi installer NSIS) tetap disimpan di repositori ini **sebagai arsip semata**. Pengembangan **Kerjakan Yuk** kini berfokus penuh pada **Ekstensi Browser Brave (Manifest V3)**, sehingga wajar apabila **Rust**, **PowerShell**, dan **NSIS** masih tercatat pada statistik bahasa di halaman GitHub repositori ini.
