import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import { parseRequestMessage } from './protocol';

const tugasValid: Task = {
  id: 'tugas-1',
  title: 'Tugas kuliah',
  dueDate: '2026-10-20',
  createdAt: '2026-10-18T02:00:00.000Z',
  completedAt: null,
  status: 'active',
};

describe('parseRequestMessage', () => {
  it('menerima pesan baca state, History, dan ekspor', () => {
    expect(parseRequestMessage({ type: 'getSnapshot' })).toEqual({ type: 'getSnapshot' });
    expect(parseRequestMessage({ type: 'openHistory' })).toEqual({ type: 'openHistory' });
    expect(parseRequestMessage({ type: 'clearHistory' })).toEqual({ type: 'clearHistory' });
    expect(parseRequestMessage({ type: 'exportTasks' })).toEqual({ type: 'exportTasks' });
    expect(parseRequestMessage({ type: 'consumePendingPanel' })).toEqual({
      type: 'consumePendingPanel',
    });
    expect(parseRequestMessage({ type: 'openReminderPanel' })).toEqual({
      type: 'openReminderPanel',
    });
    expect(parseRequestMessage({ type: 'openReminderPanel', taskIds: ['a', 'b'] })).toEqual({
      type: 'openReminderPanel',
      taskIds: ['a', 'b'],
    });
  });

  it('memvalidasi payload CRUD tugas', () => {
    expect(
      parseRequestMessage({ type: 'createTask', title: ' Belajar ', dueDate: '2026-10-20' }),
    ).toEqual({ type: 'createTask', title: ' Belajar ', dueDate: '2026-10-20' });
    expect(
      parseRequestMessage({ type: 'createTask', title: 'Tanpa tenggat', dueDate: null }),
    ).toEqual({ type: 'createTask', title: 'Tanpa tenggat', dueDate: null });
    expect(
      parseRequestMessage({
        type: 'updateTask',
        id: 'a',
        title: 'Baru',
        dueDate: null,
      }),
    ).toEqual({ type: 'updateTask', id: 'a', title: 'Baru', dueDate: null });
    for (const type of ['completeTask', 'uncompleteTask', 'deleteTask', 'deleteHistoryTask']) {
      expect(parseRequestMessage({ type, id: 'a' })).toEqual({ type, id: 'a' });
    }
    expect(parseRequestMessage({ type: 'restoreTask', task: tugasValid })).toEqual({
      type: 'restoreTask',
      task: tugasValid,
    });
  });

  it('memvalidasi tunda, dismiss, impor, dan preferensi', () => {
    expect(
      parseRequestMessage({ type: 'snoozeReminder', taskId: 'a', hours: 1 }),
    ).toEqual({ type: 'snoozeReminder', taskId: 'a', hours: 1 });
    expect(
      parseRequestMessage({ type: 'snoozeReminder', taskId: 'a', hours: 2 }),
    ).toEqual({ type: 'snoozeReminder', taskId: 'a', hours: 2 });
    expect(parseRequestMessage({ type: 'dismissReminder', taskId: 'a' })).toEqual({
      type: 'dismissReminder',
      taskId: 'a',
    });
    expect(parseRequestMessage({ type: 'importTasks', content: '{"schemaVersion":1}' })).toEqual({
      type: 'importTasks',
      content: '{"schemaVersion":1}',
    });
    expect(
      parseRequestMessage({ type: 'updatePrefs', patch: { theme: 'dark' } }),
    ).toEqual({ type: 'updatePrefs', patch: { theme: 'dark' } });
    expect(
      parseRequestMessage({
        type: 'updatePrefs',
        patch: { theme: 'system', remindersEnabled: false },
      }),
    ).toEqual({
      type: 'updatePrefs',
      patch: { theme: 'system', remindersEnabled: false },
    });
  });

  it('menolak payload tidak valid tanpa melempar untuk input mentah', () => {
    const kasusTidakValid: unknown[] = [
      null,
      'teks',
      [],
      {},
      { type: 'tidakDikenal' },
      { type: 'createTask', title: 123, dueDate: null },
      { type: 'createTask', title: 'A', dueDate: '2026-02-30' },
      { type: 'createTask', title: 'A' },
      { type: 'updateTask', id: '', title: 'A', dueDate: null },
      { type: 'deleteTask', id: 'a'.repeat(65) },
      { type: 'snoozeReminder', taskId: 'a', hours: 3 },
      { type: 'snoozeReminder', taskId: 'a' },
      { type: 'dismissReminder' },
      { type: 'restoreTask', task: { ...tugasValid, title: '' } },
      { type: 'updatePrefs', patch: { theme: 'ungu' } },
      { type: 'updatePrefs', patch: { autostart: true } },
      { type: 'updatePrefs', patch: { remindersEnabled: 'tidak' } },
      { type: 'updatePrefs', patch: 'bukan-objek' },
      { type: 'importTasks', content: 42 },
      { type: 'openReminderPanel', taskIds: ['a', 2] },
    ];
    for (const mentah of kasusTidakValid) {
      expect(() => parseRequestMessage(mentah)).toThrow();
    }
  });

  it('menolak opsi khusus desktop pada preferensi', () => {
    expect(() =>
      parseRequestMessage({ type: 'updatePrefs', patch: { alwaysOnTop: true } }),
    ).toThrow(/Preferensi tidak dikenal/);
    expect(() =>
      parseRequestMessage({ type: 'updatePrefs', patch: { closeToTray: true } }),
    ).toThrow(/Preferensi tidak dikenal/);
  });

  it('mengembalikan tugas kanonik (judul dinormalisasi) saat restoreTask', () => {
    const parsed = parseRequestMessage({
      type: 'restoreTask',
      task: { ...tugasValid, title: '  Judul   baru  ' },
    });
    expect(parsed).toEqual({
      type: 'restoreTask',
      task: { ...tugasValid, title: 'Judul baru' },
    });
  });
});
