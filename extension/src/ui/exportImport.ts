// Alur ekspor/impor JSON khusus ekstensi.
//
// Ekspor memakai Blob + URL.createObjectURL (tanpa permission downloads).
// Impor memilih berkas lewat input file lokal, memeriksa batas 8 MB sebelum
// dikirim ke service worker, lalu memvalidasi isi memakai parseImportJson agar
// mendukung ekspor ekstensi maupun tasks.json desktop.
import type { ImportTasksSummary } from '../core/protocol';
import {
  MAX_IMPORT_BYTES,
  parseImportJson,
  type ParsedImport,
} from '../core/taskSchema';

export const IMPORT_FILE_ACCEPT = '.json,application/json';

function padTwo(value: number): string {
  return String(value).padStart(2, '0');
}

/** Nama berkas ekspor lokal: kerjakan-yuk-backup-YYYY-MM-DD.json. */
export function formatExportFilename(date: Date): string {
  const year = date.getFullYear();
  const month = padTwo(date.getMonth() + 1);
  const day = padTwo(date.getDate());
  return `kerjakan-yuk-backup-${year}-${month}-${day}.json`;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} byte`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes.toFixed(1)} MB`;
}

/** Melempar error ramah bila ukuran berkas melebihi batas impor 8 MB. */
export function assertImportSize(bytes: number): void {
  if (!Number.isFinite(bytes) || bytes < 0) {
    throw new Error('Ukuran berkas tidak dapat dibaca.');
  }
  if (bytes > MAX_IMPORT_BYTES) {
    throw new Error(
      `Berkas terlalu besar (${formatByteSize(bytes)}). Maksimal ${formatByteSize(MAX_IMPORT_BYTES)}.`,
    );
  }
}

/**
 * Membaca dan memvalidasi isi berkas impor sebelum dikirim ke service worker.
 * Batas 8 MB dihitung dari byte UTF-8, bukan jumlah karakter.
 */
export function previewImportContent(content: string): ParsedImport {
  const byteLength = new TextEncoder().encode(content).byteLength;
  assertImportSize(byteLength);
  return parseImportJson(content);
}

/** Menambahkan pesan ramah untuk kegagalan kuota penyimpanan atau ukuran berkas. */
export function friendlyImportError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/quota|QUOTA_BYTES|storage.*penuh|penyimpanan.*penuh/i.test(message)) {
    return (
      'Penyimpanan ekstensi penuh. Hapus tugas lama atau ekspor cadangan, ' +
      'lalu coba impor lagi. ' +
      `(${message})`
    );
  }
  return message;
}

/** Ringkasan hasil impor yang ditampilkan setelah service worker selesai. */
export function formatImportSummary(summary: ImportTasksSummary): string {
  const lines = [
    `Impor selesai: ${summary.importedTotal} tugas dibaca dari berkas.`,
    `${summary.activeCount} tugas aktif dan ${summary.historyCount} tugas di History.`,
  ];
  if (summary.purgedHistoryCount > 0) {
    lines.push(
      `${summary.purgedHistoryCount} tugas History yang berusia lebih dari 7 hari dibuang otomatis.`,
    );
  }
  return lines.join('\n');
}

/** Ringkasan pratinjau sebelum konfirmasi replace-all. */
export function formatImportPreview(
  preview: ParsedImport['preview'],
  current: { activeCount: number; historyCount: number },
): string {
  return (
    `Berkas valid: ${preview.activeCount} tugas aktif dan ${preview.historyCount} tugas di History.\n\n` +
    `Seluruh data di ekstensi saat ini (${current.activeCount} tugas aktif, ` +
    `${current.historyCount} tugas History) akan DIGANTI seluruhnya. ` +
    'Pengaturan tema dan pengingat tidak berubah.'
  );
}

/** Menyimpan teks JSON sebagai unduhan lokal tanpa permission tambahan. */
export function downloadTextFile(content: string, filename: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  // Beri satu putaran event loop agar unduhan sempat memulai sebelum URL dicabut.
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/** Membaca berkas pilihan pengguna sebagai teks setelah cek ukuran awal. */
export async function readImportFile(file: File): Promise<string> {
  assertImportSize(file.size);
  try {
    return await file.text();
  } catch (error) {
    throw new Error('Berkas tidak dapat dibaca. Pastikan berkas berupa teks JSON.', {
      cause: error,
    });
  }
}

/**
 * Membuka pemilih berkas JSON lokal. Mengembalikan null bila pengguna
 * membatalkan dialog. Tidak ada akses disk otomatis di luar pilihan pengguna.
 */
export function pickJsonFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = IMPORT_FILE_ACCEPT;
    input.style.display = 'none';
    document.body.append(input);
    let settled = false;
    const finish = (file: File | null): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener(
      'change',
      () => {
        finish(input.files?.[0] ?? null);
      },
      { once: true },
    );
    input.addEventListener(
      'cancel',
      () => {
        finish(null);
      },
      { once: true },
    );
    input.click();
  });
}
