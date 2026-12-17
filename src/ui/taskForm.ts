// Form tambah tugas inline (PRD 8.3 & F-01).

import { formatDisplayDate, todayDateString } from '../core/dates';
import { el } from './dom';
import { icon } from './icons';
import type { TaskDraft } from './state';

export interface AddFormHandlers {
  onTitleInput: (value: string) => void;
  onOpenDuePicker: (anchor: HTMLElement) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function renderAddForm(draft: TaskDraft, handlers: AddFormHandlers): HTMLElement {
  const today = todayDateString();
  const titleInput = el('input', {
    className: 'text-input',
    type: 'text',
    placeholder: 'Nama tugas',
    value: draft.title,
    focusKey: 'add-form-title',
    ariaLabel: 'Nama tugas',
    on: {
      input: () => {
        handlers.onTitleInput(titleInput.value);
      },
    },
  });

  const dueButton = el('button', {
    className: draft.dueDate !== null ? 'due-picker has-date' : 'due-picker',
    type: 'button',
    focusKey: 'add-form-due',
    title: 'Pilih tenggat',
    on: {
      click: () => {
        handlers.onOpenDuePicker(dueButton);
      },
    },
  }, [
    icon('calendar', 14),
    el('span', {
      text: draft.dueDate !== null ? `${formatDisplayDate(draft.dueDate)}${draft.dueDate === today ? ' (Hari ini)' : ''}` : 'Pilih tenggat',
    }),
  ]);

  const form = el('form', {
    className: 'task-form',
    on: {
      submit: (event) => {
        event.preventDefault();
        handlers.onSubmit();
      },
    },
  }, [
    el('label', { className: 'field-label', text: 'Tugas baru' }),
    titleInput,
    el('div', { className: 'form-row' }, [dueButton]),
    draft.error !== null ? el('p', { className: 'form-error', role: 'alert', text: draft.error }) : null,
    el('div', { className: 'form-actions' }, [
      el('button', {
        className: 'btn btn-primary',
        type: 'submit',
        text: 'Simpan',
        focusKey: 'add-form-save',
      }),
      el('button', {
        className: 'btn btn-ghost',
        type: 'button',
        text: 'Batal',
        on: { click: () => handlers.onCancel() },
      }),
    ]),
  ]);

  return form;
}
