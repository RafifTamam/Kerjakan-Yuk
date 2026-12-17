# Audit & Desain Code Signing — Kerjakan Yuk

**Tanggal audit:** 17 November 2026
**Mesin audit:** Windows 11 Pro build 26300
**Status Smart App Control (SAC):** aktif/enforcing (`VerifiedAndReputablePolicyState = 1`)
**Status pekerjaan:** Fase 1 selesai (audit + desain). Fase 2: runbook dan tooling signing sudah disiapkan; **menunggu pembelian/aktivasi sertifikat Certum**. Penandatanganan dan pembuktian SAC belum dilakukan.

---

## 1. Ringkasan eksekutif

1. **Semua binary yang diperiksa sama sekali belum ditandatangani** (`Status: NotSigned`), bukan kasus sertifikat kedaluwarsa, rantai tidak tepercaya, atau tanda tangan rusak.
2. Penyebab blokir SAC terbukti: SAC memblokir kode *unknown/unsigned* secara default. Karena tidak ada tanda tangan Authenticode sama sekali, Windows tidak dapat memverifikasi penerbit.
3. Perbaikan yang benar adalah **Authenticode signing** pada seluruh PE yang dieksekusi, memakai sertifikat **RSA** dari CA yang terdaftar di **Microsoft Trusted Root Program**, ditambah **timestamp RFC 3161**.
4. Tauri v2 sudah mendukung kebutuhan ini melalui `bundle.windows.signCommand` (cloud HSM) atau `certificateThumbprint` (sertifikat di Windows Certificate Store). Tauri juga menandatangani **uninstaller** saat build melalui `!uninstfinalize`.
5. **Keputusan pengguna (17 November 2026): Certum Individual Cloud CODE** (± USD 139/tahun via SSLmentor), karena pengguna adalah individu di Indonesia. Sertifikat ini menerima individu, boleh dipakai untuk software komersial/closed-source, dan private key disimpan di cloud HSM SimplySign.
6. **Konsekuensinya: signing tidak bisa dilakukan di CI cloud.** Certum Individual Cloud belum mendukung CI/CD dan private key tidak dapat diekspor sebagai PFX. Build + signing harus berjalan di mesin Windows dengan **SimplySign Desktop** yang terhubung.
7. **Azure Artifact Signing (dahulu Trusted Signing)** secara harga paling murah, tetapi berdasarkan dokumentasi Microsoft saat audit **belum tersedia untuk individu/organisasi di Indonesia**.
8. **Belum ada pembelian, pendaftaran, atau signing yang dilakukan.** Tidak ada private key, password, PFX, atau sertifikat di dalam repositori.
9. **Build ulang lokal di mesin audit sekarang diblokir Application Control** (konsisten dengan SAC enforcing) pada tahap build script Rust (`An Application Control policy has blocked this file`, `os error 4551`). Karena itu, build bertanda tangan harus dijalankan di mesin build/VM terpisah. SAC **tidak boleh dimatikan** sebagai jalan pintas.
10. **SAC belum terbukti menerima aplikasi ini.** Pernyataan "masalah SAC selesai" hanya boleh dibuat setelah installer bertanda tangan diuji di Windows 11 dengan SAC aktif.

---

## 2. Batasan dan prinsip kerja

Audit dan desain ini mengikuti batasan berikut:

- Tidak mengubah fitur, UI, dialog, notifikasi, model data, atau logika bisnis aplikasi.
- Semua teks aplikasi tetap bahasa Indonesia.
- PRD `PRD_Kerjakan_Yuk.md` tetap menjadi acuan.
- Tidak menonaktifkan SAC, Microsoft Defender, atau mengubah registry/kebijakan keamanan Windows.
- Tidak membuat self-signed certificate dan menganggapnya sebagai solusi distribusi.
- Tidak membeli sertifikat, membuat akun layanan berbayar, atau memakai layanan berbayar tanpa persetujuan pengguna.
- Rahasia (password, TOTP secret, private key, PFX) tidak boleh masuk ke repositori, tiket, atau chat.

---

## 3. Metode audit

### 3.1 Pemeriksaan tanda tangan

```powershell
Get-AuthenticodeSignature -FilePath <file> | Format-List *
Get-FileHash -Algorithm SHA256 -Path <file>
& "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe" verify /pa /all /v <file>
```

`signtool.exe` tidak ada di `PATH` pada mesin ini; lokasinya:
`C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe`.

### 3.2 Pemeriksaan status SAC

```powershell
Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' |
  Select-Object VerifiedAndReputablePolicyState
```

Hasil: `VerifiedAndReputablePolicyState = 1` (SAC enforcing).

### 3.3 Pemeriksaan konfigurasi proyek

- `src-tauri/tauri.conf.json` — opsi `bundle.windows`.
- `src-tauri/target/release/nsis/x64/installer.nsi` — hasil generate NSIS.
- Pencarian berkas `*.pfx`, `*.p12`, `*.cer`, `*.pem`, `*.key` di luar folder build/dependensi.
- Pemeriksaan keberadaan `.github/` dan status repositori Git.
- Pembacaan source Tauri (`tauri-bundler`) untuk memastikan perilaku signing.

---

## 4. Hasil audit tanda tangan

### 4.1 Status setiap binary

| Binary | Ukuran | SHA-256 | Status Authenticode | Signer | Timestamp |
|---|---:|---|---|---|---|
| Aplikasi terinstal `%LOCALAPPDATA%\Kerjakan Yuk\kerjakan-yuk.exe` | 3.934.720 | `A55D94AF180F5EB5A677B15F61993A1978E11804298E2F9CBEB1A45441404E35` | `NotSigned` | — | — |
| Uninstaller `%LOCALAPPDATA%\Kerjakan Yuk\uninstall.exe` | 79.464 | `C4FD3E7470C62E99A382B1171534CDFA2DBF03B2CB73FF1A12CA9824ED96EFF0` | `NotSigned` | — | — |
| Installer NSIS `src-tauri\target\release\bundle\nsis\Kerjakan Yuk_1.0.0_x64-setup.exe` | 1.412.275 | `477A90BA2AC56B23958E0C128EA8315318C13CF586D0FB5A3922B2D421198A38` | `NotSigned` | — | — |
| Build output `src-tauri\target\release\kerjakan-yuk.exe` | 3.934.720 | `1EF1DF9FC4101AE4EBFB3A2DFF836BEE4C2518B25E9B52092089303E67FD9F93` | `NotSigned` | — | — |

Tidak ada `SignerCertificate`, `Issuer`, maupun `TimeStamperCertificate` pada keempat berkas.

### 4.2 Hasil `signtool verify`

Untuk keempat berkas:

- `Number of signatures successfully Verified: 0`
- `Number of warnings: 0`
- `Number of errors: 1`
- `SignTool Error: No signature found.`
- Exit code: `1`

### 4.3 Interpretasi

- Ini **bukan** kasus "sertifikat tidak tepercaya" atau "sertifikat kedaluwarsa".
- Tidak ada signature sama sekali; karena itu tidak ada rantai sertifikat yang bisa dinilai Windows.
- Blokir SAC konsisten dengan pesan Windows yang menyatakan penerbit tidak dapat diverifikasi.

---

## 5. Akar masalah yang terbukti

Berdasarkan dokumentasi resmi Microsoft:

> Smart App Control selectively allows apps and binaries to run only if they're likely to be safe. Microsoft's app intelligence services provide safety predictions for many popular apps. If the app intelligence service is unable to make a prediction, then Smart App Control will still allow an app to run if it is signed with a certificate issued by a certificate authority (CA) within the Trusted Root Program.
>
> Malware, Potentially Unwanted Apps (PUA), and unknown, unsigned code are blocked by default.

Karena `kerjakan-yuk.exe` adalah aplikasi baru yang belum dikenal layanan intelijen Microsoft **dan** tidak ditandatangani, SAC memblokirnya.

Menandatangani installer saja **tidak cukup**. Alur yang dijalankan pengguna adalah:

1. Installer NSIS dijalankan.
2. Installer menulis dan menjalankan `kerjakan-yuk.exe`.
3. Saat uninstall, `uninstall.exe` dijalankan.

Semua PE yang dieksekusi tersebut harus bertanda tangan sah. Karena itu cakupan signing harus mencakup:

- binary utama aplikasi;
- installer NSIS;
- uninstaller;
- DLL plugin NSIS yang dipakai installer;
- DLL/resources/sidecar lain yang ikut dieksekusi atau dimuat.

---

## 6. Audit konfigurasi proyek

### 6.1 `src-tauri/tauri.conf.json`

Blok `bundle.windows` saat ini hanya berisi:

```json
{
  "nsis": {
    "installerHooks": "./windows/hooks.nsh",
    "installMode": "currentUser"
  }
}
```

Tidak ada `certificateThumbprint`, `signCommand`, `digestAlgorithm`, `timestampUrl`, atau `tsp`. Artinya **Tauri tidak melakukan signing apa pun** pada build saat ini.

### 6.2 `installer.nsi` hasil generate

Baris penting:

```nsi
1:   Unicode true
65:  !define UNINSTALLERSIGNCOMMAND ""
96:  !if "${UNINSTALLERSIGNCOMMAND}" != ""
97:    !uninstfinalize '${UNINSTALLERSIGNCOMMAND}'
102:   RequestExecutionLevel admin
106:   RequestExecutionLevel user
666:   WriteUninstaller "$INSTDIR\uninstall.exe"
```

Karena `UNINSTALLERSIGNCOMMAND` kosong, uninstaller ditulis tanpa ditandatangani. Ketika `signCommand` dikonfigurasi, Tauri mengisi define tersebut dan `!uninstfinalize` menjalankan perintah signing **saat kompilasi NSIS di mesin build/CI**, bukan di mesin pengguna.

### 6.3 Perilaku Tauri yang relevan

Dari source `tauri-bundler`:

- Binary utama ditandatangani setelah `patch_binary()` untuk setiap tipe paket.
- Tauri menyimpan salinan binary utama yang **belum ditandatangani**, lalu **mengembalikannya setelah bundling**. Karena itu `src-tauri/target/release/kerjakan-yuk.exe` bisa tetap `NotSigned` walaupun binary yang terinstal sudah ditandatangani.
- Installer NSIS ditandatangani setelah `makensis` selesai.
- Uninstaller ditandatangani melalui `UNINSTALLERSIGNCOMMAND` + `!uninstfinalize`.
- DLL plugin NSIS, `WebView2Loader.dll`, resource, dan sidecar ikut ditandatangani bila `can_sign()`.
- `signCommand` **menggantikan** alur default `signtool`; perintah kustom harus menangani timestamp sendiri.
- Default `signtool` memakai `/fd`, `/sha1`, `/d`, dan `/tr` + `/td` bila `tsp: true`, atau `/t` bila `tsp: false`.

### 6.4 Rahasia dan CI

- Tidak ditemukan `*.pfx`, `*.p12`, `*.cer`, `*.pem`, atau `*.key` di luar folder build/dependensi.
- Saat audit awal tidak ada folder `.github/`. Sekarang ditambahkan contoh workflow SSL.com **tidak aktif** di `.github/workflows/release-sign-sslcom.yml.example`. Ekstensi `.example` membuat GitHub Actions mengabaikannya. Untuk jalur Certum, signing tidak berjalan di CI.
- Proyek belum berupa repositori Git.
- Skema lokal `src-tauri/gen/schemas/desktop-schema.json` hanyalah skema ACL/capabilities, **bukan** skema konfigurasi Tauri. Skema ini tidak memuat opsi signing, sehingga tidak bisa dipakai sebagai bukti ada/tidaknya konfigurasi signing.

### 6.5 Temuan tambahan: build lokal diblokir SAC

Saat mencoba memvalidasi konfigurasi signing dengan build lokal:

```text
error: failed to run custom build command for `kerjakan-yuk v1.0.0`
Caused by:
  could not execute process `...\target\release\build\kerjakan-yuk-...\build-script-build`
Caused by:
  An Application Control policy has blocked this file. (os error 4551)
```

Application Control policy memblokir **build script Rust** yang baru dibuat dan belum ditandatangani. Ini bukan masalah konfigurasi signing, tetapi konsekuensi langsung dari Application Control policy yang aktif (pada mesin ini, SAC enforcing).

Implikasi:

- Build ulang aplikasi di mesin ini tidak dapat dilanjutkan selama SAC enforcing dan build script belum tepercaya.
- **Jangan menonaktifkan SAC** untuk mengakali ini.
- Build bertanda tangan harus dijalankan di **mesin build/VM Windows terpisah** yang memiliki SimplySign Desktop dan tidak memblokir build script. Runner GitHub cloud tidak bisa dipakai karena Certum Individual Cloud belum mendukung CI.
- Artefak lama tetap utuh; audit tanda tangan pada bagian 4 masih valid.

---

## 7. Persyaratan sertifikat untuk SAC

Agar SAC mengizinkan aplikasi, tanda tangan harus memenuhi syarat berikut:

| Persyaratan | Keterangan |
|---|---|
| Jenis tanda tangan | Authenticode (embedded signature) pada file PE (`exe`, `dll`). |
| Algoritma kunci | **RSA**. Dokumentasi SAC menyatakan signature check belum mendukung ECC/ECDSA. |
| CA | CA yang terdaftar di **Microsoft Trusted Root Program**, dengan EKU **Code Signing**. |
| Rantai sertifikat | Harus dapat diverifikasi oleh Windows sampai root tepercaya. |
| Timestamp | Timestamp yang valid (RFC 3161/TSP lebih disukai) agar tanda tangan tetap sah setelah sertifikat kedaluwarsa. |
| Private key | Disimpan di HSM/hardware token/cloud HSM. Sejak Juni 2023, CA/Browser Forum mewajibkan ini untuk OV/IV. |
| Identitas | Nama penerbit pada sertifikat adalah identitas yang divalidasi CA; tidak bisa disamarkan. |
| Masa berlaku | Sertifikat harus valid pada saat signing. |
| Status | Sertifikat tidak boleh dicabut (revoked) saat signing dan saat verifikasi. |

> **Penting:** SmartScreen dan SAC adalah dua hal berbeda. SAC memeriksa apakah file ditandatangani oleh CA tepercaya. SmartScreen membangun reputasi berdasarkan riwayat unduhan. Sertifikat OV/IV cukup untuk SAC, tetapi **tidak otomatis menghilangkan peringatan SmartScreen** pada file baru. EV juga tidak lagi memberi bypass instan sejak 2024.

---

## 8. Opsi sertifikat dan layanan signing

Harga di bawah adalah hasil riset saat audit (17 November 2026) dan **dapat berubah**. Verifikasi ulang saat checkout/pendaftaran.

### 8.1 Perbandingan

| Opsi | Perkiraan biaya | Individu di Indonesia | CI/CD | HSM/token | Catatan |
|---|---|---:|---|---|---|
| **SSL.com IV Code Signing + eSigner Tier 1** | ± USD 129/tahun + USD 180/tahun = **± USD 309/tahun** | Ya | Ya (CodeSignTool, GitHub Actions) | Cloud HSM | Termasuk 240 signature/tahun; tambahan ± USD 1/signature. |
| **Certum Individual Cloud CODE** | ± USD 139/tahun (via SSLmentor) | Ya | **Belum** | Cloud HSM (SimplySign Desktop) | Paling murah, tetapi signing manual. |
| **Certum Standard OV** | Mulai ± EUR 139/tahun | Tergantung validasi entitas | Tergantung opsi cloud HSM | Token/cloud HSM | Cocok bila ada badan usaha. |
| **Sectigo OV** | List ± USD 715/tahun; reseller ± USD 211–302/tahun | Tergantung validasi entitas | Tergantung reseller/cloud HSM | Token/cloud HSM | Harga reseller bervariasi. |
| **DigiCert OV** | ± USD 81/bulan (≈ USD 972/tahun) | Tergantung validasi entitas | Tergantung opsi | Token/cloud HSM | Premium, tidak ekonomis untuk proyek ini. |
| **Azure Artifact Signing Basic** | ± USD 9,99/bulan (5.000 signature) | **Tidak** (individu hanya USA/Kanada) | Ya | Cloud HSM | Organisasi hanya USA/Kanada/EU/UK. |
| **Azure Artifact Signing Premium** | ± USD 99,99/bulan (100.000 signature) | **Tidak** | Ya | Cloud HSM | Sama seperti di atas. |
| **SignPath Foundation** | Gratis untuk OSS yang memenuhi syarat | Tergantung program | Ya (pipeline terkelola) | Terkelola | Proyek saat ini belum open source. |
| **Certum Open Source** | Dari ± EUR 49/tahun (cloud); ± EUR 25 jika sudah punya card+reader | Ya, individu | Tergantung opsi cloud | Cloud/card | Hanya proyek open source non-komersial; publisher "Open Source Developer". |
| **Self-signed** | Gratis | — | — | — | **Tidak diterima SAC** untuk distribusi publik. |

> **Catatan ketersediaan:** Kolom "Individu di Indonesia" berarti secara umum produk tersedia untuk individu, bukan jaminan bahwa CA akan menyetujui validasi identitas. CA dapat meminta dokumen identitas/badan usaha. Konfirmasi ketersediaan dan harga final saat pendaftaran.

### 8.2 SSL.com IV Code Signing + eSigner

**Kelebihan:**

- Cloud HSM, tanpa USB token.
- CodeSignTool menandatangani **dan** memberi timestamp.
- Mendukung otomasi TOTP (`-totp_secret`) dan GitHub Actions.
- Root SSL.com (mis. `Code Signing RSA Root CA 2022`) terdaftar di Microsoft Trusted Root Program dengan EKU Code Signing.
- Sertifikat IV dapat diterbitkan untuk individu.
- 30 hari pertama biasanya mencakup unlimited signing untuk pengujian.

**Kekurangan:**

- Total biaya lebih tinggi daripada Certum Individual Cloud.
- Perlu akun SSL.com dan langganan eSigner.
- CodeSignTool adalah aplikasi Java; versi Windows sudah menyertakan JDK.
- **Tier 1 hanya mencakup 240 signature/tahun** (≈20/bulan); tambahan ± USD 1/signature. Satu build Tauri dapat menandatangani beberapa file. Perkiraan untuk proyek ini: **± 8 signature/build** (main exe, installer, uninstaller, dan 5 plugin DLL NSIS), sehingga Tier 1 cukup untuk ± 30 build/tahun. Jika build/release lebih sering, pilih tier lebih tinggi.
- Masa berlaku sertifikat code signing dibatasi maksimum 458 hari (ketentuan CA/B Forum yang berlaku 2026); reissue mungkin diperlukan dalam masa langganan.

**Catatan:** Pastikan saat checkout bahwa produk yang dibeli adalah **IV Code Signing** (bukan document signing) dan eSigner mendukungnya. Harga dan kuota dapat berubah.

### 8.3 Certum Individual Cloud CODE

**Kelebihan:**

- Sekitar USD 139/tahun melalui reseller SSLmentor.
- Tanpa USB token; memakai SimplySign Desktop.
- Mendukung timestamp RFC 3161 (`http://time.certum.pl`).
- Root Certum terdaftar di Microsoft Trusted Root Program.
- Kuota sekitar 5.000 signature/bulan (per riset; verifikasi saat pembelian).
- Khusus individu; **boleh dipakai untuk software komersial/closed-source**.
- Nama penerbit adalah nama pribadi (CN dan O) + kota/provinsi/negara.

**Kekurangan:**

- **Belum mendukung CI/CD** saat audit.
- PFX tidak dapat diekspor; private key tidak dapat dipindahkan ke Azure/Google HSM.
- Signing dilakukan manual di Windows dengan SimplySign Desktop.
- Sesi SimplySign maksimal 2 jam dan memerlukan smartphone untuk OTP.
- Masa berlaku maksimal 460 hari; multi-year memerlukan reissue.
- Cocok bila rilis jarang dan tidak perlu build otomatis.

**Jalur ini yang dipilih pengguna pada 17 November 2026.**

### 8.4 OV dari CA lain

- Certum Standard OV mulai ± EUR 139/tahun.
- Sectigo OV list ± USD 715/tahun; reseller ± USD 211–302/tahun.
- DigiCert OV ± USD 81/bulan.
- OV memerlukan validasi badan usaha. Individu bisa memakai varian individual jika CA menyediakannya.
- Sejak Juni 2023 private key wajib di HSM/token. Periksa apakah CA menyediakan cloud HSM yang bisa dipakai di CI.

### 8.5 Azure Artifact Signing (dahulu Trusted Signing)

- Basic ± USD 9,99/bulan (5.000 signature/bulan); Premium ± USD 99,99/bulan (100.000 signature/bulan); kelebihan ± USD 0,005/signature.
- Organisasi: USA, Kanada, EU, UK.
- Individu: hanya USA dan Kanada.
- **Indonesia belum termasuk wilayah yang didukung** untuk Public Trust.
- Memerlukan langganan Azure berbayar (free/trial/sponsored tidak didukung).
- Validasi identitas 1–20 hari kerja.
- Jika pengguna memiliki badan usaha di negara yang didukung, ini adalah opsi termurah dan paling CI-friendly.

### 8.6 Opsi open source (SignPath Foundation / Certum Open Source)

- Gratis untuk proyek open source yang memenuhi syarat.
- Signing OV-level melalui pipeline terkelola.
- Proyek ini saat ini bukan repositori Git dan belum open source, sehingga belum memenuhi syarat. Bisa dipertimbangkan jika proyek dibuka.

**Certum Open Source** juga layak dipertimbangkan jika proyek dibuka:

- Dari ± EUR 49/tahun untuk versi cloud; ± EUR 25/tahun untuk activation code jika sudah memiliki cryptoCertum card + reader.
- Hanya untuk individu dan proyek open source **non-komersial**.
- Publisher yang terlihat adalah "Open Source Developer" + nama individu.
- Certum mencabut sertifikat jika dipakai untuk software komersial.
- Saat audit, proyek ini belum open source, sehingga belum memenuhi syarat.

### 8.7 Self-signed certificate

- Gratis, tetapi tidak dipercaya Windows publik.
- Hanya cocok untuk development atau enterprise yang mendistribusikan root certificate via Intune/Group Policy.
- **Bukan solusi** untuk pengguna umum dan tidak akan menyelesaikan blokir SAC.

### 8.8 Rekomendasi dan keputusan

**Keputusan pengguna (17 November 2026): Certum Individual Cloud CODE**, sebagai individu di Indonesia.

Alasan:

- Biaya paling rendah (± USD 139/tahun).
- Menerima individu; tidak memerlukan badan usaha.
- Boleh dipakai untuk software komersial dan closed-source.
- Root Certum ada di Microsoft Trusted Root Program; sertifikat menggunakan RSA.
- Kuota 5.000 signature/bulan jauh lebih dari cukup.
- Timestamp RFC 3161 tersedia di `http://time.certum.pl`.

Konsekuensi yang diterima:

- **Tidak ada CI/CD signing.** Build + signing harus di mesin Windows dengan SimplySign Desktop.
- **Tidak ada PFX.** Private key tidak bisa dipindah ke HSM lain.
- Sesi SimplySign maksimal 2 jam, jadi signing harus dimulai saat sesi aktif.
- Sertifikat maksimal 460 hari; multi-year memerlukan reissue.

Opsi lain tetap berlaku jika kebutuhan berubah:

1. **Jika suatu saat butuh build otomatis penuh di CI:** SSL.com IV + eSigner. Perhatikan kuota Tier 1 (240 signature/tahun).
2. **Jika ada entitas di USA/Kanada/EU/UK:** Azure Artifact Signing.
3. **Jangan membeli EV hanya untuk SAC/SmartScreen**; EV tidak lagi memberi bypass instan.
4. **Jangan memakai self-signed** untuk distribusi.
5. **Jika proyek akan dibuka sebagai open source non-komersial:** pertimbangkan Certum Open Source (dari ± EUR 49/tahun) atau SignPath Foundation (gratis jika memenuhi syarat).

---

## 9. Desain signing untuk proyek ini

### 9.1 Cakupan signing

| Artefak | Ditandatangani oleh | Kapan |
|---|---|---|
| `kerjakan-yuk.exe` (binary utama) | Tauri + `signtool` (`certificateThumbprint`) | Setelah patch binary, sebelum bundling |
| `uninstall.exe` | Tauri + `signtool` (`UNINSTALLERSIGNCOMMAND` + `!uninstfinalize`) | Saat kompilasi NSIS |
| Installer NSIS `*-setup.exe` | Tauri + `signtool` | Setelah `makensis` |
| DLL plugin NSIS | Tauri + `signtool` | Sebelum installer dibuat |
| `WebView2Loader.dll` (jika dibundel) | Tauri + `signtool` | Saat menyiapkan resource |
| Resource/sidecar lain | Tauri + `signtool` | Saat menyiapkan resource |

**Catatan penting:** `src-tauri/target/release/kerjakan-yuk.exe` dapat kembali `NotSigned` setelah bundling karena Tauri memulihkan salinan unsigned. Verifikasi harus dilakukan pada binary **yang terinstal** di `%LOCALAPPDATA%\Kerjakan Yuk\`.

### 9.2 Jalur terpilih — Certum Individual Cloud via Windows Certificate Store

File contoh: `src-tauri/tauri.signing.conf.json.example`

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "bundle": {
    "windows": {
      "digestAlgorithm": "sha256",
      "certificateThumbprint": "0000000000000000000000000000000000000000",
      "timestampUrl": "http://time.certum.pl",
      "tsp": true
    }
  }
}
```

Penjelasan:

- `certificateThumbprint` adalah **SHA-1 thumbprint** sertifikat Certum (bukan SHA-256 file).
- SimplySign Desktop memasang sertifikat ke Windows Certificate Store melalui virtual smart card, sehingga `signtool` dapat memakainya.
- `tsp: true` membuat Tauri memakai `/tr` + `/td` (RFC 3161) dengan `http://time.certum.pl`.
- Tauri memakai alur `signtool` bawaan untuk **semua** artefak, termasuk uninstaller lewat `!uninstfinalize`.
- Thumbprint bukan private key, tetapi tetap jangan di-commit. Nilai asli disimpan di environment variable atau konfigurasi lokal yang di-ignore.

**Cara pakai yang disarankan:**

```powershell
$env:CERTUM_THUMBPRINT = "<thumbprint SHA-1>"
npm run tauri:build:signed
```

Script `scripts/build-signed.ps1`:

1. Memvalidasi thumbprint dan memastikan sertifikat ada serta belum kedaluwarsa.
2. Membuat `src-tauri/tauri.signing.local.json` sementara (di-ignore Git).
3. Menjalankan `tauri build` sehingga semua artefak ditandatangani dan diberi timestamp.
4. Memverifikasi installer (`Status: Valid` + timestamp).
5. Menghapus konfigurasi sementara.

Catatan operasional:

- **SimplySign Desktop harus terhubung** sebelum build. Sesi aktif maksimal 2 jam; jika signing berjalan setelah sesi habis, build gagal.
- PIN/OTP dapat diminta saat `signtool` pertama kali mengakses kartu virtual. Siapkan interaksi di mesin build.
- Pada mesin audit ini, build lokal diblokir Application Control/SAC pada tahap build script Rust (bagian 6.5). Gunakan mesin build/VM terpisah.
- Jangan mengubah execution policy atau kebijakan keamanan mesin secara permanen.

### 9.3 Opsi alternatif — SSL.com eSigner via `signCommand`

Jika suatu saat proyek beralih ke SSL.com eSigner (misalnya karena butuh CI penuh), gunakan:

- `src-tauri/tauri.signing.sslcom.conf.json.example`
- `scripts/sign-windows.ps1`

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "bundle": {
    "windows": {
      "digestAlgorithm": "sha256",
      "signCommand": {
        "cmd": "powershell",
        "args": ["-NoProfile", "-File", "scripts/sign-windows.ps1", "%1"]
      }
    }
  }
}
```

Cara pakai:

```powershell
npm run tauri:build -- --config src-tauri/tauri.signing.sslcom.conf.json.example
```

Karena `signCommand` menggantikan alur `signtool` default, timestamp tidak diatur lewat `timestampUrl`; CodeSignTool menandatangani dan memberi timestamp sendiri. Opsi ini tidak dipakai pada jalur Certum.

### 9.4 Opsi lain — Azure Artifact Signing (hanya jika eligible)

Jika pengguna memiliki entitas di wilayah yang didukung, Tauri dapat memakai `artifact-signing-cli`:

```json
{
  "bundle": {
    "windows": {
      "signCommand": {
        "cmd": "artifact-signing-cli",
        "args": [
          "-e", "https://eus.codesigning.azure.net/",
          "-a", "<nama-akun>",
          "-c", "<nama-profil-sertifikat>",
          "-d", "Kerjakan Yuk",
          "%1"
        ]
      }
    }
  }
}
```

Opsi ini **belum dapat dipakai** untuk individu/organisasi di Indonesia berdasarkan dokumentasi saat audit.

### 9.5 Timestamping

| Penyedia | Endpoint contoh | Catatan |
|---|---|---|
| Certum | `http://time.certum.pl` | RFC 3161. |
| DigiCert | `http://timestamp.digicert.com` | RFC 3161 (`/tr`). |
| SSL.com eSigner | Ditangani CodeSignTool | Tidak perlu `timestampUrl` saat memakai `signCommand`. |
| Azure Artifact Signing | Ditangani tool/CLI | Verifikasi timestamp pada hasil akhir. |

Tanpa timestamp, tanda tangan akan dianggap tidak sah setelah sertifikat kedaluwarsa. Selalu verifikasi `TimeStamperCertificate` pada hasil akhir.

### 9.6 Pengelolaan rahasia

**Untuk Certum Individual Cloud (jalur terpilih):**

- Tidak ada secret CI yang diperlukan karena signing tidak berjalan di CI.
- **Thumbprint** dibaca dari environment variable `CERTUM_THUMBPRINT` atau konfigurasi lokal `src-tauri/tauri.signing.local.json` yang di-ignore Git.
- **Password SimplySign, OTP, dan PIN tidak boleh** disimpan di repositori, script, issue, atau chat.
- Sesi SimplySign diautentikasi lewat aplikasi SimplySign Desktop + smartphone (TOTP), bukan lewat secret yang bisa di-commit.

**Jika suatu saat beralih ke SSL.com eSigner**, GitHub Secrets yang diperlukan:

| Nama secret | Isi |
|---|---|
| `SSL_COM_USERNAME` | Username akun SSL.com. |
| `SSL_COM_PASSWORD` | Password akun SSL.com. |
| `SSL_COM_CREDENTIAL_ID` | Credential ID sertifikat eSigner. |
| `SSL_COM_TOTP_SECRET` | Secret TOTP untuk otomasi. |

**Aturan:**

- Jangan pernah menulis secret ke file yang di-commit, issue, chat, atau log.
- Script membaca nilai sensitif dari environment variable; tidak mencetak nilainya.
- Gunakan GitHub Environment `release` dengan required reviewers bila kelak memakai CI.
- Batasi `permissions` workflow ke `contents: read`.
- Rotasi password/TOTP jika ada indikasi kebocoran.
- Jangan menyimpan PFX/P12 di repositori. Untuk Certum, PFX memang tidak tersedia.
- Untuk pemakaian lokal, gunakan environment variable sesi; jangan hardcode.

---

## 10. Desain build dan signing

### 10.1 Alur utama (Certum)

Karena Certum Individual Cloud belum mendukung CI/CD, signing berjalan di mesin Windows yang memiliki SimplySign Desktop dan toolchain build:

1. Hubungkan **SimplySign Desktop** (sesi maksimal 2 jam).
2. `npm ci`
3. `$env:CERTUM_THUMBPRINT = "<thumbprint>"` (atau `-Thumbprint`).
4. `npm run tauri:build:signed`
5. Pasang installer, lalu `npm run verify:signatures -- -RequireInstalled`.
6. Uji SAC sesuai bagian 11.5.

### 10.2 Mesin build

| Opsi | Cocok untuk | Catatan |
|---|---|---|
| **PC Windows kedua** | Paling sederhana | Tidak harus mesin baru; yang penting tidak memblokir build script seperti mesin audit ini. |
| **VM Windows 11** | Jika hanya punya satu PC | SAC di guest biasanya tidak enforcing; tetap jangan menonaktifkan kebijakan keamanan host. |
| **Self-hosted GitHub Actions runner** | Otomasi tambahan | Runner berjalan di mesin build yang sama; signing tetap memakai SimplySign. Runner cloud GitHub tidak bisa. |

**Mesin audit ini tidak bisa dipakai untuk build** karena Application Control memblokir build script Rust (bagian 6.5). Jangan menonaktifkan SAC untuk mengakalinya.

### 10.3 Mengapa build tidak bisa di CI lalu signing di lokal

- Binary utama harus ditandatangani **sebelum** Tauri mem-patch dan membundelkannya. Menandatangani setelahnya akan merusak signature atau meninggalkan binary di dalam installer tetap unsigned.
- Uninstaller dihasilkan **saat `makensis` berjalan** dan ditandatangani lewat `!uninstfinalize`. Setelah installer selesai dibuat, tidak ada cara resmi untuk menandatangani uninstaller yang sudah tertanam.
- Karena itu, build dan signing harus terjadi pada mesin dan proses yang sama.

### 10.4 Workflow SSL.com (tidak aktif)

`.github/workflows/release-sign-sslcom.yml.example` adalah contoh lama untuk SSL.com eSigner. Ekstensi `.example` membuat GitHub Actions mengabaikannya. Simpan sebagai `release-sign.yml` hanya jika proyek beralih ke SSL.com dan mengisi secret yang diperlukan.

Workflow tersebut **tidak membuktikan SAC**. Runner GitHub tidak menjalankan SAC; installer tetap harus diuji manual di Windows 11 dengan SAC enforcing (bagian 11.5).

---

## 11. Prosedur verifikasi setelah sertifikat tersedia

### 11.1 Prasyarat

**Sertifikat dan akun:**

- Certum Individual Cloud CODE sudah dibeli dan divalidasi (perkiraan 3+ hari kerja).
- Dokumen yang biasanya diminta: KTP/paspor yang berlaku, tagihan utilitas atas nama sendiri (atau dokumen alternatif yang disetujui CA), dan face scan. Pemohon minimal 18 tahun.
- Smartphone dengan aplikasi SimplySign untuk OTP.

**Mesin build:**

- Windows 10/11 x64 dengan Rust, Node.js ≥ 20, Visual Studio Build Tools, dan Windows SDK (`signtool.exe`).
- **SimplySign Desktop** terpasang dan sudah pernah terhubung.
- Mesin **tidak** memblokir eksekusi build script Rust. Mesin audit ini memblokir (`os error 4551`), jadi gunakan PC/VM terpisah.

### 11.2 Ambil thumbprint sertifikat

```powershell
npm run cert:show
```

Atau:

```powershell
powershell -NoProfile -File scripts/get-code-signing-cert.ps1
powershell -NoProfile -File scripts/get-code-signing-cert.ps1 -ThumbprintOnly
```

Salin thumbprint SHA-1 (40 karakter heksadesimal) dari sertifikat Certum yang benar, lalu:

```powershell
$env:CERTUM_THUMBPRINT = "<thumbprint>"
```

Thumbprint berubah jika sertifikat di-reissue.

### 11.3 Build + signing

```powershell
npm ci
$env:CERTUM_THUMBPRINT = "<thumbprint>"
npm run tauri:build:signed
```

Script akan gagal cepat jika:

- thumbprint kosong/tidak valid;
- sertifikat tidak ada di `Cert:\CurrentUser\My`;
- sertifikat tidak memiliki private key;
- sertifikat bukan Code Signing (EKU salah);
- sertifikat bukan RSA (SAC belum mendukung ECC/ECDSA);
- sertifikat sudah kedaluwarsa;
- installer hasil build tidak `Valid` atau tidak bertimestamp.

Pastikan sesi SimplySign masih aktif (maksimal 2 jam) dan siap memasukkan PIN/OTP jika diminta.

### 11.4 Verifikasi installer dan binary terinstal

Setelah build:

```powershell
npm run verify:signatures
```

Setelah installer dipasang:

```powershell
npm run verify:signatures -- -RequireInstalled
```

Atau periksa manual:

```powershell
$installer = "src-tauri\target\release\bundle\nsis\Kerjakan Yuk_1.0.0_x64-setup.exe"
Get-AuthenticodeSignature -FilePath $installer | Format-List *

$app = Join-Path $env:LOCALAPPDATA "Kerjakan Yuk\kerjakan-yuk.exe"
$uninst = Join-Path $env:LOCALAPPDATA "Kerjakan Yuk\uninstall.exe"
Get-AuthenticodeSignature -FilePath $app | Format-List *
Get-AuthenticodeSignature -FilePath $uninst | Format-List *
```

Yang harus terlihat pada ketiga file:

- `Status: Valid`
- `SignerCertificate.Subject` sesuai identitas yang divalidasi CA (nama individu, kota, negara).
- `TimeStamperCertificate` terisi.
- `signtool verify /pa /all /v` melaporkan `Number of signatures successfully Verified: 1` dan `Number of errors: 0`.

**Jangan** memverifikasi `src-tauri\target\release\kerjakan-yuk.exe` sebagai bukti akhir: Tauri memulihkan salinan unsigned setelah bundling.

### 11.5 Uji SAC

Pada Windows 11 dengan SAC **enforcing**:

1. Jalankan installer bertanda tangan.
2. Pastikan tidak muncul blokir "We could not verify its publisher".
3. Selesaikan instalasi.
4. Jalankan aplikasi dari Start Menu.
5. Uji alur utama: tambah tugas, tray, notifikasi, pengaturan, ekspor/impor.
6. Tutup aplikasi, lalu jalankan uninstaller.
7. Pastikan dialog data lokal tetap muncul dan perilaku data tidak berubah.
8. Catat hasil, hash, dan detail sertifikat.

**SAC hanya terbukti menerima aplikasi setelah langkah ini berhasil.** Audit ini tidak mengklaim hal tersebut.

---

## 12. Risiko dan catatan

1. **Sertifikat RSA wajib.** Sertifikat ECC/ECDSA tidak didukung oleh signature check SAC saat audit.
2. **CA harus di Microsoft Trusted Root Program.** Sertifikat dari CA yang tidak terdaftar tidak akan membantu.
3. **Binary berubah setelah signing = signature rusak.** Tauri menandatangani ulang setelah patch binary, tetapi jangan memodifikasi file setelah proses signing.
4. **Build output bisa unsigned.** Tauri memulihkan binary utama unsigned setelah bundling; verifikasi binary terinstal.
5. **Tanpa timestamp, signature kedaluwarsa.** Selalu gunakan RFC 3161 dan verifikasi `TimeStamperCertificate`.
6. **SmartScreen tetap bisa muncul.** Ini terpisah dari SAC dan akan membaik seiring reputasi unduhan.
7. **Validasi identitas memerlukan waktu.** Certum Individual biasanya 3+ hari kerja; siapkan KTP/paspor, tagihan utilitas, dan face scan. Ketidaklengkapan dokumen memperlambat penerbitan.
8. **Certum Individual Cloud tidak mendukung CI/CD.** Build + signing harus di mesin Windows dengan SimplySign Desktop, bukan di runner GitHub cloud.
9. **Harga berubah.** Semua angka biaya adalah perkiraan saat audit.
10. **Artifact Signing tidak tersedia di Indonesia.** Jangan merencanakan implementasi di sana kecuali ada entitas di negara yang didukung.
11. **Jangan memakai self-signed** untuk distribusi publik.
12. **Jangan menonaktifkan SAC/Defender** sebagai jalan pintas.
13. **Build lokal bisa diblokir Application Control/SAC.** Pada mesin audit, build script Rust diblokir (`os error 4551`). Gunakan mesin build/VM terpisah; jangan matikan SAC.
14. **Sesi SimplySign maksimal 2 jam.** Jika sesi habis di tengah signing, build gagal. Hubungkan ulang dan ulangi build.
15. **Nama penerbit adalah nama individu.** Certum Individual menampilkan nama pribadi (bukan nama badan usaha) di sertifikat. Ini normal dan tetap dapat menandatangani software komersial/closed-source.
16. **Masa berlaku sertifikat maksimal 460 hari.** Paket multi-year memerlukan reissue; thumbprint berubah setelah reissue.
17. **Kuota 5.000 signature/bulan.** Cukup untuk proyek ini (± 8 signature/build), tetapi hindari loop build yang tidak perlu.

---

## 13. Keputusan dan langkah berikutnya

**Sudah diputuskan (17 November 2026):**

1. Jalur sertifikat: **Certum Individual Cloud CODE**.
2. Status pengguna: **individu di Indonesia**; tidak ada entitas USA/Kanada/EU/UK, sehingga Azure Artifact Signing tidak dipakai.
3. Signing dilakukan di mesin build Windows dengan SimplySign Desktop, bukan di CI cloud.

**Menunggu tindakan pengguna:**

1. **Setujui dan lakukan pembelian** (USD 139/tahun + VAT jika berlaku). Agent tidak melakukan transaksi pembelian.
2. Selesaikan validasi identitas (dokumen + face scan).
3. Siapkan mesin build/VM Windows yang tidak memblokir build script.
4. Setelah sertifikat aktif: hubungkan SimplySign, ambil thumbprint, jalankan build bertanda tangan, dan verifikasi.
5. Uji installer di Windows 11 dengan SAC aktif, lalu bagikan hasil verifikasi. Baru setelah itu status "SAC selesai" dapat diklaim.

**Belum ada pembelian, pendaftaran, private key, atau signing yang dilakukan.**

---

## 14. Perubahan yang dibuat dalam fase ini

| File | Jenis | Tujuan |
|---|---|---|
| `docs/CODE_SIGNING_AUDIT.md` | Baru | Laporan audit + desain ini. |
| `docs/CODE_SIGNING_PHASE2_CERTUM.md` | Baru | Runbook langkah demi langkah untuk jalur Certum. |
| `src-tauri/tauri.signing.conf.json.example` | Baru | Contoh konfigurasi Certum (`certificateThumbprint` + timestamp). |
| `src-tauri/tauri.signing.sslcom.conf.json.example` | Baru | Contoh alternatif SSL.com eSigner. |
| `scripts/build-signed.ps1` | Baru | Build + signing Certum dengan konfigurasi sementara. |
| `scripts/get-code-signing-cert.ps1` | Baru | Menampilkan sertifikat code signing dan thumbprint. |
| `scripts/verify-signatures.ps1` | Baru | Verifikasi Authenticode + timestamp + `signtool`. |
| `scripts/sign-windows.ps1` | Baru | Wrapper CodeSignTool/eSigner (alternatif SSL.com). |
| `.github/workflows/release-sign-sslcom.yml.example` | Baru | Contoh CI SSL.com; tidak aktif. |
| `package.json` | Diubah | Script `tauri:build:signed`, `verify:signatures`, `cert:show`. |
| `.gitignore` | Diubah | Mencegah commit material rahasia dan konfigurasi signing lokal. |
| `README.md` | Diubah | Menambahkan tautan ke audit dan peringatan rahasia signing. |

Tidak ada perubahan pada fitur, UI, model data, atau logika aplikasi.

---

## 15. Referensi

- [Smart App Control overview — Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview)
- [Sign your app for Smart App Control compliance — Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/code-signing-for-smart-app-control)
- [Code signing options for Windows app developers — Microsoft Learn](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)
- [Microsoft Trusted Root Program participants](https://learn.microsoft.com/en-us/security/trusted-root/participants-list)
- [Included CA Certificate List (CCADB/Microsoft)](https://ccadb.my.salesforce-sites.com/microsoft/includedcacertificatereportformsft)
- [Artifact Signing overview — Microsoft Learn](https://learn.microsoft.com/en-us/azure/artifact-signing/overview)
- [Artifact Signing pricing](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/)
- [Artifact Signing quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)
- [Artifact Signing FAQ](https://learn.microsoft.com/en-us/azure/artifact-signing/faq)
- [Tauri v2 — Windows code signing](https://v2.tauri.app/distribute/sign/windows/)
- [Tauri v2 — Configuration reference](https://v2.tauri.app/reference/config/)
- [SSL.com eSigner CodeSignTool Command Guide](https://www.ssl.com/guide/esigner-codesigntool-command-guide/)
- [SSL.com eSigner pricing](https://www.ssl.com/guide/esigner-pricing-for-code-signing/)
- [SSL.com GitHub Action for eSigner](https://github.com/SSLcom/esigner-codesign)
- [SSL.com CodeSignTool releases](https://github.com/SSLcom/CodeSignTool/releases)
- [Certum code signing certificates](https://www.certum.eu/en/code-signing-certificates/)
- [Certum Open Source Code Signing](https://certum.store/open-source-code-signing-code.html)
- [Certum Individual Cloud CODE — SSLmentor](https://www.sslmentor.com/certum/certumcodecloudindividual)
- [Certum Cloud CODE FAQ — SSLmentor](https://www.sslmentor.com/help/code-faq)
- [Certum — Signing with signtool and jarsigner (PDF)](https://www.files.certum.eu/documents/manual_en/Signing_with_the_use_of_jarsigner_tool_and_signtool.pdf)
- [Certum — Code signing required documents](https://support.certum.eu/en/code-signing-required-documents/)
- [Certum SimplySign](https://www.certum.eu/en/simplysign/)
- [NSIS Chapter 5 — Compile Time Commands (`!uninstfinalize`)](https://nsis.sourceforge.io/Docs/Chapter5.html)
- [NSIS — Signing an Uninstaller](https://nsis.sourceforge.io/Signing_an_Uninstaller)
- Tauri source: `crates/tauri-bundler/src/bundle/windows/sign.rs`, `crates/tauri-bundler/src/bundle/windows/nsis/mod.rs`, `crates/tauri-bundler/src/bundle.rs`, `crates/tauri-cli/src/helpers/config.rs`
