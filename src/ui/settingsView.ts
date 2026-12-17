// Halaman Pengaturan (PRD 8.6): tema, akses History, ekspor/impor, dan status
// izin notifikasi Windows.

import { THEME_PREFERENCES, themePreferenceLabel } from '../core/theme';
import type { ThemePreference } from '../core/types';
import type { NotificationPermissionStatus } from '../services/notifications';
import { el } from './dom';
import { icon } from './icons';

export interface SettingsHandlers {
  onBack: () => void;
  onThemeChange: (theme: ThemePreference) => void;
  onOpenHistory: () => void;
  onExport: () => void;
  onImport: () => void;
  onRequestPermission: () => void;
  onOpenDataFolder: () => void;
}

export interface SettingsOptions {
  theme: ThemePreference;
  notificationStatus: NotificationPermissionStatus;
  lastNotifyError: string | null;
  handlers: SettingsHandlers;
}

function notificationSection(options: SettingsOptions): HTMLElement {
  const { notificationStatus, lastNotifyError, handlers } = options;
  const rows: (Node | null)[] = [];
  if (notificationStatus === 'granted') {
    rows.push(el('p', { className: 'settings-value is-ok', text: 'Notifikasi Windows aktif.' }));
  } else if (notificationStatus === 'denied') {
    rows.push(
      el('p', {
        className: 'settings-value is-warning',
        text: 'Notifikasi Windows sedang tidak diizinkan, sehingga pengingat tidak dapat muncul.',
      }),
      el('p', {
        className: 'settings-hint',
        text: 'Buka Pengaturan Windows → Sistem → Notifikasi, lalu pastikan Kerjakan Yuk diizinkan.',
      }),
      el('button', {
        className: 'btn btn-ghost',
        type: 'button',
        text: 'Minta izin notifikasi',
        on: { click: () => handlers.onRequestPermission() },
      }),
    );
  } else {
    rows.push(
      el('p', {
        className: 'settings-value is-warning',
        text: 'Status izin notifikasi tidak dapat dibaca.',
      }),
    );
  }
  if (lastNotifyError !== null) {
    rows.push(
      el('p', {
        className: 'settings-hint is-error',
        text: `Percobaan mengirim notifikasi terakhir gagal: ${lastNotifyError}`,
      }),
    );
  }
  return el('section', { className: 'settings-section' }, [
    el('h3', { className: 'settings-heading' }, [icon('bell', 14), el('span', { text: 'Notifikasi' })]),
    ...rows,
  ]);
}

export function renderSettingsView(options: SettingsOptions): HTMLElement {
  const { theme, handlers } = options;

  const themeRows = THEME_PREFERENCES.map((preference) =>
    el('label', { className: 'radio-row' }, [
      el('input', {
        type: 'radio',
        name: 'theme',
        value: preference,
        checked: preference === theme,
        on: { change: () => handlers.onThemeChange(preference) },
      }),
      el('span', { text: themePreferenceLabel(preference) }),
    ]),
  );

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
        el('h3', { className: 'settings-heading', text: 'Tema' }),
        ...themeRows,
      ]),
      el('section', { className: 'settings-section' }, [
        el('h3', { className: 'settings-heading', text: 'History' }),
        el('p', {
          className: 'settings-hint',
          text: 'Tugas selesai disimpan tujuh hari lalu dihapus otomatis.',
        }),
        el('button', {
          className: 'btn btn-ghost',
          type: 'button',
          text: 'Buka History',
          on: { click: () => handlers.onOpenHistory() },
        }),
      ]),
      el('section', { className: 'settings-section' }, [
        el('h3', { className: 'settings-heading', text: 'Data' }),
        el('p', {
          className: 'settings-hint',
          text: 'Data disimpan lokal di komputer Anda. Ekspor membuat salinan JSON; impor mengganti seluruh data tugas.',
        }),
        el('div', { className: 'settings-actions' }, [
          el('button', {
            className: 'btn btn-ghost',
            type: 'button',
            text: 'Ekspor data',
            on: { click: () => handlers.onExport() },
          }),
          el('button', {
            className: 'btn btn-ghost',
            type: 'button',
            text: 'Impor data',
            on: { click: () => handlers.onImport() },
          }),
        ]),
        el('button', {
          className: 'btn-link',
          type: 'button',
          text: 'Buka folder data',
          on: { click: () => handlers.onOpenDataFolder() },
        }),
      ]),
      notificationSection(options),
    ]),
  ]);
}
