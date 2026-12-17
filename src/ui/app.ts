// Orkestrator UI Kerjakan Yuk.
//
// App memegang seluruh status tampilan (view aktif, draf form, jendela undo)
// dan menerjemahkan aksi pengguna menjadi perintah ke backend Rust. Semua
// perubahan data yang berhasil dikembalikan sebagai AppSnapshot baru sehingga
// UI dan penyimpanan tidak pernah berbeda keadaan.

import { todayDateString } from '../core/dates';
import { sortActiveTasks, sortHistoryTasks } from '../core/sorting';
import type { AppSnapshot, DataProblem, Task, ThemePreference } from '../core/types';
import { UndoController } from '../core/undo';
import { validateTitle } from '../core/validation';
import { api } from '../services/api';
import { exportTasksFlow, selectImportFile } from '../services/exportImport';
import {
  getNotificationPermissionStatus,
  requestNotificationPermission,
  type NotificationPermissionStatus,
} from '../services/notifications';
import { closeActiveCalendar, openCalendar } from './calendar';
import { clearNode, el } from './dom';
import { renderHistoryView } from './historyView';
import { icon } from './icons';
import { confirmDialog, infoDialog } from './modal';
import { renderReminderPanel } from './reminderPanel';
import { renderSettingsView } from './settingsView';
import { Snackbar } from './snackbar';
import { emptyDraft, type TaskDraft } from './state';
import { renderAddForm } from './taskForm';
import { renderTaskList } from './taskList';

type ViewName = 'list' | 'history' | 'settings';

const UNDO_WINDOW_MS = 5000;

interface FocusSnapshot {
  key: string;
  start: number | null;
  end: number | null;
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
  const target = document.querySelector(`[data-focus-key="${snapshot.key}"]`);
  if (!(target instanceof HTMLElement)) return;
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
  private snapshot: AppSnapshot | null = null;
  private view: ViewName = 'list';
  private addOpen = false;
  private addDraft: TaskDraft = emptyDraft();
  private editingId: string | null = null;
  private editDraft: TaskDraft = emptyDraft();
  private panelOpen = false;
  private snoozeMenuTaskId: string | null = null;
  private notificationStatus: NotificationPermissionStatus = 'unknown';
  private busy = false;
  private viewRequestId = 0;
  private readonly undo = new UndoController<Task>(UNDO_WINDOW_MS);
  private readonly snackbar: Snackbar;

  constructor(private readonly root: HTMLElement) {
    this.snackbar = new Snackbar(root);
  }

  // ---------- Keadaan ----------

  applySnapshot(snapshot: AppSnapshot): void {
    this.snapshot = snapshot;
    document.documentElement.dataset['theme'] = snapshot.theme;
    if (this.editingId !== null && !snapshot.activeTasks.some((task) => task.id === this.editingId)) {
      this.editingId = null;
      this.editDraft = emptyDraft();
    }
    if (this.panelOpen && snapshot.pendingReminders.length === 0) {
      this.panelOpen = false;
      this.snoozeMenuTaskId = null;
    }
    this.render();
  }

  async refresh(): Promise<void> {
    this.applySnapshot(await api.getSnapshot());
  }

  async refreshNotificationStatus(): Promise<void> {
    this.notificationStatus = await getNotificationPermissionStatus();
    this.render();
  }

  /** Menyisipkan ulang preferensi tema dari snapshot terakhir (perubahan tema sistem). */
  renderTheme(): void {
    if (this.snapshot !== null) {
      document.documentElement.dataset['theme'] = this.snapshot.theme;
    }
  }

  showView(view: ViewName): void {
    closeActiveCalendar();
    if (view === 'history') {
      if (this.busy) return;
      const requestId = ++this.viewRequestId;
      void this.openHistoryView(requestId);
      return;
    }
    this.viewRequestId += 1;
    this.view = view;
    if (view === 'settings') {
      void this.refreshNotificationStatus();
    }
    this.render();
  }

  /** Membersihkan History kedaluwarsa terlebih dahulu sebelum menampilkannya (PRD F-20). */
  private async openHistoryView(requestId: number): Promise<void> {
    this.busy = true;
    try {
      const snapshot = await api.purgeOldHistory();
      if (requestId !== this.viewRequestId) return;
      this.view = 'history';
      this.applySnapshot(snapshot);
    } catch (error) {
      if (requestId !== this.viewRequestId) return;
      await infoDialog({ title: 'Ada masalah', message: String(error) });
      if (requestId !== this.viewRequestId) return;
      this.view = 'history';
      this.render();
    } finally {
      this.busy = false;
    }
  }

  showReminderPanel(): void {
    closeActiveCalendar();
    this.view = 'list';
    this.panelOpen = true;
    this.render();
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
    if (snapshot.dataProblem !== null) {
      this.root.append(this.buildDataProblemBanner(snapshot.dataProblem));
    }
    switch (this.view) {
      case 'list':
        this.root.append(this.buildListView(snapshot));
        break;
      case 'history':
        this.root.append(
          renderHistoryView(sortHistoryTasks(snapshot.historyTasks), {
            onBack: () => this.showView('list'),
            onRestore: (task) => void this.restoreTask(task),
          }),
        );
        break;
      case 'settings':
        this.root.append(
          renderSettingsView({
            theme: snapshot.theme,
            notificationStatus: this.notificationStatus,
            lastNotifyError: snapshot.lastNotifyError,
            handlers: {
              onBack: () => this.showView('list'),
              onThemeChange: (theme) => void this.changeTheme(theme),
              onOpenHistory: () => this.showView('history'),
              onExport: () => void this.exportData(),
              onImport: () => void this.importData(),
              onRequestPermission: () => void this.askNotificationPermission(),
              onOpenDataFolder: () => void this.openDataFolder(),
            },
          }),
        );
        break;
    }
    if (this.panelOpen) {
      this.root.append(
        renderReminderPanel({
          items: snapshot.pendingReminders,
          expandedTaskId: this.snoozeMenuTaskId,
          handlers: {
            onSnooze: (taskId, hours) => void this.snooze(taskId, hours),
            onToggleSnoozeMenu: (taskId) => {
              this.snoozeMenuTaskId = this.snoozeMenuTaskId === taskId ? null : taskId;
              this.render();
            },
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

  private buildDataProblemBanner(problem: DataProblem): HTMLElement {
    return el('div', { className: 'problem-banner', role: 'alert' }, [
      el('p', { className: 'problem-title', text: 'Data tugas tidak dapat dibaca.' }),
      el('p', { className: 'problem-message', text: problem.message }),
      el('div', { className: 'problem-actions' }, [
        el('button', {
          className: 'btn btn-ghost',
          type: 'button',
          text: 'Buka folder data',
          on: { click: () => void this.openDataFolder() },
        }),
        el('button', {
          className: 'btn btn-danger',
          type: 'button',
          text: 'Cadangkan & mulai kosong',
          on: { click: () => void this.resolveDataProblem() },
        }),
      ]),
    ]);
  }

  private buildListView(snapshot: AppSnapshot): HTMLElement {
    const today = todayDateString();
    const tasks = sortActiveTasks(snapshot.activeTasks);

    const list = renderTaskList({
      tasks,
      today,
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
        ? renderAddForm(this.addDraft, {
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
              },
            },
          }, [icon('plus', 16), el('span', { text: 'Tambah Tugas' })]),
    ]);

    return el('div', { className: 'view view-list' }, [
      el('header', { className: 'view-header list-header' }, [
        el('div', { className: 'header-spacer' }),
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
      ]),
      list,
      footer,
    ]);
  }

  // ---------- Aksi tugas ----------

  private async submitAdd(): Promise<void> {
    const validation = validateTitle(this.addDraft.title);
    if (!validation.ok) {
      this.addDraft.error = validation.error;
      this.render();
      return;
    }
    const ok = await this.runCommand(() => api.addTask(validation.value, this.addDraft.dueDate));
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
      this.editDraft.error = validation.error;
      this.render();
      return;
    }
    const ok = await this.runCommand(() =>
      api.updateTask(task.id, validation.value, this.editDraft.dueDate),
    );
    if (ok) {
      this.editingId = null;
      this.editDraft = emptyDraft();
      this.render();
    }
  }

  private openDuePicker(task: Task | null, anchor: HTMLElement, mode: 'add' | 'edit' | 'card'): void {
    const current =
      mode === 'add'
        ? this.addDraft.dueDate
        : mode === 'edit'
          ? this.editDraft.dueDate
          : task?.dueDate ?? null;
    openCalendar({
      selected: current,
      allowClear: current !== null,
      anchor,
      onPick: (date) => void this.applyDueChange(task, date, mode),
      onClear: () => void this.applyDueChange(task, null, mode),
    });
  }

  private async applyDueChange(task: Task | null, date: string | null, mode: 'add' | 'edit' | 'card'): Promise<void> {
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
    await this.runCommand(() => api.updateTask(task.id, task.title, date));
  }

  private async completeTask(task: Task): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Tandai selesai?',
      message: `“${task.title}” akan dipindah ke History dan pengingatnya dibatalkan.`,
      confirmLabel: 'Tandai selesai',
    });
    if (!confirmed) return;
    await this.runCommand(() => api.completeTask(task.id));
  }

  private async restoreTask(task: Task): Promise<void> {
    await this.runCommand(() => api.restoreTask(task.id));
  }

  private async deleteTask(task: Task): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Hapus tugas?',
      message: `“${task.title}” akan dihapus. Setelah dihapus, Anda punya 5 detik untuk mengurungkannya.`,
      confirmLabel: 'Hapus',
      danger: true,
    });
    if (!confirmed) return;
    const ok = await this.runCommand(() => api.deleteTask(task.id));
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
    await this.runCommand(() => api.undoDelete(task));
  }

  private async snooze(taskId: string, hours: number): Promise<void> {
    this.snoozeMenuTaskId = null;
    await this.runCommand(() => api.snoozeReminder(taskId, hours));
  }

  // ---------- Pengaturan & data ----------

  private async changeTheme(theme: ThemePreference): Promise<void> {
    document.documentElement.dataset['theme'] = theme;
    await this.runCommand(() => api.setTheme(theme));
  }

  private async askNotificationPermission(): Promise<void> {
    this.notificationStatus = await requestNotificationPermission();
    this.render();
  }

  private async openDataFolder(): Promise<void> {
    try {
      await api.openDataFolder();
    } catch (error) {
      await infoDialog({ title: 'Tidak dapat membuka folder', message: String(error) });
    }
  }

  private async resolveDataProblem(): Promise<void> {
    const confirmed = await confirmDialog({
      title: 'Cadangkan berkas rusak?',
      message: 'Berkas tugas yang rusak akan disimpan sebagai cadangan, lalu aplikasi mulai dengan daftar kosong. Tindakan ini tidak dapat diurungkan.',
      confirmLabel: 'Cadangkan & mulai kosong',
      danger: true,
    });
    if (confirmed) await this.runCommand(() => api.resolveDataProblem());
  }

  private async exportData(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const path = await exportTasksFlow();
      if (path !== null) {
        await infoDialog({ title: 'Ekspor selesai', message: `Data tugas tersimpan di:\n${path}` });
      }
    } catch (error) {
      await infoDialog({ title: 'Ekspor gagal', message: String(error) });
    } finally {
      this.busy = false;
    }
  }

  private async importData(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const selection = await selectImportFile();
      if (selection === null) return;
      const { source, preview } = selection;
      const confirmed = await confirmDialog({
        title: 'Ganti semua data tugas?',
        message:
          `Berkas valid: ${preview.activeCount} tugas aktif dan ${preview.historyCount} tugas di History.\n\n` +
          'Seluruh data tugas saat ini akan DIGANTI dengan isi berkas. Pengaturan aplikasi tidak berubah.',
        confirmLabel: 'Impor & ganti',
        cancelLabel: 'Batal',
        danger: true,
      });
      if (!confirmed) return;
      const snapshot = await api.applyImport(source);
      this.applySnapshot(snapshot);
      await infoDialog({ title: 'Impor selesai', message: 'Data tugas berhasil diganti.' });
    } catch (error) {
      await infoDialog({ title: 'Impor dibatalkan', message: String(error) });
    } finally {
      this.busy = false;
    }
  }

  // ---------- Utilitas ----------

  /** Menjalankan perintah backend dengan penjagaan anti-aksi ganda dan dialog error. */
  private async runCommand(action: () => Promise<AppSnapshot | void>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      const result = await action();
      if (result !== undefined && 'activeTasks' in result) {
        this.applySnapshot(result);
      } else {
        await this.refresh();
      }
      return true;
    } catch (error) {
      await infoDialog({ title: 'Ada masalah', message: String(error) });
      return false;
    } finally {
      this.busy = false;
    }
  }
}
