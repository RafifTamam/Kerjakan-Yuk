// Klien pesan terketik untuk UI ekstensi.
//
// Semua aksi dikirim ke service worker melalui chrome.runtime.sendMessage dan
// balasannya divalidasi ulang di sini sebelum dipercaya. Dengan begitu popup
// dan side panel memakai satu jalur data yang sama seperti protokol Tahap 3.
import type { ReminderItem, Task } from '../../../src/core/types';
import type { BadgeSummary } from '../core/badge';
import {
  type ConsumePendingPanelSuccessResponse,
  type ExportTasksSuccessResponse,
  type ExtensionSnapshot,
  type ImportTasksSummary,
  type ImportTasksSuccessResponse,
  type PrefsPatch,
  type RequestMessage,
  type ResponseMessage,
  type SnapshotSuccessResponse,
} from '../core/protocol';
import {
  SCHEMA_VERSION,
  isCalendarDate,
  isRecord,
  parseTask,
  parseTasksDoc,
  timestampMillis,
  type ExportFile,
} from '../core/taskSchema';
import {
  STORAGE_KEYS,
  deserializePendingPanel,
  type PendingPanelState,
} from '../core/storage';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fail(message: string): never {
  throw new Error(message);
}

// ---------- Transport ----------

/** Antarmuka transport agar klien dapat diuji tanpa global chrome. */
export interface MessageTransport {
  send(message: RequestMessage): Promise<unknown>;
}

/** Transport produksi di atas chrome.runtime.sendMessage. */
export function createChromeTransport(): MessageTransport {
  return {
    async send(message: RequestMessage): Promise<unknown> {
      try {
        return await chrome.runtime.sendMessage(message);
      } catch (error) {
        throw new Error(
          `Tidak dapat menghubungi layanan ekstensi: ${errorMessage(error)}`,
          { cause: error },
        );
      }
    },
  };
}

// ---------- Validator balasan ----------

function readCount(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    fail(`Balasan layanan ekstensi tidak valid pada ${key}.`);
  }
  return value;
}

function parseTaskList(value: unknown, label: string): Task[] {
  if (!Array.isArray(value)) {
    fail(`Balasan layanan ekstensi tidak valid pada ${label}.`);
  }
  return value.map((entry, index) => {
    try {
      return parseTask(entry);
    } catch (error) {
      return fail(
        `Balasan ${label} tidak valid pada item ke-${index + 1}: ${errorMessage(error)}`,
      );
    }
  });
}

function parsePrefs(value: unknown): ExtensionSnapshot['prefs'] {
  if (!isRecord(value)) fail('Balasan preferensi tidak valid.');
  const theme = value['theme'];
  if (theme !== 'system' && theme !== 'light' && theme !== 'dark') {
    fail('Balasan preferensi memuat tema yang tidak dikenal.');
  }
  const remindersEnabled = value['remindersEnabled'];
  if (typeof remindersEnabled !== 'boolean') {
    fail('Balasan preferensi memuat nilai pengingat yang tidak valid.');
  }
  return { theme, remindersEnabled };
}

function parseReminderItem(value: unknown): ReminderItem {
  if (!isRecord(value)) fail('Balasan item pengingat tidak valid.');
  const taskId = value['taskId'];
  const title = value['title'];
  const dueDate = value['dueDate'];
  const overdue = value['overdue'];
  const snoozeOptions = value['snoozeOptions'];
  if (typeof taskId !== 'string' || taskId === '') {
    fail('Balasan item pengingat tidak memiliki taskId.');
  }
  if (typeof title !== 'string') fail('Balasan item pengingat tidak memiliki judul.');
  if (dueDate !== null && typeof dueDate !== 'string') {
    fail('Balasan item pengingat memuat tenggat tidak valid.');
  }
  if (typeof overdue !== 'boolean') fail('Balasan item pengingat tidak valid.');
  if (!Array.isArray(snoozeOptions)) {
    fail('Balasan item pengingat tidak memuat pilihan tunda.');
  }
  const options: number[] = [];
  for (const option of snoozeOptions) {
    if (typeof option !== 'number' || !Number.isFinite(option)) {
      fail('Balasan item pengingat memuat pilihan tunda tidak valid.');
    }
    options.push(option);
  }
  return { taskId, title, dueDate, overdue, snoozeOptions: options };
}

function parsePendingPanel(value: unknown): PendingPanelState {
  const result = deserializePendingPanel(value);
  if (result.error !== null) fail(result.error);
  return result.value;
}

function parseBadge(value: unknown): BadgeSummary {
  if (!isRecord(value)) fail('Balasan badge tidak valid.');
  const count = readCount(value, 'count');
  const overdueCount = readCount(value, 'overdueCount');
  const dueTodayCount = readCount(value, 'dueTodayCount');
  const text = value['text'];
  const color = value['color'];
  if (typeof text !== 'string') fail('Balasan badge tidak valid.');
  if (color !== null && typeof color !== 'string') {
    fail('Balasan badge memuat warna tidak valid.');
  }
  return { count, overdueCount, dueTodayCount, text, color };
}

/** Memvalidasi snapshot dari service worker dan mengembalikan bentuk kanonik. */
export function parseSnapshot(value: unknown): ExtensionSnapshot {
  if (!isRecord(value)) fail('Balasan snapshot tidak valid.');
  const activeTasks = parseTaskList(value['activeTasks'], 'activeTasks');
  const historyTasks = parseTaskList(value['historyTasks'], 'historyTasks');
  const prefs = parsePrefs(value['prefs']);
  const rawReminders = value['pendingReminders'];
  if (!Array.isArray(rawReminders)) {
    fail('Balasan pendingReminders tidak valid.');
  }
  const pendingReminders = rawReminders.map((item) => parseReminderItem(item));
  const pendingPanel = parsePendingPanel(value['pendingPanel']);
  const badge = parseBadge(value['badge']);
  const lastNotifyError = value['lastNotifyError'];
  if (lastNotifyError !== null && typeof lastNotifyError !== 'string') {
    fail('Balasan lastNotifyError tidak valid.');
  }
  const today = value['today'];
  if (typeof today !== 'string' || !isCalendarDate(today)) {
    fail('Balasan snapshot tidak memuat tanggal hari ini yang valid.');
  }
  return {
    activeTasks,
    historyTasks,
    prefs,
    pendingReminders,
    pendingPanel,
    badge,
    lastNotifyError,
    today,
  };
}

function parseExportFile(payload: unknown): ExportFile {
  if (!isRecord(payload)) fail('Balasan ekspor tidak memuat payload.');
  const exportedAt = payload['exportedAt'];
  if (typeof exportedAt !== 'string' || !Number.isFinite(timestampMillis(exportedAt))) {
    fail('Balasan ekspor tidak memuat exportedAt yang valid.');
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    tasks: parseTasksDoc(payload),
  };
}

function parseImportSummary(value: unknown): ImportTasksSummary {
  if (!isRecord(value)) fail('Balasan ringkasan impor tidak valid.');
  return {
    importedTotal: readCount(value, 'importedTotal'),
    activeCount: readCount(value, 'activeCount'),
    historyCount: readCount(value, 'historyCount'),
    purgedHistoryCount: readCount(value, 'purgedHistoryCount'),
  };
}

/**
 * Mengubah balasan mentah menjadi ResponseMessage bertipe. Balasan `ok: false`
 * diubah menjadi Error agar pemanggil cukup memakai try/catch.
 */
export function parseResponse(value: unknown): ResponseMessage {
  if (!isRecord(value)) fail('Balasan layanan ekstensi tidak valid.');
  if (value['ok'] === false) {
    const message = value['error'];
    throw new Error(
      typeof message === 'string' && message.trim() !== ''
        ? message
        : 'Layanan ekstensi menolak permintaan.',
    );
  }
  if (value['ok'] !== true) fail('Balasan layanan ekstensi tidak valid.');

  // Balasan ekspor tidak membawa snapshot (kontrak ExportTasksSuccessResponse).
  if (
    Object.prototype.hasOwnProperty.call(value, 'json') ||
    Object.prototype.hasOwnProperty.call(value, 'payload')
  ) {
    const json = value['json'];
    if (typeof json !== 'string') fail('Balasan ekspor tidak memuat JSON.');
    return {
      ok: true,
      payload: parseExportFile(value['payload']),
      json,
    };
  }

  const snapshot = parseSnapshot(value['snapshot']);
  if (Object.prototype.hasOwnProperty.call(value, 'summary')) {
    return {
      ok: true,
      snapshot,
      summary: parseImportSummary(value['summary']),
    };
  }
  if (Object.prototype.hasOwnProperty.call(value, 'shouldOpenReminderPanel')) {
    const shouldOpen = value['shouldOpenReminderPanel'];
    if (typeof shouldOpen !== 'boolean') {
      fail('Balasan consumePendingPanel tidak valid.');
    }
    return {
      ok: true,
      snapshot,
      shouldOpenReminderPanel: shouldOpen,
      consumedPendingPanel: parsePendingPanel(value['consumedPendingPanel']),
    };
  }
  return { ok: true, snapshot };
}

function snapshotOf(response: ResponseMessage): ExtensionSnapshot {
  if (!('snapshot' in response)) {
    throw new Error('Balasan layanan ekstensi tidak memuat snapshot.');
  }
  return response.snapshot;
}

function consumeOf(response: ResponseMessage): ConsumePendingPanelSuccessResponse {
  if (!('consumedPendingPanel' in response) || !('shouldOpenReminderPanel' in response)) {
    throw new Error('Balasan consumePendingPanel tidak lengkap.');
  }
  return response;
}

function exportOf(response: ResponseMessage): ExportTasksSuccessResponse {
  if (!('json' in response) || !('payload' in response)) {
    throw new Error('Balasan ekspor tidak lengkap.');
  }
  return response;
}

function importOf(response: ResponseMessage): ImportTasksSuccessResponse {
  if (!('summary' in response)) {
    throw new Error('Balasan impor tidak lengkap.');
  }
  return response;
}

// ---------- Penjaga respons async ----------

/**
 * Penjaga nomor permintaan terakhir. Respons lama yang datang terlambat
 * (mis. setelah pengguna berpindah view) dapat dibuang dengan isCurrent().
 */
export class LatestRequest {
  private currentId = 0;

  next(): number {
    this.currentId += 1;
    return this.currentId;
  }

  invalidate(): void {
    this.currentId += 1;
  }

  isCurrent(id: number): boolean {
    return id === this.currentId;
  }

  get current(): number {
    return this.currentId;
  }
}

// ---------- Langganan chrome.storage.onChanged ----------

export interface StorageChangeLike {
  newValue?: unknown;
}

export interface StorageChangeEvent {
  /** Key yang berubah dan relevan untuk UI. */
  keys: string[];
  /** Nilai pendingPanel baru bila key tersebut ikut berubah. */
  pendingPanel: PendingPanelState | null;
}

const WATCHED_KEYS: ReadonlySet<string> = new Set([
  STORAGE_KEYS.tasksDoc,
  STORAGE_KEYS.prefs,
  STORAGE_KEYS.schedulerState,
  STORAGE_KEYS.pendingPanel,
]);

/**
 * Menyaring perubahan storage menjadi event UI. Hanya area local dan empat key
 * yang dipakai UI yang diteruskan; key lain diabaikan.
 */
export function parseStorageChange(
  changes: Record<string, StorageChangeLike>,
  areaName: string,
): StorageChangeEvent | null {
  if (areaName !== 'local') return null;
  const keys = Object.keys(changes).filter((key) => WATCHED_KEYS.has(key));
  if (keys.length === 0) return null;
  let pendingPanel: PendingPanelState | null = null;
  if (keys.includes(STORAGE_KEYS.pendingPanel)) {
    const change = changes[STORAGE_KEYS.pendingPanel];
    pendingPanel = deserializePendingPanel(change?.newValue).value;
  }
  return { keys, pendingPanel };
}

// ---------- Klien ----------

export class ExtensionClient {
  constructor(private readonly transport: MessageTransport = createChromeTransport()) {}

  private async request(message: RequestMessage): Promise<ResponseMessage> {
    return parseResponse(await this.transport.send(message));
  }

  async getSnapshot(): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'getSnapshot' }));
  }

  async createTask(title: string, dueDate: string | null): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'createTask', title, dueDate }));
  }

  async updateTask(
    id: string,
    title: string,
    dueDate: string | null,
  ): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'updateTask', id, title, dueDate }));
  }

  async completeTask(id: string): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'completeTask', id }));
  }

  async uncompleteTask(id: string): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'uncompleteTask', id }));
  }

  async deleteTask(id: string): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'deleteTask', id }));
  }

  async restoreTask(task: Task): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'restoreTask', task }));
  }

  async openHistory(): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'openHistory' }));
  }

  async deleteHistoryTask(id: string): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'deleteHistoryTask', id }));
  }

  async clearHistory(): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'clearHistory' }));
  }

  async snoozeReminder(taskId: string, hours: 1 | 2): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'snoozeReminder', taskId, hours }));
  }

  async dismissReminder(taskId: string): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'dismissReminder', taskId }));
  }

  async openReminderPanel(taskIds?: string[]): Promise<ExtensionSnapshot> {
    return snapshotOf(
      await this.request(
        taskIds === undefined
          ? { type: 'openReminderPanel' }
          : { type: 'openReminderPanel', taskIds },
      ),
    );
  }

  async consumePendingPanel(): Promise<ConsumePendingPanelSuccessResponse> {
    return consumeOf(await this.request({ type: 'consumePendingPanel' }));
  }

  async updatePrefs(patch: PrefsPatch): Promise<ExtensionSnapshot> {
    return snapshotOf(await this.request({ type: 'updatePrefs', patch }));
  }

  async exportTasks(): Promise<ExportTasksSuccessResponse> {
    return exportOf(await this.request({ type: 'exportTasks' }));
  }

  async importTasks(content: string): Promise<ImportTasksSuccessResponse> {
    return importOf(await this.request({ type: 'importTasks', content }));
  }

  /**
   * Berlangganan perubahan storage yang relevan. Mengembalikan fungsi untuk
   * melepas listener saat popup/side panel ditutup.
   */
  onStorageChanged(listener: (event: StorageChangeEvent) => void): () => void {
    const handler = (
      changes: Record<string, StorageChangeLike>,
      areaName: string,
    ): void => {
      const event = parseStorageChange(changes, areaName);
      if (event !== null) listener(event);
    };
    chrome.storage.onChanged.addListener(handler);
    return () => {
      chrome.storage.onChanged.removeListener(handler);
    };
  }
}

// Ekspor tipe agar komponen UI dapat memakai kontrak yang sama.
export type { ExtensionSnapshot, ImportTasksSummary, SnapshotSuccessResponse };
