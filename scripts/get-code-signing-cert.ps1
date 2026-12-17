# Menampilkan sertifikat code signing yang terpasang di Windows Certificate Store.
#
# Dipakai setelah SimplySign Desktop terhubung, untuk mendapatkan thumbprint
# SHA-1 sertifikat Certum. Thumbprint BUKAN private key, tetapi jangan
# di-commit ke repositori.
#
# Contoh:
#   powershell -NoProfile -File scripts/get-code-signing-cert.ps1
#   powershell -NoProfile -File scripts/get-code-signing-cert.ps1 -ThumbprintOnly

[CmdletBinding()]
param(
    [switch]$ThumbprintOnly
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$codeSigningEku = '1.3.6.1.5.5.7.3.3'
$stores = @('Cert:\CurrentUser\My', 'Cert:\LocalMachine\My')
$results = @()

foreach ($store in $stores) {
    $certs = Get-ChildItem -LiteralPath $store -ErrorAction SilentlyContinue
    foreach ($cert in $certs) {
        $eku = @($cert.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId.Value })
        if ($eku -contains $codeSigningEku) {
            $results += [pscustomobject]@{
                Store         = $store
                Subject       = $cert.Subject
                Issuer        = $cert.Issuer
                NotBefore     = $cert.NotBefore
                NotAfter      = $cert.NotAfter
                HasPrivateKey = $cert.HasPrivateKey
                Thumbprint    = $cert.Thumbprint
            }
        }
    }
}

if ($results.Count -eq 0) {
    [Console]::Error.WriteLine('Tidak ada sertifikat Code Signing yang ditemukan.')
    [Console]::Error.WriteLine('Pastikan SimplySign Desktop sudah terhubung dan sertifikat Certum sudah aktif.')
    exit 1
}

$results = $results | Sort-Object NotAfter -Descending

if ($ThumbprintOnly) {
    $results | ForEach-Object { $_.Thumbprint }
    exit 0
}

$results | Format-Table Store, Subject, NotAfter, HasPrivateKey, Thumbprint -AutoSize -Wrap

Write-Host ''
Write-Host 'Gunakan thumbprint dari sertifikat yang benar:'
Write-Host '  $env:CERTUM_THUMBPRINT = "<thumbprint>"'
Write-Host 'lalu:'
Write-Host '  powershell -NoProfile -File scripts/build-signed.ps1'
