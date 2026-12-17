// Titik masuk aplikasi Kerjakan Yuk.
//
// Aksi klik toast Windows ditangani penuh di sisi Rust (handler `on_action`
// terdaftar saat setup plugin), jadi bootstrap di sini cukup memasang jembatan
// peristiwa sebelum frontend_ready() dipanggil (syarat PRD bagian 9 & 10.5).

import './styles/base.css';
import './styles/theme.css';
import './styles/components.css';

import { listen } from '@tauri-apps/api/event';
import { api } from './services/api';
import { isTauri } from './services/runtime';
import { onOpenReminderPanel, onOpenSettings, onStateChanged } from './services/tauriAdapter';
import { App } from './ui/app';
import { el } from './ui/dom';

function showFatalError(message: string): void {
  const root = document.getElementById('app');
  if (!root) return;
  root.replaceChildren(
    el('div', { className: 'fatal-error' }, [
      el('p', { className: 'fatal-title', text: 'Kerjakan Yuk gagal dimuat.' }),
      el('p', { className: 'fatal-message', text: message }),
    ]),
  );
}

function showDesktopOnlyMessage(root: HTMLElement): void {
  root.replaceChildren(
    el('div', { className: 'fatal-error' }, [
      el('p', { className: 'fatal-title', text: 'Kerjakan Yuk hanya berjalan sebagai aplikasi desktop.' }),
      el('p', {
        className: 'fatal-message',
        text: 'Buka aplikasi desktop Windows melalui Tauri, bukan melalui browser.',
      }),
    ]),
  );
}

async function bootstrap(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) throw new Error('Elemen #app tidak ditemukan di dokumen.');
  if (!isTauri()) {
    showDesktopOnlyMessage(root);
    return;
  }
  const app = new App(root);

  // Pasang jembatan native sebelum scheduler desktop diizinkan mulai.
  await onStateChanged((snapshot) => app.applySnapshot(snapshot));
  await onOpenSettings(() => app.showView('settings'));
  await onOpenReminderPanel(() => app.showReminderPanel());

  await app.refresh();
  await app.refreshNotificationStatus();
  await api.frontendReady();

  // Perubahan tema sistem ditangani native, dengan media query sebagai pengaman.
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  media.addEventListener('change', () => app.renderTheme());
  try {
    await listen('tauri://theme-changed', () => app.renderTheme());
  } catch (error) {
    console.error('Tidak dapat mendengarkan perubahan tema sistem:', error);
  }
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  showFatalError(error instanceof Error ? error.message : String(error));
});
