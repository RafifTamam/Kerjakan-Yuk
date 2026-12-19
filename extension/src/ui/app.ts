// Orkestrator UI ekstensi Kerjakan Yuk.
//
// App memegang status tampilan (view aktif, draf form, panel pengingat, jendela
// undo) dan menerjemahkan aksi pengguna menjadi pesan ke service worker lewat
// ExtensionClient. Snapshot terbaru selalu menggambar ulang tampilan aktif.
import { sortActiveTasks, sortHistoryTasks } from '../../../src/core/sorting';
import type { Task, ThemePreference } from '../../../src/core/types';
import { UndoController } from '../../../src/core/undo';
import { validateTitle } from '../../../src/core/validation';
import { clearNode, el, type Child } from '../../../src/ui/dom';
import { confirmDialog, infoDialog } from '../../../src/ui/modal';
import { Snackbar } from '../../../src/ui/snackbar';
import { emptyDraft, type TaskDraft } from '../../../src/ui/state';
import type { ExtensionSnapshot, PrefsPatch } from '../core/protocol';
import { closeActiveCalendar, openCalendar } from './calendar';
import {
  ExtensionClient,
  LatestRequest,
  errorMessage,
  type StorageChangeEvent,
} from './client';
import {
  downloadTextFile,
  formatExportFilename,
  formatImportPreview,
  formatImportSummary,
  friendlyImportError,
  pickJsonFile,
  previewImportContent,
  readImportFile,
} from './exportImport';
import { renderHistoryView } from './historyView';
import { icon } from './icons';
import { renderReminderPanel } from './reminderPanel';
import { renderSettingsView } from './settingsView';
import { renderTaskList } from './taskList';
import { renderAddForm } from './taskForm';

type ViewName = 'list' | 'history' | 'settings';

const UNDO_WINDOW_MS = 5000;
const STORAGE_REFRESH_DELAY_MS = 120;
const STATUS_TIMEOUT_MS = 4500;

export interface AppOptions {
  /**
   * Pembuka Side Panel dari popup. Implementasi wajib memanggil
   * chrome.sidePanel.open secara sinkron di dalam gestur klik dan
   * mengembalikan pesan kegagalan (atau null bila berhasil).
   */
  openSidePanel?: () => Promise<string | null>;
}

interface FocusSnapshot {
  key: string;
  start: number | null;
  end: number | null;
}

function findFocusTarget(key: string): HTMLElement | null {
  for (const candidate of document.querySelectorAll<HTMLElement>('[data-focus-key]')) {
    if (candidate.dataset['focusKey'] === key) return candidate;
  }
  return null;
}

function captureFocus(): FocusSnapshot | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  const key = active.dataset['focusKey'];
  if (key === undefined) return null;
  if (active instanceof HTMLInputElement) {
    return { key, start: active.selectionStart, end: active.selectionEnd };
  }
  return { key, start: null, end: null };
}

function restoreFocus(snapshot: FocusSnapshot | null): void {
  if (snapshot === null) return;
  const target = findFocusTarget(snapshot.key);
  if (target === null) return;
  target.focus();
  if (target instanceof HTMLInputElement && snapshot.start !== null) {
    try {
      target.setSelectionRange(snapshot.start, snapshot.end ?? snapshot.start);
    } catch {
      // Sebagian tipe input tidak mendukung pemilihan teks; abaikan.
    }
  }
}

export class App {
  private snapshot: ExtensionSnapshot | null = null;
  private view: ViewName = 'list';
  private pendingView: ViewName | null = null;
  private historyLoading = false;
  private addOpen = false;
  private addDraft: TaskDraft = emptyDraft();
  private editingId: string | null = null;
  private editDraft: TaskDraft = emptyDraft();
  private panelOpen = false;
  private snoozeMenuTaskId: string | null = null;
  private busy = false;
  private started = false;
  private statusNode: HTMLElement | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribeStorage: (() => void) | null = null;
  private readonly viewRequest = new LatestRequest();
  private readonly refreshRequest = new LatestRequest();
  private readonly panelRequest = new LatestRequest();
  private readonly undo = new UndoController<Task>(UNDO_WINDOW_MS);
  private readonly snackbar: Snackbar;
  private readonly client: ExtensionClient;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: AppOptions = {},
  ) {
    this.client = new ExtensionClient();
    // Snackbar ditempel ke body agar tidak ikut terhapus saat render ulang.
    this.snackbar = new Snackbar(document.body);
  }

  // ---------- Siklus hidup ----------

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.render();
    try {
      // Permintaan buka panel yang tertunda (mis. dari klik notifikasi) langsung
      // dikonsumsi saat UI dimuat.
      const consumed = await this.client.consumePendingPanel();
      this.applySnapshot(consumed.snapshot);
      if (
        consumed.shouldOpenReminderPanel &&
        consumed.snapshot.pendingReminders.length > 0
      ) {
        this.panelOpen = true;
        this.snoozeMenuTaskId = null;
        this.render();
      }
    } catch (error) {
      try {
        const snapshot = await this.client.getSnapshot();
        this.applySnapshot(snapshot);
        this.showStatus(`Pengingat tidak dapat dimuat: ${errorMessage(error)}`);
      } catch (fallbackError) {
        this.renderFatal(fallbackError);
        return;
      }
    }
    this.unsubscribeStorage?.();
    this.unsubscribeStorage = this.client.onStorageChanged((event) => {
      this.handleStorageChange(event);
    });
  }

  dispose(): void {
    this.unsubscribeStorage?.();
    this.unsubscribeStorage = null;
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.statusTimer !== null) {
      clearTimeout(this.statusTimer);
      this.statusTimer = null;
    }
    this.statusNode?.remove();
    this.statusNode = null;
    this.undo.cancel();
    this.snackbar.hide();
  }

  // ---------- Keadaan & sinkronisasi ----------

  private applySnapshot(snapshot: ExtensionSnapshot): void {
    this.snapshot = snapshot;
    document.documentElement.dataset['theme'] = snapshot.prefs.theme;
    if (
      this.editingId !== null &&
      !snapshot.activeTasks.some((task) => task.id === this.editingId)
    ) {
      this.editingId = null;
      this.editDraft = emptyDraft();
    }
    if (this.panelOpen && snapshot.pendingReminders.length === 0) {
      this.panelOpen = false;
      this.snoozeMenuTaskId = null;
    }
    this.render();
  }

  private handleStorageChange(event: StorageChangeEvent): void {
    if (event.pendingPanel !== null && event.pendingPanel.open && event.pendingPanel.taskIds.length > 0) {
      this.cancelScheduledRefresh();
      void this.consumePendingPanel();
      return;
    }
    // Pembersihan flag pendingPanel saja tidak mengubah tugas, preferensi, maupun pengingat.
    if (event.keys.length === 1 && event.keys[0] === 'pendingPanel') {
      return;
    }
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    const requestId = this.refreshRequest.next();
    if (this.refreshTimer !== null) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      void this.loadSnapshot(requestId);
    }, STORAGE_REFRESH_DELAY_MS);
  }

  private async loadSnapshot(requestId: number): Promise<void> {
    try {
      const snapshot = await this.client.getSnapshot();
      if (!this.refreshRequest.isCurrent(requestId)) return;
      this.applySnapshot(snapshot);
    } catch (error) {
      if (this.refreshRequest.isCurrent(requestId)) {
        this.showStatus(`Data terbaru belum dapat dimuat: ${errorMessage(error)}`);
      }
    }
  }

  private cancelScheduledRefresh(): void {
    if (this.refreshTimer !== null) {
      clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.refreshRequest.invalidate();
  }

  private async consumePendingPanel(): Promise<void> {
    const requestId = this.panelRequest.next();
    try {
      const result = await this.client.consumePendingPanel();
      if (!this.panelRequest.isCurrent(requestId)) return;
      this.applySnapshot(result.snapshot);
      if (
        result.shouldOpenReminderPanel &&
        result.snapshot.pendingReminders.length > 0
      ) {
        this.panelOpen = true;
        this.snoozeMenuTaskId = null;
        this.render();
      }
    } catch (error) {
      if (this.panelRequest.isCurrent(requestId)) {
        this.showStatus(`Pengingat tidak dapat dibuka: ${errorMessage(error)}`);
      }
    }
  }

  private showStatus(message: string): void {
    this.statusNode?.remove();
    if (this.statusTimer !== null) clearTimeout(this.statusTimer);
    const node = el('div', { className: 'status-toast', role: 'status', text: message });
    document.body.append(node);
    this.statusNode = node;
    this.statusTimer = setTimeout(() => {
      node.remove();
      if (this.statusNode === node) this.statusNode = null;
      this.statusTimer = null;
    }, STATUS_TIMEOUT_MS);
  }

  // ---------- Navigasi view ----------

  showView(view: ViewName): void {
    closeActiveCalendar();
    this.panelOpen = false;
    this.snoozeMenuTaskId = null;
    if (view === 'history') {
      if (this.busy || this.historyLoading) return;
      const requestId = this.viewRequest.next();
      this.historyLoading = true;
      this.pendingView = 'history';
      this.render();
      void this.loadHistory(requestId);
      return;
    }
    // Membatalkan permintaan History yang masih berjalan bila pengguna pindah.
    this.viewRequest.invalidate();
    this.pendingView = null;
    this.historyLoading = false;
    this.view = view;
    this.render();
  }

  /** Membersihkan History kedaluwarsa lewat service worker sebelum menampilkannya. */
  private async loadHistory(requestId: number): Promise<void> {
    try {
      const snapshot = await this.client.openHistory();
      if (!this.viewRequest.isCurrent(requestId)) return;
      this.view = 'history';
      this.pendingView = null;
      this.historyLoading = false;
      this.applySnapshot(snapshot);
    } catch (error) {
      if (!this.viewRequest.isCurrent(requestId)) return;
      this.pendingView = null;
      this.historyLoading = false;
      this.view = this.snapshot === null ? 'list' : 'history';
      this.render();
      await infoDialog({ title: 'History tidak dapat dimuat', message: errorMessage(error) });
    }
  }

  // ---------- Render ----------

  private render(): void {
    const focus = captureFocus();
    clearNode(this.root);
    const snapshot = this.snapshot;
    if (snapshot === null) {
      this.root.append(el('p', { className: 'boot-message', text: 'Memuat…' }));
      return;
    }
    if (this.pendingView === 'history') {
      this.root.append(this.buildLoadingHistoryView());
      restoreFocus(focus);
      return;
    }
    switch (this.view) {
      case 'list':
        this.root.append(this.buildListView(snapshot));
        break;
      case 'history':
        this.root.append(
          renderHistoryView(sortHistoryTasks(snapshot.historyTasks), {
            onBack: () => this.showView('list'),
            onRestore: (task) => void this.restoreHistoryTask(task),
            onDelete: (task) => void this.deleteHistoryTask(task),
            onClearAll: () => void this.clearHistory(),
          }),
        );
        break;
      case 'settings':
        this.root.append(
          renderSettingsView({
            theme: snapshot.prefs.theme,
            remindersEnabled: snapshot.prefs.remindersEnabled,
            lastNotifyError: snapshot.lastNotifyError,
            activeCount: snapshot.activeTasks.length,
            historyCount: snapshot.historyTasks.length,
            handlers: {
              onBack: () => this.showView('list'),
              onThemeChange: (theme) => void this.changeTheme(theme),
              onRemindersToggle: (enabled) => void this.changeReminders(enabled),
              onOpenHistory: () => this.showView('history'),
              onExport: () => void this.exportData(),
              onImport: () => void this.importData(),
            },
          }),
        );
        break;
    }
    if (this.panelOpen) {
      this.root.append(
        renderReminderPanel({
          items: snapshot.pendingReminders,
          today: snapshot.today,
          lastNotifyError: snapshot.lastNotifyError,
          expandedTaskId: this.snoozeMenuTaskId,
          handlers: {
            onSnooze: (taskId, hours) => void this.snooze(taskId, hours),
            onToggleSnoozeMenu: (taskId) => {
              this.snoozeMenuTaskId = this.snoozeMenuTaskId === taskId ? null : taskId;
              this.render();
            },
            onComplete: (taskId) => void this.completeFromPanel(taskId),
            onDismiss: (taskId) => void this.dismissReminder(taskId),
            onClose: () => {
              this.panelOpen = false;
              this.snoozeMenuTaskId = null;
              this.render();
            },
          },
        }),
      );
    }
    restoreFocus(focus);
  }

  private renderFatal(error: unknown): void {
    clearNode(this.root);
    this.root.append(
      el('div', { className: 'fatal-error', role: 'alert' }, [
        el('p', { className: 'fatal-title', text: 'Kerjakan Yuk gagal dimuat.' }),
        el('p', { className: 'fatal-message', text: errorMessage(error) }),
        el('button', {
          className: 'btn btn-primary',
          type: 'button',
          text: 'Coba lagi',
          on: {
            click: () => {
              this.started = false;
              void this.start();
            },
          },
        }),
      ]),
    );
  }

  private buildLoadingHistoryView(): HTMLElement {
    return el('div', { className: 'view view-history' }, [
      el('header', { className: 'view-header' }, [
        el('button', {
          className: 'btn-icon',
          type: 'button',
          title: 'Kembali ke daftar tugas',
          ariaLabel: 'Kembali ke daftar tugas',
          on: { click: () => this.showView('list') },
        }, [icon('back', 17)]),
        el('h2', { className: 'view-title', text: 'History' }),
      ]),
      el('p', { className: 'boot-message', text: 'Memuat History…', role: 'status' }),
    ]);
  }

  private buildHeader(snapshot: ExtensionSnapshot): HTMLElement {
    const reminderCount = snapshot.pendingReminders.length;
    const actions: Child[] = [];

    if (reminderCount > 0) {
      actions.push(
        el('button', {
          className: 'btn-icon reminder-indicator',
          type: 'button',
          title: `Buka panel pengingat (${reminderCount})`,
          ariaLabel: `Buka panel pengingat, ${reminderCount} tugas menunggu`,
          on: { click: () => this.openReminderPanelManually() },
        }, [
          icon('bell', 17),
          el('span', {
            className: 'indicator-count',
            text: reminderCount > 99 ? '99+' : String(reminderCount),
          }),
        ]),
      );
    }

    const openSidePanel = this.options.openSidePanel;
    if (openSidePanel !== undefined) {
      actions.push(
        el('button', {
          className: 'btn btn-ghost side-panel-button',
          type: 'button',
          title: 'Buka Kerjakan Yuk di Side Panel',
          ariaLabel: 'Buka di Side Panel',
          on: {
            click: () => {
              // openSidePanel memanggil chrome.sidePanel.open secara sinkron
              // di dalam gestur klik ini sebelum Promise apa pun ditunggu.
              const result = openSidePanel();
              void result
                .then((message) => {
                  if (message !== null) this.showStatus(message);
                })
                .catch((error: unknown) => {
                  this.showStatus(errorMessage(error));
                });
            },
          },
        }, [icon('panel', 14), el('span', { text: 'Buka di Side Panel' })]),
      );
    }

    actions.push(
      el('button', {
        className: 'btn-icon',
        type: 'button',
        title: 'Buka History',
        ariaLabel: 'Buka History',
        on: { click: () => this.showView('history') },
      }, [icon('history', 17)]),
      el('button', {
        className: 'btn-icon',
        type: 'button',
        title: 'Buka Pengaturan',
        ariaLabel: 'Buka Pengaturan',
        on: { click: () => this.showView('settings') },
      }, [icon('settings', 17)]),
    );

    return el('header', { className: 'view-header list-header' }, [
      el('div', { className: 'brand' }, [
        el('span', { className: 'brand-title', text: 'Kerjakan Yuk' }),
      ]),
      el('div', { className: 'header-actions' }, actions),
    ]);
  }

  private buildListView(snapshot: ExtensionSnapshot): HTMLElement {
    const tasks = sortActiveTasks(snapshot.activeTasks);

    const list = renderTaskList({
      tasks,
      today: snapshot.today,
      editingTaskId: this.editingId,
      editDraft: this.editDraft,
      handlers: {
        onToggleComplete: (task) => void this.completeTask(task),
        onStartEdit: (task) => this.startEdit(task),
        onCancelEdit: () => this.cancelEdit(),
        onSaveEdit: (task) => void this.saveEdit(task),
        onEditTitleInput: (value) => {
          this.editDraft.title = value;
        },
        onOpenDuePicker: (task, anchor, editing) => {
          this.openDuePicker(task, anchor, editing ? 'edit' : 'card');
        },
        onDelete: (task) => void this.deleteTask(task),
      },
    });

    const footer = el('div', { className: 'list-footer' }, [
      this.addOpen
        ? renderAddForm({
            draft: this.addDraft,
            today: snapshot.today,
            handlers: {
              onTitleInput: (value) => {
                this.addDraft.title = value;
              },
              onOpenDuePicker: (anchor) => this.openDuePicker(null, anchor, 'add'),
              onSubmit: () => void this.submitAdd(),
              onCancel: () => {
                closeActiveCalendar();
                this.addOpen = false;
                this.addDraft = emptyDraft();
                this.render();
              },
            },
          })
        : el('button', {
            className: 'btn btn-primary btn-add',
            type: 'button',
            title: 'Tambah Tugas',
            on: {
              click: () => {
                this.addOpen = true;
                this.addDraft = emptyDraft();
                this.render();
                findFocusTarget('add-form-title')?.focus();
              },
            },
          }, [icon('plus', 16), el('span', { text: 'Tambah Tugas' })]),
    ]);

    return el('div', { className: 'view view-list' }, [
      this.buildHeader(snapshot),
      list,
      footer,
    ]);
  }

  // ---------- Aksi tugas ----------

  private async submitAdd(): Promise<void> {
    const validation = validateTitle(this.addDraft.title);
    if (!validation.ok) {
      this.addDraft.error = validation.error ?? 'Nama tugas tidak valid.';
      this.render();
      return;
    }
    const dueDate = this.addDraft.dueDate;
    const ok = await this.runCommand(() =>
      this.client.createTask(validation.value, dueDate),
    );
    if (ok) {
      this.addOpen = false;
      this.addDraft = emptyDraft();
      this.render();
    }
  }

  private startEdit(task: Task): void {
    closeActiveCalendar();
    this.editingId = task.id;
    this.editDraft = { title: task.title, dueDate: task.dueDate, error: null };
    this.render();
    findFocusTarget(`edit-title-${task.id}`)?.focus();
  }

  private cancelEdit(): void {
    closeActiveCalendar();
    this.editingId = null;
    this.editDraft = emptyDraft();
    this.render();
  }

  private async saveEdit(task: Task): Promise<void> {
    const validation = validateTitle(this.editDraft.title);
    if (!validation.ok) {
      this.editDraft.error = validation.error ?? 'Nama tugas tidak valid.';
      this.render();
      return;
    }
    const dueDate = this.editDraft.dueDate;
    const ok = await this.runCommand(() =>
      this.client.updateTask(task.id, validation.value, dueDate),
    );
    if (ok) {
      this.editingId = null;
      this.editDraft = emptyDraft();
      this.render();
    }
  }

  private openDuePicker(
    task: Task | null,
    anchor: HTMLElement,
    mode: 'add' | 'edit' | 'card',
  ): void {
    const snapshot = this.snapshot;
    if (snapshot === null) return;
    const current =
      mode === 'add'
        ? this.addDraft.dueDate
        : mode === 'edit'
          ? this.editDraft.dueDate
          : task?.dueDate ?? null;
    openCalendar({
      selected: current,
      allowClear: current !== null,
      today: snapshot.today,
      anchor,
      onPick: (date) => void this.applyDueChange(task, date, mode),
      onClear: () => void this.applyDueChange(task, null, mode),
    });
  }

  private async applyDueChange(
    task: Task | null,
    date: string | null,
    mode: 'add' | 'edit' | 'card',
  ): Promise<void> {
    if (mode === 'add') {
      this.addDraft.dueDate = date;
      this.render();
      return;
    }
    if (mode === 'edit') {
      this.editDraft.dueDate = date;
      this.render();
      return;
    }
    if (task === null) return;
    await this.runCommand(() => this.client.updateTask(task.id, task.title, date));
  }

  private async completeTask(task: Task): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Tandai selesai?',
      message: `“${task.title}” akan dipindah ke History dan pengingatnya dibatalkan.`,
      confirmLabel: 'Tandai selesai',
    });
    if (!confirmed) return;
    await this.runCommand(() => this.client.completeTask(task.id));
  }

  private async completeFromPanel(taskId: string): Promise<void> {
    const item = this.snapshot?.pendingReminders.find((entry) => entry.taskId === taskId);
    const title = item?.title ?? 'Tugas ini';
    const confirmed = await confirmDialog({
      title: 'Tandai selesai?',
      message: `“${title}” akan dipindah ke History dan pengingatnya dibatalkan.`,
      confirmLabel: 'Tandai selesai',
    });
    if (!confirmed) return;
    this.snoozeMenuTaskId = null;
    await this.runCommand(() => this.client.completeTask(taskId));
  }

  private async dismissReminder(taskId: string): Promise<void> {
    this.snoozeMenuTaskId = null;
    await this.runCommand(() => this.client.dismissReminder(taskId));
  }

  private async deleteTask(task: Task): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Hapus tugas?',
      message: `“${task.title}” akan dihapus. Setelah dihapus, Anda punya 5 detik untuk mengurungkannya.`,
      confirmLabel: 'Hapus',
      danger: true,
    });
    if (!confirmed) return;
    const ok = await this.runCommand(() => this.client.deleteTask(task.id));
    if (!ok) return;
    this.snackbar.show({
      message: 'Tugas dihapus.',
      actionLabel: 'Urungkan',
      durationMs: UNDO_WINDOW_MS,
      onAction: () => void this.undoDelete(task),
    });
    this.undo.begin(task, () => {
      this.snackbar.hide();
    });
  }

  private async undoDelete(task: Task): Promise<void> {
    this.undo.cancel();
    const ok = await this.runCommand(() => this.client.restoreTask(task));
    if (ok) this.showStatus('Tugas dipulihkan.');
  }

  private async snooze(taskId: string, hours: 1 | 2): Promise<void> {
    this.snoozeMenuTaskId = null;
    await this.runCommand(() => this.client.snoozeReminder(taskId, hours));
  }

  private openReminderPanelManually(): void {
    const snapshot = this.snapshot;
    if (snapshot === null || snapshot.pendingReminders.length === 0) return;
    closeActiveCalendar();
    this.panelOpen = true;
    this.snoozeMenuTaskId = null;
    this.render();
  }

  // ---------- Aksi History ----------

  private async restoreHistoryTask(task: Task): Promise<void> {
    const ok = await this.runCommand(() => this.client.uncompleteTask(task.id));
    if (ok) this.showStatus(`“${task.title}” dikembalikan ke daftar aktif.`);
  }

  private async deleteHistoryTask(task: Task): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Hapus dari History?',
      message: `“${task.title}” akan dihapus permanen dari History.`,
      confirmLabel: 'Hapus',
      danger: true,
    });
    if (!confirmed) return;
    await this.runCommand(() => this.client.deleteHistoryTask(task.id));
  }

  private async clearHistory(): Promise<void> {
    const count = this.snapshot?.historyTasks.length ?? 0;
    if (count === 0) return;
    const confirmed = await confirmDialog({
      title: 'Hapus semua History?',
      message: `${count} tugas di History akan dihapus permanen. Tindakan ini tidak dapat diurungkan.`,
      confirmLabel: 'Hapus semua',
      danger: true,
    });
    if (!confirmed) return;
    await this.runCommand(() => this.client.clearHistory());
  }

  // ---------- Pengaturan & data ----------

  private async changeTheme(theme: ThemePreference): Promise<void> {
    document.documentElement.dataset['theme'] = theme;
    const patch: PrefsPatch = { theme };
    const ok = await this.runCommand(() => this.client.updatePrefs(patch));
    if (!ok) {
      document.documentElement.dataset['theme'] = this.snapshot?.prefs.theme ?? 'system';
      this.render();
    }
  }

  private async changeReminders(enabled: boolean): Promise<void> {
    const patch: PrefsPatch = { remindersEnabled: enabled };
    const ok = await this.runCommand(() => this.client.updatePrefs(patch));
    if (!ok) this.render();
  }

  private async exportData(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const result = await this.client.exportTasks();
      downloadTextFile(result.json, formatExportFilename(new Date()));
      this.showStatus('Ekspor selesai: berkas cadangan JSON diunduh.');
    } catch (error) {
      await infoDialog({ title: 'Ekspor gagal', message: errorMessage(error) });
    } finally {
      this.busy = false;
    }
  }

  private async importData(): Promise<void> {
    if (this.busy) return;
    const snapshotAtStart = this.snapshot;
    if (snapshotAtStart === null) return;
    this.busy = true;
    try {
      const file = await pickJsonFile();
      if (file === null) return;
      // Pemeriksaan ukuran awal + validasi isi sebelum dikirim ke service worker.
      const content = await readImportFile(file);
      const parsed = previewImportContent(content);
      const confirmed = await confirmDialog({
        title: 'Ganti semua data tugas?',
        message: formatImportPreview(parsed.preview, {
          activeCount: snapshotAtStart.activeTasks.length,
          historyCount: snapshotAtStart.historyTasks.length,
        }),
        confirmLabel: 'Impor & ganti',
        cancelLabel: 'Batal',
        danger: true,
      });
      if (!confirmed) return;
      const result = await this.client.importTasks(content);
      this.applySnapshot(result.snapshot);
      await infoDialog({ title: 'Impor selesai', message: formatImportSummary(result.summary) });
    } catch (error) {
      await infoDialog({ title: 'Impor dibatalkan', message: friendlyImportError(error) });
    } finally {
      this.busy = false;
    }
  }

  // ---------- Utilitas ----------

  /**
   * Menjalankan perintah service worker dengan penjagaan anti-aksi ganda.
   * Refresh storage yang tertunda dibatalkan agar respons perintah ini tidak
   * ditimpa snapshot lama.
   */
  private async runCommand(action: () => Promise<ExtensionSnapshot>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.cancelScheduledRefresh();
    try {
      const snapshot = await action();
      this.applySnapshot(snapshot);
      return true;
    } catch (error) {
      // Kembalikan tampilan ke snapshot terakhir agar toggle/radio optimistis
      // atau teks form tidak tertinggal berbeda dari data yang tersimpan.
      if (this.snapshot !== null) this.applySnapshot(this.snapshot);
      await infoDialog({ title: 'Ada masalah', message: errorMessage(error) });
      return false;
    } finally {
      this.busy = false;
    }
  }
}
