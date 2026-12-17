// Alur ekspor dan impor berkas JSON (PRD F-18 & F-19).
//
// Pemilihan dan validasi impor didelegasikan ke adapter runtime aktif.

import { todayDateString } from '../core/dates';
import type { ImportPreview } from '../core/types';
import { api, type ImportSource } from './api';

/** Mengembalikan path berkas ekspor, atau null bila dibatalkan. */
export async function exportTasksFlow(): Promise<string | null> {
  const filename = `kerjakan-yuk-${todayDateString()}.json`;
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({
    title: 'Ekspor data Kerjakan Yuk',
    defaultPath: filename,
    filters: [{ name: 'Berkas JSON', extensions: ['json'] }],
  });
  if (path === null) return null;
  await api.exportTasks(path);
  return path;
}

export interface ImportSelection {
  source: ImportSource;
  preview: ImportPreview;
}

/**
 * Membuka dialog pilih berkas dan memvalidasi isinya tanpa mengubah data.
 * Mengembalikan null bila pengguna membatalkan dialog.
 */
export async function selectImportFile(): Promise<ImportSelection | null> {
  const selected = await api.selectImportFile();
  if (selected === null) return null;
  const preview = await api.previewImport(selected);
  return { source: selected, preview };
}
