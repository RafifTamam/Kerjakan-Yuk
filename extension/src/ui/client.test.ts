import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import type { RequestMessage } from '../core/protocol';
import { buildExportPayload } from '../core/taskSchema';
import {
  ExtensionClient,
  LatestRequest,
  parseResponse,
  parseStorageChange,
  type MessageTransport,
} from './client';

const tugasAktif: Task = {
  id: 'tugas-1',
  title: 'Tugas kuliah',
  dueDate: '2026-10-20',
  createdAt: '2026-10-18T02:00:00.000Z',
  completedAt: null,
  status: 'active',
};

function snapshotMentah(): Record<string, unknown> {
  return {
    activeTasks: [tugasAktif],
    historyTasks: [],
    prefs: { theme: 'dark', remindersEnabled: true },
    pendingReminders: [],
    pendingPanel: { open: false, taskIds: [], updatedAt: null },
    badge: { count: 0, overdueCount: 0, dueTodayCount: 0, text: '', color: null },
    lastNotifyError: null,
    today: '2026-10-18',
  };
}

class FakeTransport implements MessageTransport {
  readonly sent: RequestMessage[] = [];

  constructor(private readonly reply: (message: RequestMessage) => unknown) {}

  send(message: RequestMessage): Promise<unknown> {
    this.sent.push(message);
    return Promise.resolve(this.reply(message));
  }
}

describe('parseResponse', () => {
  it('menerima balasan snapshot sukses', () => {
    const parsed = parseResponse({ ok: true, snapshot: snapshotMentah() });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || !('snapshot' in parsed)) throw new Error('Snapshot tidak ada.');
    expect(parsed.snapshot.activeTasks).toHaveLength(1);
    expect(parsed.snapshot.prefs).toEqual({ theme: 'dark', remindersEnabled: true });
    expect(parsed.snapshot.today).toBe('2026-10-18');
  });

  it('mengubah balasan ok:false menjadi Error berpesan asli', () => {
    expect(() => parseResponse({ ok: false, error: 'Tugas tidak ditemukan.' })).toThrow(
      'Tugas tidak ditemukan.',
    );
    expect(() => parseResponse({ ok: false })).toThrow('Layanan ekstensi menolak permintaan.');
  });

  it('menolak balasan rusak atau bukan objek', () => {
    expect(() => parseResponse(null)).toThrow(/tidak valid/);
    expect(() => parseResponse('teks')).toThrow(/tidak valid/);
    expect(() => parseResponse({ ok: true })).toThrow(/tidak valid/);
    expect(() =>
      parseResponse({
        ok: true,
        snapshot: { ...snapshotMentah(), today: '2026-02-30' },
      }),
    ).toThrow(/tanggal hari ini/);
    expect(() =>
      parseResponse({
        ok: true,
        snapshot: { ...snapshotMentah(), prefs: { theme: 'ungu', remindersEnabled: true } },
      }),
    ).toThrow(/tema/);
  });
});

describe('ExtensionClient', () => {
  it('mengirim pesan createTask dengan bentuk yang benar', async () => {
    const transport = new FakeTransport(() => ({ ok: true, snapshot: snapshotMentah() }));
    const client = new ExtensionClient(transport);
    const snapshot = await client.createTask('Tugas baru', '2026-10-21');
    expect(transport.sent[0]).toEqual({
      type: 'createTask',
      title: 'Tugas baru',
      dueDate: '2026-10-21',
    });
    expect(snapshot.activeTasks[0]?.id).toBe('tugas-1');
  });

  it('mengurai consumePendingPanel dan daftar impor', async () => {
    const transport = new FakeTransport((message) => {
      if (message.type === 'consumePendingPanel') {
        return {
          ok: true,
          snapshot: snapshotMentah(),
          shouldOpenReminderPanel: true,
          consumedPendingPanel: {
            open: true,
            taskIds: ['tugas-1'],
            updatedAt: 1760000000000,
          },
        };
      }
      return {
        ok: true,
        snapshot: snapshotMentah(),
        summary: {
          importedTotal: 3,
          activeCount: 1,
          historyCount: 1,
          purgedHistoryCount: 1,
        },
      };
    });
    const client = new ExtensionClient(transport);
    const consumed = await client.consumePendingPanel();
    expect(consumed.shouldOpenReminderPanel).toBe(true);
    expect(consumed.consumedPendingPanel.taskIds).toEqual(['tugas-1']);

    const imported = await client.importTasks('{"schemaVersion":1,"tasks":[]}');
    expect(transport.sent[1]?.type).toBe('importTasks');
    expect(imported.summary).toEqual({
      importedTotal: 3,
      activeCount: 1,
      historyCount: 1,
      purgedHistoryCount: 1,
    });
  });

  it('mengurai hasil ekspor JSON tanpa snapshot', async () => {
    const payload = buildExportPayload([tugasAktif], '2026-10-18T03:00:00.000Z');
    const transport = new FakeTransport(() => ({
      ok: true,
      payload,
      json: JSON.stringify(payload),
    }));
    const client = new ExtensionClient(transport);
    const result = await client.exportTasks();
    expect(transport.sent[0]).toEqual({ type: 'exportTasks' });
    expect(result.payload.tasks).toHaveLength(1);
    expect(result.payload.exportedAt).toBe('2026-10-18T03:00:00.000Z');
    expect(JSON.parse(result.json)).toMatchObject({ schemaVersion: 1 });
  });

  it('menolak balasan ekspor yang tidak lengkap', () => {
    const payload = buildExportPayload([], '2026-10-18T03:00:00.000Z');
    expect(() => parseResponse({ ok: true, json: '{}' })).toThrow(/payload/);
    expect(() => parseResponse({ ok: true, payload })).toThrow(/JSON/);
    expect(() =>
      parseResponse({ ok: true, payload: { ...payload, exportedAt: 'bukan-waktu' }, json: '{}' }),
    ).toThrow(/exportedAt/);
  });

  it('meneruskan penolakan transport sebagai Error', async () => {
    const transport: MessageTransport = {
      send: () => Promise.reject(new Error('jaringan putus')),
    };
    const client = new ExtensionClient(transport);
    await expect(client.getSnapshot()).rejects.toThrow('jaringan putus');
  });
});

describe('LatestRequest', () => {
  it('menandai id lama tidak berlaku setelah permintaan baru', () => {
    const guard = new LatestRequest();
    const pertama = guard.next();
    expect(guard.isCurrent(pertama)).toBe(true);
    const kedua = guard.next();
    expect(guard.isCurrent(pertama)).toBe(false);
    expect(guard.isCurrent(kedua)).toBe(true);
    guard.invalidate();
    expect(guard.isCurrent(kedua)).toBe(false);
  });

  it('membuang respons async yang datang terlambat', async () => {
    const guard = new LatestRequest();
    const hasil: string[] = [];
    const idPertama = guard.next();
    // Respons pertama baru selesai setelah pengguna berpindah view.
    const responsPertama = Promise.resolve('view-lama');
    const idKedua = guard.next();
    hasil.push('view-baru');
    expect(guard.isCurrent(idKedua)).toBe(true);
    const nilai = await responsPertama;
    if (guard.isCurrent(idPertama)) hasil.push(nilai);
    expect(hasil).toEqual(['view-baru']);
  });
});

describe('parseStorageChange', () => {
  it('hanya meneruskan perubahan area local pada key yang dipantau', () => {
    expect(
      parseStorageChange({ tasksDoc: { newValue: {} } }, 'sync'),
    ).toBeNull();
    expect(
      parseStorageChange({ keyLain: { newValue: 1 } }, 'local'),
    ).toBeNull();

    const event = parseStorageChange(
      {
        tasksDoc: { newValue: { schemaVersion: 1, tasks: [] } },
        pendingPanel: {
          newValue: { open: true, taskIds: ['tugas-1'], updatedAt: 123 },
        },
        keyLain: { newValue: true },
      },
      'local',
    );
    expect(event).not.toBeNull();
    expect(event?.keys).toEqual(['tasksDoc', 'pendingPanel']);
    expect(event?.pendingPanel).toEqual({
      open: true,
      taskIds: ['tugas-1'],
      updatedAt: 123,
    });
  });

  it('memakai panel default saat nilai pendingPanel rusak', () => {
    const event = parseStorageChange(
      { pendingPanel: { newValue: 'rusak' } },
      'local',
    );
    expect(event?.pendingPanel).toEqual({ open: false, taskIds: [], updatedAt: null });
  });
});
