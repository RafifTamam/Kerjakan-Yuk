import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import {
  ExtensionStorage,
  STORAGE_KEYS,
  createDefaultPendingPanel,
  createDefaultPrefs,
  deserializePendingPanel,
  deserializePrefs,
  deserializeSchedulerState,
  deserializeTasksDoc,
  serializePendingPanel,
  serializePrefs,
  serializeSchedulerState,
  serializeTasksDoc,
  type StorageArea,
} from './storage';
import { createSchedulerRuntime } from './scheduler';

class MemoryStorageArea implements StorageArea {
  readonly data = new Map<string, unknown>();
  readonly writes: string[] = [];

  constructor(initial: Record<string, unknown> = {}) {
    for (const [key, value] of Object.entries(initial)) {
      this.data.set(key, JSON.parse(JSON.stringify(value)) as unknown);
    }
  }

  get(keys: string[]): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      if (this.data.has(key)) {
        result[key] = JSON.parse(JSON.stringify(this.data.get(key))) as unknown;
      }
    }
    return Promise.resolve(result);
  }

  set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) {
      this.data.set(key, JSON.parse(JSON.stringify(value)) as unknown);
      this.writes.push(key);
    }
    return Promise.resolve();
  }

  remove(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      this.data.delete(key);
    }
    return Promise.resolve();
  }
}

function tugas(id: string, title = `Tugas ${id}`): Task {
  return {
    id,
    title,
    dueDate: '2026-10-20',
    createdAt: '2026-10-18T02:00:00.000Z',
    completedAt: null,
    status: 'active',
  };
}

describe('default preferensi dan panel pengingat', () => {
  it('prefs default memakai tema sistem dan pengingat aktif tanpa opsi desktop', () => {
    const prefs = createDefaultPrefs();
    expect(prefs).toEqual({ theme: 'system', remindersEnabled: true });
    expect(Object.keys(prefs).sort()).toEqual(['remindersEnabled', 'theme']);
  });

  it('panel pengingat default tertutup dan kosong', () => {
    expect(createDefaultPendingPanel()).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
  });

  it('prefs rusak/parsial dipulihkan dengan aman', () => {
    expect(deserializePrefs('rusak').value).toEqual(createDefaultPrefs());
    expect(deserializePrefs('rusak').recovered).toBe(true);
    expect(deserializePrefs({ theme: 'gelap', remindersEnabled: 'ya' })).toMatchObject({
      recovered: true,
      value: { theme: 'system', remindersEnabled: true },
    });
    expect(deserializePrefs({ theme: 'dark' }).value).toEqual({
      theme: 'dark',
      remindersEnabled: true,
    });
    expect(deserializePrefs({ remindersEnabled: false }).value).toEqual({
      theme: 'system',
      remindersEnabled: false,
    });
    expect(deserializePrefs(undefined)).toEqual({
      value: createDefaultPrefs(),
      recovered: false,
      error: null,
    });
  });

  it('serialisasi prefs kanonik', () => {
    expect(serializePrefs({ theme: 'light', remindersEnabled: false })).toEqual({
      theme: 'light',
      remindersEnabled: false,
    });
  });
});

describe('serialisasi Map taskStates', () => {
  it('menyimpan Map sebagai array pasangan dan aman untuk key __proto__', () => {
    const runtime = createSchedulerRuntime();
    runtime.taskStates.set('__proto__', {
      nextAt: 1_700_000_000_000,
      snoozeUntil: null,
      deliveredAt: null,
    });
    runtime.taskStates.set('constructor', {
      nextAt: null,
      snoozeUntil: 1_700_000_100_000,
      deliveredAt: 1_700_000_050_000,
    });
    runtime.taskStates.set('biasa', { nextAt: null, snoozeUntil: null, deliveredAt: 10 });
    runtime.pendingPanel.push('__proto__', 'biasa');
    runtime.lastNotifyError = 'gagal kirim';

    const serialized = serializeSchedulerState(runtime);
    expect(Array.isArray(serialized.taskStates)).toBe(true);
    expect(serialized.taskStates).toEqual([
      ['__proto__', { nextAt: 1_700_000_000_000, snoozeUntil: null, deliveredAt: null }],
      ['biasa', { nextAt: null, snoozeUntil: null, deliveredAt: 10 }],
      ['constructor', { nextAt: null, snoozeUntil: 1_700_000_100_000, deliveredAt: 1_700_000_050_000 }],
    ]);
    // Aman untuk JSON.stringify/parse tanpa mencemari Object.prototype.
    const asJson = JSON.parse(JSON.stringify(serialized)) as unknown;
    const result = deserializeSchedulerState(asJson);
    expect(result.error).toBeNull();
    expect(result.recovered).toBe(false);
    const restored = result.value;
    expect(restored.taskStates).toBeInstanceOf(Map);
    expect(restored.taskStates.size).toBe(3);
    expect(restored.taskStates.get('__proto__')).toEqual({
      nextAt: 1_700_000_000_000,
      snoozeUntil: null,
      deliveredAt: null,
    });
    expect(restored.taskStates.get('constructor')?.snoozeUntil).toBe(1_700_000_100_000);
    expect(restored.pendingPanel).toEqual(['__proto__', 'biasa']);
    expect(restored.lastNotifyError).toBe('gagal kirim');
    expect(({} as Record<string, unknown>)['nextAt']).toBeUndefined();
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
  });

  it('memulihkan keadaan penjadwal rusak tanpa melempar error', () => {
    const whole = deserializeSchedulerState('rusak');
    expect(whole.recovered).toBe(true);
    expect(whole.error).not.toBeNull();
    expect(whole.value.taskStates.size).toBe(0);
    expect(whole.value.pendingPanel).toEqual([]);

    const partial = deserializeSchedulerState({
      taskStates: [
        ['valid', { nextAt: 100, snoozeUntil: null, deliveredAt: null }],
        ['rusak', { nextAt: 'bukan-angka', snoozeUntil: null, deliveredAt: null }],
        ['bukan-pasangan'],
        [123, { nextAt: null, snoozeUntil: null, deliveredAt: null }],
        ['__proto__', { nextAt: null, snoozeUntil: null, deliveredAt: 50 }],
      ],
      pendingPanel: ['valid', 42, '__proto__'],
      lastNotifyError: 99,
    });
    expect(partial.recovered).toBe(true);
    expect(partial.error).toContain('rusak');
    expect([...partial.value.taskStates.keys()].sort()).toEqual(['__proto__', 'valid']);
    expect(partial.value.pendingPanel).toEqual(['valid', '__proto__']);
    expect(partial.value.lastNotifyError).toBeNull();
  });

  it('menerima field null/undefined sebagai state kosong', () => {
    const result = deserializeSchedulerState({
      taskStates: [['a', { nextAt: null, snoozeUntil: undefined, deliveredAt: null }]],
    });
    expect(result.recovered).toBe(false);
    expect(result.value.taskStates.get('a')).toEqual({
      nextAt: null,
      snoozeUntil: null,
      deliveredAt: null,
    });
  });
});

describe('serialisasi panel pengingat dan dokumen tugas', () => {
  it('round-trip pendingPanel dan fallback data rusak', () => {
    const pending = { open: true, taskIds: ['a', '__proto__'], updatedAt: 123 };
    expect(deserializePendingPanel(serializePendingPanel(pending)).value).toEqual(pending);
    expect(deserializePendingPanel(42)).toMatchObject({
      recovered: true,
      value: createDefaultPendingPanel(),
    });
    expect(
      deserializePendingPanel({ open: 'ya', taskIds: ['a', 7], updatedAt: 'x' }),
    ).toMatchObject({
      recovered: true,
      value: { open: false, taskIds: ['a'], updatedAt: null },
    });
  });

  it('round-trip tasksDoc dan fallback data korup', () => {
    const tasks = [tugas('a'), { ...tugas('b'), title: 'Tugas   spasi' }];
    const doc = serializeTasksDoc(tasks);
    // normalizeTitle dipertahankan oleh parseTask.
    expect(doc.tasks[1]?.title).toBe('Tugas spasi');
    expect(doc.tasks[0]?.title).toBe('Tugas a');
    expect(deserializeTasksDoc(JSON.parse(JSON.stringify(doc)) as unknown)).toEqual({
      value: doc.tasks,
      recovered: false,
      error: null,
    });

    const corrupt = deserializeTasksDoc({ schemaVersion: 1, tasks: [{ id: 'a' }] });
    expect(corrupt.recovered).toBe(true);
    expect(corrupt.error).toContain('Data tugas tersimpan rusak');
    expect(corrupt.value).toEqual([]);
  });
});

describe('ExtensionStorage', () => {
  it('mengembalikan default tanpa error saat storage kosong', async () => {
    const storage = new ExtensionStorage(new MemoryStorageArea());
    const loaded = await storage.loadAll();
    expect(loaded.tasks).toEqual([]);
    expect(loaded.prefs).toEqual(createDefaultPrefs());
    expect(loaded.runtime.taskStates.size).toBe(0);
    expect(loaded.pendingPanel).toEqual(createDefaultPendingPanel());
    expect(loaded.issues).toEqual([]);
  });

  it('memulihkan seluruh key rusak dan menandai issue per key', async () => {
    const area = new MemoryStorageArea({
      [STORAGE_KEYS.tasksDoc]: 'bukan json',
      [STORAGE_KEYS.prefs]: 'rusak',
      [STORAGE_KEYS.schedulerState]: 7,
      [STORAGE_KEYS.pendingPanel]: 'rusak',
    });
    const loaded = await new ExtensionStorage(area).loadAll();
    expect(loaded.tasks).toEqual([]);
    expect(loaded.prefs).toEqual(createDefaultPrefs());
    expect(loaded.runtime.taskStates.size).toBe(0);
    expect(loaded.pendingPanel).toEqual(createDefaultPendingPanel());
    expect(loaded.issues.map((issue) => issue.key).sort()).toEqual([
      'pendingPanel',
      'prefs',
      'schedulerState',
      'tasksDoc',
    ]);
  });

  it('hanya menulis key bila isinya berubah', async () => {
    const area = new MemoryStorageArea();
    const storage = new ExtensionStorage(area);

    const tasks = [tugas('a')];
    expect(await storage.saveTasks(tasks)).toBe(true);
    expect(await storage.saveTasks(tasks)).toBe(false);
    expect(area.writes.filter((key) => key === STORAGE_KEYS.tasksDoc)).toHaveLength(1);

    const prefs = { theme: 'dark' as const, remindersEnabled: true };
    expect(await storage.savePrefs(prefs)).toBe(true);
    expect(await storage.savePrefs(prefs)).toBe(false);
    expect(area.writes.filter((key) => key === STORAGE_KEYS.prefs)).toHaveLength(1);

    const runtime = createSchedulerRuntime();
    runtime.taskStates.set('a', { nextAt: 500, snoozeUntil: null, deliveredAt: null });
    expect(await storage.saveScheduler(runtime)).toBe(true);
    expect(await storage.saveScheduler(runtime)).toBe(false);
    expect(
      area.writes.filter((key) => key === STORAGE_KEYS.schedulerState),
    ).toHaveLength(1);

    const pending = { open: true, taskIds: ['a'], updatedAt: 10 };
    expect(await storage.savePendingPanel(pending)).toBe(true);
    expect(await storage.savePendingPanel(pending)).toBe(false);
    expect(
      area.writes.filter((key) => key === STORAGE_KEYS.pendingPanel),
    ).toHaveLength(1);
  });

  it('menulis ulang tasksDoc saat isi berbeda', async () => {
    const area = new MemoryStorageArea();
    const storage = new ExtensionStorage(area);
    await storage.saveTasks([tugas('a')]);
    await storage.saveTasks([tugas('a'), tugas('b')]);
    expect(area.writes.filter((key) => key === STORAGE_KEYS.tasksDoc)).toHaveLength(2);
    const reloaded = await storage.loadAll();
    expect(reloaded.tasks.map((task) => task.id)).toEqual(['a', 'b']);
  });
});
