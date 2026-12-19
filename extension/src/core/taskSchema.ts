// Validasi dokumen tugas ekstensi. Aturan mengikuti model.rs dan store.rs di
// backend Rust agar data ekspor/impor desktop tetap kompatibel.
import { isValidDateString } from '../../../src/core/dates';
import type { ImportPreview, Task, TaskStatus } from '../../../src/core/types';
import { validateTitle } from '../../../src/core/validation';

export const SCHEMA_VERSION = 1;
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
export const MAX_ID_BYTES = 64;

/** Bentuk berkas ekspor (PRD F-18): hanya data tugas, tanpa preferensi/runtime. */
export interface ExportFile {
  schemaVersion: typeof SCHEMA_VERSION;
  exportedAt: string;
  tasks: Task[];
}

/** Hasil impor yang sudah tervalidasi beserta ringkasan untuk konfirmasi. */
export interface ParsedImport {
  tasks: Task[];
  preview: ImportPreview;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Tanggal kalender lokal "YYYY-MM-DD" yang benar-benar ada di kalender. */
export function isCalendarDate(value: string): boolean {
  return isValidDateString(value);
}

/**
 * Mengurai RFC 3339 menjadi epoch milidetik; NaN bila format/nilai tidak valid.
 * Leap second (detik 60) diterima dan dinormalisasi seperti chrono.
 */
export function timestampMillis(value: string): number {
  const match = /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}):(\d{2}):(\d{2})(\.\d+)?([Zz]|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return Number.NaN;
  const [, date = '', hour = '', minute = '', second = '', fraction = '', offset = ''] = match;
  if (!isCalendarDate(date) || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60) {
    return Number.NaN;
  }
  if (offset.length > 1 && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(4, 6)) > 59)) {
    return Number.NaN;
  }
  // Date.parse tidak menerima detik 60; geser ke detik 59 lalu tambah 1 detik.
  const seconds = second === '60' ? '59' : second;
  const parsed = Date.parse(
    `${date}T${hour}:${minute}:${seconds}${fraction}${offset.toUpperCase()}`,
  );
  if (!Number.isFinite(parsed)) return Number.NaN;
  return parsed + (second === '60' ? 1000 : 0);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function readString(entry: Record<string, unknown>, key: string): string {
  const value = entry[key];
  if (value === undefined) throw new Error(`Field ${key} wajib ada.`);
  if (typeof value !== 'string') throw new Error(`Field ${key} harus berupa teks.`);
  return value;
}

function readOptionalString(entry: Record<string, unknown>, key: string): string | null {
  const value = entry[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new Error(`Field ${key} harus berupa teks atau null.`);
  return value;
}

/** Memvalidasi satu tugas dan mengembalikan bentuk kanoniknya. */
export function parseTask(value: unknown): Task {
  if (!isRecord(value)) throw new Error('Tugas harus berupa objek JSON.');

  const id = readString(value, 'id');
  if (id.trim() === '') throw new Error('ID tugas tidak boleh kosong.');
  if (new TextEncoder().encode(id).byteLength > MAX_ID_BYTES) {
    throw new Error(`ID tugas terlalu panjang (maksimal ${MAX_ID_BYTES} byte UTF-8).`);
  }

  const rawTitle = readString(value, 'title');
  const titleValidation = validateTitle(rawTitle);
  if (!titleValidation.ok) {
    throw new Error(titleValidation.error ?? 'Nama tugas tidak valid.');
  }

  const dueDate = readOptionalString(value, 'dueDate');
  if (dueDate !== null && !isCalendarDate(dueDate)) {
    throw new Error(`Tanggal tenggat tidak valid: ${dueDate}.`);
  }

  const createdAt = readString(value, 'createdAt');
  if (createdAt.trim() === '') throw new Error('Field createdAt tidak boleh kosong.');
  if (!Number.isFinite(timestampMillis(createdAt))) {
    throw new Error('Waktu pembuatan tidak valid.');
  }

  const completedAt = readOptionalString(value, 'completedAt');
  const statusValue = readString(value, 'status');
  if (statusValue.trim() === '') throw new Error('Field status tidak boleh kosong.');
  if (statusValue !== 'active' && statusValue !== 'completed') {
    throw new Error(`Status "${statusValue}" tidak dikenal (harus "active" atau "completed").`);
  }
  const status: TaskStatus = statusValue;

  if (status === 'active' && completedAt !== null) {
    throw new Error('Tugas aktif tidak boleh memiliki waktu selesai.');
  }
  if (status === 'completed') {
    if (completedAt === null) {
      throw new Error('Tugas selesai harus memiliki waktu penyelesaian.');
    }
    if (!Number.isFinite(timestampMillis(completedAt))) {
      throw new Error('Waktu penyelesaian tidak valid.');
    }
  }

  return { id, title: titleValidation.value, dueDate, createdAt, completedAt, status };
}

function parseTasksList(value: unknown): Task[] {
  if (!Array.isArray(value)) throw new Error('Field tasks harus berupa daftar.');
  const tasks: Task[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < value.length; index += 1) {
    const entry: unknown = value[index];
    const position = index + 1;
    try {
      const task = parseTask(entry);
      if (ids.has(task.id)) throw new Error(`ID ganda (${task.id}).`);
      ids.add(task.id);
      tasks.push(task);
    } catch (error) {
      throw new Error(`Tugas ke-${position}: ${errorMessage(error)}`, { cause: error });
    }
  }
  return tasks;
}

function parseDocumentRoot(value: unknown): { root: Record<string, unknown>; tasksValue: unknown } {
  if (!isRecord(value)) {
    throw new Error('Struktur berkas tidak sesuai: akar berkas harus berupa objek JSON.');
  }
  if (!Object.prototype.hasOwnProperty.call(value, 'schemaVersion')) {
    throw new Error('Berkas tidak memiliki schemaVersion.');
  }
  const version = value['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version)) {
    throw new Error('schemaVersion harus berupa bilangan bulat.');
  }
  if (version !== SCHEMA_VERSION) {
    throw new Error(`Versi schema ${String(version)} tidak didukung (diharapkan ${SCHEMA_VERSION}).`);
  }
  if (!Object.prototype.hasOwnProperty.call(value, 'tasks')) {
    throw new Error('Berkas tidak memiliki daftar tasks.');
  }
  const tasksValue = value['tasks'];
  if (!Array.isArray(tasksValue)) throw new Error('Field tasks harus berupa daftar.');
  return { root: value, tasksValue };
}

/** Mengurai dokumen penyimpanan lokal ekstensi: `{ schemaVersion: 1, tasks }`. */
export function parseTasksDoc(value: unknown): Task[] {
  const { tasksValue } = parseDocumentRoot(value);
  return parseTasksList(tasksValue);
}

/**
 * Mengurai berkas impor ketat. Mendukung dua format yang diganti seluruhnya
 * (replace-all, tanpa merge):
 * 1. ekspor desktop `{ schemaVersion: 1, exportedAt, tasks }` (exportedAt divalidasi);
 * 2. berkas tasks.json desktop `{ schemaVersion: 1, tasks }` tanpa exportedAt.
 */
export function parseImportJson(content: string): ParsedImport {
  const byteLength = new TextEncoder().encode(content).byteLength;
  if (byteLength > MAX_IMPORT_BYTES) {
    throw new Error(
      `Berkas impor terlalu besar (${byteLength} byte, maksimal ${MAX_IMPORT_BYTES} byte).`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(content) as unknown;
  } catch {
    throw new Error('Berkas bukan JSON yang valid.');
  }

  const { root, tasksValue } = parseDocumentRoot(parsed);
  if (Object.prototype.hasOwnProperty.call(root, 'exportedAt')) {
    const exportedAt = root['exportedAt'];
    if (typeof exportedAt !== 'string' || !Number.isFinite(timestampMillis(exportedAt))) {
      throw new Error('Field exportedAt harus berupa timestamp RFC 3339 yang valid.');
    }
  }

  const tasks = parseTasksList(tasksValue);
  let activeCount = 0;
  let historyCount = 0;
  for (const task of tasks) {
    if (task.status === 'active') activeCount += 1;
    else historyCount += 1;
  }
  return { tasks, preview: { activeCount, historyCount } };
}

/** Membentuk payload ekspor `{ schemaVersion: 1, exportedAt, tasks }` yang valid. */
export function buildExportPayload(tasks: readonly Task[], exportedAt: string): ExportFile {
  if (!Number.isFinite(timestampMillis(exportedAt))) {
    throw new Error('Waktu ekspor tidak valid.');
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt,
    tasks: parseTasksList(tasks),
  };
}
