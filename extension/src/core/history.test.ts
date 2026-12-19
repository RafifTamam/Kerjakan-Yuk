import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import { HISTORY_RETENTION_MS, purgeOldHistory } from './history';

const waktuSekarang = Date.parse('2026-10-18T12:00:00+07:00');

function tugasAktif(id: string): Task {
  return {
    id,
    title: 'Aktif',
    dueDate: '2020-01-01',
    createdAt: '2026-10-01T00:00:00.000Z',
    completedAt: null,
    status: 'active',
  };
}

function tugasSelesai(id: string, completedAt: string | null): Task {
  return {
    id,
    title: 'Selesai',
    dueDate: '2020-01-01',
    createdAt: '2026-10-01T00:00:00.000Z',
    completedAt,
    status: 'completed',
  };
}

describe('purgeOldHistory', () => {
  it('mempertahankan History yang lebih muda dari tujuh hari dan menandai unchanged', () => {
    const tasks = [tugasSelesai('a', '2026-10-12T12:00:01.000+07:00')];
    const before = tasks.map((task) => ({ ...task }));
    const result = purgeOldHistory(tasks, waktuSekarang);
    expect(result.removedCount).toBe(0);
    expect(result.changed).toBe(false);
    expect(result.tasks.map((task) => task.id)).toEqual(['a']);
    expect(tasks).toEqual(before);
    expect(result.tasks).not.toBe(tasks);
  });

  it('menghapus History tepat pada tujuh hari dan lebih tua', () => {
    const tasks = [
      tugasSelesai('tepat', '2026-10-11T12:00:00.000+07:00'),
      tugasSelesai('lama', '2026-10-01T00:00:00.000+07:00'),
    ];
    const result = purgeOldHistory(tasks, waktuSekarang);
    expect(result.removedCount).toBe(2);
    expect(result.changed).toBe(true);
    expect(result.tasks).toEqual([]);
  });

  it('tidak pernah menghapus tugas aktif dan mempertahankan urutan', () => {
    const tasks = [
      tugasAktif('aktif-lama'),
      tugasSelesai('lama', '2026-09-01T00:00:00.000+07:00'),
      tugasSelesai('baru', '2026-10-17T00:00:00.000+07:00'),
    ];
    const result = purgeOldHistory(tasks, waktuSekarang);
    expect(result.removedCount).toBe(1);
    expect(result.changed).toBe(true);
    expect(result.tasks.map((task) => task.id)).toEqual(['aktif-lama', 'baru']);
    expect(tasks).toHaveLength(3);
  });

  it('berbasis timestamp penyelesaian, bukan tanggal tenggat, dan tidak bergantung offset', () => {
    const tugas = { ...tugasSelesai('a', '2026-10-17T00:00:00+07:00'), dueDate: '2000-01-01' };
    const result = purgeOldHistory([tugas], waktuSekarang);
    expect(result.removedCount).toBe(0);

    // Instan yang sama ditulis dengan offset berbeda tetap diperlakukan sama.
    const batas = waktuSekarang - HISTORY_RETENTION_MS;
    const isoUtc = new Date(batas).toISOString();
    const isoJakarta = `${new Date(batas + 7 * 60 * 60 * 1000).toISOString().slice(0, 19)}+07:00`;
    expect(purgeOldHistory([tugasSelesai('utc', isoUtc)], waktuSekarang).removedCount).toBe(1);
    expect(purgeOldHistory([tugasSelesai('wib', isoJakarta)], waktuSekarang).removedCount).toBe(1);
  });

  it('mempertahankan History dengan timestamp penyelesaian tidak valid', () => {
    const tasks = [
      tugasSelesai('null', null),
      tugasSelesai('rusak', 'bukan-timestamp'),
    ];
    const result = purgeOldHistory(tasks, waktuSekarang);
    expect(result.removedCount).toBe(0);
    expect(result.changed).toBe(false);
    expect(result.tasks.map((task) => task.id)).toEqual(['null', 'rusak']);
  });
});
