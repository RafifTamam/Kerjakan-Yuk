// Tipe data bersama untuk Kerjakan Yuk.
//
// Bentuk data mengikuti PRD bagian 11: tenggat adalah tanggal kalender lokal
// ("YYYY-MM-DD") sehingga tidak bergeser karena konversi zona waktu, sedangkan
// waktu pembuatan/penyelesaian adalah timestamp ISO.

export type TaskStatus = 'active' | 'completed';

export interface Task {
  id: string;
  title: string;
  /** Tanggal kalender lokal "YYYY-MM-DD", atau null bila tanpa tenggat. */
  dueDate: string | null;
  /** Timestamp ISO (instan) saat tugas dibuat. */
  createdAt: string;
  /** Timestamp ISO (instan) saat tugas diselesaikan, atau null. */
  completedAt: string | null;
  status: TaskStatus;
}

export type ThemePreference = 'system' | 'light' | 'dark';

/** Satu item pada panel pengingat di dalam aplikasi. */
export interface ReminderItem {
  taskId: string;
  title: string;
  dueDate: string | null;
  /** True bila tanggal lokal saat ini sudah melewati tanggal tenggat. */
  overdue: boolean;
  /** Lama tunda (jam) yang masih memenuhi syarat; kosong bila tidak boleh ditunda. */
  snoozeOptions: number[];
}

/** Masalah data utama yang perlu ditindaklanjuti pengguna. */
export interface DataProblem {
  kind: 'tasks-corrupt' | 'read-failed';
  message: string;
  filePath: string;
}

/** Ringkasan file impor yang sudah tervalidasi (belum diterapkan). */
export interface ImportPreview {
  activeCount: number;
  historyCount: number;
}

/** Cuplikan keadaan aplikasi yang dikirim dari backend Rust ke UI. */
export interface AppSnapshot {
  activeTasks: Task[];
  historyTasks: Task[];
  pendingReminders: ReminderItem[];
  theme: ThemePreference;
  dataProblem: DataProblem | null;
  lastNotifyError: string | null;
}
