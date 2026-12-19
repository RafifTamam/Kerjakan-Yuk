// Lapisan penyimpanan ekstensi di atas chrome.storage.local.
//
// Modul ini tidak bergantung pada global `chrome`: adapter `StorageArea`
// diinjeksi agar dapat diuji dengan mock in-memory di Vitest. Semua data
// disimpan sebagai nilai JSON yang aman di-clone (tanpa Map/class), dan
// pembacaan data rusak tidak pernah melempar error yang melumpuhkan service
// worker — nilai fallback dipakai sambil mencatat pesan kesalahan yang jelas.
import type { Task, ThemePreference } from '../../../src/core/types';
import {
  SCHEMA_VERSION,
  isRecord,
  parseTask,
  parseTasksDoc,
} from './taskSchema';
import {
  createSchedulerRuntime,
  type SchedulerRuntime,
  type TaskReminderState,
} from './scheduler';

/** Antarmuka minimal chrome.storage.local yang dibutuhkan ekstensi. */
export interface StorageArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
}

export const STORAGE_KEYS = {
  tasksDoc: 'tasksDoc',
  prefs: 'prefs',
  schedulerState: 'schedulerState',
  pendingPanel: 'pendingPanel',
} as const;

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS];

const ALL_STORAGE_KEYS: readonly StorageKey[] = [
  STORAGE_KEYS.tasksDoc,
  STORAGE_KEYS.prefs,
  STORAGE_KEYS.schedulerState,
  STORAGE_KEYS.pendingPanel,
];

/** Preferensi ekstensi. Sengaja tanpa opsi khusus desktop (autostart, tray, dll.). */
export interface Prefs {
  theme: ThemePreference;
  remindersEnabled: boolean;
}

/**
 * Permintaan UI untuk membuka panel pengingat. Disimpan terpisah dari
 * `schedulerState.pendingPanel` (daftar ID tugas di panel) agar UI dapat
 * mengonsumsi flag "buka panel" tanpa mengubah jadwal pengingat.
 */
export interface PendingPanelState {
  open: boolean;
  taskIds: string[];
  updatedAt: number | null;
}

export interface StoredTasksDoc {
  schemaVersion: typeof SCHEMA_VERSION;
  tasks: Task[];
}

export interface StoredSchedulerState {
  /** Array pasangan [taskId, state] agar aman untuk ID seperti "__proto__". */
  taskStates: Array<[string, TaskReminderState]>;
  pendingPanel: string[];
  lastNotifyError: string | null;
}

export interface LoadResult<T> {
  value: T;
  /** True bila data tersimpan ada tetapi rusak dan fallback dipakai. */
  recovered: boolean;
  error: string | null;
}

export interface StorageLoadIssue {
  key: StorageKey;
  message: string;
}

export interface LoadedExtensionState {
  tasks: Task[];
  prefs: Prefs;
  runtime: SchedulerRuntime;
  pendingPanel: PendingPanelState;
  issues: StorageLoadIssue[];
}

export function createDefaultPrefs(): Prefs {
  return { theme: 'system', remindersEnabled: true };
}

export function createDefaultPendingPanel(): PendingPanelState {
  return { open: false, taskIds: [], updatedAt: null };
}

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

// ---------- Serialisasi / deserialisasi ----------

export function serializeTasksDoc(tasks: readonly Task[]): StoredTasksDoc {
  return {
    schemaVersion: SCHEMA_VERSION,
    tasks: tasks.map((task) => parseTask(task)),
  };
}

export function deserializeTasksDoc(value: unknown): LoadResult<Task[]> {
  if (value === undefined) {
    return { value: [], recovered: false, error: null };
  }
  try {
    return { value: parseTasksDoc(value), recovered: false, error: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      value: [],
      recovered: true,
      error: `Data tugas tersimpan rusak dan diabaikan: ${message}`,
    };
  }
}

export function serializePrefs(prefs: Prefs): Prefs {
  return { theme: prefs.theme, remindersEnabled: prefs.remindersEnabled };
}

export function deserializePrefs(value: unknown): LoadResult<Prefs> {
  const prefs = createDefaultPrefs();
  if (value === undefined) {
    return { value: prefs, recovered: false, error: null };
  }
  if (!isRecord(value)) {
    return {
      value: prefs,
      recovered: true,
      error: 'Preferensi tersimpan rusak dan dikembalikan ke default.',
    };
  }
  const errors: string[] = [];
  const theme = value['theme'];
  if (theme !== undefined) {
    if (isThemePreference(theme)) prefs.theme = theme;
    else errors.push('Nilai tema tidak dikenal; memakai tema sistem.');
  }
  const remindersEnabled = value['remindersEnabled'];
  if (remindersEnabled !== undefined) {
    if (typeof remindersEnabled === 'boolean') prefs.remindersEnabled = remindersEnabled;
    else errors.push('Nilai pengingat tidak valid; pengingat dianggap aktif.');
  }
  return {
    value: prefs,
    recovered: errors.length > 0,
    error: errors.length > 0 ? errors.join(' ') : null,
  };
}

function copyReminderState(state: TaskReminderState): TaskReminderState {
  return {
    nextAt: isNullableFiniteNumber(state.nextAt) ? state.nextAt : null,
    snoozeUntil: isNullableFiniteNumber(state.snoozeUntil) ? state.snoozeUntil : null,
    deliveredAt: isNullableFiniteNumber(state.deliveredAt) ? state.deliveredAt : null,
  };
}

export function serializeSchedulerState(runtime: SchedulerRuntime): StoredSchedulerState {
  const pairs: Array<[string, TaskReminderState]> = [];
  for (const [taskId, state] of runtime.taskStates) {
    pairs.push([taskId, copyReminderState(state)]);
  }
  // Urutkan berdasarkan ID agar perbandingan "berubah/tidak" deterministik.
  pairs.sort(([a], [b]) => (a === b ? 0 : a < b ? -1 : 1));
  return {
    taskStates: pairs,
    pendingPanel: runtime.pendingPanel.filter((id) => typeof id === 'string'),
    lastNotifyError: runtime.lastNotifyError,
  };
}

function readNullableNumber(
  record: Record<string, unknown>,
  key: string,
): { ok: boolean; value: number | null } {
  const value = record[key];
  if (value === undefined || value === null) return { ok: true, value: null };
  if (typeof value === 'number' && Number.isFinite(value)) return { ok: true, value };
  return { ok: false, value: null };
}

function parseReminderState(value: unknown): TaskReminderState | null {
  if (!isRecord(value)) return null;
  const nextAt = readNullableNumber(value, 'nextAt');
  const snoozeUntil = readNullableNumber(value, 'snoozeUntil');
  const deliveredAt = readNullableNumber(value, 'deliveredAt');
  if (!nextAt.ok || !snoozeUntil.ok || !deliveredAt.ok) return null;
  return {
    nextAt: nextAt.value,
    snoozeUntil: snoozeUntil.value,
    deliveredAt: deliveredAt.value,
  };
}

export function deserializeSchedulerState(value: unknown): LoadResult<SchedulerRuntime> {
  if (value === undefined) {
    return { value: createSchedulerRuntime(), recovered: false, error: null };
  }
  const runtime = createSchedulerRuntime();
  if (!isRecord(value)) {
    return {
      value: runtime,
      recovered: true,
      error: 'Keadaan penjadwal tersimpan rusak dan diabaikan.',
    };
  }
  const errors: string[] = [];

  const taskStates = value['taskStates'];
  if (taskStates !== undefined) {
    if (!Array.isArray(taskStates)) {
      errors.push('Daftar keadaan pengingat tidak valid.');
    } else {
      for (const entry of taskStates) {
        if (!Array.isArray(entry) || entry.length !== 2) {
          errors.push('Ada entri keadaan pengingat yang tidak valid.');
          continue;
        }
        const taskId: unknown = entry[0];
        const rawState: unknown = entry[1];
        if (typeof taskId !== 'string' || taskId.length === 0) {
          errors.push('Ada ID keadaan pengingat yang tidak valid.');
          continue;
        }
        const state = parseReminderState(rawState);
        if (state === null) {
          errors.push(`Keadaan pengingat untuk "${taskId}" tidak valid.`);
          continue;
        }
        // Map aman untuk ID apa pun, termasuk "__proto__".
        runtime.taskStates.set(taskId, state);
      }
    }
  }

  const pendingPanel = value['pendingPanel'];
  if (pendingPanel !== undefined) {
    if (!Array.isArray(pendingPanel)) {
      errors.push('Daftar panel pengingat tidak valid.');
    } else {
      for (const entry of pendingPanel) {
        if (typeof entry === 'string') runtime.pendingPanel.push(entry);
        else errors.push('Ada ID tugas tidak valid di panel pengingat.');
      }
    }
  }

  const lastNotifyError = value['lastNotifyError'];
  if (lastNotifyError === undefined || lastNotifyError === null) {
    runtime.lastNotifyError = null;
  } else if (typeof lastNotifyError === 'string') {
    runtime.lastNotifyError = lastNotifyError;
  } else {
    errors.push('Pesan kesalahan notifikasi tersimpan tidak valid.');
  }

  return {
    value: runtime,
    recovered: errors.length > 0,
    error: errors.length > 0 ? errors.join(' ') : null,
  };
}

export function serializePendingPanel(pendingPanel: PendingPanelState): PendingPanelState {
  return {
    open: pendingPanel.open,
    taskIds: [...pendingPanel.taskIds],
    updatedAt: pendingPanel.updatedAt,
  };
}

export function deserializePendingPanel(value: unknown): LoadResult<PendingPanelState> {
  const pendingPanel = createDefaultPendingPanel();
  if (value === undefined) {
    return { value: pendingPanel, recovered: false, error: null };
  }
  if (!isRecord(value)) {
    return {
      value: pendingPanel,
      recovered: true,
      error: 'Permintaan panel pengingat tersimpan rusak dan diabaikan.',
    };
  }
  const errors: string[] = [];

  const open = value['open'];
  if (open !== undefined) {
    if (typeof open === 'boolean') pendingPanel.open = open;
    else errors.push('Flag buka panel pengingat tidak valid.');
  }

  const taskIds = value['taskIds'];
  if (taskIds !== undefined) {
    if (!Array.isArray(taskIds)) {
      errors.push('Daftar tugas panel pengingat tidak valid.');
    } else {
      for (const entry of taskIds) {
        if (typeof entry === 'string') pendingPanel.taskIds.push(entry);
        else errors.push('Ada ID tugas tidak valid di permintaan panel pengingat.');
      }
    }
  }

  const updatedAt = value['updatedAt'];
  if (updatedAt !== undefined) {
    if (isNullableFiniteNumber(updatedAt)) pendingPanel.updatedAt = updatedAt;
    else errors.push('Waktu permintaan panel pengingat tidak valid.');
  }

  return {
    value: pendingPanel,
    recovered: errors.length > 0,
    error: errors.length > 0 ? errors.join(' ') : null,
  };
}

// ---------- Helper baca/tulis ----------

function jsonEquals(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

async function writeIfChanged(
  area: StorageArea,
  key: StorageKey,
  value: unknown,
): Promise<boolean> {
  const current = await area.get([key]);
  if (Object.prototype.hasOwnProperty.call(current, key)) {
    if (jsonEquals(current[key], value)) return false;
  }
  await area.set({ [key]: value });
  return true;
}

/**
 * Pembungkus operasi penyimpanan bertipe. Semua penulisan melewati
 * `writeIfChanged`, sehingga purge History yang tidak menghapus apa pun tidak
 * menulis ulang `tasksDoc` (atau key lain yang isinya sama).
 */
export class ExtensionStorage {
  constructor(private readonly area: StorageArea) {}

  async loadAll(): Promise<LoadedExtensionState> {
    const raw = await this.area.get([...ALL_STORAGE_KEYS]);
    const issues: StorageLoadIssue[] = [];

    const tasksResult = deserializeTasksDoc(raw[STORAGE_KEYS.tasksDoc]);
    if (tasksResult.error !== null) {
      issues.push({ key: STORAGE_KEYS.tasksDoc, message: tasksResult.error });
    }

    const prefsResult = deserializePrefs(raw[STORAGE_KEYS.prefs]);
    if (prefsResult.error !== null) {
      issues.push({ key: STORAGE_KEYS.prefs, message: prefsResult.error });
    }

    const schedulerResult = deserializeSchedulerState(raw[STORAGE_KEYS.schedulerState]);
    if (schedulerResult.error !== null) {
      issues.push({ key: STORAGE_KEYS.schedulerState, message: schedulerResult.error });
    }

    const pendingResult = deserializePendingPanel(raw[STORAGE_KEYS.pendingPanel]);
    if (pendingResult.error !== null) {
      issues.push({ key: STORAGE_KEYS.pendingPanel, message: pendingResult.error });
    }

    return {
      tasks: tasksResult.value,
      prefs: prefsResult.value,
      runtime: schedulerResult.value,
      pendingPanel: pendingResult.value,
      issues,
    };
  }

  async saveTasks(tasks: readonly Task[]): Promise<boolean> {
    return writeIfChanged(this.area, STORAGE_KEYS.tasksDoc, serializeTasksDoc(tasks));
  }

  async savePrefs(prefs: Prefs): Promise<boolean> {
    const canonical: Prefs = {
      theme: isThemePreference(prefs.theme) ? prefs.theme : 'system',
      remindersEnabled: typeof prefs.remindersEnabled === 'boolean' ? prefs.remindersEnabled : true,
    };
    return writeIfChanged(this.area, STORAGE_KEYS.prefs, canonical);
  }

  async saveScheduler(runtime: SchedulerRuntime): Promise<boolean> {
    return writeIfChanged(
      this.area,
      STORAGE_KEYS.schedulerState,
      serializeSchedulerState(runtime),
    );
  }

  async savePendingPanel(pendingPanel: PendingPanelState): Promise<boolean> {
    return writeIfChanged(
      this.area,
      STORAGE_KEYS.pendingPanel,
      serializePendingPanel(pendingPanel),
    );
  }
}
