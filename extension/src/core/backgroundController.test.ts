import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import {
  ALARM_MIDNIGHT,
  ALARM_REMINDER,
  BackgroundController,
  MIDNIGHT_SAFETY_MS,
  REMINDER_ICON_PATH,
  REMINDER_NOTIFICATION_ID,
  type ActionAdapter,
  type AlarmAdapter,
  type AlarmCreateInfo,
  type LoggerLike,
  type NotificationAdapter,
  type NotificationCreateOptions,
  type RuntimeAdapter,
} from './backgroundController';
import type { ExtensionSnapshot, ResponseMessage } from './protocol';
import { createFixedOffsetTimeZone } from './scheduler';
import {
  ExtensionStorage,
  STORAGE_KEYS,
  type StorageArea,
} from './storage';

class MemoryStorageArea implements StorageArea {
  readonly data = new Map<string, unknown>();
  readonly writes: string[] = [];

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

class FakeAlarms implements AlarmAdapter {
  readonly created: Array<{ name: string; info: AlarmCreateInfo }> = [];
  readonly cleared: string[] = [];
  readonly active = new Map<string, number>();

  create(name: string, info: AlarmCreateInfo): Promise<void> {
    this.created.push({ name, info });
    this.active.set(name, info.when);
    return Promise.resolve();
  }

  clear(name: string): Promise<boolean> {
    this.cleared.push(name);
    const existed = this.active.delete(name);
    return Promise.resolve(existed);
  }
}

class FakeNotifications implements NotificationAdapter {
  readonly created: Array<{ id: string; options: NotificationCreateOptions }> = [];
  readonly cleared: string[] = [];
  failNext = false;

  create(id: string, options: NotificationCreateOptions): Promise<string> {
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('Notifikasi diblokir'));
    }
    this.created.push({ id, options });
    return Promise.resolve(id);
  }

  clear(id: string): Promise<boolean> {
    this.cleared.push(id);
    return Promise.resolve(true);
  }
}

class FakeAction implements ActionAdapter {
  readonly texts: string[] = [];
  readonly backgrounds: string[] = [];
  readonly textColors: string[] = [];

  setBadgeText(details: { text: string }): Promise<void> {
    this.texts.push(details.text);
    return Promise.resolve();
  }

  setBadgeBackgroundColor(details: { color: string }): Promise<void> {
    this.backgrounds.push(details.color);
    return Promise.resolve();
  }

  setBadgeTextColor(details: { color: string }): Promise<void> {
    this.textColors.push(details.color);
    return Promise.resolve();
  }
}

class FakeRuntime implements RuntimeAdapter {
  openedCount = 0;
  failOpen = false;

  getURL(path: string): string {
    return `chrome-extension://uji/${path}`;
  }

  tryOpenUi = (): Promise<void> => {
    if (this.failOpen) {
      return Promise.reject(new Error('Diblokir browser'));
    }
    this.openedCount += 1;
    return Promise.resolve();
  };
}

class FakeLogger implements LoggerLike {
  readonly warnings: string[] = [];
  readonly errors: string[] = [];

  warn(message: string): void {
    this.warnings.push(message);
  }

  error(message: string): void {
    this.errors.push(message);
  }
}

const WAKTU_UJI = Date.parse('2026-10-19T10:00:00+07:00');
const TZ_JAKARTA = createFixedOffsetTimeZone(7 * 60);

interface SetupOptions {
  nowMs?: number;
  generateId?: () => string;
}

function buatSetup(options: SetupOptions = {}) {
  const area = new MemoryStorageArea();
  const storage = new ExtensionStorage(area);
  const alarms = new FakeAlarms();
  const notifications = new FakeNotifications();
  const action = new FakeAction();
  const runtime = new FakeRuntime();
  const logger = new FakeLogger();
  let nowMs = options.nowMs ?? WAKTU_UJI;
  let idNext = 0;
  const generateId =
    options.generateId ??
    (() => {
      idNext += 1;
      return `id-${String(idNext)}`;
    });
  const controller = new BackgroundController({
    storage,
    alarms,
    notifications,
    action,
    runtime,
    logger,
    now: () => nowMs,
    timeZone: TZ_JAKARTA,
    generateId,
  });
  return {
    area,
    storage,
    alarms,
    notifications,
    action,
    runtime,
    logger,
    controller,
    setNow: (nilai: number) => {
      nowMs = nilai;
    },
    getNow: () => nowMs,
  };
}

function snapshotDari(response: ResponseMessage): ExtensionSnapshot {
  if (!response.ok) throw new Error(`Respons gagal: ${response.error}`);
  if (!('snapshot' in response)) throw new Error('Respons tidak memiliki snapshot.');
  return response.snapshot;
}

function tugasSeed(
  id: string,
  title: string,
  dueDate: string | null,
  status: Task['status'] = 'active',
  completedAt: string | null = null,
): Task {
  return {
    id,
    title,
    dueDate,
    createdAt: '2026-10-01T00:00:00.000Z',
    completedAt,
    status,
  };
}

describe('CRUD tugas dan undo restoreTask', () => {
  it('menangani buat, ubah, selesai, pulihkan, hapus, dan restoreTask dengan snapshot utuh', async () => {
    const s = buatSetup();

    const created = snapshotDari(
      await s.controller.handleMessage({
        type: 'createTask',
        title: '  Belajar   rutin ',
        dueDate: '2026-10-25',
      }),
    );
    expect(created.activeTasks).toHaveLength(1);
    const taskAwal = created.activeTasks[0];
    expect(taskAwal).toMatchObject({
      id: 'id-1',
      title: 'Belajar rutin',
      dueDate: '2026-10-25',
      status: 'active',
      completedAt: null,
    });
    expect(created.historyTasks).toEqual([]);

    const updated = snapshotDari(
      await s.controller.handleMessage({
        type: 'updateTask',
        id: 'id-1',
        title: 'Belajar lanjut',
        dueDate: '2026-10-26',
      }),
    );
    expect(updated.activeTasks[0]).toMatchObject({
      title: 'Belajar lanjut',
      dueDate: '2026-10-26',
    });
    let loaded = await s.storage.loadAll();
    expect(loaded.runtime.taskStates.get('id-1')?.nextAt).toBe(
      Date.parse('2026-10-25T09:00:00+07:00'),
    );

    const completed = snapshotDari(
      await s.controller.handleMessage({ type: 'completeTask', id: 'id-1' }),
    );
    expect(completed.activeTasks).toEqual([]);
    expect(completed.historyTasks).toHaveLength(1);
    expect(completed.historyTasks[0]?.completedAt).toBe(
      new Date(s.getNow()).toISOString(),
    );
    loaded = await s.storage.loadAll();
    expect(loaded.runtime.taskStates.has('id-1')).toBe(false);

    const uncompleted = snapshotDari(
      await s.controller.handleMessage({ type: 'uncompleteTask', id: 'id-1' }),
    );
    expect(uncompleted.activeTasks).toHaveLength(1);
    expect(uncompleted.historyTasks).toEqual([]);
    const sebelumHapus = uncompleted.activeTasks[0];
    expect(sebelumHapus).toMatchObject({
      id: 'id-1',
      createdAt: taskAwal?.createdAt,
      completedAt: null,
      status: 'active',
    });

    const deleted = snapshotDari(
      await s.controller.handleMessage({ type: 'deleteTask', id: 'id-1' }),
    );
    expect(deleted.activeTasks).toEqual([]);
    expect(deleted.historyTasks).toEqual([]);
    loaded = await s.storage.loadAll();
    expect(loaded.runtime.taskStates.size).toBe(0);

    if (sebelumHapus === undefined) throw new Error('Tugas uji hilang.');
    const restored = snapshotDari(
      await s.controller.handleMessage({
        type: 'restoreTask',
        task: { ...sebelumHapus, title: '  Diubah  ' },
      }),
    );
    expect(restored.activeTasks).toHaveLength(1);
    expect(restored.activeTasks[0]).toMatchObject({
      id: 'id-1',
      title: 'Diubah',
      createdAt: sebelumHapus.createdAt,
      completedAt: null,
      status: 'active',
    });

    const duplikat = await s.controller.handleMessage({
      type: 'restoreTask',
      task: sebelumHapus,
    });
    expect(duplikat.ok).toBe(false);
    if (!duplikat.ok) expect(duplikat.error).toContain('sudah ada di daftar');

    const tidakValid = await s.controller.handleMessage({
      type: 'createTask',
      title: '   ',
      dueDate: null,
    });
    expect(tidakValid.ok).toBe(false);
    if (!tidakValid.ok) expect(tidakValid.error).toBe('Nama tugas tidak boleh kosong.');

    const mentah = await s.controller.handleMessage('bukan pesan');
    expect(mentah.ok).toBe(false);
  });

  it('menserialisasi mutasi yang berbarengan tanpa kehilangan data', async () => {
    const s = buatSetup();
    const respons = await Promise.all([
      ...Array.from({ length: 5 }, (_, index) =>
        s.controller.handleMessage({
          type: 'createTask',
          title: `Tugas ${String(index)}`,
          dueDate: '2026-10-30',
        }),
      ),
      s.controller.handleMessage({ type: 'updatePrefs', patch: { theme: 'dark' } }),
    ]);
    for (const response of respons) expect(response.ok).toBe(true);
    const snapshot = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snapshot.activeTasks).toHaveLength(5);
    expect(new Set(snapshot.activeTasks.map((task) => task.id)).size).toBe(5);
    expect(snapshot.prefs.theme).toBe('dark');
    const loaded = await s.storage.loadAll();
    expect(loaded.tasks).toHaveLength(5);
    expect(loaded.prefs.theme).toBe('dark');
  });
});

describe('History', () => {
  it('openHistory membersihkan History lebih dari 7 hari tanpa menulis ulang bila tidak berubah', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-19T10:00:00+07:00') });
    await s.storage.saveTasks([
      tugasSeed('aktif', 'Aktif', '2026-10-25'),
      tugasSeed(
        'lama',
        'Lama',
        '2026-10-01',
        'completed',
        '2026-10-11T09:59:59+07:00',
      ),
      tugasSeed('baru', 'Baru', '2026-10-01', 'completed', '2026-10-18T09:00:00+07:00'),
    ]);
    const writesAwal = s.area.writes.length;

    const pertama = snapshotDari(
      await s.controller.handleMessage({ type: 'openHistory' }),
    );
    expect(pertama.activeTasks.map((task) => task.id)).toEqual(['aktif']);
    expect(pertama.historyTasks.map((task) => task.id)).toEqual(['baru']);
    expect(
      s.area.writes.slice(writesAwal).filter((key) => key === STORAGE_KEYS.tasksDoc),
    ).toHaveLength(1);

    const writesSetelahPurge = s.area.writes.length;
    const kedua = snapshotDari(
      await s.controller.handleMessage({ type: 'openHistory' }),
    );
    expect(kedua.historyTasks.map((task) => task.id)).toEqual(['baru']);
    expect(s.area.writes.length).toBe(writesSetelahPurge);
  });

  it('deleteHistoryTask dan clearHistory menghapus item History tanpa menyentuh tugas aktif', async () => {
    const s = buatSetup();
    await s.storage.saveTasks([
      tugasSeed('aktif', 'Aktif', null),
      tugasSeed('h1', 'H1', null, 'completed', '2026-10-18T00:00:00.000Z'),
      tugasSeed('h2', 'H2', null, 'completed', '2026-10-17T00:00:00.000Z'),
    ]);
    const dihapus = snapshotDari(
      await s.controller.handleMessage({ type: 'deleteHistoryTask', id: 'h1' }),
    );
    expect(dihapus.historyTasks.map((task) => task.id)).toEqual(['h2']);
    const dibersihkan = snapshotDari(
      await s.controller.handleMessage({ type: 'clearHistory' }),
    );
    expect(dibersihkan.activeTasks.map((task) => task.id)).toEqual(['aktif']);
    expect(dibersihkan.historyTasks).toEqual([]);
  });
});

describe('Pengingat, alarm, dan notifikasi', () => {
  it('menjadwalkan pengingat H-1, menampilkan notifikasi, lalu menghapus alarm', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-19T08:00:00+07:00') });
    const created = snapshotDari(
      await s.controller.handleMessage({
        type: 'createTask',
        title: 'Tugas kuliah',
        dueDate: '2026-10-20',
      }),
    );
    expect(created.activeTasks).toHaveLength(1);
    expect(s.notifications.created).toHaveLength(0);
    const alarm = s.alarms.created.filter((item) => item.name === ALARM_REMINDER).at(-1);
    expect(alarm?.info.when).toBe(Date.parse('2026-10-19T09:00:00+07:00'));
    expect(s.alarms.active.get(ALARM_MIDNIGHT)).toBe(
      Date.parse('2026-10-20T00:00:00+07:00') + MIDNIGHT_SAFETY_MS,
    );

    s.setNow(Date.parse('2026-10-19T09:00:05+07:00'));
    await s.controller.onAlarm({ name: ALARM_REMINDER });

    expect(s.notifications.created).toHaveLength(1);
    const notif = s.notifications.created[0];
    expect(notif?.id).toBe(REMINDER_NOTIFICATION_ID);
    expect(notif?.options).toMatchObject({
      type: 'basic',
      iconUrl: `chrome-extension://uji/${REMINDER_ICON_PATH}`,
      title: 'Pengingat Kerjakan Yuk',
    });
    expect(notif?.options.message).toContain('Tugas kuliah');
    expect(notif?.options.message).toContain('20 Okt 2026');
    expect(s.alarms.active.has(ALARM_REMINDER)).toBe(false);
    expect(s.alarms.cleared).toContain(ALARM_REMINDER);

    const snap = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snap.pendingReminders).toHaveLength(1);
    expect(snap.pendingReminders[0]).toMatchObject({
      taskId: 'id-1',
      title: 'Tugas kuliah',
      dueDate: '2026-10-20',
      overdue: false,
      snoozeOptions: [1, 2],
    });
  });

  it('merangkum pengingat terlewat dengan maksimal tiga nama dan sisanya', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.storage.saveTasks([
      tugasSeed('a', 'A', '2026-10-19'),
      tugasSeed('b', 'B', '2026-10-18'),
      tugasSeed('c', 'C', '2026-10-17'),
      tugasSeed('d', 'D', '2026-10-19'),
    ]);

    await s.controller.onStartup();

    expect(s.notifications.created).toHaveLength(1);
    const notif = s.notifications.created[0];
    expect(notif?.options.title).toBe('Pengingat terlewat');
    expect(notif?.options.message).toContain('A, B, C, dan 1 tugas lainnya.');
    expect(notif?.options.message).toContain('17 Okt 2026');
    const snap = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snap.pendingReminders.map((item) => item.taskId)).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(snap.badge).toMatchObject({
      count: 4,
      overdueCount: 4,
      dueTodayCount: 0,
      text: '4',
      color: '#B91C1C',
    });
    expect(s.alarms.active.has(ALARM_REMINDER)).toBe(false);
  });

  it('onInstalled membersihkan History basi dan menjadwalkan kedua alarm', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.storage.saveTasks([
      tugasSeed('aktif', 'Aktif', '2026-10-25'),
      tugasSeed('basi', 'Basi', null, 'completed', '2026-10-01T00:00:00.000Z'),
    ]);
    await s.controller.onInstalled('install');
    const snap = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snap.activeTasks.map((task) => task.id)).toEqual(['aktif']);
    expect(snap.historyTasks).toEqual([]);
    expect(s.alarms.active.has(ALARM_REMINDER)).toBe(true);
    expect(s.alarms.active.has(ALARM_MIDNIGHT)).toBe(true);
  });

  it('menunda 1/2 jam dan menolak tunda yang melewati tenggat', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Hari ini',
      dueDate: '2026-10-20',
    });
    const rDua = snapshotDari(
      await s.controller.handleMessage({
        type: 'snoozeReminder',
        taskId: 'id-1',
        hours: 2,
      }),
    );
    expect(rDua.activeTasks).toHaveLength(1);
    const loaded = await s.storage.loadAll();
    expect(loaded.runtime.taskStates.get('id-1')).toMatchObject({
      nextAt: Date.parse('2026-10-20T12:00:00+07:00'),
      snoozeUntil: Date.parse('2026-10-20T12:00:00+07:00'),
    });
    expect(s.alarms.active.get(ALARM_REMINDER)).toBe(
      Date.parse('2026-10-20T12:00:00+07:00'),
    );

    const s2 = buatSetup({ nowMs: Date.parse('2026-10-20T22:00:00+07:00') });
    await s2.controller.handleMessage({
      type: 'createTask',
      title: 'Malam',
      dueDate: '2026-10-20',
    });
    const gagal = await s2.controller.handleMessage({
      type: 'snoozeReminder',
      taskId: 'id-1',
      hours: 2,
    });
    expect(gagal.ok).toBe(false);
    if (!gagal.ok) expect(gagal.error).toContain('melewati tenggat');
    const berhasil = await s2.controller.handleMessage({
      type: 'snoozeReminder',
      taskId: 'id-1',
      hours: 1,
    });
    expect(berhasil.ok).toBe(true);
    const loaded2 = await s2.storage.loadAll();
    expect(loaded2.runtime.taskStates.get('id-1')?.snoozeUntil).toBe(
      Date.parse('2026-10-20T23:00:00+07:00'),
    );
    expect(s2.alarms.active.get(ALARM_REMINDER)).toBe(
      Date.parse('2026-10-20T23:00:00+07:00'),
    );
    const tidakDikenal = await s2.controller.handleMessage({
      type: 'snoozeReminder',
      taskId: 'id-1',
      hours: 3,
    });
    expect(tidakDikenal.ok).toBe(false);
  });

  it('klik notifikasi menyimpan pendingPanel, mencoba membuka UI, dan dapat dikonsumsi', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Terlambat',
      dueDate: '2026-10-19',
    });
    expect(s.notifications.created).toHaveLength(1);
    expect(s.runtime.openedCount).toBe(0);

    s.setNow(Date.parse('2026-10-20T10:05:00+07:00'));
    await s.controller.onNotificationClicked(REMINDER_NOTIFICATION_ID);
    expect(s.runtime.openedCount).toBe(1);

    const snap = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snap.pendingPanel).toMatchObject({
      open: true,
      taskIds: ['id-1'],
      updatedAt: s.getNow(),
    });

    const consumed = await s.controller.handleMessage({
      type: 'consumePendingPanel',
    });
    if (!consumed.ok || !('consumedPendingPanel' in consumed)) {
      throw new Error('Respons consumePendingPanel tidak sesuai.');
    }
    expect(consumed.shouldOpenReminderPanel).toBe(true);
    expect(consumed.consumedPendingPanel).toMatchObject({
      open: true,
      taskIds: ['id-1'],
    });
    expect(consumed.snapshot.pendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
    const loaded = await s.storage.loadAll();
    expect(loaded.pendingPanel).toEqual({ open: false, taskIds: [], updatedAt: null });

    const kedua = await s.controller.handleMessage({
      type: 'consumePendingPanel',
    });
    if (!kedua.ok || !('consumedPendingPanel' in kedua)) {
      throw new Error('Respons consumePendingPanel kedua tidak sesuai.');
    }
    expect(kedua.shouldOpenReminderPanel).toBe(false);
    expect(kedua.consumedPendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });

    s.runtime.openedCount = 0;
    await s.controller.onNotificationClicked('notifikasi-lain');
    expect(s.runtime.openedCount).toBe(0);

    s.runtime.failOpen = true;
    await s.controller.onNotificationClicked(REMINDER_NOTIFICATION_ID);
    expect(
      s.logger.warnings.some((message) => message.includes('tidak dapat membuka popup')),
    ).toBe(true);
  });

  it('permintaan panel pengingat dibersihkan bila tugasnya selesai sebelum dikonsumsi', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Terlambat',
      dueDate: '2026-10-19',
    });
    expect(s.notifications.created).toHaveLength(1);

    s.setNow(Date.parse('2026-10-20T10:05:00+07:00'));
    await s.controller.onNotificationClicked(REMINDER_NOTIFICATION_ID);
    const sebelum = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(sebelum.pendingPanel).toMatchObject({ open: true, taskIds: ['id-1'] });

    await s.controller.handleMessage({ type: 'completeTask', id: 'id-1' });

    const sesudah = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(sesudah.pendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });

    const consumed = await s.controller.handleMessage({
      type: 'consumePendingPanel',
    });
    if (!consumed.ok || !('consumedPendingPanel' in consumed)) {
      throw new Error('Respons consumePendingPanel tidak sesuai.');
    }
    expect(consumed.shouldOpenReminderPanel).toBe(false);
    expect(consumed.consumedPendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
  });

  it('tidak membuka panel untuk flag open tanpa daftar tugas', async () => {
    const s = buatSetup();
    await s.area.set({
      [STORAGE_KEYS.pendingPanel]: { open: true, taskIds: [], updatedAt: 123 },
    });

    const consumed = await s.controller.handleMessage({
      type: 'consumePendingPanel',
    });
    if (!consumed.ok || !('consumedPendingPanel' in consumed)) {
      throw new Error('Respons consumePendingPanel tidak sesuai.');
    }
    expect(consumed.shouldOpenReminderPanel).toBe(false);
    expect(consumed.consumedPendingPanel).toEqual({
      open: true,
      taskIds: [],
      updatedAt: 123,
    });

    const sesudah = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(sesudah.pendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
  });

  it('openReminderPanel mengabaikan ID yang tidak aktif', async () => {
    const s = buatSetup();
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Aktif',
      dueDate: '2026-10-25',
    });

    const respons = snapshotDari(
      await s.controller.handleMessage({
        type: 'openReminderPanel',
        taskIds: ['id-1', 'tidak-ada'],
      }),
    );
    expect(respons.pendingPanel).toMatchObject({
      open: true,
      taskIds: ['id-1'],
    });

    const kosong = snapshotDari(
      await s.controller.handleMessage({
        type: 'openReminderPanel',
        taskIds: ['tidak-ada'],
      }),
    );
    expect(kosong.pendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
  });

  it('onNotificationClicked tidak membuka UI bila tidak ada tugas pengingat aktif', async () => {
    const s = buatSetup();
    await s.controller.onNotificationClicked(REMINDER_NOTIFICATION_ID);

    const sesudah = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(sesudah.pendingPanel).toEqual({
      open: false,
      taskIds: [],
      updatedAt: null,
    });
    expect(s.runtime.openedCount).toBe(0);
  });

  it('alarm tengah malam memperbarui badge tanpa pengingat H-1', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-19T23:59:00+07:00') });
    const snap = snapshotDari(
      await s.controller.handleMessage({
        type: 'createTask',
        title: 'Besok',
        dueDate: '2026-10-20',
      }),
    );
    expect(snap.badge.count).toBe(0);
    expect(s.action.texts.at(-1)).toBe('');
    expect(s.action.textColors.at(-1)).toBe('#FFFFFF');
    expect(s.alarms.active.get(ALARM_MIDNIGHT)).toBe(
      Date.parse('2026-10-20T00:00:00+07:00') + MIDNIGHT_SAFETY_MS,
    );

    s.setNow(Date.parse('2026-10-20T00:00:06+07:00'));
    await s.controller.onAlarm({ name: ALARM_MIDNIGHT });

    expect(s.action.texts.at(-1)).toBe('1');
    expect(s.action.backgrounds.at(-1)).toBe('#B45309');
    expect(s.action.textColors.at(-1)).toBe('#FFFFFF');
    expect(s.alarms.active.get(ALARM_MIDNIGHT)).toBe(
      Date.parse('2026-10-21T00:00:00+07:00') + MIDNIGHT_SAFETY_MS,
    );
    const snap2 = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(snap2.today).toBe('2026-10-20');
    expect(snap2.badge).toMatchObject({
      count: 1,
      overdueCount: 0,
      dueTodayCount: 1,
      text: '1',
    });
  });

  it('mematikan pengingat menghentikan notifikasi dan membersihkan notifikasi lama', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Terlambat',
      dueDate: '2026-10-19',
    });
    expect(s.notifications.created).toHaveLength(1);

    const muted = snapshotDari(
      await s.controller.handleMessage({
        type: 'updatePrefs',
        patch: { remindersEnabled: false },
      }),
    );
    expect(muted.prefs).toEqual({ theme: 'system', remindersEnabled: false });
    expect(s.notifications.cleared).toContain(REMINDER_NOTIFICATION_ID);

    const s2 = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s2.controller.handleMessage({
      type: 'updatePrefs',
      patch: { remindersEnabled: false },
    });
    const snap = snapshotDari(
      await s2.controller.handleMessage({
        type: 'createTask',
        title: 'Dibisukan',
        dueDate: '2026-10-19',
      }),
    );
    expect(s2.notifications.created).toHaveLength(0);
    expect(snap.pendingReminders).toHaveLength(1);
    expect(snap.prefs.remindersEnabled).toBe(false);
    expect(s2.alarms.active.has(ALARM_REMINDER)).toBe(false);
  });

  it('menyelesaikan atau dismiss tugas pending membersihkan notifikasi terkait', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Selesai',
      dueDate: '2026-10-19',
    });
    await s.controller.handleMessage({ type: 'completeTask', id: 'id-1' });
    expect(s.notifications.cleared).toContain(REMINDER_NOTIFICATION_ID);

    const s2 = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s2.controller.handleMessage({
      type: 'createTask',
      title: 'Dismiss',
      dueDate: '2026-10-19',
    });
    const snap = snapshotDari(
      await s2.controller.handleMessage({
        type: 'dismissReminder',
        taskId: 'id-1',
      }),
    );
    expect(snap.pendingReminders).toEqual([]);
    expect(s2.notifications.cleared).toContain(REMINDER_NOTIFICATION_ID);
  });

  it('mencatat kegagalan notifikasi ke lastNotifyError tanpa menggagalkan respons', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    s.notifications.failNext = true;
    const snap = snapshotDari(
      await s.controller.handleMessage({
        type: 'createTask',
        title: 'Gagal',
        dueDate: '2026-10-19',
      }),
    );
    expect(snap.lastNotifyError).toBe('Notifikasi diblokir');
    expect(
      s.logger.warnings.some((message) =>
        message.includes('gagal menampilkan notifikasi'),
      ),
    ).toBe(true);
    const loaded = await s.storage.loadAll();
    expect(loaded.runtime.lastNotifyError).toBe('Notifikasi diblokir');
  });
});

describe('Impor, ekspor, dan preferensi', () => {
  it('impor tasks.json desktop mengganti seluruh data, mereset alarm, dan menghapus History basi', async () => {
    const s = buatSetup({ nowMs: Date.parse('2026-10-20T10:00:00+07:00') });
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Lama',
      dueDate: '2026-10-30',
    });
    await s.controller.handleMessage({
      type: 'updatePrefs',
      patch: { theme: 'dark', remindersEnabled: false },
    });
    const jumlahClearAwal = s.notifications.cleared.length;

    const isiImpor = JSON.stringify({
      schemaVersion: 1,
      tasks: [
        {
          id: 'imp-aktif',
          title: 'Impor aktif',
          dueDate: '2026-11-05',
          createdAt: '2026-10-01T00:00:00.000Z',
          completedAt: null,
          status: 'active',
        },
        {
          id: 'imp-baru',
          title: 'Impor baru',
          dueDate: null,
          createdAt: '2026-10-01T00:00:00.000Z',
          completedAt: '2026-10-18T03:00:00.000Z',
          status: 'completed',
        },
        {
          id: 'imp-basi',
          title: 'Impor basi',
          dueDate: null,
          createdAt: '2026-10-01T00:00:00.000Z',
          completedAt: '2026-10-01T03:00:00.000Z',
          status: 'completed',
        },
      ],
    });
    const response = await s.controller.handleMessage({
      type: 'importTasks',
      content: isiImpor,
    });
    if (!response.ok || !('summary' in response)) throw new Error('Impor gagal.');

    expect(response.summary).toEqual({
      importedTotal: 3,
      activeCount: 1,
      historyCount: 1,
      purgedHistoryCount: 1,
    });
    expect(response.snapshot.activeTasks.map((task) => task.id)).toEqual(['imp-aktif']);
    expect(response.snapshot.historyTasks.map((task) => task.id)).toEqual(['imp-baru']);
    expect(response.snapshot.prefs).toEqual({ theme: 'dark', remindersEnabled: false });
    expect(s.notifications.cleared.length).toBeGreaterThan(jumlahClearAwal);

    const loaded = await s.storage.loadAll();
    expect(loaded.runtime.taskStates.has('id-1')).toBe(false);
    expect(loaded.runtime.taskStates.get('imp-aktif')?.nextAt).toBe(
      Date.parse('2026-11-04T09:00:00+07:00'),
    );
    expect(loaded.runtime.pendingPanel).toEqual([]);
    expect(loaded.pendingPanel).toEqual({ open: false, taskIds: [], updatedAt: null });
    expect(s.alarms.active.get(ALARM_REMINDER)).toBe(
      Date.parse('2026-11-04T09:00:00+07:00'),
    );
    expect(s.alarms.active.get(ALARM_MIDNIGHT)).toBe(
      Date.parse('2026-10-21T00:00:00+07:00') + MIDNIGHT_SAFETY_MS,
    );
    expect(s.action.texts.at(-1)).toBe('');

    const rusak = await s.controller.handleMessage({
      type: 'importTasks',
      content: '{"schemaVersion":1,"tasks":[{"id":"x"}]}',
    });
    expect(rusak.ok).toBe(false);
    const setelah = snapshotDari(
      await s.controller.handleMessage({ type: 'getSnapshot' }),
    );
    expect(setelah.activeTasks.map((task) => task.id)).toEqual(['imp-aktif']);
  });

  it('exportTasks membentuk payload ekspor yang valid', async () => {
    const s = buatSetup();
    await s.controller.handleMessage({
      type: 'createTask',
      title: 'Ekspor',
      dueDate: null,
    });
    const response = await s.controller.handleMessage({ type: 'exportTasks' });
    if (!response.ok || !('payload' in response)) throw new Error('Ekspor gagal.');
    expect(response.payload.schemaVersion).toBe(1);
    expect(response.payload.exportedAt).toBe(new Date(s.getNow()).toISOString());
    expect(response.payload.tasks).toHaveLength(1);
    expect(response.json).toContain('"title": "Ekspor"');
  });

  it('tetap berjalan bila setBadgeTextColor tidak tersedia', async () => {
    const area = new MemoryStorageArea();
    const action: ActionAdapter = {
      setBadgeText: () => Promise.resolve(),
      setBadgeBackgroundColor: () => Promise.resolve(),
    };
    const controller = new BackgroundController({
      storage: new ExtensionStorage(area),
      alarms: new FakeAlarms(),
      notifications: new FakeNotifications(),
      action,
      runtime: new FakeRuntime(),
      now: () => WAKTU_UJI,
      timeZone: TZ_JAKARTA,
      generateId: () => 'id-1',
      logger: new FakeLogger(),
    });
    const response = snapshotDari(
      await controller.handleMessage({
        type: 'createTask',
        title: 'Tanpa textColor',
        dueDate: '2026-10-25',
      }),
    );
    expect(response.activeTasks).toHaveLength(1);
  });
});
