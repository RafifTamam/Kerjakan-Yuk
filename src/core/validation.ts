// Validasi input form di sisi UI.
//
// Validasi penuh (schema, tipe, tanggal) dilakukan di Rust; modul ini hanya
// menangani masukan pengguna pada form tambah/edit agar umpan balik cepat.

export interface TitleValidation {
  ok: boolean;
  value: string;
  error: string | null;
}

export const MAX_TITLE_LENGTH = 200;

/** Menghitung karakter Unicode (code point), selaras dengan `chars().count()` di Rust. */
export function countTitleCharacters(value: string): number {
  return Array.from(value).length;
}

/** Merapikan spasi berlebih tanpa mengubah isi teks lainnya. */
export function normalizeTitle(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** Nama tugas wajib; mengembalikan pesan Bahasa Indonesia bila tidak valid. */
export function validateTitle(raw: string): TitleValidation {
  const value = normalizeTitle(raw);
  if (value.length === 0) {
    return { ok: false, value, error: 'Nama tugas tidak boleh kosong.' };
  }
  if (countTitleCharacters(value) > MAX_TITLE_LENGTH) {
    return { ok: false, value, error: `Nama tugas maksimal ${MAX_TITLE_LENGTH} karakter.` };
  }
  return { ok: true, value, error: null };
}
