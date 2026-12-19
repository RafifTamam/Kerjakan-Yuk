// Tampilan History tugas selesai (adaptasi ekstensi).
//
// Menampilkan tugas yang selesai dalam tujuh hari terakhir, dengan aksi
// pulihkan ke daftar aktif, hapus satu item, dan hapus semua (dengan konfirmasi).

import { formatDateTimeDisplay, formatDisplayDate } from '../../../src/core/dates';
import type { Task } from '../../../src/core/types';
import { el } from '../../../src/ui/dom';
import { icon } from './icons';

export interface HistoryViewHandlers {
  onBack: () => void;
  onRestore: (task: Task) => void;
  onDelete: (task: Task) => void;
  onClearAll: () => void;
}

export function renderHistoryView(tasks: Task[], handlers: HistoryViewHandlers): HTMLElement {
  const list = el('div', { className: 'task-list' });
  if (tasks.length === 0) {
    list.append(
      el('div', { className: 'empty-state' }, [
        el('p', { className: 'empty-title', text: 'History masih kosong.' }),
        el('p', { className: 'empty-hint', text: 'Tugas yang selesai muncul di sini selama tujuh hari.' }),
      ]),
    );
  }
  for (const task of tasks) {
    list.append(
      el('article', { className: 'task-card history-card', data: { taskId: task.id } }, [
        el('div', { className: 'card-main' }, [
          el('div', { className: 'card-body' }, [
            el('p', { className: 'card-title is-done', text: task.title }),
            task.dueDate !== null
              ? el('p', { className: 'history-line', text: `Tenggat: ${formatDisplayDate(task.dueDate)}` })
              : el('p', { className: 'history-line', text: 'Tanpa tenggat' }),
            el('p', {
              className: 'history-line is-completed',
              text:
                task.completedAt !== null
                  ? `Diselesaikan ${formatDateTimeDisplay(task.completedAt)}`
                  : 'Diselesaikan',
            }),
            el('div', { className: 'history-actions' }, [
              el('button', {
                className: 'btn btn-ghost btn-restore',
                type: 'button',
                title: 'Kembalikan tugas ke daftar aktif',
                ariaLabel: `Pulihkan tugas: ${task.title}`,
                on: { click: () => handlers.onRestore(task) },
              }, [icon('restore', 14), el('span', { text: 'Pulihkan' })]),
              el('button', {
                className: 'btn-icon is-danger',
                type: 'button',
                title: 'Hapus dari History',
                ariaLabel: `Hapus dari History: ${task.title}`,
                on: { click: () => handlers.onDelete(task) },
              }, [icon('trash', 15)]),
            ]),
          ]),
        ]),
      ]),
    );
  }

  return el('div', { className: 'view view-history' }, [
    el('header', { className: 'view-header' }, [
      el('button', {
        className: 'btn-icon',
        type: 'button',
        title: 'Kembali ke daftar tugas',
        ariaLabel: 'Kembali ke daftar tugas',
        on: { click: () => handlers.onBack() },
      }, [icon('back', 17)]),
      el('h2', { className: 'view-title', text: 'History' }),
      el('div', { className: 'header-spacer' }),
      tasks.length > 0
        ? el('button', {
            className: 'btn-link is-danger',
            type: 'button',
            text: 'Hapus semua',
            title: 'Hapus semua tugas di History',
            on: { click: () => handlers.onClearAll() },
          })
        : null,
    ]),
    list,
  ]);
}
