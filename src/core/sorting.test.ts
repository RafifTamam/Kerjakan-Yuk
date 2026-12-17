import { describe, expect, it } from 'vitest';
import { sortActiveTasks, sortHistoryTasks } from './sorting';
import type { Task } from './types';

function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    title: `Tugas ${overrides.id}`,
    dueDate: null,
    createdAt: '2026-10-18T00:00:00.000Z',
    completedAt: null,
    status: 'active',
    ...overrides,
  };
}

describe('sortActiveTasks', () => {
  it('mengurutkan berdasarkan tenggat terdekat lebih dulu', () => {
    const tasks = [
      makeTask({ id: 'c', dueDate: '2026-10-25' }),
      makeTask({ id: 'a', dueDate: '2026-10-19' }),
      makeTask({ id: 'b', dueDate: '2026-10-21' }),
    ];
    expect(sortActiveTasks(tasks).map((t) => t.id)).toEqual(['a', 'b', 'c']);
  });

  it('jika tenggat sama, tugas yang dibuat lebih dahulu di atas', () => {
    const tasks = [
      makeTask({ id: 'baru', dueDate: '2026-10-20', createdAt: '2026-10-18T10:00:00.000Z' }),
      makeTask({ id: 'lama', dueDate: '2026-10-20', createdAt: '2026-10-18T08:00:00.000Z' }),
      makeTask({ id: 'tengah', dueDate: '2026-10-20', createdAt: '2026-10-18T09:00:00.000Z' }),
    ];
    expect(sortActiveTasks(tasks).map((t) => t.id)).toEqual(['lama', 'tengah', 'baru']);
  });

  it('tugas tanpa tenggat selalu di bawah, diurutkan waktu pembuatan', () => {
    const tasks = [
      makeTask({ id: 'tanpa-2', dueDate: null, createdAt: '2026-10-18T11:00:00.000Z' }),
      makeTask({ id: 'bertenggat', dueDate: '2026-12-31' }),
      makeTask({ id: 'tanpa-1', dueDate: null, createdAt: '2026-10-18T07:00:00.000Z' }),
    ];
    expect(sortActiveTasks(tasks).map((t) => t.id)).toEqual(['bertenggat', 'tanpa-1', 'tanpa-2']);
  });

  it('tidak mengubah array asli', () => {
    const tasks = [makeTask({ id: 'b', dueDate: '2026-10-25' }), makeTask({ id: 'a', dueDate: '2026-10-19' })];
    const sorted = sortActiveTasks(tasks);
    expect(sorted.map((t) => t.id)).toEqual(['a', 'b']);
    expect(tasks.map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('menangani daftar kosong', () => {
    expect(sortActiveTasks([])).toEqual([]);
  });

  it('tugas terlambat tetap diurutkan paling atas karena tenggatnya paling awal', () => {
    const tasks = [
      makeTask({ id: 'besok', dueDate: '2026-10-19' }),
      makeTask({ id: 'kemarin', dueDate: '2026-10-17' }),
    ];
    expect(sortActiveTasks(tasks).map((t) => t.id)).toEqual(['kemarin', 'besok']);
  });
});

describe('sortHistoryTasks', () => {
  it('menampilkan tugas terbaru selesai paling atas', () => {
    const tasks = [
      makeTask({ id: 'lama', status: 'completed', completedAt: '2026-10-15T09:00:00.000Z' }),
      makeTask({ id: 'baru', status: 'completed', completedAt: '2026-10-17T09:00:00.000Z' }),
      makeTask({ id: 'tengah', status: 'completed', completedAt: '2026-10-16T09:00:00.000Z' }),
    ];
    expect(sortHistoryTasks(tasks).map((t) => t.id)).toEqual(['baru', 'tengah', 'lama']);
  });
});
