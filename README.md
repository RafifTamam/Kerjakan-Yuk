# Kerjakan Yuk

Aplikasi to-do list desktop untuk Windows 11, dibangun dengan **Tauri v2 + TypeScript (Vanilla) + Vite + CSS biasa**. Data tugas disimpan lokal, tanpa akun, sinkronisasi cloud, atau telemetri.

## Fitur

- Daftar tugas aktif dengan pengurutan otomatis: tenggat terdekat lebih dulu, lalu waktu pembuatan; tugas tanpa tenggat di paling bawah.
- Tambah/edit tugas dengan tenggat opsional melalui kalender pop-up kecil (format tanggal `18 Okt 2026`, label `Hari ini` / `Besok` / `Terlambat`).
- Penanda merah untuk tugas terlambat (setelah tanggal tenggat berlalu).
- Tandai selesai dengan konfirmasi; tugas pindah ke **History** (terbaru di atas) dan dapat **dipulihkan** dengan tenggat aslinya.
- Hapus tugas aktif dengan konfirmasi dan **Urungkan selama 5 detik**.
- **Pengingat H-1 pukul 09.00** (waktu lokal Windows) melalui notifikasi (toast) Windows.
  - Jika tenggat ditambahkan/diubah setelah pukul 09.00 H-1: pengingat pengganti **satu jam setelah tindakan**, selama masih sebelum tenggat berlalu.
  - Pengingat terlewat (aplikasi tertutup / laptop tidur) digabung menjadi **satu rangkuman** (maksimal 3 nama tugas + "dan N tugas lainnya").
  - Klik toast yang masih aktif membuka jendela aplikasi dan panel pengingat di dalam aplikasi.
  - **Tunda 1 jam / 2 jam per tugas** dari panel pengingat; tidak tersedia untuk tugas yang sudah terlambat atau bila penundaan akan melewati batas tenggat.
- **System tray**: tombol X menyembunyikan ke tray (scheduler tetap berjalan), menu klik kanan: **Tampilkan Kerjakan Yuk / Pengaturan / Keluar**.
- **Autostart** saat login Windows, **single instance** (peluncuran kedua hanya menampilkan jendela yang ada), jendela **selalu di atas**, posisi/ukuran jendela disimpan dan dipulihkan (kanan atas 360 × 560 pada peluncuran pertama).
- **Tema**: Gelap, Terang, Ikuti Windows (default).
- **Ekspor/Impor JSON** tervalidasi penuh dengan schema version.
- History dibersihkan otomatis setelah **7 hari** (berdasarkan waktu penyelesaian).
- Uninstaller menanyakan apakah data lokal dipertahankan atau dihapus.

## Persyaratan Toolchain (Windows)

| Kebutuhan | Keterangan |
| --- | --- |
| Windows 11 | WebView2 sudah tersedia bawaan. |
| Node.js ≥ 20.19 | Untuk Vite, TypeScript, dan build frontend. |
| Rust (stable) | `winget install Rustlang.Rustup` (target `x86_64-pc-windows-msvc`). |
| Visual Studio Build Tools 2022 | Workload **Desktop development with C++** (untuk linker MSVC). `winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"` |
| NSIS | **Tidak perlu dipasang manual**; Tauri CLI mengunduh NSIS otomatis saat build pertama (butuh internet sekali). |

## Perintah

```powershell
npm install            # pasang dependensi

npm run tauri:dev      # jalankan aplikasi mode dev (Vite + Tauri)
npm run dev            # dev server Vite (dipakai oleh tauri:dev)

npm run typecheck      # tsc --noEmit
npm run lint           # ESLint
npm test               # unit test TypeScript (Vitest)
npm run test:rust      # unit/integration test Rust (cargo test)

npm run check          # typecheck + lint + unit test (satu perintah)
npm run tauri:build    # build produksi + installer NSIS
npm run icon           # buat ulang app-icon.png + varian ikon Tauri
```

`npm run icon` memakai `tauri icon` untuk membuat ulang seluruh varian ikon platform. Untuk target Windows/NSIS, repo hanya menyimpan 4 ikon aktif yang dirujuk `src-tauri/tauri.conf.json` (`icons/32x32.png`, `icons/128x128.png`, `icons/128x128@2x.png`, `icons/icon.ico`); varian platform lain yang dihasilkan `tauri icon` tidak diperlukan dan tidak perlu di-commit.

Hasil build:

```
src-tauri/target/release/bundle/nsis/Kerjakan Yuk_1.0.0_x64-setup.exe
```

## Code Signing (Windows)

Agar tidak diblokir **Smart App Control (SAC)**, aplikasi dan installer harus ditandatangani dengan sertifikat Authenticode RSA dari CA yang terdaftar di Microsoft Trusted Root Program, plus timestamp RFC 3161.

Jalur yang dipilih: **Certum Individual Cloud CODE** (cloud HSM SimplySign, ± USD 139/tahun). Signing dilakukan di mesin build Windows dengan SimplySign Desktop, bukan di CI cloud.

- Audit dan desain lengkap: [`docs/CODE_SIGNING_AUDIT.md`](docs/CODE_SIGNING_AUDIT.md)
- Runbook langkah demi langkah: [`docs/CODE_SIGNING_PHASE2_CERTUM.md`](docs/CODE_SIGNING_PHASE2_CERTUM.md)

Perintah utama:

```powershell
npm run cert:show        # tampilkan thumbprint sertifikat Certum
$env:CERTUM_THUMBPRINT = "<thumbprint>"
npm run tauri:build:signed
npm run verify:signatures
```

Konfigurasi signing **belum aktif** karena sertifikat belum dibeli. Jangan pernah menyimpan private key, password, OTP, atau PFX di repositori.

## Lokasi Data Lokal Desktop

`%APPDATA%\com.kerjakanyuk.desktop\`

| Berkas | Isi |
| --- | --- |
| `tasks.json` | Data tugas aktif dan History (`{ schemaVersion, tasks[] }`). Tenggat adalah tanggal kalender `YYYY-MM-DD`. |
| `prefs.json` | Preferensi aplikasi: tema, posisi/ukuran jendela, status inisialisasi autostart. Tidak ikut terekpsor. |
| `scheduler.json` | Keadaan runtime pengingat (jadwal berikutnya per tugas, tunda berjalan, item panel). Bukan sumber kebenaran dan dapat dihapus dengan aman. |
| `tasks.corrupt-<waktu>.json` | Cadangan berkas tugas rusak (hanya dibuat saat Anda memilih "Cadangkan & mulai kosong"). |
| `prefs.corrupt-<waktu>.json` | Cadangan preferensi yang rusak (dibuat otomatis karena preferensi bukan data utama). |

Berkas tugas yang rusak **tidak pernah ditimpa diam-diam**: aplikasi menampilkan banner dengan pilihan **Buka folder data** atau **Cadangkan & mulai kosong**.

## Ekspor dan Impor

- **Ekspor** (Pengaturan → Ekspor data) menghasilkan JSON `{ schemaVersion, exportedAt, tasks[] }` berisi tugas aktif dan History saja — preferensi dan keadaan runtime tidak disertakan.
- **Impor** (Pengaturan → Impor data) memvalidasi seluruh berkas lebih dulu (struktur, schema version, tipe field, format tanggal/timestamp, ID ganda, konsistensi status). Bila valid, aplikasi menampilkan ringkasan (jumlah tugas aktif dan History) dan meminta konfirmasi sebelum **mengganti seluruh** data tugas. Impor tidak pernah menggabungkan data dan tidak mengubah pengaturan aplikasi.
- Setelah impor: jadwal pengingat dihitung ulang dan History yang sudah melewati 7 hari dibersihkan.

## Notifikasi: Dev vs Terinstal

- **Mode dev (`npm run tauri:dev`)**: toast Windows menampilkan identitas PowerShell/host dev, bukan ikon aplikasi. Ini normal; perilaku native harus diuji dari aplikasi terinstal.
- **Aplikasi terinstal**: toast tampil dengan nama dan ikon Kerjakan Yuk sesuai izin notifikasi Windows.
- Batas resmi Windows/Tauri: event **klik** toast hanya dilaporkan selagi toast masih berada di layar; bila toast sudah berpindah ke Action Center, klik tidak selalu menghasilkan aktivasi. Panel pengingat tetap selalu dapat dibuka dari menu tray → **Tampilkan Kerjakan Yuk**.
- Bila notifikasi dimatikan di Windows, Pengaturan menampilkan status dan arahan mengaktifkannya (Windows → Sistem → Notifikasi). Aplikasi tidak menampilkan dialog berulang saat pengiriman gagal; kegagalan terakhir dicatat di Pengaturan.

## Autostart, Tray, dan Selesai

- Saat pertama dijalankan, aplikasi mendaftarkan autostart untuk pengguna saat ini (sesuai PRD). Bila entri autostart hilang (mis. setelah uninstall lalu pasang ulang dengan data dipertahankan), entri dipulihkan otomatis saat aplikasi dijalankan. Hapus entri melalui Pengaturan Windows → Aplikasi → Mulai Otomatis bila tidak diinginkan (bukan fitur kontrol di dalam aplikasi, mengikuti PRD 8.6).
- X = sembunyikan ke tray (proses dan pengingat tetap berjalan). Minimize = normal ke taskbar. **Keluar** (menu tray) menghentikan proses sepenuhnya.
- Pengingat terlewat diperiksa saat aplikasi mulai, setiap kali scheduler menemukan waktunya terlewat, saat jendela difokuskan, dan paling lambat setiap **60 detik** (jaring pengaman untuk kasus sleep/resume — Tauri v2 tidak menyediakan event khusus "bangun dari sleep", sehingga pengingat dapat tertunda hingga ± 60 detik setelah sistem bangun).

## Uninstall

Uninstaller NSIS menanyakan: **pertahankan data lokal** (disarankan) atau **hapus data lokal**. Data tidak pernah dihapus tanpa pilihan eksplisit:

- jawaban **Tidak** pada dialog → folder data dipertahankan;
- uninstall **senyap** (`uninstall.exe /S`, mis. oleh alat manajemen) **selalu mempertahankan data** karena tidak ada jawaban eksplisit;
- entri autostart selalu dibersihkan karena aplikasinya memang sedang dihapus.

Pemasangan ulang/upgrade tidak menyentuh folder data.

## Privasi

- Tidak ada koneksi jaringan, akun, analytics, telemetri, atau pengiriman data tugas ke pihak ketiga.
- Mode desktop menyimpan data melalui IPC lokal antara UI dan proses Tauri; data tugas tidak dikirim ke server.
- Kebijakan Content Security Policy membatasi halaman ke `'self'` (tanpa skrip pihak ketiga).

## Struktur Proyek

```
├─ index.html                # kerangka halaman
├─ scripts/make-icon.mjs     # pembuat ikon (PNG murni, tanpa dependensi)
├─ src/
│  ├─ core/                  # logika murni + unit test (urutan, tanggal, validasi, tema, undo)
│  ├─ services/              # kontrak data, adapter Tauri, notifikasi, ekspor/impor
│  ├─ ui/                    # komponen tampilan (kartu, form, kalender, panel pengingat, dialog)
│  ├─ styles/                # CSS: tema, dasar, komponen
│  └─ main.ts                # bootstrap
└─ src-tauri/
   ├─ src/
   │  ├─ main.rs            # entry point binary
   │  ├─ lib.rs             # setup Tauri, plugin, tray, dan scheduler
   │  ├─ commands.rs        # seluruh perintah IPC
   │  ├─ diag.rs            # diagnostik event notifikasi
   │  ├─ history.rs         # pembersihan History tujuh hari
   │  ├─ model.rs           # model tugas + validasi
   │  ├─ prefs.rs           # preferensi aplikasi
   │  ├─ store.rs           # tulis-baca atomik, validasi schema, parsing impor
   │  ├─ scheduler.rs       # aturan waktu pengingat (fungsi murni + tes)
   │  ├─ runtime.rs         # loop scheduler + pengiriman toast
   │  ├─ state.rs           # keadaan aplikasi + snapshot UI
   │  ├─ window.rs          # penempatan + persistensi jendela
   │  └─ tray.rs            # ikon tray dan menunya
   ├─ capabilities/          # izin Tauri minimal (dialog + notifikasi + inti)
   ├─ windows/hooks.nsh      # hook uninstaller (pilihan hapus data)
   └─ tauri.conf.json
```

## Pengujian

```powershell
npm run check      # tsc + ESLint + Vitest (logika frontend)
npm run test:rust  # cargo test (aturan pengingat, penyimpanan, impor, pembersihan History)
```

Uji manual pada Windows 11 (installer terpasang) mencakup: autostart, penempatan selalu-di-atas, tray dan menunya, toast notifikasi + klik, sleep/resume, tanggal lintas hari, dan uninstall dengan kedua pilihan data.
