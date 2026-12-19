// Protokol pesan terketik antara UI (popup/side panel) dan service worker
// melalui chrome.runtime.sendMessage. Setiap payload request divalidasi ulang
// secara runtime dengan parseRequestMessage sebelum dipercaya.
import type { ReminderItem, Task, ThemePreference } from '../../../src/core/types';
import type { BadgeSummary } from './badge';
import type { PendingPanelState, Prefs } from './storage';
import {
  MAX_ID_BYTES,
  isCalendarDate,
  isRecord,
  parseTask,
} from './taskSchema';
import type { ExportFile } from './taskSchema';

/** Ringkasan keadaan yang dikirim service worker ke UI. */
export interface ExtensionSnapshot {
  activeTasks: Task[];
  historyTasks: Task[];
  prefs: Prefs;
  /** Item panel pengingat aktif (tugas dengan pengingat yang sudah dikirim). */
  pendingReminders: ReminderItem[];
  /** Permintaan UI untuk membuka panel pengingat (mis. dari klik notifikasi). */
  pendingPanel: PendingPanelState;
  badge: BadgeSummary;
  lastNotifyError: string | null;
  /** Tanggal kalender lokal "YYYY-MM-DD" saat snapshot dibuat. */
  today: string;
}

/** Perubahan preferensi yang diizinkan; tidak ada opsi khusus desktop. */
export interface PrefsPatch {
  theme?: ThemePreference;
  remindersEnabled?: boolean;
}

export interface GetSnapshotRequest {
  type: 'getSnapshot';
}

export interface CreateTaskRequest {
  type: 'createTask';
  title: string;
  dueDate: string | null;
}

export interface UpdateTaskRequest {
  type: 'updateTask';
  id: string;
  title: string;
  dueDate: string | null;
}

export interface CompleteTaskRequest {
  type: 'completeTask';
  id: string;
}

export interface UncompleteTaskRequest {
  type: 'uncompleteTask';
  id: string;
}

export interface DeleteTaskRequest {
  type: 'deleteTask';
  id: string;
}

/** Undo 5 detik: memulihkan tugas dari snapshot utuh yang dihapus UI. */
export interface RestoreTaskRequest {
  type: 'restoreTask';
  task: Task;
}

export interface OpenHistoryRequest {
  type: 'openHistory';
}

export interface DeleteHistoryTaskRequest {
  type: 'deleteHistoryTask';
  id: string;
}

export interface ClearHistoryRequest {
  type: 'clearHistory';
}

export interface SnoozeReminderRequest {
  type: 'snoozeReminder';
  taskId: string;
  hours: 1 | 2;
}

export interface DismissReminderRequest {
  type: 'dismissReminder';
  taskId: string;
}

/** Ambil permintaan buka panel pengingat lalu bersihkan flag-nya. */
export interface ConsumePendingPanelRequest {
  type: 'consumePendingPanel';
}

/** Tandai panel pengingat perlu dibuka (mis. dipicu dari UI/tombol). */
export interface OpenReminderPanelRequest {
  type: 'openReminderPanel';
  taskIds?: string[];
}

export interface UpdatePrefsRequest {
  type: 'updatePrefs';
  patch: PrefsPatch;
}

export interface ExportTasksRequest {
  type: 'exportTasks';
}

export interface ImportTasksRequest {
  type: 'importTasks';
  content: string;
}

export type RequestMessage =
  | GetSnapshotRequest
  | CreateTaskRequest
  | UpdateTaskRequest
  | CompleteTaskRequest
  | UncompleteTaskRequest
  | DeleteTaskRequest
  | RestoreTaskRequest
  | OpenHistoryRequest
  | DeleteHistoryTaskRequest
  | ClearHistoryRequest
  | SnoozeReminderRequest
  | DismissReminderRequest
  | ConsumePendingPanelRequest
  | OpenReminderPanelRequest
  | UpdatePrefsRequest
  | ExportTasksRequest
  | ImportTasksRequest;

export interface SnapshotSuccessResponse {
  ok: true;
  snapshot: ExtensionSnapshot;
}

export interface ConsumePendingPanelSuccessResponse {
  ok: true;
  snapshot: ExtensionSnapshot;
  shouldOpenReminderPanel: boolean;
  consumedPendingPanel: PendingPanelState;
}

export interface ExportTasksSuccessResponse {
  ok: true;
  payload: ExportFile;
  json: string;
}

export interface ImportTasksSummary {
  /** Jumlah tugas di berkas impor sebelum purge History. */
  importedTotal: number;
  /** Jumlah tugas aktif setelah impor. */
  activeCount: number;
  /** Jumlah tugas History yang tersisa setelah purge lebih dari 7 hari. */
  historyCount: number;
  /** Jumlah tugas History yang dibuang karena berusia lebih dari 7 hari. */
  purgedHistoryCount: number;
}

export interface ImportTasksSuccessResponse {
  ok: true;
  snapshot: ExtensionSnapshot;
  summary: ImportTasksSummary;
}

export interface ErrorResponse {
  ok: false;
  error: string;
}

export type ResponseMessage =
  | SnapshotSuccessResponse
  | ConsumePendingPanelSuccessResponse
  | ExportTasksSuccessResponse
  | ImportTasksSuccessResponse
  | ErrorResponse;

// ---------- Validator runtime ringan ----------

function fail(message: string): never {
  throw new Error(message);
}

function readRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) fail('Pesan harus berupa objek.');
  return value;
}

function readType(record: Record<string, unknown>): string {
  const type = record['type'];
  if (typeof type !== 'string' || type.length === 0) {
    fail('Pesan harus memiliki field type berupa teks.');
  }
  return type;
}

function readId(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`Field ${key} harus berupa ID teks yang tidak kosong.`);
  }
  if (new TextEncoder().encode(value).byteLength > MAX_ID_BYTES) {
    fail(`Field ${key} terlalu panjang (maksimal ${MAX_ID_BYTES} byte UTF-8).`);
  }
  return value;
}

function readTaskPayload(record: Record<string, unknown>): {
  title: string;
  dueDate: string | null;
} {
  const title = record['title'];
  if (typeof title !== 'string') fail('Field title harus berupa teks.');
  const dueDate = record['dueDate'];
  if (dueDate !== null && typeof dueDate !== 'string') {
    fail('Field dueDate harus berupa tanggal YYYY-MM-DD atau null.');
  }
  if (typeof dueDate === 'string' && !isCalendarDate(dueDate)) {
    fail('Format tenggat tidak valid (diharapkan YYYY-MM-DD).');
  }
  return { title, dueDate };
}

function readPrefsPatch(record: Record<string, unknown>): PrefsPatch {
  const rawPatch = record['patch'];
  if (!isRecord(rawPatch)) fail('Field patch harus berupa objek preferensi.');
  const patch: PrefsPatch = {};
  for (const key of Object.keys(rawPatch)) {
    if (key !== 'theme' && key !== 'remindersEnabled') {
      fail(`Preferensi tidak dikenal: ${key}.`);
    }
  }
  const theme = rawPatch['theme'];
  if (theme !== undefined) {
    if (theme !== 'system' && theme !== 'light' && theme !== 'dark') {
      fail('Pilihan tema tidak dikenal.');
    }
    patch.theme = theme;
  }
  const remindersEnabled = rawPatch['remindersEnabled'];
  if (remindersEnabled !== undefined) {
    if (typeof remindersEnabled !== 'boolean') {
      fail('Field remindersEnabled harus berupa boolean.');
    }
    patch.remindersEnabled = remindersEnabled;
  }
  return patch;
}

/**
 * Memvalidasi payload pesan mentah dan mengembalikan request kanonik.
 * Melempar Error berbahasa Indonesia bila pesan tidak valid.
 */
export function parseRequestMessage(value: unknown): RequestMessage {
  const record = readRecord(value);
  const type = readType(record);

  switch (type) {
    case 'getSnapshot':
      return { type };
    case 'createTask': {
      const { title, dueDate } = readTaskPayload(record);
      return { type, title, dueDate };
    }
    case 'updateTask': {
      const id = readId(record, 'id');
      const { title, dueDate } = readTaskPayload(record);
      return { type, id, title, dueDate };
    }
    case 'completeTask':
    case 'uncompleteTask':
    case 'deleteTask':
    case 'deleteHistoryTask':
      return { type, id: readId(record, 'id') };
    case 'restoreTask': {
      const rawTask = record['task'];
      try {
        return { type, task: parseTask(rawTask) };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return fail(`Data tugas tidak valid: ${message}`);
      }
    }
    case 'openHistory':
    case 'clearHistory':
    case 'consumePendingPanel':
    case 'exportTasks':
      return { type };
    case 'snoozeReminder': {
      const taskId = readId(record, 'taskId');
      const hours = record['hours'];
      if (hours !== 1 && hours !== 2) {
        fail('Pilihan tunda tidak dikenal (harus 1 atau 2 jam).');
      }
      return { type, taskId, hours };
    }
    case 'dismissReminder':
      return { type, taskId: readId(record, 'taskId') };
    case 'openReminderPanel': {
      const rawTaskIds = record['taskIds'];
      if (rawTaskIds === undefined) return { type };
      if (!Array.isArray(rawTaskIds)) {
        fail('Field taskIds harus berupa daftar ID.');
      }
      const taskIds: string[] = [];
      for (const entry of rawTaskIds) {
        if (typeof entry !== 'string' || entry.trim() === '') {
          fail('Setiap item taskIds harus berupa ID teks yang tidak kosong.');
        }
        if (new TextEncoder().encode(entry).byteLength > MAX_ID_BYTES) {
          fail(`ID pada taskIds terlalu panjang (maksimal ${MAX_ID_BYTES} byte UTF-8).`);
        }
        taskIds.push(entry);
      }
      return { type, taskIds };
    }
    case 'updatePrefs':
      return { type, patch: readPrefsPatch(record) };
    case 'importTasks': {
      const content = record['content'];
      if (typeof content !== 'string') {
        fail('Field content harus berupa teks JSON.');
      }
      return { type, content };
    }
    default:
      fail(`Jenis pesan tidak dikenal: ${type}.`);
  }
}
