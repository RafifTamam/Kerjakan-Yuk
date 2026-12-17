// Kontrak data untuk backend desktop Tauri.
import type { AppSnapshot, ImportPreview, Task, ThemePreference } from '../core/types';
import { tauriAdapter } from './tauriAdapter';

/** Path native berkas JSON yang dipilih pengguna. */
export type ImportSource = string;

export interface DataService {
  getSnapshot(): Promise<AppSnapshot>;
  purgeOldHistory(): Promise<AppSnapshot>;
  addTask(title: string, dueDate: string | null): Promise<AppSnapshot>;
  updateTask(id: string, title: string, dueDate: string | null): Promise<AppSnapshot>;
  completeTask(id: string): Promise<AppSnapshot>;
  restoreTask(id: string): Promise<AppSnapshot>;
  deleteTask(id: string): Promise<AppSnapshot>;
  undoDelete(task: Task): Promise<AppSnapshot>;
  snoozeReminder(taskId: string, hours: number): Promise<AppSnapshot>;
  setTheme(theme: ThemePreference): Promise<AppSnapshot>;
  exportTasks(destination: string): Promise<void>;
  selectImportFile(): Promise<ImportSource | null>;
  previewImport(source: ImportSource): Promise<ImportPreview>;
  applyImport(source: ImportSource): Promise<AppSnapshot>;
  resolveDataProblem(): Promise<AppSnapshot>;
  openDataFolder(): Promise<void>;
  frontendReady(): Promise<void>;
}

export const api: DataService = tauriAdapter;
