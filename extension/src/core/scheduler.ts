// Aturan penjadwalan pengingat (PRD bagian 10).
//
// Semua fungsi murni dan deterministik: waktu "sekarang" selalu berupa epoch
// milidetik (`nowMs`) dan zona waktu diteruskan sebagai parameter, tanpa
// `Date.now()`, `chrome.*`, atau `window`.
import {
  addDays,
  compareDateStrings,
  formatDisplayDate,
  isValidDateString,
  parseDateParts,
  toDateString,
} from '../../../src/core/dates';
import type { Task } from '../../../src/core/types';

/** Jam pengingat reguler: 09.00 pada H-1 (PRD 10.1). */
export const REGULAR_HOUR = 9;
/** Jeda pengingat alternatif setelah tenggat ditambah/diubah (PRD F-10). */
export const ALT_DELAY_HOURS = 1;
/** Pilihan tunda dalam jam (PRD 10.3). */
export const SNOOZE_HOURS: readonly number[] = [1, 2];
/** Maksimum nama tugas yang ditampilkan di teks rangkuman (PRD F-11/10.4). */
export const SUMMARY_MAX_NAMES = 3;
/** Toleransi pengiriman: jadwal maksimal 1 detik di masa depan dianggap jatuh tempo. */
export const TICK_GRACE_MS = 1_000;
/** Pengingat dianggap terlewat bila jadwal sudah lewat lebih dari 75 detik. */
export const MISSED_THRESHOLD_MS = 75_000;
/** Jaring pengaman loop: bangun paling lambat setiap 60 detik. */
export const SAFETY_SLEEP_MS = 60_000;
/** Lama tidur minimum agar loop tidak berputar terlalu rapat. */
export const MINIMUM_SLEEP_MS = 50;

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Zona waktu yang dapat menghitung offset lokal pada instan tertentu. */
export interface TimeZone {
  readonly id: string;
  /** Offset lokal dari UTC dalam menit (positif untuk timur UTC). */
  offsetMinutesAt(epochMs: number): number;
}

/** Zona waktu dengan offset tetap; berguna untuk pengujian deterministik. */
export function createFixedOffsetTimeZone(offsetMinutes: number): TimeZone {
  if (!Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) >= 24 * 60) {
    throw new RangeError('Offset zona waktu tidak valid.');
  }
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absolute = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const minutes = String(absolute % 60).padStart(2, '0');
  return {
    id: `UTC${sign}${hours}:${minutes}`,
    offsetMinutesAt: () => offsetMinutes,
  };
}

function utcMsFromParts(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date.getTime();
}

function parseZoneParts(parts: Intl.DateTimeFormatPart[]): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number(part.value);
        break;
      case 'month':
        month = Number(part.value);
        break;
      case 'day':
        day = Number(part.value);
        break;
      case 'hour':
        hour = Number(part.value);
        break;
      case 'minute':
        minute = Number(part.value);
        break;
      case 'second':
        second = Number(part.value);
        break;
      default:
        break;
    }
  }
  return { year, month, day, hour, minute, second };
}

/** Zona waktu IANA (mis. "Asia/Jakarta") dengan dukungan perubahan DST. */
export function createIanaTimeZone(timeZone: string): TimeZone {
  const formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return {
    id: formatter.resolvedOptions().timeZone,
    offsetMinutesAt(epochMs: number): number {
      const parts = parseZoneParts(formatter.formatToParts(new Date(epochMs)));
      const asUtc = utcMsFromParts(
        parts.year,
        parts.month,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      );
      const truncated = Math.floor(epochMs / 1000) * 1000;
      return Math.round((asUtc - truncated) / MINUTE_MS);
    },
  };
}

interface LocalDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function localDateTimeParts(epochMs: number, tz: TimeZone): LocalDateTimeParts {
  const shifted = new Date(epochMs + tz.offsetMinutesAt(epochMs) * MINUTE_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

/**
 * Mengubah waktu dinding lokal menjadi instan epoch. Bila waktu lokal ambigu
 * (pengulangan saat DST berakhir), pilih kemunculan pertama seperti chrono;
 * bila waktu lokal tidak ada (loncatan DST), kembalikan null.
 */
function resolveLocalDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  tz: TimeZone,
): number | null {
  const localAsUtc = utcMsFromParts(year, month, day, hour, minute, second);
  const offsets = new Set<number>();
  for (const probe of [
    localAsUtc - 2 * DAY_MS,
    localAsUtc - DAY_MS,
    localAsUtc,
    localAsUtc + DAY_MS,
    localAsUtc + 2 * DAY_MS,
  ]) {
    offsets.add(tz.offsetMinutesAt(probe));
  }
  const candidates = new Set<number>();
  for (const offset of offsets) {
    const candidate = localAsUtc - offset * MINUTE_MS;
    const local = localDateTimeParts(candidate, tz);
    if (
      local.year === year &&
      local.month === month &&
      local.day === day &&
      local.hour === hour &&
      local.minute === minute &&
      local.second === second
    ) {
      candidates.add(candidate);
    }
  }
  if (candidates.size === 0) return null;
  return Math.min(...candidates);
}

/** Tanggal kalender lokal "YYYY-MM-DD" pada instan tertentu. */
export function localDateString(epochMs: number, tz: TimeZone): string {
  const parts = localDateTimeParts(epochMs, tz);
  return toDateString(parts.year, parts.month, parts.day);
}

/** Awal hari (00.00) lokal pada tanggal tertentu. */
export function startOfDayMs(date: string, tz: TimeZone): number | null {
  const parts = parseDateParts(date);
  if (parts === null) return null;
  return resolveLocalDateTime(parts.year, parts.month, parts.day, 0, 0, 0, tz);
}

/** Pengingat reguler: pukul 09.00 pada tanggal H-1 (PRD 10.1). */
export function regularReminderAtMs(dueDate: string, tz: TimeZone): number | null {
  if (!isValidDateString(dueDate)) return null;
  const previousDay = parseDateParts(addDays(dueDate, -1));
  if (previousDay === null) return null;
  return resolveLocalDateTime(
    previousDay.year,
    previousDay.month,
    previousDay.day,
    REGULAR_HOUR,
    0,
    0,
    tz,
  );
}

/**
 * Batas tenggat eksklusif: awal hari setelah tanggal tenggat. Tunda dan
 * pengingat alternatif hanya boleh jatuh SEBELUM batas ini.
 */
export function deadlineExclusiveMs(dueDate: string, tz: TimeZone): number | null {
  if (!isValidDateString(dueDate)) return null;
  return startOfDayMs(addDays(dueDate, 1), tz);
}

/** Rencana pengingat untuk sebuah tugas. */
export type ReminderPlan =
  | { kind: 'none' }
  | { kind: 'immediate' }
  | { kind: 'at'; atMs: number };

/**
 * Menentukan rencana pengingat saat tugas dibuat atau tenggatnya diubah.
 * - Tanpa tenggat → none.
 * - Sebelum 09.00 H-1 → pengingat reguler.
 * - Setelah 09.00 H-1 terlewati → satu jam setelah perubahan, selama masih
 *   sebelum batas tenggat (PRD F-10); jika tidak → immediate.
 */
export function planForTask(
  dueDate: string | null,
  changedAtMs: number,
  tz: TimeZone,
): ReminderPlan {
  if (dueDate === null || !isValidDateString(dueDate)) return { kind: 'none' };
  const regular = regularReminderAtMs(dueDate, tz);
  if (regular !== null && changedAtMs < regular) {
    return { kind: 'at', atMs: regular };
  }
  const alternative = changedAtMs + ALT_DELAY_HOURS * HOUR_MS;
  const deadline = deadlineExclusiveMs(dueDate, tz);
  if (deadline !== null && alternative < deadline) {
    return { kind: 'at', atMs: alternative };
  }
  return { kind: 'immediate' };
}

/** True bila penundaan `hours` jam dari `nowMs` masih sebelum batas tenggat. */
export function canSnooze(
  dueDate: string,
  nowMs: number,
  hours: number,
  tz: TimeZone,
): boolean {
  if (!Number.isFinite(nowMs) || !Number.isFinite(hours)) return false;
  const deadline = deadlineExclusiveMs(dueDate, tz);
  return deadline !== null && nowMs + hours * HOUR_MS < deadline;
}

/** Pilihan tunda yang tersedia untuk sebuah tugas pada waktu tertentu. */
export function snoozeOptions(
  dueDate: string | null,
  nowMs: number,
  tz: TimeZone,
): number[] {
  if (dueDate === null || !isValidDateString(dueDate)) return [];
  return SNOOZE_HOURS.filter((hours) => canSnooze(dueDate, nowMs, hours, tz));
}

/**
 * Merangkum nama tugas: "A", "A dan B", "A, B, dan C", atau
 * "A, B, C, dan N tugas lainnya" (PRD F-11).
 */
export function summarizeTitles(
  titles: readonly string[],
  max: number = SUMMARY_MAX_NAMES,
): string {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : SUMMARY_MAX_NAMES;
  const shown = titles.slice(0, limit);
  const remaining = titles.length - shown.length;
  const parts = [...shown];
  if (remaining > 0) parts.push(`${remaining} tugas lainnya`);
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0] ?? '';
  if (parts.length === 2) {
    const [first = '', second = ''] = parts;
    return `${first} dan ${second}`;
  }
  const last = parts[parts.length - 1] ?? '';
  return `${parts.slice(0, -1).join(', ')}, dan ${last}`;
}

/** Satu tugas yang ikut dalam teks notifikasi. */
export interface NotificationTask {
  title: string;
  dueDate: string | null;
}

export interface ReminderText {
  title: string;
  body: string;
}

/** Menyusun judul dan isi notifikasi pengingat reguler atau rangkuman terlewat. */
export function composeReminderText(
  missed: boolean,
  tasks: readonly NotificationTask[],
): ReminderText {
  const summary = summarizeTitles(
    tasks.map((task) => task.title),
    SUMMARY_MAX_NAMES,
  );
  const title = missed ? 'Pengingat terlewat' : 'Pengingat Kerjakan Yuk';
  let duePart = '';
  if (tasks.length === 1) {
    const only = tasks[0];
    if (only?.dueDate != null && isValidDateString(only.dueDate)) {
      duePart = ` Tenggat ${formatDisplayDate(only.dueDate)}.`;
    }
  } else {
    let earliest: string | null = null;
    for (const task of tasks) {
      if (task.dueDate === null || !isValidDateString(task.dueDate)) continue;
      if (earliest === null || compareDateStrings(task.dueDate, earliest) < 0) {
        earliest = task.dueDate;
      }
    }
    if (earliest !== null) {
      duePart = ` Tenggat terdekat ${formatDisplayDate(earliest)}.`;
    }
  }
  return { title, body: `${summary}.${duePart}` };
}

/** Keadaan pengingat satu tugas (setara TaskReminderState di runtime.rs). */
export interface TaskReminderState {
  /** Waktu pengingat berikutnya (epoch ms), null bila tidak ada. */
  nextAt: number | null;
  /** Waktu tunda yang sedang berjalan (epoch ms). */
  snoozeUntil: number | null;
  /** Kapan pengingat terakhir dikirim (epoch ms), pencegah pengiriman ganda. */
  deliveredAt: number | null;
}

/** Seluruh keadaan runtime pengingat (disimpan terpisah dari daftar tugas). */
export interface SchedulerRuntime {
  taskStates: Map<string, TaskReminderState>;
  /** Tugas yang pengingatnya sedang tampil di panel dalam aplikasi. */
  pendingPanel: string[];
  lastNotifyError: string | null;
}

export function createTaskReminderState(): TaskReminderState {
  return { nextAt: null, snoozeUntil: null, deliveredAt: null };
}

export function createSchedulerRuntime(): SchedulerRuntime {
  return {
    taskStates: new Map<string, TaskReminderState>(),
    pendingPanel: [],
    lastNotifyError: null,
  };
}

function stateFor(runtime: SchedulerRuntime, taskId: string): TaskReminderState {
  const existing = runtime.taskStates.get(taskId);
  if (existing !== undefined) return existing;
  const created = createTaskReminderState();
  runtime.taskStates.set(taskId, created);
  return created;
}

/** Menghitung ulang jadwal pengingat satu tugas (buat/ubah tenggat/pulihkan/impor). */
export function recomputeForTask(
  runtime: SchedulerRuntime,
  task: Task,
  nowMs: number,
  tz: TimeZone,
): void {
  const plan = planForTask(task.dueDate, nowMs, tz);
  if (plan.kind === 'none') {
    runtime.taskStates.delete(task.id);
    return;
  }
  const entry = stateFor(runtime, task.id);
  if (plan.kind === 'at') {
    entry.nextAt = plan.atMs;
    entry.snoozeUntil = null;
    return;
  }
  entry.nextAt = nowMs;
  entry.snoozeUntil = null;
}

/** Membersihkan seluruh keadaan pengingat sebuah tugas (selesai/dihapus). */
export function clearTaskState(runtime: SchedulerRuntime, taskId: string): void {
  runtime.taskStates.delete(taskId);
  runtime.pendingPanel = runtime.pendingPanel.filter((id) => id !== taskId);
}

/** Satu tugas yang pengingatnya jatuh tempo pada putaran ini. */
export interface Delivery {
  taskId: string;
  title: string;
  dueDate: string;
  missed: boolean;
}

export interface TickOutcome {
  deliveries: Delivery[];
  runtimeChanged: boolean;
}

/**
 * Satu putaran pemeriksaan murni: memangkas keadaan yatim, menjadwalkan
 * tugas yang belum punya rencana, lalu mengumpulkan pengingat yang jatuh tempo
 * dan menandainya sudah dikirim.
 *
 * Penjaga penting: tugas yang `nextAt`-nya kosong TAPI sudah pernah dikirim
 * (`deliveredAt` terisi) tidak dijadwalkan ulang, agar tugas lewat tenggat
 * tidak memicu notifikasi berulang pada setiap tick.
 */
export function planTick(
  tasks: readonly Task[],
  runtime: SchedulerRuntime,
  nowMs: number,
  tz: TimeZone,
): TickOutcome {
  let runtimeChanged = false;

  // Buang keadaan yatim (tugas sudah selesai/dihapus).
  const activeIds = new Set<string>();
  for (const task of tasks) {
    if (task.status === 'active') activeIds.add(task.id);
  }
  const statesBefore = runtime.taskStates.size;
  for (const id of [...runtime.taskStates.keys()]) {
    if (!activeIds.has(id)) runtime.taskStates.delete(id);
  }
  runtimeChanged = runtimeChanged || statesBefore !== runtime.taskStates.size;

  const panelBefore = runtime.pendingPanel.length;
  const retainedPanel = runtime.pendingPanel.filter((id) => activeIds.has(id));
  if (retainedPanel.length !== panelBefore) runtimeChanged = true;
  runtime.pendingPanel = retainedPanel;

  const today = localDateString(nowMs, tz);
  const deliveries: Delivery[] = [];

  for (const task of tasks) {
    if (task.status !== 'active') continue;
    if (task.dueDate === null || !isValidDateString(task.dueDate)) continue;
    const dueDate = task.dueDate;
    const entry = stateFor(runtime, task.id);
    if (entry.nextAt === null && entry.deliveredAt === null) {
      // Tugas belum punya jadwal dan belum pernah dikirim: hitung dari sekarang.
      const plan = planForTask(dueDate, nowMs, tz);
      if (plan.kind === 'at') {
        entry.nextAt = plan.atMs;
        runtimeChanged = true;
      } else if (plan.kind === 'immediate') {
        entry.nextAt = nowMs;
        runtimeChanged = true;
      }
    }
    const next = entry.nextAt;
    if (next === null || !Number.isFinite(next)) continue;
    if (next > nowMs + TICK_GRACE_MS) continue;
    const missed =
      nowMs - next > MISSED_THRESHOLD_MS || compareDateStrings(dueDate, today) < 0;
    deliveries.push({ taskId: task.id, title: task.title, dueDate, missed });
  }

  if (deliveries.length > 0) {
    for (const delivery of deliveries) {
      const entry = stateFor(runtime, delivery.taskId);
      entry.nextAt = null;
      entry.snoozeUntil = null;
      entry.deliveredAt = nowMs;
      if (!runtime.pendingPanel.includes(delivery.taskId)) {
        runtime.pendingPanel.push(delivery.taskId);
      }
    }
    runtimeChanged = true;
  }

  return { deliveries, runtimeChanged };
}

/** Waktu alarm pengingat terdekat (epoch ms), atau null bila tidak ada. */
export function nextAlarmAt(runtime: SchedulerRuntime): number | null {
  let earliest: number | null = null;
  for (const entry of runtime.taskStates.values()) {
    const next = entry.nextAt;
    if (next === null || !Number.isFinite(next)) continue;
    if (earliest === null || next < earliest) earliest = next;
  }
  return earliest;
}

/**
 * Lama tidur loop: menuju pengingat terdekat, dibatasi [minimumMs, safetyMs].
 * Setara `compute_sleep` di runtime.rs.
 */
export function nextAlarmDelayMs(
  runtime: SchedulerRuntime,
  nowMs: number,
  safetyMs: number = SAFETY_SLEEP_MS,
  minimumMs: number = MINIMUM_SLEEP_MS,
): number {
  const next = nextAlarmAt(runtime);
  if (next === null) return safetyMs;
  const remaining = next - nowMs;
  if (!Number.isFinite(remaining) || remaining <= 0) return minimumMs;
  return Math.min(safetyMs, Math.max(minimumMs, remaining));
}
