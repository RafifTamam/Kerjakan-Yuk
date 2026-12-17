//! Diagnostik ringan ke stderr (tanpa jaringan, tanpa berkas).
//!
//! Dipakai untuk menelusuri jalur notifikasi saat pengujian native: keluaran
//! hanya terlihat bila stderr proses dialihkan ke berkas, sehingga tidak
//! mengganggu penggunaan normal.

pub const PREFIX: &str = "[ky-diag]";

/// Toast terjadwal berhasil dikirim ke sistem.
pub fn toast_sent(body: &str) {
    eprintln!("{} toast terkirim: {body}", PREFIX);
}

/// Pengiriman toast gagal (kesalahan juga disimpan di lastNotifyError).
pub fn toast_failed(error: &str) {
    eprintln!("{} toast gagal: {error}", PREFIX);
}

/// Aksi dari toast (klik body = "tap") diterima dari plugin notifikasi.
pub fn action_received(action: &str) {
    eprintln!("{} aksi toast diterima: '{action}'", PREFIX);
}
