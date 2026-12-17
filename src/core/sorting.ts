// Pengurutan daftar tugas untuk tampilan.
//
// Aturan PRD F-02:
// 1. Tugas bertenggat paling dekat lebih dulu.
// 2. Jika tenggat sama, tugas yang dibuat lebih dahulu di atas.
// 3. Tugas tanpa tenggat selalu di bawah, diurutkan berdasarkan waktu pembuatan.

import { compareDateStrings } from './dates';
import type { Task } from './types';

function compareCreatedAt(a: Task, b: Task): number {
  const timeA = Date.parse(a.createdAt);
  const timeB = Date.parse(b.createdAt);
  if (Number.isNaN(timeA) || Number.isNaN(timeB)) {
    return a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? -1 : 1;
  }
  return timeA - timeB;
}

export function compareActiveTasks(a: Task, b: Task): number {
  if (a.dueDate !== null && b.dueDate !== null) {
    const due = compareDateStrings(a.dueDate, b.dueDate);
    if (due !== 0) return due;
    return compareCreatedAt(a, b);
  }
  if (a.dueDate !== null) return -1;
  if (b.dueDate !== null) return 1;
  return compareCreatedAt(a, b);
}

export function sortActiveTasks(tasks: readonly Task[]): Task[] {
  return [...tasks].sort(compareActiveTasks);
}

/** History: tugas terbaru selesai di atas (PRD 8.5). */
export function sortHistoryTasks(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const timeA = a.completedAt === null ? Number.NaN : Date.parse(a.completedAt);
    const timeB = b.completedAt === null ? Number.NaN : Date.parse(b.completedAt);
    if (Number.isNaN(timeA) && Number.isNaN(timeB)) return compareCreatedAt(b, a);
    if (Number.isNaN(timeA)) return 1;
    if (Number.isNaN(timeB)) return -1;
    return timeB - timeA;
  });
}
