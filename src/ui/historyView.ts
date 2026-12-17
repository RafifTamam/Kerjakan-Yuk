// Tampilan History tugas selesai (PRD 8.5, F-07).

import { formatDateTimeDisplay, formatDisplayDate } from '../core/dates';
import type { Task } from '../core/types';
import { el } from './dom';
import { icon } from './icons';

export interface HistoryViewHandlers {
  onBack: () => void;
  onRestore: (task: Task) => void;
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
          ]),
          el('button', {
            className: 'btn btn-ghost btn-restore',
            type: 'button',
            title: 'Kembalikan tugas ke daftar aktif',
            on: { click: () => handlers.onRestore(task) },
          }, [icon('restore', 14), el('span', { text: 'Pulihkan' })]),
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
    ]),
    list,
  ]);
}
