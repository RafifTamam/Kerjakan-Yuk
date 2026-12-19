// Daftar kartu tugas aktif (adaptasi ekstensi, perilaku sama dengan desktop).

import { formatDisplayDate, relativeLabel } from '../../../src/core/dates';
import type { Task } from '../../../src/core/types';
import { el } from '../../../src/ui/dom';
import type { TaskDraft } from '../../../src/ui/state';
import { icon } from './icons';

export interface TaskListHandlers {
  onToggleComplete: (task: Task) => void;
  onStartEdit: (task: Task) => void;
  onCancelEdit: () => void;
  onSaveEdit: (task: Task) => void;
  onEditTitleInput: (value: string) => void;
  onOpenDuePicker: (task: Task, anchor: HTMLElement, editing: boolean) => void;
  onDelete: (task: Task) => void;
}

export interface TaskListOptions {
  tasks: Task[];
  today: string;
  editingTaskId: string | null;
  editDraft: TaskDraft;
  handlers: TaskListHandlers;
}

export function renderTaskList(options: TaskListOptions): HTMLElement {
  const container = el('div', { className: 'task-list' });
  if (options.tasks.length === 0) {
    container.append(
      el('div', { className: 'empty-state' }, [
        el('p', { className: 'empty-title', text: 'Belum ada tugas.' }),
        el('p', { className: 'empty-hint', text: 'Tekan “Tambah Tugas” untuk mulai mencatat.' }),
      ]),
    );
    return container;
  }
  for (const task of options.tasks) {
    container.append(renderTaskCard(task, task.id === options.editingTaskId, options));
  }
  return container;
}

function renderDueChip(
  task: Task,
  dueDate: string | null,
  today: string,
  handlers: TaskListHandlers,
  editing: boolean,
): HTMLElement {
  const overdue = dueDate !== null && dueDate < today;
  const label = relativeLabel(dueDate, today);
  const chip = el('button', {
    className: [
      'due-chip',
      dueDate === null ? 'is-empty' : '',
      overdue ? 'is-overdue' : '',
    ]
      .filter(Boolean)
      .join(' '),
    type: 'button',
    title: dueDate === null ? 'Tambahkan tenggat' : 'Ubah tenggat',
    ariaLabel:
      dueDate === null
        ? `Tambahkan tenggat untuk ${task.title}`
        : `Ubah tenggat ${task.title}: ${formatDisplayDate(dueDate)}`,
    focusKey: `due-${task.id}`,
    on: {
      click: () => {
        handlers.onOpenDuePicker(task, chip, editing);
      },
    },
  }, [
    icon('calendar', 13),
    el('span', {
      className: 'due-chip-text',
      text: dueDate === null ? 'Tanpa tenggat' : formatDisplayDate(dueDate),
    }),
    label !== null ? el('span', { className: 'due-chip-relative', text: label }) : null,
  ]);
  return chip;
}

function renderTaskCard(task: Task, editing: boolean, options: TaskListOptions): HTMLElement {
  const { today, handlers, editDraft } = options;
  // Saat mode edit, tampilkan tenggat dari draf tanpa memutasi objek tugas.
  const displayedDueDate = editing ? editDraft.dueDate : task.dueDate;
  const overdue = displayedDueDate !== null && displayedDueDate < today;
  const cardClass = ['task-card', editing ? 'is-editing' : '', overdue ? 'is-overdue' : '']
    .filter(Boolean)
    .join(' ');

  const completeButton = el('button', {
    className: 'card-check',
    type: 'button',
    title: 'Tandai selesai',
    ariaLabel: `Tandai selesai: ${task.title}`,
    on: { click: () => handlers.onToggleComplete(task) },
  }, [icon('check', 14)]);

  if (editing) {
    const titleInput = el('input', {
      className: 'text-input edit-input',
      type: 'text',
      value: editDraft.title,
      focusKey: `edit-title-${task.id}`,
      ariaLabel: 'Ubah nama tugas',
      placeholder: 'Nama tugas',
      on: {
        input: () => {
          handlers.onEditTitleInput(titleInput.value);
        },
        keydown: (event) => {
          const key = (event as KeyboardEvent).key;
          if (key === 'Enter') {
            event.preventDefault();
            handlers.onSaveEdit(task);
          } else if (key === 'Escape') {
            event.preventDefault();
            handlers.onCancelEdit();
          }
        },
      },
    });

    return el('article', { className: cardClass, data: { taskId: task.id } }, [
      el('div', { className: 'card-main' }, [
        completeButton,
        el('div', { className: 'card-body' }, [
          titleInput,
          renderDueChip(task, displayedDueDate, today, handlers, true),
          editDraft.error !== null ? el('p', { className: 'form-error', role: 'alert', text: editDraft.error }) : null,
        ]),
        el('div', { className: 'card-actions is-visible' }, [
          el('button', {
            className: 'btn-icon is-confirm',
            type: 'button',
            title: 'Simpan perubahan',
            ariaLabel: 'Simpan perubahan',
            focusKey: `edit-save-${task.id}`,
            on: { click: () => handlers.onSaveEdit(task) },
          }, [icon('check', 15)]),
          el('button', {
            className: 'btn-icon',
            type: 'button',
            title: 'Batalkan perubahan',
            ariaLabel: 'Batalkan perubahan',
            on: { click: () => handlers.onCancelEdit() },
          }, [icon('close', 15)]),
        ]),
      ]),
    ]);
  }

  return el('article', { className: cardClass, data: { taskId: task.id } }, [
    el('div', { className: 'card-main' }, [
      completeButton,
      el('div', { className: 'card-body' }, [
        el('p', { className: 'card-title', text: task.title }),
        renderDueChip(task, displayedDueDate, today, handlers, false),
      ]),
    ]),
    el('div', { className: 'card-actions' }, [
      el('button', {
        className: 'btn-icon',
        type: 'button',
        title: 'Ubah nama tugas',
        ariaLabel: `Ubah nama tugas: ${task.title}`,
        on: { click: () => handlers.onStartEdit(task) },
      }, [icon('edit', 15)]),
      el('button', {
        className: 'btn-icon is-danger',
        type: 'button',
        title: 'Hapus tugas',
        ariaLabel: `Hapus tugas: ${task.title}`,
        on: { click: () => handlers.onDelete(task) },
      }, [icon('trash', 15)]),
    ]),
  ]);
}
