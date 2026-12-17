// Panel pengingat di dalam aplikasi (PRD F-13).
//
// Dibuka ketika pengguna mengeklik toast notifikasi Windows. Setiap tugas
// dapat ditunda secara terpisah (1 jam / 2 jam) selama opsi tersebut masih
// memenuhi syarat. Tugas yang sudah terlambat tidak menyediakan opsi tunda.

import { formatDisplayDate, relativeLabel, todayDateString } from '../core/dates';
import type { ReminderItem } from '../core/types';
import { el } from './dom';
import { icon } from './icons';

export interface ReminderPanelHandlers {
  onSnooze: (taskId: string, hours: number) => void;
  onToggleSnoozeMenu: (taskId: string) => void;
  onClose: () => void;
}

export interface ReminderPanelOptions {
  items: ReminderItem[];
  expandedTaskId: string | null;
  handlers: ReminderPanelHandlers;
}

function renderItem(
  item: ReminderItem,
  expanded: boolean,
  handlers: ReminderPanelHandlers,
  today: string,
): HTMLElement {
  const label = relativeLabel(item.dueDate, today);
  const dueText =
    item.dueDate === null ? 'Tanpa tenggat' : `Tenggat ${formatDisplayDate(item.dueDate)}`;

  const footerNode = item.overdue
    ? el('p', { className: 'reminder-note is-late', text: 'Sudah terlambat — tidak bisa ditunda.' })
    : item.snoozeOptions.length === 0
      ? el('p', {
          className: 'reminder-note',
          text: 'Terlalu dekat dengan tenggat — tidak bisa ditunda.',
        })
      : expanded
        ? el('div', { className: 'snooze-options' }, [
            el('span', { className: 'snooze-label', text: 'Tunda:' }),
            ...item.snoozeOptions.map((hours) =>
              el('button', {
                className: 'btn btn-ghost snooze-choice',
                type: 'button',
                text: `${hours} jam`,
                on: { click: () => handlers.onSnooze(item.taskId, hours) },
              }),
            ),
            el('button', {
              className: 'btn-link',
              type: 'button',
              text: 'Batal',
              on: { click: () => handlers.onToggleSnoozeMenu(item.taskId) },
            }),
          ])
        : el('button', {
            className: 'btn btn-ghost snooze-open',
            type: 'button',
            title: 'Tunda pengingat',
            on: { click: () => handlers.onToggleSnoozeMenu(item.taskId) },
          }, [icon('clock', 14), el('span', { text: 'Tunda' })]);

  return el('div', { className: 'reminder-item', data: { taskId: item.taskId } }, [
    el('p', { className: 'reminder-title', text: item.title }),
    el('p', { className: 'reminder-due' }, [
      el('span', { text: dueText }),
      label !== null ? el('span', { className: 'reminder-relative', text: ` · ${label}` }) : null,
    ]),
    footerNode,
  ]);
}

export function renderReminderPanel(options: ReminderPanelOptions): HTMLElement {
  const today = todayDateString();
  const { items, expandedTaskId, handlers } = options;
  return el('div', { className: 'panel-overlay' }, [
    el('div', { className: 'panel reminder-panel', role: 'dialog' }, [
      el('header', { className: 'panel-header' }, [
        el('h2', { className: 'panel-title', text: 'Pengingat' }),
        el('button', {
          className: 'btn-icon',
          type: 'button',
          title: 'Tutup panel pengingat',
          ariaLabel: 'Tutup panel pengingat',
          on: { click: () => handlers.onClose() },
        }, [icon('close', 16)]),
      ]),
      el(
        'div',
        { className: 'panel-body' },
        items.length === 0
          ? [el('p', { className: 'settings-hint', text: 'Tidak ada pengingat aktif saat ini.' })]
          : items.map((item) => renderItem(item, item.taskId === expandedTaskId, handlers, today)),
      ),
      el('footer', { className: 'panel-footer' }, [
        el('button', {
          className: 'btn btn-ghost',
          type: 'button',
          text: 'Tutup',
          on: { click: () => handlers.onClose() },
        }),
      ]),
    ]),
  ]);
}
