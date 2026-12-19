// Panel pengingat di dalam ekstensi (adaptasi ekstensi).
//
// Dibuka saat service worker meminta (klik notifikasi) atau lewat indikator
// pengingat di header. Setiap tugas dapat ditunda sesuai opsi yang masih
// memenuhi syarat, ditandai selesai, atau diabaikan. Pesan kegagalan notifikasi
// terakhir ditampilkan bila ada.

import { formatDisplayDate, relativeLabel } from '../../../src/core/dates';
import type { ReminderItem } from '../../../src/core/types';
import { el } from '../../../src/ui/dom';
import { icon } from './icons';

export interface ReminderPanelHandlers {
  onSnooze: (taskId: string, hours: 1 | 2) => void;
  onToggleSnoozeMenu: (taskId: string) => void;
  onComplete: (taskId: string) => void;
  onDismiss: (taskId: string) => void;
  onClose: () => void;
}

export interface ReminderPanelOptions {
  items: ReminderItem[];
  today: string;
  lastNotifyError: string | null;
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

  const snoozeControl = item.overdue
    ? el('p', { className: 'reminder-note is-late', text: 'Sudah terlambat — tidak bisa ditunda.' })
    : item.snoozeOptions.length === 0
      ? el('p', {
          className: 'reminder-note',
          text: 'Terlalu dekat dengan tenggat — tidak bisa ditunda.',
        })
      : expanded
        ? el('div', { className: 'snooze-options' }, [
            el('span', { className: 'snooze-label', text: 'Tunda:' }),
            ...item.snoozeOptions
              .filter((hours): hours is 1 | 2 => hours === 1 || hours === 2)
              .map((hours) =>
                el('button', {
                  className: 'btn btn-ghost snooze-choice',
                  type: 'button',
                  text: `${hours} jam`,
                  ariaLabel: `Tunda ${item.title} selama ${hours} jam`,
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
            ariaLabel: `Tunda pengingat: ${item.title}`,
            on: { click: () => handlers.onToggleSnoozeMenu(item.taskId) },
          }, [icon('clock', 14), el('span', { text: 'Tunda' })]);

  const actions: HTMLElement[] = [];
  if (snoozeControl instanceof HTMLButtonElement) actions.push(snoozeControl);

  const actionRow = el('div', { className: 'reminder-actions' }, [
    ...actions,
    el('button', {
      className: 'btn btn-primary reminder-done',
      type: 'button',
      title: 'Tandai tugas selesai',
      ariaLabel: `Tandai selesai: ${item.title}`,
      on: { click: () => handlers.onComplete(item.taskId) },
    }, [icon('check', 14), el('span', { text: 'Tandai selesai' })]),
    el('button', {
      className: 'btn-link reminder-dismiss',
      type: 'button',
      text: 'Abaikan',
      title: 'Abaikan pengingat tanpa menyelesaikan tugas',
      ariaLabel: `Abaikan pengingat: ${item.title}`,
      on: { click: () => handlers.onDismiss(item.taskId) },
    }),
  ]);

  return el('div', { className: 'reminder-item', data: { taskId: item.taskId } }, [
    el('p', { className: 'reminder-title', text: item.title }),
    el('p', { className: 'reminder-due' }, [
      el('span', { text: dueText }),
      label !== null ? el('span', { className: 'reminder-relative', text: ` · ${label}` }) : null,
    ]),
    snoozeControl instanceof HTMLButtonElement ? null : snoozeControl,
    actionRow,
  ]);
}

export function renderReminderPanel(options: ReminderPanelOptions): HTMLElement {
  const { items, today, lastNotifyError, expandedTaskId, handlers } = options;
  const bodyChildren: HTMLElement[] =
    items.length === 0
      ? [el('p', { className: 'settings-hint', text: 'Tidak ada pengingat aktif saat ini.' })]
      : items.map((item) => renderItem(item, item.taskId === expandedTaskId, handlers, today));

  return el('div', { className: 'panel-overlay' }, [
    el('div', {
      className: 'panel reminder-panel',
      role: 'dialog',
      ariaLabel: 'Panel pengingat',
    }, [
      el('header', { className: 'panel-header' }, [
        el('h2', { className: 'panel-title' }, [icon('bell', 16), el('span', { text: 'Pengingat' })]),
        el('button', {
          className: 'btn-icon',
          type: 'button',
          title: 'Tutup panel pengingat',
          ariaLabel: 'Tutup panel pengingat',
          on: { click: () => handlers.onClose() },
        }, [icon('close', 16)]),
      ]),
      lastNotifyError !== null
        ? el('p', {
            className: 'panel-error',
            role: 'alert',
            text: `Percobaan mengirim notifikasi terakhir gagal: ${lastNotifyError}`,
          })
        : null,
      el('div', { className: 'panel-body' }, bodyChildren),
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
