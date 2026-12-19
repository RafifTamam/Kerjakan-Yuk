import { describe, expect, it } from 'vitest';
import { MAX_IMPORT_BYTES } from '../core/taskSchema';
import {
  assertImportSize,
  formatByteSize,
  formatExportFilename,
  formatImportPreview,
  formatImportSummary,
  friendlyImportError,
  previewImportContent,
} from './exportImport';

const tugasAktif = {
  id: 'aktif-1',
  title: 'Tugas aktif',
  dueDate: '2026-10-20',
  createdAt: '2026-10-18T02:00:00.000Z',
  completedAt: null,
  status: 'active',
};

const tugasSelesai = {
  id: 'selesai-1',
  title: 'Tugas selesai',
  dueDate: null,
  createdAt: '2026-10-01T02:00:00.000Z',
  completedAt: '2026-10-17T05:00:00.000Z',
  status: 'completed',
};

describe('formatExportFilename', () => {
  it('memakai tanggal lokal dengan format YYYY-MM-DD', () => {
    expect(formatExportFilename(new Date(2026, 9, 18, 12, 30))).toBe(
      'kerjakan-yuk-backup-2026-10-18.json',
    );
    expect(formatExportFilename(new Date(2027, 0, 5, 0, 1))).toBe(
      'kerjakan-yuk-backup-2027-01-05.json',
    );
  });
});

describe('batas ukuran impor', () => {
  it('memformat ukuran byte menjadi KB/MB yang mudah dibaca', () => {
    expect(formatByteSize(512)).toBe('512 byte');
    expect(formatByteSize(2048)).toBe('2.0 KB');
    expect(formatByteSize(MAX_IMPORT_BYTES)).toBe('8.0 MB');
  });

  it('menolak berkas di atas 8 MB dan menerima tepat 8 MB', () => {
    expect(() => assertImportSize(MAX_IMPORT_BYTES)).not.toThrow();
    expect(() => assertImportSize(MAX_IMPORT_BYTES + 1)).toThrow(/terlalu besar/);
    expect(() => assertImportSize(-1)).toThrow(/tidak dapat dibaca/);
  });

  it('menolak konten yang melebihi batas byte UTF-8', () => {
    const kontenBesar = `{"schemaVersion":1,"tasks":[]}${' '.repeat(MAX_IMPORT_BYTES)}`;
    expect(() => previewImportContent(kontenBesar)).toThrow(/terlalu besar/);
  });
});

describe('previewImportContent', () => {
  it('menerima format ekspor ekstensi dengan exportedAt', () => {
    const content = JSON.stringify({
      schemaVersion: 1,
      exportedAt: '2026-10-18T03:00:00.000Z',
      tasks: [tugasAktif, tugasSelesai],
    });
    const parsed = previewImportContent(content);
    expect(parsed.tasks).toHaveLength(2);
    expect(parsed.preview).toEqual({ activeCount: 1, historyCount: 1 });
  });

  it('menerima tasks.json desktop tanpa exportedAt', () => {
    const content = JSON.stringify({
      schemaVersion: 1,
      tasks: [tugasAktif, tugasSelesai],
    });
    const parsed = previewImportContent(content);
    expect(parsed.preview).toEqual({ activeCount: 1, historyCount: 1 });
  });

  it('menolak JSON tidak valid, versi salah, dan tugas rusak', () => {
    expect(() => previewImportContent('bukan json')).toThrow(/bukan JSON/);
    expect(() =>
      previewImportContent(JSON.stringify({ schemaVersion: 2, tasks: [] })),
    ).toThrow(/tidak didukung/);
    expect(() =>
      previewImportContent(
        JSON.stringify({
          schemaVersion: 1,
          tasks: [{ ...tugasAktif, id: 'x', title: 'x', createdAt: 'bukan-tanggal' }],
        }),
      ),
    ).toThrow(/Tugas ke-1/);
  });
});

describe('format ringkasan dan error impor', () => {
  it('menampilkan ringkasan hasil impor dengan atau tanpa purge History', () => {
    const denganPurge = formatImportSummary({
      importedTotal: 3,
      activeCount: 1,
      historyCount: 1,
      purgedHistoryCount: 1,
    });
    expect(denganPurge).toContain('3 tugas dibaca');
    expect(denganPurge).toContain('1 tugas aktif dan 1 tugas di History');
    expect(denganPurge).toContain('dibuang otomatis');

    const tanpaPurge = formatImportSummary({
      importedTotal: 1,
      activeCount: 1,
      historyCount: 0,
      purgedHistoryCount: 0,
    });
    expect(tanpaPurge).not.toContain('dibuang otomatis');
  });

  it('menegaskan konfirmasi replace-all beserta jumlah data lama', () => {
    const pesan = formatImportPreview(
      { activeCount: 2, historyCount: 1 },
      { activeCount: 4, historyCount: 3 },
    );
    expect(pesan).toContain('2 tugas aktif dan 1 tugas di History');
    expect(pesan).toContain('DIGANTI');
    expect(pesan).toContain('4 tugas aktif, 3 tugas History');
  });

  it('memberi pesan ramah untuk kuota penyimpanan penuh', () => {
    expect(
      friendlyImportError(new Error('QUOTA_BYTES quota exceeded')),
    ).toContain('Penyimpanan ekstensi penuh');
    expect(friendlyImportError(new Error('Berkas bukan JSON yang valid.'))).toBe(
      'Berkas bukan JSON yang valid.',
    );
  });
});
