import { describe, expect, it } from 'vitest';
import type { Task } from '../../../src/core/types';
import {
  buildExportPayload,
  MAX_IMPORT_BYTES,
  parseImportJson,
  parseTask,
  parseTasksDoc,
  timestampMillis,
} from './taskSchema';

const tugasAktif: Task = {
  id: 'satu',
  title: 'Tugas uji',
  dueDate: '2028-02-29',
  createdAt: '2026-11-30T09:00:00+07:00',
  completedAt: null,
  status: 'active',
};

function dokumenEkspor(tasks: unknown[], exportedAt: unknown = '2026-11-30T10:00:00Z'): string {
  return JSON.stringify({ schemaVersion: 1, exportedAt, tasks });
}

function dokumenTasks(tasks: unknown[]): string {
  return JSON.stringify({ schemaVersion: 1, tasks });
}

function satuTugas(tambahan: Record<string, unknown>): string {
  return dokumenTasks([{ ...tugasAktif, ...tambahan }]);
}

describe('parseImportJson — dua format impor', () => {
  it('menerima format ekspor desktop dan menghitung pratinjau aktif vs History', () => {
    const selesai: Task = {
      id: 'dua',
      title: 'Sudah selesai',
      dueDate: null,
      createdAt: '2026-11-29T08:00:00Z',
      completedAt: '2026-11-29T09:00:00Z',
      status: 'completed',
    };
    const result = parseImportJson(dokumenEkspor([tugasAktif, selesai]));
    expect(result.tasks).toEqual([tugasAktif, selesai]);
    expect(result.preview).toEqual({ activeCount: 1, historyCount: 1 });
  });

  it('menerima format tasks.json desktop tanpa exportedAt dan mengisi field opsional', () => {
    const result = parseImportJson(
      dokumenTasks([
        {
          id: 'dua',
          title: 'Tanpa tenggat',
          createdAt: '2026-11-30T09:00:00+07:00',
          status: 'active',
        },
      ]),
    );
    expect(result.tasks).toEqual([
      {
        id: 'dua',
        title: 'Tanpa tenggat',
        dueDate: null,
        createdAt: '2026-11-30T09:00:00+07:00',
        completedAt: null,
        status: 'active',
      },
    ]);
    expect(result.preview).toEqual({ activeCount: 1, historyCount: 0 });
  });

  it('menolak exportedAt yang ada tetapi tidak valid', () => {
    expect(() => parseImportJson(dokumenEkspor([], 'bukan-timestamp'))).toThrow(/exportedAt/);
    expect(() => parseImportJson(dokumenEkspor([], null))).toThrow(/exportedAt/);
    expect(() => parseImportJson(dokumenEkspor([], 123))).toThrow(/exportedAt/);
    expect(() => parseImportJson(dokumenEkspor([], '2026-11-30T10:00:00'))).toThrow(/exportedAt/);
  });

  it.each([
    ['JSON rusak', '{ rusak'],
    ['akar array', '[]'],
    ['akar null', 'null'],
    ['schemaVersion hilang', '{"tasks":[]}'],
    ['schemaVersion string', '{"schemaVersion":"1","tasks":[]}'],
    ['schemaVersion pecahan', '{"schemaVersion":1.5,"tasks":[]}'],
    ['schemaVersion asing', '{"schemaVersion":2,"tasks":[]}'],
    ['tasks hilang', '{"schemaVersion":1}'],
    ['tasks bukan array', '{"schemaVersion":1,"tasks":{}}'],
  ])('menolak %s', (_label, content) => {
    expect(() => parseImportJson(content)).toThrow();
  });

  it('menolak ID ganda', () => {
    expect(() => parseImportJson(dokumenTasks([tugasAktif, tugasAktif]))).toThrow(/ganda/i);
  });
});

describe('parseTask — validasi setara backend Rust', () => {
  it('memangkas judul dan menolak judul kosong', () => {
    const parsed = parseTask({ ...tugasAktif, title: '  Belajar  ' });
    expect(parsed.title).toBe('Belajar');
    expect(() => parseTask({ ...tugasAktif, title: '   ' })).toThrow(/kosong/i);
    expect(() => parseTask({ ...tugasAktif, title: 123 })).toThrow(/teks/i);
  });

  it('mengukur batas judul dari 200 karakter Unicode setelah trim', () => {
    const pas = parseTask({ ...tugasAktif, title: `  ${'😀'.repeat(200)}  ` });
    expect(Array.from(pas.title)).toHaveLength(200);
    expect(() => parseTask({ ...tugasAktif, title: ` ${'😀'.repeat(201)} ` })).toThrow(/200/);
    expect(() => parseTask({ ...tugasAktif, title: 'a'.repeat(201) })).toThrow(/200/);
  });

  it('memvalidasi ID wajib, unik, dan maksimal 64 byte UTF-8', () => {
    expect(parseTask({ ...tugasAktif, id: 'a'.repeat(64) }).id).toHaveLength(64);
    expect(() => parseTask({ ...tugasAktif, id: 'a'.repeat(65) })).toThrow(/64 byte/);
    expect(() => parseTask({ ...tugasAktif, id: 'é'.repeat(33) })).toThrow(/64 byte/);
    expect(() => parseTask({ ...tugasAktif, id: '😀'.repeat(17) })).toThrow(/64 byte/);
    expect(parseTask({ ...tugasAktif, id: 'é'.repeat(32) }).id).toHaveLength(32);
    expect(() => parseTask({ ...tugasAktif, id: ' ' })).toThrow(/kosong/i);
    expect(() => parseTask({ ...tugasAktif, id: 7 })).toThrow(/teks/i);
  });

  it.each([
    ['tanggal tidak nyata', '2026-02-29'],
    ['tanggal 31 April', '2026-04-31'],
    ['format miring', '2026/10/20'],
    ['timestamp UTC', '2026-10-20T00:00:00Z'],
    ['timestamp dengan offset', '2026-10-20T07:00:00+07:00'],
  ])('menolak dueDate: %s', (_label, dueDate) => {
    expect(() => parseImportJson(satuTugas({ dueDate }))).toThrow(/tenggat/i);
  });

  it('menerima dueDate kabisat valid dan null', () => {
    expect(parseTask({ ...tugasAktif, dueDate: '2028-02-29' }).dueDate).toBe('2028-02-29');
    expect(parseTask({ ...tugasAktif, dueDate: null }).dueDate).toBeNull();
  });

  it('memvalidasi timestamp RFC 3339 created/completed', () => {
    expect(timestampMillis('2026-11-30T09:00:00Z')).toBe(Date.parse('2026-11-30T09:00:00Z'));
    expect(timestampMillis('2026-11-30T09:00:00+07:00')).toBe(Date.parse('2026-11-30T02:00:00Z'));
    expect(timestampMillis('2026-11-30T09:00:60Z')).toBe(Date.parse('2026-11-30T09:01:00Z'));
    expect(() => parseImportJson(satuTugas({ createdAt: '2026-11-30T09:00:00' }))).toThrow(
      /pembuatan/i,
    );
    expect(() => parseImportJson(satuTugas({ createdAt: '2026-02-30T09:00:00Z' }))).toThrow(
      /pembuatan/i,
    );
    expect(() => parseImportJson(satuTugas({ createdAt: '2026-11-30T24:00:00Z' }))).toThrow(
      /pembuatan/i,
    );
    expect(() => parseImportJson(satuTugas({ createdAt: '2026-11-30T09:00:00+24:00' }))).toThrow(
      /pembuatan/i,
    );
  });

  it('menjaga invarian status active dan completed', () => {
    expect(() =>
      parseImportJson(satuTugas({ completedAt: tugasAktif.createdAt })),
    ).toThrow(/aktif.*selesai/i);
    expect(() =>
      parseImportJson(satuTugas({ status: 'completed', completedAt: null })),
    ).toThrow(/waktu penyelesaian/i);
    expect(() =>
      parseImportJson(satuTugas({ status: 'completed', completedAt: 'bukan-waktu' })),
    ).toThrow(/penyelesaian/i);
    expect(() =>
      parseImportJson(satuTugas({ status: 'deleted' })),
    ).toThrow(/status/i);
    const selesai = parseTask({
      ...tugasAktif,
      status: 'completed',
      completedAt: '2026-11-30T03:00:00Z',
    });
    expect(selesai.status).toBe('completed');
  });

  it('menolak berkas impor yang melebihi batas 8 MB', () => {
    const valid = dokumenTasks([tugasAktif]);
    const validBytes = new TextEncoder().encode(valid).byteLength;
    const tepatBatas = valid + ' '.repeat(MAX_IMPORT_BYTES - validBytes);
    expect(new TextEncoder().encode(tepatBatas).byteLength).toBe(MAX_IMPORT_BYTES);
    expect(parseImportJson(tepatBatas).tasks).toHaveLength(1);
    expect(() => parseImportJson(`${tepatBatas} `)).toThrow(/terlalu besar/i);
  });
});

describe('parseTasksDoc — dokumen penyimpanan lokal ekstensi', () => {
  it('menerima objek schemaVersion 1 dan menolak duplikat atau versi asing', () => {
    expect(parseTasksDoc({ schemaVersion: 1, tasks: [tugasAktif] })).toEqual([tugasAktif]);
    expect(() => parseTasksDoc({ schemaVersion: 1, tasks: [tugasAktif, tugasAktif] })).toThrow(
      /ganda/i,
    );
    expect(() => parseTasksDoc({ schemaVersion: 2, tasks: [] })).toThrow(/tidak didukung/i);
    expect(() => parseTasksDoc({ schemaVersion: 1 })).toThrow(/tasks/i);
    expect(() => parseTasksDoc('bukan objek')).toThrow(/objek/i);
  });
});

describe('buildExportPayload', () => {
  it('membentuk payload ekspor valid yang dapat diimpor kembali', () => {
    const payload = buildExportPayload(
      [tugasAktif],
      '2026-11-30T10:00:00Z',
    );
    expect(payload).toEqual({
      schemaVersion: 1,
      exportedAt: '2026-11-30T10:00:00Z',
      tasks: [tugasAktif],
    });
    const reimport = parseImportJson(JSON.stringify(payload));
    expect(reimport.tasks).toEqual([tugasAktif]);
    expect(reimport.preview).toEqual({ activeCount: 1, historyCount: 0 });
  });

  it('menolak waktu ekspor tidak valid dan daftar tugas tidak valid', () => {
    expect(() => buildExportPayload([], 'bukan-waktu')).toThrow(/ekspor/i);
    expect(() => buildExportPayload([tugasAktif, tugasAktif], '2026-11-30T10:00:00Z')).toThrow(
      /ganda/i,
    );
  });
});
