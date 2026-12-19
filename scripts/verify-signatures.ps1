# Verifikasi tanda tangan Authenticode artefak Kerjakan Yuk.
#
# Memeriksa:
#   - installer NSIS (jika ada),
#   - kerjakan-yuk.exe yang terinstal,
#   - uninstall.exe yang terinstal.
#
# Untuk setiap file: status Authenticode, signer, issuer, timestamp, SHA-256,
# dan `signtool verify /pa /all /v`.
#
# Contoh:
#   powershell -NoProfile -File scripts/verify-signatures.ps1
#   powershell -NoProfile -File scripts/verify-signatures.ps1 -InstallerPath "C:\path\setup.exe"
#   powershell -NoProfile -File scripts/verify-signatures.ps1 -RequireInstalled

[CmdletBinding()]
param(
    [string]$InstallerPath,
    [string]$InstalledDir = (Join-Path $env:LOCALAPPDATA 'Kerjakan Yuk'),
    [switch]$RequireInstalled
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Find-SignTool {
    $command = Get-Command 'signtool.exe' -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }

    $registryPaths = @(
        'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows Kits\Installed Roots'
    )

    foreach ($registryPath in $registryPaths) {
        $registryValues = Get-ItemProperty -Path $registryPath -ErrorAction SilentlyContinue
        if (-not $registryValues) { continue }

        $kitsRootProperty = $registryValues.PSObject.Properties['KitsRoot10']
        if (-not $kitsRootProperty) { continue }

        $kitsRoot = [string]$kitsRootProperty.Value
        if ([string]::IsNullOrWhiteSpace($kitsRoot)) { continue }

        $binRoot = Join-Path $kitsRoot 'bin'
        if (-not (Test-Path -LiteralPath $binRoot -PathType Container)) { continue }

        $versions = Get-ChildItem -LiteralPath $binRoot -Directory -ErrorAction SilentlyContinue |
            Sort-Object Name -Descending

        foreach ($version in $versions) {
            $candidate = Join-Path $version.FullName 'x64\signtool.exe'
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                return $candidate
            }
        }
    }

    return $null
}

function Find-Installer {
    param([string]$BundleDir)

    if (-not (Test-Path -LiteralPath $BundleDir -PathType Container)) { return $null }

    return Get-ChildItem -LiteralPath $BundleDir -Filter '*-setup.exe' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1
}

$repoRoot = Split-Path -Parent $PSScriptRoot
$bundleDir = Join-Path $repoRoot 'src-tauri\target\release\bundle\nsis'

$targets = @()

if ($InstallerPath) {
    if (-not (Test-Path -LiteralPath $InstallerPath -PathType Leaf)) {
        throw "Installer tidak ditemukan: $InstallerPath"
    }
    $targets += [pscustomobject]@{ Role = 'Installer NSIS'; Path = (Resolve-Path -LiteralPath $InstallerPath).Path; Required = $true }
} else {
    $installer = Find-Installer -BundleDir $bundleDir
    if ($installer) {
        $targets += [pscustomobject]@{ Role = 'Installer NSIS'; Path = $installer.FullName; Required = $false }
    } else {
        Write-Warning "Installer tidak ditemukan di $bundleDir (dilewati)."
    }
}

$installedApp = Join-Path $InstalledDir 'kerjakan-yuk.exe'
$installedUninstaller = Join-Path $InstalledDir 'uninstall.exe'

foreach ($item in @(
    [pscustomobject]@{ Role = 'Aplikasi terinstal'; Path = $installedApp; Required = [bool]$RequireInstalled },
    [pscustomobject]@{ Role = 'Uninstaller terinstal'; Path = $installedUninstaller; Required = [bool]$RequireInstalled }
)) {
    if (Test-Path -LiteralPath $item.Path -PathType Leaf) {
        $targets += $item
    } elseif ($item.Required) {
        throw "File terinstal tidak ditemukan: $($item.Path). Jalankan installer terlebih dahulu."
    } else {
        Write-Warning "Tidak ditemukan (dilewati): $($item.Path)"
    }
}

if ($targets.Count -eq 0) {
    [Console]::Error.WriteLine('Tidak ada file yang bisa diverifikasi.')
    [Console]::Error.WriteLine("Installer belum ada di $bundleDir dan tidak ada file terinstal di $InstalledDir.")
    [Console]::Error.WriteLine('Bangun installer bertanda tangan terlebih dahulu dengan npm run tauri:build:signed.')
    exit 1
}

$signTool = Find-SignTool
if (-not $signTool) {
    Write-Warning 'signtool.exe tidak ditemukan; hanya Get-AuthenticodeSignature yang dipakai.'
} else {
    Write-Host "signtool: $signTool"
}

$failed = $false
$rows = @()
$failedFiles = @()

foreach ($target in $targets) {
    Write-Host ''
    Write-Host "=== $($target.Role) ==="
    Write-Host "File: $($target.Path)"

    $signature = Get-AuthenticodeSignature -LiteralPath $target.Path
    $hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $target.Path).Hash
    $signerSubject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { '(tidak ada)' }
    $signerIssuer = if ($signature.SignerCertificate) { $signature.SignerCertificate.Issuer } else { '(tidak ada)' }
    $timestampSubject = if ($signature.TimeStamperCertificate) { $signature.TimeStamperCertificate.Subject } else { '(tidak ada)' }

    Write-Host "Status    : $($signature.Status)"
    Write-Host "Pesan     : $($signature.StatusMessage)"
    Write-Host "Signer    : $signerSubject"
    Write-Host "Issuer    : $signerIssuer"
    Write-Host "Timestamp : $timestampSubject"
    Write-Host "SHA256    : $hash"

    $reasons = @()
    if ($signature.Status -ne 'Valid') {
        $reasons += "status tanda tangan $($signature.Status)"
    }
    if (-not $signature.SignerCertificate) {
        if ($signature.Status -eq 'NotSigned') {
            $reasons += 'belum ditandatangani (NotSigned)'
        } else {
            $reasons += 'tidak memiliki sertifikat penanda tangan'
        }
    }
    if (-not $signature.TimeStamperCertificate) {
        $reasons += 'tidak memiliki timestamp RFC 3161'
    }

    $toolResult = 'tidak dijalankan'
    if ($signTool) {
        # PowerShell 5.1 mengubah stderr native menjadi terminating error saat
        # $ErrorActionPreference = 'Stop'. Turunkan sementara agar output
        # signtool bisa ditampilkan dan exit code tetap dinilai manual.
        $previousPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $output = & $signTool verify /pa /all /v $target.Path 2>&1
            $exitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $previousPreference
        }

        $toolResult = if ($exitCode -eq 0) { 'OK' } else { "GAGAL (exit $exitCode)" }
        $output | Select-Object -Last 8 | ForEach-Object { Write-Host "  $_" }
        if ($exitCode -ne 0) {
            $reasons += 'signtool verify gagal'
        }
    }

    if (-not $signature.TimeStamperCertificate) {
        Write-Warning "Tidak ada timestamp pada $($target.Path)."
    }

    if ($reasons.Count -gt 0) {
        $failed = $true
        $failedFiles += [pscustomobject]@{
            Peran  = $target.Role
            Path   = $target.Path
            Alasan = ($reasons -join '; ')
        }
    }

    $rows += [pscustomobject]@{
        Peran      = $target.Role
        Status     = [string]$signature.Status
        Timestamp  = if ($signature.TimeStamperCertificate) { 'Ada' } else { 'Tidak ada' }
        signtool   = $toolResult
        SHA256     = $hash
    }
}

Write-Host ''
Write-Host '=== Ringkasan ==='
$rows | Format-Table Peran, Status, Timestamp, signtool, SHA256 -AutoSize -Wrap

if ($failed) {
    [Console]::Error.WriteLine('Verifikasi GAGAL: ada file yang belum memenuhi syarat tanda tangan.')
    foreach ($item in $failedFiles) {
        [Console]::Error.WriteLine("  - $($item.Peran): $($item.Path)")
        [Console]::Error.WriteLine("    Alasan: $($item.Alasan)")
    }
    [Console]::Error.WriteLine('File harus ditandatangani dengan sertifikat Certum yang valid saat build (npm run tauri:build:signed),')
    [Console]::Error.WriteLine('bukan ditandatangani ulang setelah installer selesai dibuat. Jalankan npm run cert:show untuk memeriksa sertifikat.')
    exit 1
}

Write-Host 'Verifikasi OK: semua file yang diperiksa bertanda tangan valid dan bertimestamp.'
