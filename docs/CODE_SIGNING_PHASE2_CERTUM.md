# Fase 2 — Runbook Signing Certum Individual Cloud

**Proyek:** Kerjakan Yuk
**Jalur:** Certum Individual Cloud CODE (via SSLmentor atau Certum langsung)
**Status:** menunggu pembelian dan validasi oleh pengguna
**Terakhir diperbarui:** 19 Desember 2026

---

## 1. Ringkasan

Dokumen ini adalah panduan operasional untuk:

1. Membeli dan mengaktifkan sertifikat Certum Individual Cloud CODE.
2. Menyiapkan SimplySign Desktop dan mesin build.
3. Membangun installer Kerjakan Yuk yang ditandatangani dan bertimestamp.
4. Memverifikasi tanda tangan.
5. Menguji penerimaan Smart App Control (SAC) di Windows 11.

**Belum ada pembelian atau signing yang dilakukan.** Harga dan ketersediaan dapat berubah; verifikasi saat checkout.

---

## 2. Yang dibeli

| Item | Keterangan |
|---|---|
| Produk | **Certum Cloud CODE Signing Individual** (Certum Individual CODE) |
| Perkiraan harga | **USD 139/tahun** (SSLmentor, tanpa VAT); multi-year: USD 127/tahun (2 tahun), USD 115/tahun (3 tahun) |
| Masa berlaku sertifikat | Maksimal **460 hari** per penerbitan; paket multi-year memerlukan reissue |
| Kuota | **5.000 signature/bulan** |
| Private key | Cloud HSM Certum; **tidak bisa diekspor sebagai PFX** |
| Signing tool | `signtool.exe` (Windows SDK) melalui **SimplySign Desktop** |
| Timestamp | RFC 3161: `http://time.certum.pl` |
| Penggunaan komersial | **Diizinkan**, termasuk software closed-source |
| Nama penerbit | Nama individu (CN dan O) + kota/provinsi/negara; bukan nama badan usaha |
| Invoice | Atas nama pribadi, tanpa detail badan usaha |

**Prasyarat pemohon:**

- Individu, minimal 18 tahun.
- Memiliki KTP/paspor yang berlaku.
- Memiliki bukti alamat: tagihan listrik/air/gas/internet atas nama sendiri, atau dokumen alternatif yang disetujui CA (mis. perjanjian sewa).
- Memiliki smartphone untuk aplikasi SimplySign (OTP).
- Negara pemohon tidak terkena sanksi (Indonesia tidak termasuk daftar larangan Certum).

---

## 3. Dokumen validasi

Siapkan sebelum memulai:

1. **Identitas:** KTP, SIM, atau paspor yang masih berlaku. Jika memungkinkan, alamat di dokumen sama dengan alamat penagihan.
2. **Bukti alamat:** tagihan utilitas atau internet tetap (bukan tagihan ponsel). Tagihan sewa/bank statement dapat diterima secara kasus per kasus.
3. **Face scan:** dilakukan online melalui alur verifikasi Certum; kamera ponsel biasanya lebih baik daripada webcam.
4. **Email aktif:** pantau folder spam karena sebagian komunikasi validasi bisa masuk ke sana.

Waktu penerbitan: **3+ hari kerja** setelah dokumen lengkap. Tidak ada jaminan ETA.

---

## 4. Pembelian dan aktivasi

### 4.1 Pembelian

Rekomendasi: beli melalui **SSLmentor** (reseller resmi Certum) atau langsung ke Certum.

Langkah:

1. Buka halaman produk Certum Individual Cloud CODE.
2. Pilih masa berlaku (1 tahun disarankan untuk percobaan pertama).
3. Isi data pemohon **persis seperti dokumen identitas**.
4. Selesaikan pembayaran (kartu/PayPal/transfer sesuai penyedia).
5. Simpan invoice dan nomor order.

**Jangan** memilih produk document signing atau TLS. Produk harus **CODE signing**.

### 4.2 Validasi

1. Ikuti tautan verifikasi dari CA/reseller.
2. Unggah identitas dan bukti alamat.
3. Selesaikan face scan.
4. Balas permintaan tambahan dari tim validasi dengan cepat.
5. Setelah disetujui, Anda menerima akses SimplySign dan sertifikat diterbitkan.

### 4.3 Aktivasi SimplySign

1. Pasang **SimplySign** di smartphone.
2. Pasang **SimplySign Desktop** di mesin build (Windows 10/11 x64).
3. Buka SimplySign Desktop → **Connect to SimplySign**.
4. Masukkan username dan token dari aplikasi ponsel.
5. Pastikan sertifikat CODE terlihat di daftar kartu/sertifikat.

Catatan:

- Sesi SimplySign aktif **maksimal 2 jam**. Hubungkan ulang jika habis.
- Private key tetap di cloud; SimplySign Desktop hanya menyediakan virtual smart card.
- Beberapa operasi signing dapat meminta PIN/OTP. Siapkan interaksi di mesin build.

---

## 5. Siapkan mesin build

Mesin audit saat ini **tidak bisa** dipakai karena Application Control memblokir build script Rust (`os error 4551`). Gunakan salah satu:

- PC Windows kedua, atau
- VM Windows 10/11 x64, atau
- self-hosted GitHub Actions runner di mesin tersebut (opsional).

Yang harus terpasang di mesin build:

| Komponen | Versi/ketentuan |
|---|---|
| Windows | 10/11 x64 |
| Node.js | ≥ 20.19 |
| Rust | stable (target `x86_64-pc-windows-msvc`) |
| Visual Studio Build Tools | C++ build tools + Windows SDK |
| WebView2 | Runtime (biasanya sudah ada di Windows 11) |
| SimplySign Desktop | Versi terbaru dari Certum |
| `signtool.exe` | Dari Windows SDK; tidak harus di `PATH` |

Verifikasi cepat:

```powershell
node --version
rustc --version
cargo --version
npm --version
```

`signtool` dapat ditemukan otomatis oleh script verifikasi. Jika ingin manual:

```powershell
Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin" -Directory |
  Sort-Object Name -Descending |
  ForEach-Object { Join-Path $_.FullName "x64\signtool.exe" } |
  Where-Object { Test-Path $_ }
```

**Jangan menonaktifkan SAC/Defender atau mengubah kebijakan keamanan** untuk membuat build berjalan.

---

## 6. Ambil thumbprint

Dengan SimplySign Desktop terhubung:

```powershell
npm run cert:show
```

Atau:

```powershell
powershell -NoProfile -File scripts/get-code-signing-cert.ps1
```

Yang ditampilkan: store, subject, issuer, tanggal berlaku, `HasPrivateKey`, dan thumbprint.

Salin thumbprint SHA-1 (40 karakter heksadesimal) dari sertifikat Certum:

```powershell
$env:CERTUM_THUMBPRINT = "A1B2C3D4E5F6..."
```

Thumbprint berubah jika sertifikat di-reissue. Jangan menyimpan thumbprint di file yang di-commit.

---

## 7. Build + signing

Dari root proyek:

```powershell
npm ci
$env:CERTUM_THUMBPRINT = "<thumbprint>"
npm run tauri:build:signed
```

Yang dilakukan script:

1. Validasi thumbprint dan sertifikat (ada di `Cert:\CurrentUser\My`, punya private key, EKU Code Signing, RSA, belum berlaku/kedaluwarsa).
2. Membuat `src-tauri/tauri.signing.local.json` sementara.
3. Menjalankan `tauri build` dengan:

   ```json
   {
     "bundle": {
       "windows": {
         "digestAlgorithm": "sha256",
         "certificateThumbprint": "<thumbprint>",
         "timestampUrl": "http://time.certum.pl",
         "tsp": true
       }
     }
   }
   ```

4. Tauri menandatangani binary utama, plugin DLL NSIS, installer, dan uninstaller.
5. Script memverifikasi installer `Valid` + timestamp.
6. Konfigurasi sementara dihapus.

Jika kompilasi Rust diblokir Application Control/SAC (`An Application Control policy has blocked this file. (os error 4551)`), script berhenti dengan pesan Bahasa Indonesia yang jelas. Solusinya adalah build + signing di PC/VM Windows terpisah yang tidak memblokir build script lokal; **jangan menonaktifkan SAC/Defender** di mesin utama.

Output installer:

```text
src-tauri\target\release\bundle\nsis\Kerjakan Yuk_1.0.0_x64-setup.exe
```

**Penting:** `src-tauri\target\release\kerjakan-yuk.exe` dapat kembali `NotSigned` setelah bundling. Itu normal; verifikasi binary yang terinstal.

---

## 8. Verifikasi

Sebelum instalasi:

```powershell
npm run verify:signatures
```

Setelah instalasi:

```powershell
npm run verify:signatures -- -RequireInstalled
```

Script memeriksa:

- installer NSIS,
- `%LOCALAPPDATA%\Kerjakan Yuk\kerjakan-yuk.exe`,
- `%LOCALAPPDATA%\Kerjakan Yuk\uninstall.exe`.

Kriteria lulus untuk setiap file:

- `Status: Valid`
- `SignerCertificate.Subject` adalah nama Anda (sesuai validasi Certum)
- `TimeStamperCertificate` terisi
- `signtool verify /pa /all /v` → `Number of signatures successfully Verified: 1`, `Number of errors: 0`

Jika ada file yang `NotSigned`, tidak `Valid`, atau tanpa timestamp, script keluar dengan status gagal dan mencantumkan peran, path, serta alasan tiap file yang bermasalah.

Simpan hash SHA-256 installer untuk catatan rilis:

```powershell
Get-FileHash -Algorithm SHA256 "src-tauri\target\release\bundle\nsis\Kerjakan Yuk_1.0.0_x64-setup.exe"
```

---

## 9. Uji SAC

Lakukan di Windows 11 dengan SAC **enforcing**:

1. Pastikan status SAC aktif:

   ```powershell
   Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' |
     Select-Object VerifiedAndReputablePolicyState
   ```

   Nilai `1` = enforcing.

2. Jalankan installer bertanda tangan.
3. Pastikan tidak muncul blokir "We could not verify its publisher".
4. Selesaikan instalasi.
5. Jalankan aplikasi dari Start Menu.
6. Uji alur utama:
   - tambah/edit tugas dan tenggat;
   - tandai selesai dan pulihkan dari History;
   - hapus tugas dan Urungkan;
   - pengingat/notifikasi;
   - pengaturan, ekspor, dan impor data.
7. Tutup aplikasi.
8. Jalankan `uninstall.exe` dan pastikan dialog data lokal tetap muncul serta perilakunya tidak berubah.
9. Catat hasil, hash installer, dan detail sertifikat.

**SAC baru terbukti menerima aplikasi setelah langkah ini berhasil.** Jangan mengklaim sebaliknya sebelum ada bukti.

---

## 10. Checklist rilis

- [ ] Sertifikat Certum aktif dan belum kedaluwarsa.
- [ ] SimplySign Desktop terhubung saat build.
- [ ] `npm run check` lulus.
- [ ] `npm test` Rust lulus (jika memungkinkan di mesin build).
- [ ] `npm run tauri:build:signed` selesai tanpa error.
- [ ] Installer `Valid` dan bertimestamp.
- [ ] `kerjakan-yuk.exe` terinstal `Valid` dan bertimestamp.
- [ ] `uninstall.exe` terinstal `Valid` dan bertimestamp.
- [ ] Uji SAC lulus.
- [ ] Hash SHA-256 dicatat.
- [ ] Tidak ada thumbprint/password/PFX di repositori.

---

## 11. Troubleshooting

| Gejala | Penyebab umum | Tindakan |
|---|---|---|
| `Sertifikat Certum tidak ditemukan` | SimplySign belum terhubung; thumbprint salah | Hubungkan SimplySign Desktop, ulangi `npm run cert:show` |
| `tidak memiliki private key` | Sesi SimplySign tidak aktif | Hubungkan ulang SimplySign |
| `Sertifikat belum berlaku` | Waktu sistem salah atau sertifikat belum aktif | Periksa waktu Windows dan status aktivasi Certum |
| `Sertifikat sudah kedaluwarsa` | Certum butuh reissue | Ajukan reissue; thumbprint akan berubah |
| `SignTool Error: No certificates were found` | `/sha1` tidak cocok atau cert tidak terlihat | Pastikan sesi aktif dan thumbprint benar |
| Timestamp gagal | Jaringan memblokir `time.certum.pl` | Coba jaringan lain; pastikan port 80 keluar diizinkan |
| Build gagal `os error 4551` | Application Control/SAC memblokir build script | Script berhenti dengan pesan khusus; pindah ke mesin build/VM dan **jangan matikan SAC** |
| `signtool.exe` tidak ditemukan saat verifikasi | Windows SDK tidak ada di `PATH` | Script mencari lewat registry; pastikan Windows SDK terpasang |
| Signing berhenti tanpa pesan | Sesi SimplySign habis / prompt PIN tidak terlihat | Hubungkan ulang; jalankan dari sesi desktop interaktif |
| Installer `Valid` tetapi aplikasi diblokir | Binary di dalam installer tidak tertandatangani | Pastikan signing terjadi saat build, bukan setelah installer selesai |
| SmartScreen tetap muncul | Reputasi unduhan belum terbentuk | Normal untuk file baru; SAC dan SmartScreen berbeda |

---

## 12. Aturan keamanan

- Jangan commit thumbprint, password, OTP, PIN, PFX, atau file konfigurasi signing lokal.
- Jangan mengirim private key/PFX ke chat; Certum Individual memang tidak menyediakan PFX.
- Jangan memakai self-signed certificate untuk distribusi publik.
- Jangan menonaktifkan SAC/Defender atau mengubah registry kebijakan keamanan.
- Jangan memodifikasi file setelah signing; signature akan rusak.
- Simpan hanya hash dan detail sertifikat publik untuk dokumentasi rilis.

---

## 13. Referensi

- [Certum Individual Cloud CODE — SSLmentor](https://www.sslmentor.com/certum/certumcodecloudindividual)
- [Certum Cloud CODE FAQ — SSLmentor](https://www.sslmentor.com/help/code-faq)
- [Certum — Signing with signtool and jarsigner (PDF)](https://www.files.certum.eu/documents/manual_en/Signing_with_the_use_of_jarsigner_tool_and_signtool.pdf)
- [Certum — Code signing required documents](https://support.certum.eu/en/code-signing-required-documents/)
- [Certum SimplySign](https://www.certum.eu/en/simplysign/)
- [Tauri v2 — Windows code signing](https://v2.tauri.app/distribute/sign/windows/)
- [Smart App Control — Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview)
- [Sign your app for Smart App Control compliance](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/code-signing-for-smart-app-control)
