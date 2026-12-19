// Helper murni untuk badge toolbar ekstensi: menghitung tugas aktif yang
// terlambat dan/atau jatuh tempo hari ini berdasarkan tanggal lokal.
import { isDueToday, isOverdue } from '../../../src/core/dates';
import type { Task } from '../../../src/core/types';

/** Warna badge bila ada tugas aktif yang sudah terlambat. */
export const BADGE_COLOR_OVERDUE = '#B91C1C';
/** Warna badge bila hanya ada tugas aktif yang jatuh tempo hari ini. */
export const BADGE_COLOR_DUE_TODAY = '#B45309';

export interface BadgeSummary {
  /** Jumlah tugas aktif terlambat + jatuh tempo hari ini. */
  count: number;
  overdueCount: number;
  dueTodayCount: number;
  /** Teks badge; string kosong saat tidak ada tugas relevan. */
  text: string;
    /** Warna latar badge; null saat tidak ada tugas relevan. */
  color: string | null;
}

/** Teks badge maksimum yang ditampilkan; lebih dari 99 ditampilkan "99+". */
export const BADGE_MAX_COUNT = 99;
export const BADGE_TEXT_COLOR = '#FFFFFF';

/**
 * Menghitung ringkasan badge toolbar. `today` adalah tanggal kalender lokal
 * "YYYY-MM-DD" (bukan tanggal UTC) yang diberikan pemanggil agar deterministik.
 */
export function computeBadge(tasks: readonly Task[], today: string): BadgeSummary {
  let overdueCount = 0;
  let dueTodayCount = 0;
  for (const task of tasks) {
    if (task.status !== 'active') continue;
    if (isOverdue(task.dueDate, today)) overdueCount += 1;
    else if (isDueToday(task.dueDate, today)) dueTodayCount += 1;
  }
  const count = overdueCount + dueTodayCount;
  if (count === 0) {
    return { count: 0, overdueCount: 0, dueTodayCount: 0, text: '', color: null };
  }
  return {
    count,
    overdueCount,
    dueTodayCount,
    text: count > BADGE_MAX_COUNT ? '99+' : String(count),
    color: overdueCount > 0 ? BADGE_COLOR_OVERDUE : BADGE_COLOR_DUE_TODAY,
  };
}
