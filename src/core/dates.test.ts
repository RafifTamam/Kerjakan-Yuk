import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareDateStrings,
  daysBetween,
  formatDisplayDate,
  isDueToday,
  isOverdue,
  isValidDateString,
  parseDateParts,
  relativeLabel,
  todayDateString,
  toDateString,
} from './dates';

describe('parseDateParts', () => {
  it('menerima tanggal kalender yang valid', () => {
    expect(parseDateParts('2026-10-18')).toEqual({ year: 2026, month: 10, day: 18 });
  });

  it('menolak format yang salah', () => {
    for (const value of ['2026-1-8', '18-10-2026', '2026/10/18', '20261018', '']) {
      expect(parseDateParts(value)).toBeNull();
    }
  });

  it('menolak tanggal yang tidak ada di kalender', () => {
    expect(parseDateParts('2026-02-29')).toBeNull(); // 2026 bukan kabisat
    expect(parseDateParts('2026-04-31')).toBeNull();
    expect(parseDateParts('2026-13-01')).toBeNull();
    expect(parseDateParts('2026-00-10')).toBeNull();
  });

  it('menerima 29 Februari pada tahun kabisat', () => {
    expect(parseDateParts('2028-02-29')).toEqual({ year: 2028, month: 2, day: 29 });
  });
});

describe('todayDateString', () => {
  it('memakai tanggal lokal, bukan UTC (tidak bergeser)', () => {
    // 1 Januari 2026 pukul 00.30 waktu lokal. Di zona waktu positif (mis. WIB),
    // versi UTC akan menghasilkan 31 Desember 2025.
    const local = new Date(2026, 0, 1, 0, 30, 0);
    expect(todayDateString(local)).toBe('2026-01-01');
  });

  it('membentuk komponen dengan padding benar', () => {
    expect(toDateString(2026, 3, 5)).toBe('2026-03-05');
  });
});

describe('addDays', () => {
  it('menambah hari melintasi batas bulan dan tahun', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('melewati Februari pada tahun kabisat', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
  });
});

describe('isOverdue / isDueToday', () => {
  const today = '2026-10-18';

  it('terlambat hanya bila tanggal lokal sudah melewati tenggat', () => {
    expect(isOverdue('2026-10-17', today)).toBe(true);
    expect(isOverdue('2026-10-18', today)).toBe(false);
    expect(isOverdue('2026-10-19', today)).toBe(false);
  });

  it('tugas tanpa tenggat tidak pernah terlambat', () => {
    expect(isOverdue(null, today)).toBe(false);
  });

  it('jatuh tempo hari ini terdeteksi', () => {
    expect(isDueToday('2026-10-18', today)).toBe(true);
    expect(isDueToday('2026-10-19', today)).toBe(false);
    expect(isDueToday(null, today)).toBe(false);
  });
});

describe('formatDisplayDate', () => {
  it('mengikuti contoh PRD "18 Okt 2026"', () => {
    expect(formatDisplayDate('2026-10-18')).toBe('18 Okt 2026');
    expect(formatDisplayDate('2026-01-05')).toBe('5 Jan 2026');
    expect(formatDisplayDate('2026-05-31')).toBe('31 Mei 2026');
    expect(formatDisplayDate('2026-08-01')).toBe('1 Agu 2026');
  });

  it('mengembalikan nilai asli bila tidak valid', () => {
    expect(formatDisplayDate('bukan tanggal')).toBe('bukan tanggal');
  });
});

describe('relativeLabel', () => {
  const today = '2026-10-18';

  it('memberi label Hari ini, Besok, dan Terlambat', () => {
    expect(relativeLabel('2026-10-18', today)).toBe('Hari ini');
    expect(relativeLabel('2026-10-19', today)).toBe('Besok');
    expect(relativeLabel('2026-10-17', today)).toBe('Terlambat');
    expect(relativeLabel('2026-10-20', today)).toBeNull();
    expect(relativeLabel(null, today)).toBeNull();
  });
});

describe('compareDateStrings & daysBetween', () => {
  it('membandingkan tanggal dengan benar', () => {
    expect(compareDateStrings('2026-10-18', '2026-10-18')).toBe(0);
    expect(compareDateStrings('2026-10-18', '2026-10-19')).toBe(-1);
    expect(compareDateStrings('2026-11-01', '2026-10-31')).toBe(1);
  });

  it('menghitung selisih hari', () => {
    expect(daysBetween('2026-10-18', '2026-10-25')).toBe(7);
    expect(daysBetween('2026-10-25', '2026-10-18')).toBe(-7);
  });
});

describe('isValidDateString', () => {
  it('memvalidasi string tanggal', () => {
    expect(isValidDateString('2026-10-18')).toBe(true);
    expect(isValidDateString('2026-02-30')).toBe(false);
    expect(isValidDateString('18 Okt 2026')).toBe(false);
  });
});
