// Pembungkus IPC: nama perintah dan argumen tetap mengikuti commands.rs.
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { AppSnapshot, ImportPreview, Task, ThemePreference } from '../core/types';
import type { DataService, ImportSource } from './api';

export const tauriAdapter: DataService = {
  getSnapshot(): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('get_snapshot');
  },
  purgeOldHistory(): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('purge_old_history');
  },
  addTask(title: string, dueDate: string | null): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('add_task', { title, dueDate });
  },
  updateTask(id: string, title: string, dueDate: string | null): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('update_task', { id, title, dueDate });
  },
  completeTask(id: string): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('complete_task', { id });
  },
  restoreTask(id: string): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('restore_task', { id });
  },
  deleteTask(id: string): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('delete_task', { id });
  },
  undoDelete(task: Task): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('undo_delete', { task });
  },
  snoozeReminder(taskId: string, hours: number): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('snooze_reminder', { taskId, hours });
  },
  setTheme(theme: ThemePreference): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('set_theme', { theme });
  },
  exportTasks(path: string): Promise<void> {
    return invoke<void>('export_tasks', { path });
  },
  async selectImportFile(): Promise<ImportSource | null> {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      title: 'Impor data Kerjakan Yuk',
      multiple: false,
      directory: false,
      filters: [{ name: 'Berkas JSON', extensions: ['json'] }],
    });
    return typeof selected === 'string' ? selected : null;
  },
  previewImport(source: ImportSource): Promise<ImportPreview> {
    return invoke<ImportPreview>('preview_import', { path: source });
  },
  applyImport(source: ImportSource): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('apply_import', { path: source });
  },
  resolveDataProblem(): Promise<AppSnapshot> {
    return invoke<AppSnapshot>('resolve_data_problem');
  },
  openDataFolder(): Promise<void> {
    return invoke<void>('open_data_folder');
  },
  frontendReady(): Promise<void> {
    return invoke<void>('frontend_ready');
  },
};

export function onStateChanged(handler: (snapshot: AppSnapshot) => void): Promise<UnlistenFn> {
  return listen<AppSnapshot>('state-changed', (event) => handler(event.payload));
}

export function onOpenSettings(handler: () => void): Promise<UnlistenFn> {
  return listen('open-settings', handler);
}

export function onOpenReminderPanel(handler: () => void): Promise<UnlistenFn> {
  return listen('open-reminder-panel', handler);
}
