// Utilitas tanggal kalender lokal.
//
// Semua tenggat disimpan sebagai "YYYY-MM-DD" dan TIDAK PERNAH dikonversi ke UTC,
// sehingga pergantian zona waktu tidak menggeser tanggal (PRD bagian 11 & 20).
// Format tampilan mengikuti contoh PRD: "18 Okt 2026".

export interface DateParts {
  year: number;
  month: number;
  day: number;
}

export const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const MONTH_NAMES_SHORT_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

/** Nama hari, dengan Senin sebagai hari pertama dalam seminggu. */
export const WEEKDAY_NAMES_SHORT_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Mengurai "YYYY-MM-DD" menjadi bagian tanggal; null bila bukan tanggal nyata. */
export function parseDateParts(value: string): DateParts | null {
  const match = DATE_PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

/** True bila string adalah tanggal kalender "YYYY-MM-DD" yang valid. */
export function isValidDateString(value: string): boolean {
  return parseDateParts(value) !== null;
}

/** Membentuk "YYYY-MM-DD" dari komponen tanggal. */
export function toDateString(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Tanggal lokal hari ini (bukan UTC). */
export function todayDateString(now: Date = new Date()): string {
  return toDateString(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Menambah/mengurangi hari pada tanggal kalender. */
export function addDays(value: string, days: number): string {
  const parts = parseDateParts(value);
  if (!parts) throw new Error(`Tanggal tidak valid: ${value}`);
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return toDateString(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Perbandingan leksikografis dua tanggal kalender. */
export function compareDateStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Tugas dianggap terlambat ketika tanggal lokal saat ini sudah melewati
 * tanggal tenggat (PRD F-04). Tugas tanpa tenggat tidak pernah terlambat.
 */
export function isOverdue(dueDate: string | null, today: string): boolean {
  return dueDate !== null && parseDateParts(dueDate) !== null && compareDateStrings(dueDate, today) < 0;
}

/** Tenggat jatuh tempo hari ini (belum terlambat). */
export function isDueToday(dueDate: string | null, today: string): boolean {
  return dueDate !== null && dueDate === today;
}

/** Format tampilan: "18 Okt 2026". */
export function formatDisplayDate(value: string): string {
  const parts = parseDateParts(value);
  if (!parts) return value;
  const month = MONTH_NAMES_SHORT_ID[parts.month - 1] ?? '';
  return `${parts.day} ${month} ${parts.year}`;
}

/** Label relatif: "Hari ini", "Besok", "Terlambat", atau null. */
export function relativeLabel(dueDate: string | null, today: string): string | null {
  if (dueDate === null || parseDateParts(dueDate) === null) return null;
  if (dueDate === today) return 'Hari ini';
  if (dueDate === addDays(today, 1)) return 'Besok';
  if (compareDateStrings(dueDate, today) < 0) return 'Terlambat';
  return null;
}

/** Jam:menit lokal dari timestamp ISO, mis. "14:30". */
export function formatTimeDisplay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** Tanggal dan jam lokal dari timestamp ISO, mis. "17 Okt 2026 14:30". */
export function formatDateTimeDisplay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const calendarDate = toDateString(date.getFullYear(), date.getMonth() + 1, date.getDate());
  return `${formatDisplayDate(calendarDate)} ${formatTimeDisplay(iso)}`;
}

/** Jumlah hari antara dua tanggal kalender (b - a). */
export function daysBetween(a: string, b: string): number {
  const partsA = parseDateParts(a);
  const partsB = parseDateParts(b);
  if (!partsA || !partsB) throw new Error('Tanggal tidak valid');
  const timeA = Date.UTC(partsA.year, partsA.month - 1, partsA.day);
  const timeB = Date.UTC(partsB.year, partsB.month - 1, partsB.day);
  return Math.round((timeB - timeA) / 86_400_000);
}
