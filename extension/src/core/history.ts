// Kebijakan pembersihan History (PRD F-20).
//
// Pembersihan didasarkan pada timestamp penyelesaian, bukan tanggal tenggat.
// Seluruh fungsi murni: waktu sekarang diteruskan sebagai parameter.
import type { Task } from '../../../src/core/types';
import { timestampMillis } from './taskSchema';

export const HISTORY_RETENTION_DAYS = 7;
export const HISTORY_RETENTION_MS = HISTORY_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface HistoryPurgeResult {
  /** Daftar baru berisi tugas yang dipertahankan. */
  tasks: Task[];
  /** Jumlah tugas History yang dihapus. */
  removedCount: number;
  /** False bila tidak ada perubahan sehingga penyimpanan tidak perlu ditulis ulang. */
  changed: boolean;
}

/**
 * Menghapus tugas selesai yang usianya sudah mencapai tujuh hari (batas tepat
 * tujuh hari ikut dihapus, sama seperti `history::purge_old_history`).
 * Tugas aktif dan tugas dengan timestamp penyelesaian tidak valid dipertahankan.
 */
export function purgeOldHistory(tasks: readonly Task[], nowMs: number): HistoryPurgeResult {
  const kept: Task[] = [];
  for (const task of tasks) {
    if (task.status === 'active') {
      kept.push(task);
      continue;
    }
    const completedMs = task.completedAt === null ? Number.NaN : timestampMillis(task.completedAt);
    if (!Number.isFinite(completedMs)) {
      // Data tidak lazim: jangan hapus apa pun yang tidak dapat dipastikan usianya.
      kept.push(task);
      continue;
    }
    if (nowMs - completedMs < HISTORY_RETENTION_MS) {
      kept.push(task);
    }
  }
  const removedCount = tasks.length - kept.length;
  return { tasks: kept, removedCount, changed: removedCount > 0 };
}
