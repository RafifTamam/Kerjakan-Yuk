import { describe, expect, it } from 'vitest';
import type { Task, TaskStatus } from '../../../src/core/types';
import {
  canSnooze,
  clearTaskState,
  composeReminderText,
  createFixedOffsetTimeZone,
  createIanaTimeZone,
  createSchedulerRuntime,
  deadlineExclusiveMs,
  localDateString,
  nextAlarmAt,
  nextAlarmDelayMs,
  planForTask,
  planTick,
  recomputeForTask,
  regularReminderAtMs,
  snoozeOptions,
  startOfDayMs,
  summarizeTitles,
} from './scheduler';

const HOUR_MS = 3_600_000;
const tzJakarta = createFixedOffsetTimeZone(7 * 60);
const tzUtc = createFixedOffsetTimeZone(0);

function tugas(id: string, dueDate: string | null, status: TaskStatus = 'active'): Task {
  return {
    id,
    title: `Tugas ${id}`,
    dueDate,
    createdAt: '2026-10-18T02:00:00.000Z',
    completedAt: status === 'completed' ? '2026-10-18T03:00:00.000Z' : null,
    status,
  };
}

function tugasBerjudul(id: string, title: string, dueDate: string | null): Task {
  return { ...tugas(id, dueDate), title };
}

function waktu(iso: string): number {
  return Date.parse(iso);
}

describe('waktu lokal dan zona waktu', () => {
  it('menghitung tanggal lokal sesuai zona waktu dan menggeser hari di batas tengah malam', () => {
    const instan = waktu('2026-10-19T17:30:00Z');
    expect(localDateString(instan, tzJakarta)).toBe('2026-10-20');
    expect(localDateString(instan, tzUtc)).toBe('2026-10-19');
    expect(localDateString(instan, createFixedOffsetTimeZone(-5 * 60))).toBe('2026-10-19');
  });

  it('menjadwalkan pengingat reguler pukul 09.00 H-1 waktu lokal', () => {
    const harapanJakarta = waktu('2026-10-19T09:00:00+07:00');
    expect(regularReminderAtMs('2026-10-20', tzJakarta)).toBe(harapanJakarta);
    expect(harapanJakarta).toBe(waktu('2026-10-19T02:00:00Z'));

    // Offset berbeda menghasilkan instan UTC berbeda untuk jam lokal yang sama.
    expect(regularReminderAtMs('2026-10-20', createFixedOffsetTimeZone(9 * 60))).toBe(
      waktu('2026-10-19T00:00:00Z'),
    );
    expect(regularReminderAtMs('2026-10-20', createFixedOffsetTimeZone(-5 * 60))).toBe(
      waktu('2026-10-19T14:00:00Z'),
    );
  });

  it('mendukung zona IANA dan perubahan DST untuk jadwal reguler serta batas tenggat', () => {
    const newYork = createIanaTimeZone('America/New_York');
    // 8 Maret 2026 mulai DST (UTC-5 → UTC-4); H-1 9 Maret jatuh setelah transisi.
    expect(regularReminderAtMs('2026-03-09', newYork)).toBe(waktu('2026-03-08T13:00:00Z'));
    // 1 November 2026 kembali ke waktu standar (UTC-4 → UTC-5).
    expect(regularReminderAtMs('2026-11-02', newYork)).toBe(waktu('2026-11-01T14:00:00Z'));
    // Hari transisi lebih pendek: 8 Maret 00.00 EST → 9 Maret 00.00 EDT = 23 jam.
    expect(startOfDayMs('2026-03-08', newYork)).toBe(waktu('2026-03-08T05:00:00Z'));
    expect(deadlineExclusiveMs('2026-03-08', newYork)).toBe(waktu('2026-03-09T04:00:00Z'));
  });

  it('batas tenggat eksklusif adalah awal hari setelah tanggal tenggat', () => {
    expect(deadlineExclusiveMs('2026-10-20', tzJakarta)).toBe(
      waktu('2026-10-21T00:00:00+07:00'),
    );
    expect(deadlineExclusiveMs('2026-02-30', tzJakarta)).toBeNull();
  });
});

describe('planForTask — pengingat reguler dan pengganti', () => {
  it('tugas tanpa tenggat atau tanggal tidak valid tidak pernah dijadwalkan', () => {
    const changed = waktu('2026-10-18T14:00:00+07:00');
    expect(planForTask(null, changed, tzJakarta)).toEqual({ kind: 'none' });
    expect(planForTask('2026-02-30', changed, tzJakarta)).toEqual({ kind: 'none' });
  });

  it('tugas dibuat jauh sebelum H-1 mengikuti jadwal reguler', () => {
    const changed = waktu('2026-10-18T14:00:00+07:00');
    expect(planForTask('2026-10-25', changed, tzJakarta)).toEqual({
      kind: 'at',
      atMs: waktu('2026-10-24T09:00:00+07:00'),
    });
  });

  it('tenggat baru setelah 09.00 H-1 mendapat jeda satu jam', () => {
    const changed = waktu('2026-10-19T10:30:00+07:00');
    expect(planForTask('2026-10-20', changed, tzJakarta)).toEqual({
      kind: 'at',
      atMs: waktu('2026-10-19T11:30:00+07:00'),
    });
  });

  it('pada tepat 09.00 H-1 jadwal reguler sudah dianggap terlewati sehingga memakai jeda alternatif', () => {
    const changed = waktu('2026-10-18T09:00:00+07:00');
    expect(planForTask('2026-10-19', changed, tzJakarta)).toEqual({
      kind: 'at',
      atMs: waktu('2026-10-18T10:00:00+07:00'),
    });
  });

  it('jeda satu jam tetap berlaku sampai menjelang tengah malam', () => {
    const changed = waktu('2026-10-19T23:30:00+07:00');
    expect(planForTask('2026-10-20', changed, tzJakarta)).toEqual({
      kind: 'at',
      atMs: waktu('2026-10-20T00:30:00+07:00'),
    });
  });

  it('jeda yang melewati batas tenggat menjadi pengingat terlewat segera', () => {
    const changed = waktu('2026-10-20T23:30:00+07:00');
    expect(planForTask('2026-10-20', changed, tzJakarta)).toEqual({ kind: 'immediate' });
  });

  it('tenggat yang sudah terlewat langsung menjadi pengingat segera', () => {
    const changed = waktu('2026-10-20T08:00:00+07:00');
    expect(planForTask('2026-10-18', changed, tzJakarta)).toEqual({ kind: 'immediate' });
  });

  it('pengingat reguler memakai offset lokal pada zona DST', () => {
    const newYork = createIanaTimeZone('America/New_York');
    // H-1 8 Maret 2026 pukul 09.00 waktu lokal (setelah transisi DST).
    const changed = waktu('2026-03-07T12:00:00Z');
    expect(planForTask('2026-03-09', changed, newYork)).toEqual({
      kind: 'at',
      atMs: waktu('2026-03-08T13:00:00Z'),
    });
  });
});

describe('tunda (snooze) dibatasi batas tenggat', () => {
  it('tunda satu dan dua jam tersedia saat masih pagi', () => {
    const due = '2026-10-20';
    const now = waktu('2026-10-19T10:00:00+07:00');
    expect(canSnooze(due, now, 1, tzJakarta)).toBe(true);
    expect(canSnooze(due, now, 2, tzJakarta)).toBe(true);
    expect(snoozeOptions(due, now, tzJakarta)).toEqual([1, 2]);
  });

  it('tunda dua jam gugur lebih dulu daripada satu jam', () => {
    const now = waktu('2026-10-20T22:30:00+07:00');
    expect(canSnooze('2026-10-20', now, 1, tzJakarta)).toBe(true);
    expect(canSnooze('2026-10-20', now, 2, tzJakarta)).toBe(false);
    expect(snoozeOptions('2026-10-20', now, tzJakarta)).toEqual([1]);
  });

  it('tunda tetap berlaku sampai tepat sebelum batas, dan gugur tepat di batas', () => {
    const due = '2026-10-20';
    expect(canSnooze(due, waktu('2026-10-20T22:59:00+07:00'), 1, tzJakarta)).toBe(true);
    expect(canSnooze(due, waktu('2026-10-20T23:00:00+07:00'), 1, tzJakarta)).toBe(false);
  });

  it('tugas terlambat atau tanpa tenggat tidak bisa ditunda', () => {
    const now = waktu('2026-10-19T08:00:00+07:00');
    expect(canSnooze('2026-10-18', now, 1, tzJakarta)).toBe(false);
    expect(canSnooze('2026-10-18', now, 2, tzJakarta)).toBe(false);
    expect(snoozeOptions('2026-10-18', now, tzJakarta)).toEqual([]);
    expect(snoozeOptions(null, now, tzJakarta)).toEqual([]);
    expect(snoozeOptions('2026-02-30', now, tzJakarta)).toEqual([]);
  });
});

describe('rangkuman dan teks notifikasi', () => {
  it('merangkum maksimal tiga nama lalu jumlah sisanya', () => {
    expect(summarizeTitles([])).toBe('');
    expect(summarizeTitles(['A'])).toBe('A');
    expect(summarizeTitles(['A', 'B'])).toBe('A dan B');
    expect(summarizeTitles(['A', 'B', 'C'])).toBe('A, B, dan C');
    expect(summarizeTitles(['A', 'B', 'C', 'D'])).toBe('A, B, C, dan 1 tugas lainnya');
    expect(summarizeTitles(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C, dan 2 tugas lainnya');
  });

  it('teks notifikasi memuat nama tugas dan tanggal tenggat', () => {
    const tasks = [{ title: 'Tugas kuliah', dueDate: '2026-10-20' }];
    const reguler = composeReminderText(false, tasks);
    expect(reguler.title).toBe('Pengingat Kerjakan Yuk');
    expect(reguler.body).toContain('Tugas kuliah');
    expect(reguler.body).toContain('20 Okt 2026');

    const terlewat = composeReminderText(true, tasks);
    expect(terlewat.title).toBe('Pengingat terlewat');
    expect(terlewat.body).toContain('Tugas kuliah');
  });

  it('beberapa tugas memakai tenggat terdekat dan mengabaikan tugas tanpa tenggat', () => {
    const result = composeReminderText(false, [
      { title: 'A', dueDate: '2026-10-22' },
      { title: 'B', dueDate: '2026-10-21' },
      { title: 'C', dueDate: null },
    ]);
    expect(result.body).toContain('21 Okt 2026');
    expect(result.body).toContain('A, B, dan C');
  });
});

describe('planTick — keadaan runtime pengingat', () => {
  const now = waktu('2026-10-20T10:00:00+07:00');

  it('pengingat terkirim tidak dikirim ulang pada tick berikutnya', () => {
    const tasks = [tugas('a', '2026-10-19')];
    const runtime = createSchedulerRuntime();

    const first = planTick(tasks, runtime, now, tzJakarta);
    expect(first.deliveries).toHaveLength(1);
    expect(first.deliveries[0]?.missed).toBe(true);
    expect(first.runtimeChanged).toBe(true);
    expect(runtime.taskStates.get('a')?.deliveredAt).toBe(now);
    expect(runtime.taskStates.get('a')?.nextAt).toBeNull();
    expect(runtime.pendingPanel).toContain('a');

    // Regresi: nextAt kosong setelah dikirim tidak boleh dijadwalkan ulang.
    const second = planTick(tasks, runtime, now + 60_000, tzJakarta);
    expect(second.deliveries).toEqual([]);
    expect(second.runtimeChanged).toBe(false);
    expect(runtime.pendingPanel).toEqual(['a']);
  });

  it('tugas terlambat tanpa keadaan runtime memicu satu pengingat', () => {
    const tasks = [tugas('a', '2026-10-17')];
    const runtime = createSchedulerRuntime();
    const outcome = planTick(tasks, runtime, now, tzJakarta);
    expect(outcome.deliveries).toHaveLength(1);
    expect(outcome.deliveries[0]?.missed).toBe(true);
    expect(runtime.taskStates.get('a')?.deliveredAt).toBe(now);
  });

  it('tugas masa depan dijadwalkan tetapi belum dikirim', () => {
    const tasks = [tugas('a', '2026-10-30')];
    const runtime = createSchedulerRuntime();
    const outcome = planTick(tasks, runtime, now, tzJakarta);
    expect(outcome.deliveries).toEqual([]);
    const harapan = waktu('2026-10-29T09:00:00+07:00');
    expect(runtime.taskStates.get('a')?.nextAt).toBe(harapan);
    expect(nextAlarmAt(runtime)).toBe(harapan);
  });

  it('tugas selesai tidak dijadwalkan dan keadaannya dipangkas', () => {
    const selesai = tugas('a', '2026-10-19', 'completed');
    const runtime = createSchedulerRuntime();
    runtime.taskStates.set('a', { nextAt: now, snoozeUntil: null, deliveredAt: null });
    runtime.pendingPanel.push('a');

    const outcome = planTick([selesai], runtime, now, tzJakarta);
    expect(outcome.deliveries).toEqual([]);
    expect(outcome.runtimeChanged).toBe(true);
    expect(runtime.taskStates.size).toBe(0);
    expect(runtime.pendingPanel).toEqual([]);
  });

  it('tugas yang dihapus dibersihkan dari keadaan dan panel', () => {
    const aktif = tugas('a', '2026-10-30');
    const runtime = createSchedulerRuntime();
    runtime.taskStates.set('a', { nextAt: now + HOUR_MS, snoozeUntil: null, deliveredAt: null });
    runtime.taskStates.set('hilang', { nextAt: now + HOUR_MS, snoozeUntil: null, deliveredAt: null });
    runtime.pendingPanel.push('a', 'hilang');

    const outcome = planTick([aktif], runtime, now, tzJakarta);
    expect(outcome.runtimeChanged).toBe(true);
    expect(runtime.taskStates.has('hilang')).toBe(false);
    expect(runtime.taskStates.has('a')).toBe(true);
    expect(runtime.pendingPanel).toEqual(['a']);

    clearTaskState(runtime, 'a');
    expect(runtime.taskStates.has('a')).toBe(false);
    expect(runtime.pendingPanel).toEqual([]);
  });

  it('pengingat yang ditunda menunggu waktunya lalu terkirim sekali saja', () => {
    const tasks = [tugas('a', '2026-10-22')];
    const runtime = createSchedulerRuntime();
    const target = now + HOUR_MS;
    runtime.taskStates.set('a', {
      nextAt: target,
      snoozeUntil: target,
      deliveredAt: now,
    });

    const sebelum = planTick(tasks, runtime, now, tzJakarta);
    expect(sebelum.deliveries).toEqual([]);

    const sesudah = planTick(tasks, runtime, target + 5_000, tzJakarta);
    expect(sesudah.deliveries).toHaveLength(1);
    expect(sesudah.deliveries[0]?.missed).toBe(false);

    const berikutnya = planTick(tasks, runtime, target + 5 * 60_000, tzJakarta);
    expect(berikutnya.deliveries).toEqual([]);
  });

  it('tugas tanpa tenggat tidak pernah mendapat keadaan atau pengingat', () => {
    const tasks = [tugas('tanpa', null)];
    const runtime = createSchedulerRuntime();
    const outcome = planTick(tasks, runtime, now, tzJakarta);
    expect(outcome.deliveries).toEqual([]);
    expect(outcome.runtimeChanged).toBe(false);
    expect(runtime.taskStates.size).toBe(0);
  });

  it('pergeseran hari lokal mengubah penanda terlambat tanpa bergantung UTC', () => {
    const instan = waktu('2026-10-20T17:30:00Z'); // 2026-10-21 00.30 WIB
    const tasks = [tugas('a', '2026-10-20')];

    const runtimeJakarta = createSchedulerRuntime();
    runtimeJakarta.taskStates.set('a', { nextAt: instan, snoozeUntil: null, deliveredAt: null });
    const hasilJakarta = planTick(tasks, runtimeJakarta, instan, tzJakarta);
    expect(hasilJakarta.deliveries[0]?.missed).toBe(true);

    const runtimeUtc = createSchedulerRuntime();
    runtimeUtc.taskStates.set('a', { nextAt: instan, snoozeUntil: null, deliveredAt: null });
    const hasilUtc = planTick(tasks, runtimeUtc, instan, tzUtc);
    expect(hasilUtc.deliveries[0]?.missed).toBe(false);
  });

  it('beberapa pengingat terlewat dirangkum dengan maksimal tiga nama', () => {
    const tasks = [
      tugasBerjudul('a', 'A', '2026-10-19'),
      tugasBerjudul('b', 'B', '2026-10-18'),
      tugasBerjudul('c', 'C', '2026-10-17'),
      tugasBerjudul('d', 'D', '2026-10-19'),
    ];
    const runtime = createSchedulerRuntime();
    const outcome = planTick(tasks, runtime, now, tzJakarta);
    expect(outcome.deliveries).toHaveLength(4);
    expect(outcome.deliveries.every((delivery) => delivery.missed)).toBe(true);
    expect(runtime.pendingPanel).toEqual(['a', 'b', 'c', 'd']);

    const teks = composeReminderText(
      true,
      outcome.deliveries.map((delivery) => ({
        title: delivery.title,
        dueDate: delivery.dueDate,
      })),
    );
    expect(teks.title).toBe('Pengingat terlewat');
    expect(teks.body).toContain('A, B, C, dan 1 tugas lainnya.');
    expect(teks.body).toContain('17 Okt 2026');
  });
});

describe('recomputeForTask, nextAlarmAt, dan lama tidur', () => {
  const now = waktu('2026-10-20T10:00:00+07:00');

  it('menghitung ulang jadwal saat tenggat dibuat atau diubah', () => {
    const runtime = createSchedulerRuntime();

    recomputeForTask(runtime, tugas('a', '2026-10-30'), now, tzJakarta);
    expect(runtime.taskStates.get('a')?.nextAt).toBe(waktu('2026-10-29T09:00:00+07:00'));

    recomputeForTask(runtime, tugas('a', '2026-10-21'), now, tzJakarta);
    expect(runtime.taskStates.get('a')?.nextAt).toBe(now + HOUR_MS);
    expect(runtime.taskStates.get('a')?.snoozeUntil).toBeNull();

    recomputeForTask(runtime, tugas('a', '2026-10-19'), now, tzJakarta);
    expect(runtime.taskStates.get('a')?.nextAt).toBe(now);

    recomputeForTask(runtime, tugas('a', null), now, tzJakarta);
    expect(runtime.taskStates.has('a')).toBe(false);
  });

  it('menentukan waktu alarm berikutnya dari seluruh keadaan', () => {
    const runtime = createSchedulerRuntime();
    expect(nextAlarmAt(runtime)).toBeNull();
    expect(nextAlarmDelayMs(runtime, now)).toBe(60_000);

    runtime.taskStates.set('kosong', { nextAt: null, snoozeUntil: null, deliveredAt: null });
    runtime.taskStates.set('b', { nextAt: now + 5_000, snoozeUntil: null, deliveredAt: null });
    runtime.taskStates.set('a', { nextAt: now + 3_000, snoozeUntil: null, deliveredAt: null });
    expect(nextAlarmAt(runtime)).toBe(now + 3_000);
    expect(nextAlarmDelayMs(runtime, now)).toBe(3_000);
  });

  it('membatasi lama tidur antara minimum dan jaring pengaman', () => {
    const runtime = createSchedulerRuntime();
    runtime.taskStates.set('lampau', { nextAt: 1_000, snoozeUntil: null, deliveredAt: null });
    expect(nextAlarmDelayMs(runtime, 2_000)).toBe(50);

    runtime.taskStates.set('lampau', { nextAt: 4_000, snoozeUntil: null, deliveredAt: null });
    expect(nextAlarmDelayMs(runtime, 2_000)).toBe(2_000);

    runtime.taskStates.delete('lampau');
    runtime.taskStates.set('jauh', { nextAt: 2_000 + 10 * HOUR_MS, snoozeUntil: null, deliveredAt: null });
    expect(nextAlarmDelayMs(runtime, 2_000)).toBe(60_000);
  });
});
