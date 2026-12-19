// Halaman Pengaturan khusus ekstensi Brave.
//
// Sengaja hanya memuat opsi yang relevan untuk ekstensi: tema, toggle
// pengingat H-1, akses History, ekspor/impor JSON (termasuk panduan impor
// tasks.json desktop), dan catatan keterbatasan. Tidak ada autostart,
// always-on-top, close-to-tray, atau "Buka folder data".

import { THEME_PREFERENCES } from '../../../src/core/theme';
import type { ThemePreference } from '../../../src/core/types';
import { el } from '../../../src/ui/dom';
import { icon } from './icons';

export interface SettingsHandlers {
  onBack: () => void;
  onThemeChange: (theme: ThemePreference) => void;
  onRemindersToggle: (enabled: boolean) => void;
  onOpenHistory: () => void;
  onExport: () => void;
  onImport: () => void;
}

export interface SettingsOptions {
  theme: ThemePreference;
  remindersEnabled: boolean;
  lastNotifyError: string | null;
  activeCount: number;
  historyCount: number;
  handlers: SettingsHandlers;
}

const THEME_LABELS: Record<ThemePreference, string> = {
  system: 'Ikuti sistem',
  light: 'Terang',
  dark: 'Gelap',
};

const DESKTOP_TASKS_PATH = '%APPDATA%\\com.kerjakanyuk.desktop\\tasks.json';

function sectionHeading(iconName: string, label: string): HTMLElement {
  return el('h3', { className: 'settings-heading' }, [
    icon(iconName, 14),
    el('span', { text: label }),
  ]);
}

export function renderSettingsView(options: SettingsOptions): HTMLElement {
  const { theme, remindersEnabled, lastNotifyError, activeCount, historyCount, handlers } =
    options;

  const themeRows = THEME_PREFERENCES.map((preference) =>
    el('label', { className: 'radio-row' }, [
      el('input', {
        type: 'radio',
        name: 'theme',
        value: preference,
        checked: preference === theme,
        on: { change: () => handlers.onThemeChange(preference) },
      }),
      el('span', { text: THEME_LABELS[preference] }),
    ]),
  );

  const reminderToggle = el('input', {
    type: 'checkbox',
    checked: remindersEnabled,
    ariaLabel: 'Aktifkan pengingat H-1 pukul 09.00',
    on: {
      change: (event) => {
        const target = event.currentTarget;
        if (target instanceof HTMLInputElement) handlers.onRemindersToggle(target.checked);
      },
    },
  });

  return el('div', { className: 'view view-settings' }, [
    el('header', { className: 'view-header' }, [
      el('button', {
        className: 'btn-icon',
        type: 'button',
        title: 'Kembali ke daftar tugas',
        ariaLabel: 'Kembali ke daftar tugas',
        on: { click: () => handlers.onBack() },
      }, [icon('back', 17)]),
      el('h2', { className: 'view-title', text: 'Pengaturan' }),
    ]),
    el('div', { className: 'settings-scroll' }, [
      el('section', { className: 'settings-section' }, [
        sectionHeading('settings', 'Tema'),
        ...themeRows,
        el('p', {
          className: 'settings-hint',
          text: 'Pilihan “Ikuti sistem” mengikuti tema terang/gelap perangkat Anda.',
        }),
      ]),
      el('section', { className: 'settings-section' }, [
        sectionHeading('bell', 'Pengingat'),
        el('label', { className: 'toggle-row' }, [
          reminderToggle,
          el('span', { text: 'Pengingat H-1 pukul 09.00' }),
        ]),
        el('p', {
          className: 'settings-hint',
          text: 'Saat aktif, ekstensi mengirim pengingat untuk tugas bertenggat pada pukul 09.00 sehari sebelum tenggat, selama Brave berjalan.',
        }),
        lastNotifyError !== null
          ? el('p', {
              className: 'settings-hint is-error',
              role: 'alert',
              text: `Percobaan mengirim notifikasi terakhir gagal: ${lastNotifyError}`,
            })
          : null,
      ]),
      el('section', { className: 'settings-section' }, [
        sectionHeading('history', 'History'),
        el('p', {
          className: 'settings-value',
          text: `${activeCount} tugas aktif dan ${historyCount} tugas di History.`,
        }),
        el('p', {
          className: 'settings-hint',
          text: 'Tugas selesai disimpan tujuh hari lalu dihapus otomatis saat History dibuka.',
        }),
        el('button', {
          className: 'btn btn-ghost',
          type: 'button',
          text: 'Buka History',
          on: { click: () => handlers.onOpenHistory() },
        }),
      ]),
      el('section', { className: 'settings-section' }, [
        sectionHeading('download', 'Data'),
        el('p', {
          className: 'settings-hint',
          text: 'Data disimpan lokal di browser ini. Ekspor membuat cadangan JSON yang diunduh ke folder Unduhan; impor mengganti seluruh data tugas.',
        }),
        el('div', { className: 'settings-actions' }, [
          el('button', {
            className: 'btn btn-ghost',
            type: 'button',
            title: 'Unduh cadangan JSON',
            ariaLabel: 'Ekspor JSON',
            on: { click: () => handlers.onExport() },
          }, [icon('download', 14), el('span', { text: 'Ekspor JSON' })]),
          el('button', {
            className: 'btn btn-ghost',
            type: 'button',
            title: 'Pilih berkas JSON untuk mengganti seluruh data tugas',
            ariaLabel: 'Impor JSON',
            on: { click: () => handlers.onImport() },
          }, [icon('upload', 14), el('span', { text: 'Impor JSON' })]),
        ]),
        el('div', { className: 'import-guide' }, [
          el('p', {
            className: 'settings-hint',
            text: 'Impor mendukung berkas ekspor Kerjakan Yuk dan tasks.json dari versi desktop Windows (format { schemaVersion: 1, tasks }).',
          }),
          el('p', {
            className: 'settings-hint',
            text: 'Di desktop, berkas tasks.json biasanya berada di path berikut (salin manual):',
          }),
          el('code', {
            className: 'settings-path',
            text: DESKTOP_TASKS_PATH,
            title: 'Path berkas data versi desktop',
            ariaLabel: 'Path berkas tasks.json desktop',
          }),
          el('p', {
            className: 'settings-hint',
            text: 'Buka path itu lewat Penjelajah Berkas atau Win+R, lalu pilih berkasnya lewat tombol Impor JSON. Ekstensi tidak membaca disk secara otomatis.',
          }),
        ]),
      ]),
      el('section', { className: 'settings-section settings-note' }, [
        sectionHeading('clock', 'Catatan ekstensi'),
        el('ul', { className: 'limitations-list' }, [
          el('li', {
            text: 'Pengingat hanya aktif selama Brave berjalan. Jika Brave ditutup, pengingat dikirim saat Brave dijalankan kembali.',
          }),
          el('li', {
            text: 'Tidak ada ikon system tray Windows; buka lewat popup toolbar atau Side Panel.',
          }),
          el('li', {
            text: 'Disarankan ekspor JSON secara berkala sebagai cadangan data tugas.',
          }),
        ]),
      ]),
    ]),
  ]);
}
