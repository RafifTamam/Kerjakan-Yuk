import { describe, expect, it } from 'vitest';
import { MAX_TITLE_LENGTH, normalizeTitle, validateTitle } from './validation';

describe('validateTitle', () => {
  it('menolak nama kosong dengan pesan Bahasa Indonesia', () => {
    const result = validateTitle('   ');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('Nama tugas tidak boleh kosong.');
  });

  it('menerima nama dengan spasi berlebih dan merapikannya', () => {
    const result = validateTitle('  Menyelesaikan   tugas kuliah  ');
    expect(result.ok).toBe(true);
    expect(result.value).toBe('Menyelesaikan tugas kuliah');
    expect(result.error).toBeNull();
  });

  it('menolak nama yang terlalu panjang', () => {
    const result = validateTitle('a'.repeat(MAX_TITLE_LENGTH + 1));
    expect(result.ok).toBe(false);
    expect(result.error).toContain(String(MAX_TITLE_LENGTH));
  });

  it('menerima nama tepat pada batas panjang', () => {
    expect(validateTitle('a'.repeat(MAX_TITLE_LENGTH)).ok).toBe(true);
  });

  it('menerima 200 emoji tepat pada batas karakter Unicode', () => {
    const result = validateTitle('😀'.repeat(MAX_TITLE_LENGTH));
    expect(result.ok).toBe(true);
    expect(result.value).toBe('😀'.repeat(MAX_TITLE_LENGTH));
    expect(result.error).toBeNull();
  });

  it('menolak 201 emoji yang melebihi batas karakter Unicode', () => {
    const result = validateTitle('😀'.repeat(MAX_TITLE_LENGTH + 1));
    expect(result.ok).toBe(false);
    expect(result.error).toContain(String(MAX_TITLE_LENGTH));
  });
});

describe('normalizeTitle', () => {
  it('menghilangkan spasi awal/akhir dan menggabungkan spasi ganda', () => {
    expect(normalizeTitle('  belajar \n matematika  ')).toBe('belajar matematika');
  });

  it('tidak mengubah teks yang sudah rapi', () => {
    expect(normalizeTitle('Beli sayur')).toBe('Beli sayur');
  });
});
