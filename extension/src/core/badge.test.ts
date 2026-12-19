import { describe, expect, it } from 'vitest';
import type { Task, TaskStatus } from '../../../src/core/types';
import { BADGE_COLOR_DUE_TODAY, BADGE_COLOR_OVERDUE, computeBadge } from './badge';

const hariIni = '2026-10-20';

function tugas(id: string, dueDate: string | null, status: TaskStatus = 'active'): Task {
  return {
    id,
    title: `Tugas ${id}`,
    dueDate,
    createdAt: '2026-10-18T02:00:00.000Z',
    completedAt: status === 'completed' ? '2026-10-19T02:00:00.000Z' : null,
    status,
  };
}

describe('computeBadge', () => {
  it('mengembalikan teks kosong dan warna null saat tidak ada tugas relevan', () => {
    expect(computeBadge([], hariIni)).toEqual({
      count: 0,
      overdueCount: 0,
      dueTodayCount: 0,
      text: '',
      color: null,
    });
    expect(
      computeBadge(
        [
          tugas('besok', '2026-10-21'),
          tugas('tanpa-tenggat', null),
          tugas('selesai-hari-ini', hariIni, 'completed'),
          tugas('terlambat-selesai', '2026-10-18', 'completed'),
        ],
        hariIni,
      ).text,
    ).toBe('');
  });

  it('menjumlahkan tugas aktif terlambat dan jatuh tempo hari ini', () => {
    const hasil = computeBadge(
      [
        tugas('terlambat-1', '2026-10-18'),
        tugas('terlambat-2', '2026-10-19'),
        tugas('hari-ini', hariIni),
        tugas('besok', '2026-10-21'),
        tugas('tanpa-tenggat', null),
      ],
      hariIni,
    );
    expect(hasil).toEqual({
      count: 3,
      overdueCount: 2,
      dueTodayCount: 1,
      text: '3',
      color: BADGE_COLOR_OVERDUE,
    });
  });

  it('memakai warna berbeda bila hanya ada tugas jatuh tempo hari ini', () => {
    const hasil = computeBadge(
      [tugas('hari-ini', hariIni), tugas('besok', '2026-10-21')],
      hariIni,
    );
    expect(hasil.count).toBe(1);
    expect(hasil.text).toBe('1');
    expect(hasil.overdueCount).toBe(0);
    expect(hasil.dueTodayCount).toBe(1);
    expect(hasil.color).toBe(BADGE_COLOR_DUE_TODAY);
    expect(hasil.color).not.toBe(BADGE_COLOR_OVERDUE);
  });

  it('mengabaikan tugas selesai, tanpa tenggat, dan tanggal tidak valid', () => {
    const hasil = computeBadge(
      [
        tugas('selesai', '2026-10-18', 'completed'),
        tugas('tanpa-tenggat', null),
        tugas('rusak', '2026-02-30'),
        tugas('aktif', '2026-10-19'),
      ],
      hariIni,
    );
    expect(hasil).toEqual({
      count: 1,
      overdueCount: 1,
      dueTodayCount: 0,
      text: '1',
      color: BADGE_COLOR_OVERDUE,
    });
  });

  it('menampilkan "99+" bila jumlah tugas relevan lebih dari 99', () => {
    const tugasBanyak = Array.from({ length: 100 }, (_, index) =>
      tugas(`terlambat-${String(index)}`, '2026-10-19'),
    );
    const hasil = computeBadge(tugasBanyak, hariIni);
    expect(hasil.count).toBe(100);
    expect(hasil.text).toBe('99+');

    const pas = Array.from({ length: 99 }, (_, index) =>
      tugas(`pas-${String(index)}`, hariIni),
    );
    expect(computeBadge(pas, hariIni).text).toBe('99');
  });

  it('tidak mengubah daftar tugas masukan', () => {
    const tasks = Object.freeze([tugas('a', '2026-10-18'), tugas('b', hariIni)]);
    expect(computeBadge(tasks, hariIni).count).toBe(2);
    expect(tasks).toHaveLength(2);
  });
});
