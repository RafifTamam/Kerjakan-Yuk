# Build + Authenticode signing untuk Kerjakan Yuk (Certum Individual Cloud).
#
# Script ini:
#   1. Membaca thumbprint sertifikat Certum dari environment variable CERTUM_THUMBPRINT.
#   2. Membuat konfigurasi Tauri sementara (tidak di-commit) yang memakai
#      certificateThumbprint + timestamp RFC 3161 Certum.
#   3. Menjalankan `tauri build` sehingga Tauri menandatangani:
#        - binary utama,
#        - plugin DLL NSIS,
#        - installer NSIS,
#        - uninstaller (lewat !uninstfinalize).
#   4. Memverifikasi bahwa installer benar-benar Valid dan memiliki timestamp.
#   5. Menghapus konfigurasi sementara.
#
# Prasyarat di mesin build:
#   - SimplySign Desktop sudah terhubung (sesi aktif maksimal 2 jam).
#   - Sertifikat Certum terlihat di Windows Certificate Store.
#   - Windows SDK (signtool.exe) terpasang.
#   - Mesin build tidak memblokir eksekusi build script Rust (SAC/Application
#     Control dapat memblokir build lokal; gunakan mesin/VM build terpisah).
#
# Contoh pemakaian:
#   $env:CERTUM_THUMBPRINT = "A1B2C3D4E5F6..."
#   powershell -NoProfile -File scripts/build-signed.ps1
#
# Thumbprint BUKAN private key, tetapi tetap jangan di-commit. Script ini
# menulis konfigurasi sementara di src-tauri/tauri.signing.local.json dan
# menghapusnya lagi setelah selesai.

[CmdletBinding()]
param(
    [string]$Thumbprint = $env:CERTUM_THUMBPRINT,
    [string]$TimestampUrl = 'http://time.certum.pl',
    [switch]$SkipVerify
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Fail {
    param([string]$Message)
    [Console]::Error.WriteLine("build-signed: $Message")
    exit 1
}

function Find-Installer {
    param([string]$BundleDir)

    if (-not (Test-Path -LiteralPath $BundleDir -PathType Container)) {
        return $null
    }

    return Get-ChildItem -LiteralPath $BundleDir -Filter '*-setup.exe' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
}

# ---------------------------------------------------------------------------
# 1. Validasi thumbprint
# ---------------------------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($Thumbprint)) {
    Fail @'
CERTUM_THUMBPRINT belum diatur.
Jalankan:
  $env:CERTUM_THUMBPRINT = "<thumbprint SHA-1 sertifikat Certum>"
atau:
  powershell -NoProfile -File scripts/build-signed.ps1 -Thumbprint "<thumbprint>"
Gunakan scripts/get-code-signing-cert.ps1 untuk melihat thumbprint.
'@
}

$normalizedThumbprint = ($Thumbprint -replace '\s', '').ToUpperInvariant()
if ($normalizedThumbprint -notmatch '^[0-9A-F]{40}$') {
    Fail "Thumbprint tidak valid. Harus 40 karakter heksadesimal (SHA-1). Diterima: $Thumbprint"
}

# ---------------------------------------------------------------------------
# 2. Pastikan sertifikat ada dan masih berlaku
# ---------------------------------------------------------------------------
$certPath = "Cert:\CurrentUser\My\$normalizedThumbprint"
$cert = $null
try {
    $cert = Get-Item -LiteralPath $certPath -ErrorAction Stop
} catch {
    $cert = $null
}

if (-not $cert) {
    Fail @"
Sertifikat Certum tidak ditemukan di Cert:\CurrentUser\My.
Pastikan:
  - SimplySign Desktop sudah terhubung ke akun Certum;
  - sertifikat sudah aktif dan terpasang di Windows Certificate Store;
  - thumbprint diambil ulang dengan: npm run cert:show
"@
}

if (-not $cert.HasPrivateKey) {
    Fail "Sertifikat ditemukan tetapi tidak memiliki private key yang dapat dipakai. Pastikan SimplySign Desktop terhubung."
}

$eku = @($cert.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId.Value })
if ($eku -notcontains '1.3.6.1.5.5.7.3.3') {
    Fail 'Sertifikat tidak memiliki EKU Code Signing (1.3.6.1.5.5.7.3.3). Pilih sertifikat CODE, bukan TLS/document signing.'
}

if ($cert.PublicKey.Oid.Value -ne '1.2.840.113549.1.1.1') {
    Fail "Sertifikat bukan RSA (OID $($cert.PublicKey.Oid.Value)). Smart App Control belum mendukung ECC/ECDSA."
}

if ($cert.NotBefore -gt (Get-Date)) {
    Fail "Sertifikat belum berlaku sampai $($cert.NotBefore). Periksa waktu sistem dan aktivasi sertifikat."
}

if ($cert.NotAfter -le (Get-Date)) {
    Fail "Sertifikat sudah kedaluwarsa pada $($cert.NotAfter). Lakukan reissue/renewal."
}

Write-Host "Sertifikat    : $($cert.Subject)"
Write-Host "Issuer        : $($cert.Issuer)"
Write-Host "Berlaku sampai: $($cert.NotAfter)"
Write-Host "Thumbprint    : $normalizedThumbprint"

# ---------------------------------------------------------------------------
# 3. Konfigurasi Tauri sementara
# ---------------------------------------------------------------------------
$repoRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $repoRoot 'src-tauri\tauri.signing.local.json'
$bundleDir = Join-Path $repoRoot 'src-tauri\target\release\bundle\nsis'

$config = [ordered]@{
    '$schema' = 'https://schema.tauri.app/config/2'
    bundle    = [ordered]@{
        windows = [ordered]@{
            digestAlgorithm       = 'sha256'
            certificateThumbprint = $normalizedThumbprint
            timestampUrl          = $TimestampUrl
            tsp                   = $true
        }
    }
}

try {
    # Tauri membaca JSON dengan serde; BOM UTF-8 bisa membuat parsing gagal.
    # Gunakan ASCII karena isinya hanya hex, URL, dan nama field.
    $config | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $configPath -Encoding ASCII

    Write-Host ''
    Write-Host 'Membangun aplikasi dan menandatangani artefak...'
    Write-Host 'Pastikan sesi SimplySign Desktop masih aktif (maksimal 2 jam).'
    Write-Host ''

    $buildLines = @()
    Push-Location -LiteralPath $repoRoot
    try {
        # PowerShell 5.1 mengubah stderr native menjadi terminating error saat
        # $ErrorActionPreference = 'Stop'. Turunkan sementara agar output build
        # tetap tampil dan dapat diperiksa untuk mendeteksi blokir SAC.
        $previousPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & npm.cmd run tauri:build -- --config $configPath 2>&1 | Tee-Object -Variable buildLines
            $buildExitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $previousPreference
        }
    }
    finally {
        Pop-Location
    }

    $buildText = ($buildLines | ForEach-Object { "$_" }) -join "`n"
    if ($buildText -match '(?i)os error 4551|An Application Control policy has blocked') {
        Fail @'
Build lokal diblokir Smart App Control / Application Control Windows
(build script Rust tidak dapat dijalankan: "os error 4551").

Ini bukan masalah konfigurasi signing. Jangan menonaktifkan SAC/Defender
atau mengubah kebijakan keamanan Windows untuk mengakalinya.

Lakukan build bertanda tangan di PC/VM Windows terpisah yang tidak memblokir
build script Rust, dengan SimplySign Desktop terhubung, lalu jalankan ulang:
  npm run tauri:build:signed
'@
    }

    if ($null -eq $buildExitCode) { $buildExitCode = 1 }
    if ($buildExitCode -ne 0) {
        Fail "tauri build gagal dengan exit code $buildExitCode."
    }

    # -----------------------------------------------------------------------
    # 4. Verifikasi installer
    # -----------------------------------------------------------------------
    if (-not $SkipVerify) {
        $installer = Find-Installer -BundleDir $bundleDir
        if (-not $installer) {
            Fail "Installer tidak ditemukan di $bundleDir."
        }

        $signature = Get-AuthenticodeSignature -LiteralPath $installer.FullName
        $signerSubject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { '(tidak ada)' }
        $signerIssuer = if ($signature.SignerCertificate) { $signature.SignerCertificate.Issuer } else { '(tidak ada)' }
        $timestampSubject = if ($signature.TimeStamperCertificate) { $signature.TimeStamperCertificate.Subject } else { '(tidak ada)' }

        Write-Host ''
        Write-Host "Installer : $($installer.FullName)"
        Write-Host "Status    : $($signature.Status)"
        Write-Host "Signer    : $signerSubject"
        Write-Host "Issuer    : $signerIssuer"
        Write-Host "Timestamp : $timestampSubject"
        Write-Host "SHA256    : $((Get-FileHash -Algorithm SHA256 -LiteralPath $installer.FullName).Hash)"

        if ($signature.Status -ne 'Valid') {
            Fail "Tanda tangan installer tidak valid: $($signature.Status) - $($signature.StatusMessage)"
        }
        if (-not $signature.SignerCertificate) {
            Fail 'Installer tidak memiliki sertifikat penanda tangan.'
        }
        if (-not $signature.TimeStamperCertificate) {
            Fail 'Installer tidak memiliki timestamp RFC 3161. Tanda tangan akan kedaluwarsa saat sertifikat habis.'
        }

        Write-Host ''
        Write-Host 'Installer bertanda tangan dan bertimestamp: OK.'
        Write-Host 'Langkah berikutnya: pasang installer, lalu jalankan scripts/verify-signatures.ps1'
        Write-Host 'untuk memeriksa kerjakan-yuk.exe dan uninstall.exe yang terinstal.'
    }
}
finally {
    Remove-Item -LiteralPath $configPath -Force -ErrorAction SilentlyContinue
}
