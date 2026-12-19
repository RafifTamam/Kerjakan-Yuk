// Form tambah tugas inline (adaptasi ekstensi, perilaku sama dengan desktop).

import { formatDisplayDate } from '../../../src/core/dates';
import { el } from '../../../src/ui/dom';
import type { TaskDraft } from '../../../src/ui/state';
import { icon } from './icons';

export interface AddFormHandlers {
  onTitleInput: (value: string) => void;
  onOpenDuePicker: (anchor: HTMLElement) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export interface AddFormOptions {
  draft: TaskDraft;
  today: string;
  handlers: AddFormHandlers;
}

export function renderAddForm(options: AddFormOptions): HTMLElement {
  const { draft, today, handlers } = options;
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
      keydown: (event) => {
        if ((event as KeyboardEvent).key === 'Escape') {
          event.preventDefault();
          handlers.onCancel();
        }
      },
    },
  });
  titleInput.autocomplete = 'off';

  const dueButton = el('button', {
    className: draft.dueDate !== null ? 'due-picker has-date' : 'due-picker',
    type: 'button',
    focusKey: 'add-form-due',
    title: 'Pilih tenggat',
    ariaLabel: 'Pilih tenggat',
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
