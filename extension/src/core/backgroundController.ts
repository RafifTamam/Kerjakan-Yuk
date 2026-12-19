// Controller inti service worker MV3. Seluruh dependensi eksternal (storage,
// alarms, notifications, action/badge, runtime, jam, zona waktu) diinjeksi agar
// alur lengkap dapat diuji deterministik dengan Vitest tanpa global `chrome`.
//
// Semua mutasi dan event lifecycle melewati antrean serial (`enqueue`) supaya
// popup, side panel, alarm, klik notifikasi, startup, dan install tidak saling
// menimpa saat membaca-mengubah-menulis chrome.storage.local.
import { addDays } from '../../../src/core/dates';
import type { ReminderItem, Task } from '../../../src/core/types';
import {
  BADGE_TEXT_COLOR,
  computeBadge,
  type BadgeSummary,
} from './badge';
import { purgeOldHistory } from './history';
import {
  parseRequestMessage,
  type ExtensionSnapshot,
  type ImportTasksSummary,
  type RequestMessage,
  type ResponseMessage,
} from './protocol';
import {
  canSnooze,
  clearTaskState,
  composeReminderText,
  createIanaTimeZone,
  createSchedulerRuntime,
  localDateString,
  nextAlarmAt,
  planTick,
  recomputeForTask,
  snoozeOptions,
  startOfDayMs,
  type Delivery,
  type SchedulerRuntime,
  type TaskReminderState,
  type TimeZone,
} from './scheduler';
import {
  ExtensionStorage,
  createDefaultPendingPanel,
  serializePendingPanel,
  type PendingPanelState,
  type Prefs,
} from './storage';
import {
  buildExportPayload,
  isCalendarDate,
  parseImportJson,
  parseTask,
} from './taskSchema';
import { validateTitle } from '../../../src/core/validation';

export const ALARM_REMINDER = 'kerjakan-yuk-reminder';
export const ALARM_MIDNIGHT = 'kerjakan-yuk-midnight';
export const REMINDER_NOTIFICATION_ID = 'kerjakan-yuk-reminder';
export const REMINDER_ICON_PATH = 'icons/icon-128.png';
/** Jeda aman setelah 00:00 lokal agar pergantian tanggal sudah pasti terjadi. */
export const MIDNIGHT_SAFETY_MS = 5_000;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const MAX_TICK_ATTEMPTS = 3;
const BADGE_BACKGROUND_DEFAULT = '#5D6076';

export interface AlarmCreateInfo {
  when: number;
}

export interface AlarmAdapter {
  create(name: string, info: AlarmCreateInfo): void | Promise<void>;
  clear(name: string): boolean | void | Promise<boolean>;
}

export interface AlarmLike {
  name: string;
}

export interface NotificationCreateOptions {
  type: 'basic';
  iconUrl: string;
  title: string;
  message: string;
}

export interface NotificationAdapter {
  create(
    id: string,
    options: NotificationCreateOptions,
  ): string | void | Promise<string | void>;
  clear(id: string): boolean | void | Promise<boolean>;
}

export interface ActionAdapter {
  setBadgeText(details: { text: string }): void | Promise<void>;
  setBadgeBackgroundColor(details: { color: string }): void | Promise<void>;
  /** Tidak tersedia di semua versi browser; dicek sebelum dipanggil. */
  setBadgeTextColor?(details: { color: string }): void | Promise<void>;
}

export interface RuntimeAdapter {
  getURL(path: string): string;
  /**
   * Upaya membuka popup/side panel. Implementasi chrome.* wajib membungkus
   * pemanggilan API yang dibatasi gestur pengguna dalam try/catch.
   */
  tryOpenUi?(): Promise<void>;
}

export interface LoggerLike {
  warn(message: string): void;
  error(message: string): void;
}

export interface BackgroundDeps {
  storage: ExtensionStorage;
  alarms: AlarmAdapter;
  notifications: NotificationAdapter;
  action: ActionAdapter;
  runtime: RuntimeAdapter;
  now?: () => number;
  timeZone?: TimeZone;
  generateId?: () => string;
  logger?: LoggerLike;
}

interface WorkingState {
  tasks: Task[];
  prefs: Prefs;
  runtime: SchedulerRuntime;
  pendingPanel: PendingPanelState;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function defaultGenerateId(): string {
  return crypto.randomUUID();
}

function createTimeZone(): TimeZone {
  const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    return createIanaTimeZone(resolved === '' ? 'UTC' : resolved);
  } catch {
    return createIanaTimeZone('UTC');
  }
}

function isOverdueDate(dueDate: string | null, today: string): boolean {
  return dueDate !== null && isCalendarDate(dueDate) && dueDate < today;
}

function buildPendingReminders(
  working: WorkingState,
  nowMs: number,
  timeZone: TimeZone,
  today: string,
): ReminderItem[] {
  const items: ReminderItem[] = [];
  for (const taskId of working.runtime.pendingPanel) {
    const task = working.tasks.find(
      (candidate) => candidate.id === taskId && candidate.status === 'active',
    );
    if (task === undefined) continue;
    const overdue = isOverdueDate(task.dueDate, today);
    items.push({
      taskId: task.id,
      title: task.title,
      dueDate: task.dueDate,
      overdue,
      snoozeOptions: overdue ? [] : snoozeOptions(task.dueDate, nowMs, timeZone),
    });
  }
  return items;
}

function buildSnapshot(
  working: WorkingState,
  nowMs: number,
  timeZone: TimeZone,
): ExtensionSnapshot {
  const today = localDateString(nowMs, timeZone);
  const badge: BadgeSummary = computeBadge(working.tasks, today);
  return {
    activeTasks: working.tasks.filter((task) => task.status === 'active'),
    historyTasks: working.tasks.filter((task) => task.status === 'completed'),
    prefs: { ...working.prefs },
    pendingReminders: buildPendingReminders(working, nowMs, timeZone, today),
    pendingPanel: serializePendingPanel(working.pendingPanel),
    badge,
    lastNotifyError: working.runtime.lastNotifyError,
    today,
  };
}

function nextMidnightAlarmMs(nowMs: number, timeZone: TimeZone): number {
  let when: number;
  try {
    const today = localDateString(nowMs, timeZone);
    const tomorrowStart = startOfDayMs(addDays(today, 1), timeZone);
    when = tomorrowStart === null ? nowMs + DAY_MS : tomorrowStart + MIDNIGHT_SAFETY_MS;
  } catch {
    when = nowMs + DAY_MS;
  }
  if (when <= nowMs) when = nowMs + DAY_MS;
  return when;
}

export class BackgroundController {
  private readonly storage: ExtensionStorage;
  private readonly alarms: AlarmAdapter;
  private readonly notifications: NotificationAdapter;
  private readonly action: ActionAdapter;
  private readonly runtime: RuntimeAdapter;
  private readonly now: () => number;
  private readonly timeZone: TimeZone;
  private readonly generateId: () => string;
  private readonly logger: LoggerLike;
  private queue: Promise<void> = Promise.resolve();

  constructor(deps: BackgroundDeps) {
    this.storage = deps.storage;
    this.alarms = deps.alarms;
    this.notifications = deps.notifications;
    this.action = deps.action;
    this.runtime = deps.runtime;
    this.now = deps.now ?? (() => Date.now());
    this.timeZone = deps.timeZone ?? createTimeZone();
    this.generateId = deps.generateId ?? defaultGenerateId;
    this.logger = deps.logger ?? console;
  }

  // ---------- Antrean serial ----------

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(() => operation());
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  // ---------- Utilitas state ----------

  private async loadWorkingState(): Promise<WorkingState> {
    const loaded = await this.storage.loadAll();
    for (const issue of loaded.issues) {
      this.logger.warn(`Kerjakan Yuk: [${issue.key}] ${issue.message}`);
    }
    return {
      tasks: loaded.tasks,
      prefs: loaded.prefs,
      runtime: loaded.runtime,
      pendingPanel: loaded.pendingPanel,
    };
  }

  private removePendingRequestTask(working: WorkingState, taskId: string): void {
    if (!working.pendingPanel.taskIds.includes(taskId)) return;
    const taskIds = working.pendingPanel.taskIds.filter((id) => id !== taskId);
    // Permintaan buka panel tanpa tugas aktif tidak ada gunanya dan membuat
    // consumePendingPanel membuka panel kosong. Kembalikan ke keadaan default.
    working.pendingPanel =
      taskIds.length === 0
        ? createDefaultPendingPanel()
        : { ...working.pendingPanel, taskIds };
  }

  private async clearReminderNotification(): Promise<void> {
    try {
      await Promise.resolve(this.notifications.clear(REMINDER_NOTIFICATION_ID));
    } catch (error) {
      this.logger.warn(
        `Kerjakan Yuk: gagal membersihkan notifikasi: ${errorMessage(error)}`,
      );
    }
  }

  private async notifyDeliveries(
    working: WorkingState,
    deliveries: readonly Delivery[],
  ): Promise<void> {
    if (deliveries.length === 0) return;
    if (!working.prefs.remindersEnabled) return;

    const text = composeReminderText(
      deliveries.some((delivery) => delivery.missed),
      deliveries.map((delivery) => ({
        title: delivery.title,
        dueDate: delivery.dueDate,
      })),
    );
    const iconUrl = this.runtime.getURL(REMINDER_ICON_PATH);
    try {
      await Promise.resolve(
        this.notifications.create(REMINDER_NOTIFICATION_ID, {
          type: 'basic',
          iconUrl,
          title: text.title,
          message: text.body,
        }),
      );
      if (working.runtime.lastNotifyError !== null) {
        working.runtime.lastNotifyError = null;
      }
    } catch (error) {
      const message = errorMessage(error);
      working.runtime.lastNotifyError = message;
      this.logger.warn(`Kerjakan Yuk: gagal menampilkan notifikasi: ${message}`);
    }
  }

  /**
   * Menjalankan planTick (memangkas state yatim + mengirim yang jatuh tempo),
   * lalu menjadwalkan alarm pengingat dari nextAlarmAt. Jika nextAlarmAt masih
   * <= sekarang, tick dijalankan langsung lagi dan tidak dijadwalkan ke masa
   * lampau. Tanpa pengingat mendatang, alarm pengingat dihapus.
   */
  private async processReminderTick(working: WorkingState, nowMs: number): Promise<void> {
    for (let attempt = 0; attempt < MAX_TICK_ATTEMPTS; attempt += 1) {
      const outcome = planTick(working.tasks, working.runtime, nowMs, this.timeZone);
      await this.notifyDeliveries(working, outcome.deliveries);

      const next = nextAlarmAt(working.runtime);
      if (next === null) {
        await Promise.resolve(this.alarms.clear(ALARM_REMINDER));
        return;
      }
      if (next > nowMs) {
        await Promise.resolve(
          this.alarms.create(ALARM_REMINDER, { when: Math.ceil(next) }),
        );
        return;
      }
      // next <= nowMs: jangan menjadwalkan waktu lampau; ulangi tick langsung.
    }
    // Pengaman bila loop tidak mencapai jadwal masa depan yang valid.
    await Promise.resolve(this.alarms.clear(ALARM_REMINDER));
  }

  private async scheduleMidnightAlarm(nowMs: number): Promise<void> {
    const when = nextMidnightAlarmMs(nowMs, this.timeZone);
    await Promise.resolve(this.alarms.create(ALARM_MIDNIGHT, { when: Math.ceil(when) }));
  }

  private async syncBadge(working: WorkingState, nowMs: number): Promise<void> {
    const today = localDateString(nowMs, this.timeZone);
    const badge = computeBadge(working.tasks, today);
    try {
      await Promise.resolve(this.action.setBadgeText({ text: badge.text }));
      await Promise.resolve(
        this.action.setBadgeBackgroundColor({
          color: badge.color ?? BADGE_BACKGROUND_DEFAULT,
        }),
      );
      if (typeof this.action.setBadgeTextColor === 'function') {
        await Promise.resolve(
          this.action.setBadgeTextColor({ color: BADGE_TEXT_COLOR }),
        );
      }
    } catch (error) {
      this.logger.warn(`Kerjakan Yuk: gagal memperbarui badge: ${errorMessage(error)}`);
    }
  }

  /**
   * Menyelaraskan seluruh state turunan: menjalankan tick pengingat, menulis
   * key yang benar-benar berubah (writeIfChanged di ExtensionStorage),
   * menjadwalkan alarm, dan memperbarui badge toolbar.
   */
  private async finalize(
    working: WorkingState,
    nowMs: number,
  ): Promise<ExtensionSnapshot> {
    await this.processReminderTick(working, nowMs);
    await this.storage.saveTasks(working.tasks);
    await this.storage.savePrefs(working.prefs);
    await this.storage.saveScheduler(working.runtime);
    await this.storage.savePendingPanel(working.pendingPanel);
    await this.scheduleMidnightAlarm(nowMs);
    await this.syncBadge(working, nowMs);
    return buildSnapshot(working, nowMs, this.timeZone);
  }

  private async runWakeUp(nowMs: number): Promise<ExtensionSnapshot> {
    const working = await this.loadWorkingState();
    const purge = purgeOldHistory(working.tasks, nowMs);
    if (purge.changed) working.tasks = purge.tasks;
    return this.finalize(working, nowMs);
  }

  private async tryOpenExtensionUi(): Promise<void> {
    if (typeof this.runtime.tryOpenUi !== 'function') return;
    try {
      await this.runtime.tryOpenUi();
    } catch (error) {
      this.logger.warn(
        `Kerjakan Yuk: tidak dapat membuka popup/side panel: ${errorMessage(error)}`,
      );
    }
  }

  // ---------- Pesan UI ----------

  handleMessage(raw: unknown): Promise<ResponseMessage> {
    return this.enqueue(async () => {
      try {
        const request = parseRequestMessage(raw);
        return await this.executeRequest(request);
      } catch (error) {
        return { ok: false, error: errorMessage(error) };
      }
    });
  }

  private async executeRequest(request: RequestMessage): Promise<ResponseMessage> {
    const nowMs = this.now();
    switch (request.type) {
      case 'getSnapshot': {
        const working = await this.loadWorkingState();
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'createTask': {
        const working = await this.loadWorkingState();
        const title = validateTitle(request.title);
        if (!title.ok) throw new Error(title.error ?? 'Nama tugas tidak valid.');
        if (request.dueDate !== null && !isCalendarDate(request.dueDate)) {
          throw new Error('Format tenggat tidak valid (diharapkan YYYY-MM-DD).');
        }
        const id = this.generateId();
        if (working.tasks.some((task) => task.id === id)) {
          throw new Error('ID tugas sudah dipakai.');
        }
        const task: Task = {
          id,
          title: title.value,
          dueDate: request.dueDate,
          createdAt: new Date(nowMs).toISOString(),
          completedAt: null,
          status: 'active',
        };
        working.tasks.push(task);
        recomputeForTask(working.runtime, task, nowMs, this.timeZone);
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'updateTask': {
        const working = await this.loadWorkingState();
        const title = validateTitle(request.title);
        if (!title.ok) throw new Error(title.error ?? 'Nama tugas tidak valid.');
        if (request.dueDate !== null && !isCalendarDate(request.dueDate)) {
          throw new Error('Format tenggat tidak valid (diharapkan YYYY-MM-DD).');
        }
        const index = working.tasks.findIndex((task) => task.id === request.id);
        const existing = index >= 0 ? working.tasks[index] : undefined;
        if (existing === undefined) throw new Error('Tugas tidak ditemukan.');
        if (existing.status !== 'active') {
          throw new Error(
            'Tugas yang sudah selesai tidak dapat diubah dari daftar aktif.',
          );
        }
        if (existing.dueDate === request.dueDate) {
          working.tasks[index] = { ...existing, title: title.value };
        } else {
          const updated: Task = {
            ...existing,
            title: title.value,
            dueDate: request.dueDate,
          };
          working.tasks[index] = updated;
          const wasPending = working.runtime.pendingPanel.includes(existing.id);
          working.runtime.pendingPanel = working.runtime.pendingPanel.filter(
            (id) => id !== existing.id,
          );
          this.removePendingRequestTask(working, existing.id);
          recomputeForTask(working.runtime, updated, nowMs, this.timeZone);
          if (wasPending) await this.clearReminderNotification();
        }
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'completeTask': {
        const working = await this.loadWorkingState();
        const index = working.tasks.findIndex((task) => task.id === request.id);
        const existing = index >= 0 ? working.tasks[index] : undefined;
        if (existing === undefined) throw new Error('Tugas tidak ditemukan.');
        if (existing.status !== 'active') throw new Error('Tugas ini sudah selesai.');
        working.tasks[index] = {
          ...existing,
          status: 'completed',
          completedAt: new Date(nowMs).toISOString(),
        };
        const wasPending = working.runtime.pendingPanel.includes(existing.id);
        clearTaskState(working.runtime, existing.id);
        this.removePendingRequestTask(working, existing.id);
        if (wasPending) await this.clearReminderNotification();
        const purge = purgeOldHistory(working.tasks, nowMs);
        if (purge.changed) working.tasks = purge.tasks;
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'uncompleteTask': {
        const working = await this.loadWorkingState();
        const index = working.tasks.findIndex((task) => task.id === request.id);
        const existing = index >= 0 ? working.tasks[index] : undefined;
        if (existing === undefined) throw new Error('Tugas tidak ditemukan.');
        if (existing.status === 'active') {
          throw new Error('Tugas ini sudah berada di daftar aktif.');
        }
        const restored: Task = {
          ...existing,
          status: 'active',
          completedAt: null,
        };
        working.tasks[index] = restored;
        recomputeForTask(working.runtime, restored, nowMs, this.timeZone);
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'deleteTask': {
        const working = await this.loadWorkingState();
        const index = working.tasks.findIndex((task) => task.id === request.id);
        const existing = index >= 0 ? working.tasks[index] : undefined;
        if (existing === undefined) throw new Error('Tugas tidak ditemukan.');
        if (existing.status !== 'active') {
          throw new Error('Tugas History tidak dapat dihapus.');
        }
        working.tasks.splice(index, 1);
        const wasPending = working.runtime.pendingPanel.includes(existing.id);
        clearTaskState(working.runtime, existing.id);
        this.removePendingRequestTask(working, existing.id);
        if (wasPending) await this.clearReminderNotification();
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'restoreTask': {
        const working = await this.loadWorkingState();
        let task: Task;
        try {
          task = parseTask(request.task);
        } catch (error) {
          throw new Error(`Data tugas tidak valid: ${errorMessage(error)}`, {
            cause: error,
          });
        }
        if (working.tasks.some((existing) => existing.id === task.id)) {
          throw new Error('Tugas ini sudah ada di daftar.');
        }
        const restored: Task = {
          ...task,
          status: 'active',
          completedAt: null,
        };
        working.tasks.push(restored);
        recomputeForTask(working.runtime, restored, nowMs, this.timeZone);
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'openHistory': {
        const working = await this.loadWorkingState();
        const purge = purgeOldHistory(working.tasks, nowMs);
        if (purge.changed) {
          working.tasks = purge.tasks;
          await this.storage.saveTasks(working.tasks);
        }
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'deleteHistoryTask': {
        const working = await this.loadWorkingState();
        const index = working.tasks.findIndex((task) => task.id === request.id);
        const existing = index >= 0 ? working.tasks[index] : undefined;
        if (existing === undefined) throw new Error('Tugas tidak ditemukan.');
        if (existing.status !== 'completed') {
          throw new Error('Hanya tugas History yang dapat dihapus.');
        }
        working.tasks.splice(index, 1);
        clearTaskState(working.runtime, existing.id);
        await this.storage.saveTasks(working.tasks);
        await this.storage.saveScheduler(working.runtime);
        await this.syncBadge(working, nowMs);
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'clearHistory': {
        const working = await this.loadWorkingState();
        const kept = working.tasks.filter((task) => task.status === 'active');
        if (kept.length !== working.tasks.length) {
          const removedIds = new Set(
            working.tasks
              .filter((task) => task.status === 'completed')
              .map((task) => task.id),
          );
          for (const id of removedIds) clearTaskState(working.runtime, id);
          working.tasks = kept;
          await this.storage.saveTasks(working.tasks);
          await this.storage.saveScheduler(working.runtime);
          await this.syncBadge(working, nowMs);
        }
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'snoozeReminder': {
        const working = await this.loadWorkingState();
        const task = working.tasks.find(
          (candidate) =>
            candidate.id === request.taskId && candidate.status === 'active',
        );
        if (task === undefined) throw new Error('Tugas tidak ditemukan.');
        if (task.dueDate === null) {
          throw new Error(
            'Tugas tanpa tenggat tidak memiliki pengingat untuk ditunda.',
          );
        }
        if (!canSnooze(task.dueDate, nowMs, request.hours, this.timeZone)) {
          throw new Error(
            'Waktu tunda akan melewati tenggat tugas, jadi tidak tersedia.',
          );
        }
        const target = nowMs + request.hours * HOUR_MS;
        const existingState = working.runtime.taskStates.get(task.id);
        const nextState: TaskReminderState =
          existingState === undefined
            ? { nextAt: target, snoozeUntil: target, deliveredAt: null }
            : { ...existingState, nextAt: target, snoozeUntil: target };
        working.runtime.taskStates.set(task.id, nextState);
        const wasPending = working.runtime.pendingPanel.includes(task.id);
        working.runtime.pendingPanel = working.runtime.pendingPanel.filter(
          (id) => id !== task.id,
        );
        this.removePendingRequestTask(working, task.id);
        if (wasPending) await this.clearReminderNotification();
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'dismissReminder': {
        const working = await this.loadWorkingState();
        const wasPending = working.runtime.pendingPanel.includes(request.taskId);
        working.runtime.pendingPanel = working.runtime.pendingPanel.filter(
          (id) => id !== request.taskId,
        );
        this.removePendingRequestTask(working, request.taskId);
        if (wasPending) await this.clearReminderNotification();
        return {
          ok: true,
          snapshot: await this.finalize(working, nowMs),
        };
      }
      case 'consumePendingPanel': {
        const working = await this.loadWorkingState();
        const consumed = serializePendingPanel(working.pendingPanel);
        // Panel hanya dibuka bila ada tugas yang benar-benar perlu ditampilkan;
        // flag open tanpa taskIds (mis. sisa data lama) tidak membuka panel kosong.
        const shouldOpen = consumed.open && consumed.taskIds.length > 0;
        if (consumed.open || consumed.taskIds.length > 0) {
          working.pendingPanel = createDefaultPendingPanel();
          await this.storage.savePendingPanel(working.pendingPanel);
        }
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
          shouldOpenReminderPanel: shouldOpen,
          consumedPendingPanel: consumed,
        };
      }
      case 'openReminderPanel': {
        const working = await this.loadWorkingState();
        const requestedIds = request.taskIds ?? working.runtime.pendingPanel;
        const activeIds = requestedIds.filter((id) =>
          working.tasks.some((task) => task.id === id && task.status === 'active'),
        );
        const uniqueIds = [...new Set(activeIds)];
        working.pendingPanel =
          uniqueIds.length === 0
            ? createDefaultPendingPanel()
            : { open: true, taskIds: uniqueIds, updatedAt: nowMs };
        await this.storage.savePendingPanel(working.pendingPanel);
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'updatePrefs': {
        const working = await this.loadWorkingState();
        const nextPrefs: Prefs = {
          theme: request.patch.theme ?? working.prefs.theme,
          remindersEnabled:
            request.patch.remindersEnabled ?? working.prefs.remindersEnabled,
        };
        const changed =
          nextPrefs.theme !== working.prefs.theme ||
          nextPrefs.remindersEnabled !== working.prefs.remindersEnabled;
        if (changed) {
          working.prefs = nextPrefs;
          await this.storage.savePrefs(working.prefs);
          if (!working.prefs.remindersEnabled) {
            await this.clearReminderNotification();
          }
          await this.syncBadge(working, nowMs);
        }
        return {
          ok: true,
          snapshot: buildSnapshot(working, nowMs, this.timeZone),
        };
      }
      case 'exportTasks': {
        const working = await this.loadWorkingState();
        const payload = buildExportPayload(
          working.tasks,
          new Date(nowMs).toISOString(),
        );
        return {
          ok: true,
          payload,
          json: JSON.stringify(payload, null, 2),
        };
      }
      case 'importTasks': {
        const parsed = parseImportJson(request.content);
        const working = await this.loadWorkingState();
        const purge = purgeOldHistory(parsed.tasks, nowMs);
        const importedTasks = purge.tasks;
        const newRuntime = createSchedulerRuntime();
        for (const task of importedTasks) {
          if (task.status === 'active') {
            recomputeForTask(newRuntime, task, nowMs, this.timeZone);
          }
        }
        working.tasks = importedTasks;
        working.runtime = newRuntime;
        working.pendingPanel = createDefaultPendingPanel();
        await this.clearReminderNotification();
        const snapshot = await this.finalize(working, nowMs);
        const summary: ImportTasksSummary = {
          importedTotal: parsed.tasks.length,
          activeCount: working.tasks.filter((task) => task.status === 'active').length,
          historyCount: working.tasks.filter((task) => task.status === 'completed')
            .length,
          purgedHistoryCount: purge.removedCount,
        };
        return { ok: true, snapshot, summary };
      }
      default: {
        const unknown: never = request;
        throw new Error(`Jenis pesan tidak dikenal: ${String(unknown)}`);
      }
    }
  }

  // ---------- Event lifecycle MV3 ----------

  onInstalled(_reason?: string): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.runWakeUp(this.now());
      } catch (error) {
        this.logger.error(
          `Kerjakan Yuk: gagal menyiapkan ekstensi saat install: ${errorMessage(error)}`,
        );
      }
    });
  }

  onStartup(): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.runWakeUp(this.now());
      } catch (error) {
        this.logger.error(
          `Kerjakan Yuk: gagal memulihkan ekstensi saat startup: ${errorMessage(error)}`,
        );
      }
    });
  }

  onAlarm(alarm: AlarmLike): Promise<void> {
    return this.enqueue(async () => {
      try {
        if (alarm.name !== ALARM_REMINDER && alarm.name !== ALARM_MIDNIGHT) return;
        await this.runWakeUp(this.now());
      } catch (error) {
        this.logger.error(
          `Kerjakan Yuk: gagal memproses alarm "${alarm.name}": ${errorMessage(error)}`,
        );
      }
    });
  }

  onNotificationClicked(notificationId: string): Promise<void> {
    return this.enqueue(async () => {
      try {
        if (notificationId !== REMINDER_NOTIFICATION_ID) return;
        const nowMs = this.now();
        const working = await this.loadWorkingState();
        const activeIds = working.runtime.pendingPanel.filter((id) =>
          working.tasks.some((task) => task.id === id && task.status === 'active'),
        );
        const uniqueIds = [...new Set(activeIds)];
        working.pendingPanel =
          uniqueIds.length === 0
            ? createDefaultPendingPanel()
            : { open: true, taskIds: uniqueIds, updatedAt: nowMs };
        await this.storage.savePendingPanel(working.pendingPanel);
        if (working.pendingPanel.open) await this.tryOpenExtensionUi();
      } catch (error) {
        this.logger.error(
          `Kerjakan Yuk: gagal menangani klik notifikasi: ${errorMessage(error)}`,
        );
      }
    });
  }

  onNotificationClosed(_notificationId: string): void {
    // Tidak ada state yang perlu diubah saat notifikasi ditutup; hook ini
    // memastikan listener onClosed dapat didaftarkan dengan aman.
  }
}
