// Dialog konfirmasi dan informasi di dalam aplikasi.
//
// Menggunakan elemen buatan sendiri agar konsisten dengan tema dan tidak
// bergantung pada dialog OS. Mendukung Esc (batal), Enter (konfirmasi), dan
// penjagaan fokus sederhana (Tab berputar di antara tombol dialog).

import { el } from './dom';

interface DialogSpec {
  title: string;
  message?: string;
  confirmLabel: string;   // label tombol utama
  cancelLabel?: string;   // bila tidak diisi, dialog hanya punya tombol utama
  danger?: boolean;       // tombol utama berwarna merah
}

function openDialog(spec: DialogSpec): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const hasCancel = spec.cancelLabel !== undefined;
    let settled = false;

    const confirmButton = el('button', {
      className: spec.danger === true ? 'btn btn-danger' : 'btn btn-primary',
      text: spec.confirmLabel,
      type: 'button',
      on: { click: () => finish(true) },
    });
    const cancelButton = hasCancel
      ? el('button', {
          className: 'btn btn-ghost',
          text: spec.cancelLabel ?? 'Batal',
          type: 'button',
          on: { click: () => finish(false) },
        })
      : null;

    const overlay = el('div', { className: 'modal-overlay' }, [
      el('div', { className: 'modal', role: 'dialog' }, [
        el('h2', { className: 'modal-title', text: spec.title }),
        spec.message !== undefined ? el('p', { className: 'modal-message', text: spec.message }) : null,
        el('div', { className: 'modal-actions' }, [cancelButton, confirmButton]),
      ]),
    ]);
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', spec.title);

    function finish(value: boolean): void {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(value);
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish(false);
        return;
      }
      if (event.key === 'Enter' && document.activeElement !== cancelButton) {
        event.preventDefault();
        finish(true);
        return;
      }
      if (event.key === 'Tab') {
        if (cancelButton === null) {
          event.preventDefault();
          confirmButton.focus();
          return;
        }
        event.preventDefault();
        const next = document.activeElement === confirmButton ? cancelButton : confirmButton;
        next.focus();
      }
    }

    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) finish(false);
    });
    document.addEventListener('keydown', onKeyDown);
    document.body.append(overlay);
    confirmButton.focus();
  });
}

export interface ConfirmDialogOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
}

export function confirmDialog(options: ConfirmDialogOptions): Promise<boolean> {
  const spec: DialogSpec = {
    title: options.title,
    confirmLabel: options.confirmLabel,
    danger: options.danger,
  };
  if (options.message !== undefined) spec.message = options.message;
  if (options.cancelLabel !== undefined) spec.cancelLabel = options.cancelLabel;
  return openDialog(spec);
}

/** Dialog pemberitahuan satu tombol (mis. hasil impor). */
export function infoDialog(options: { title: string; message: string; okLabel?: string }): Promise<void> {
  return openDialog({
    title: options.title,
    message: options.message,
    confirmLabel: options.okLabel ?? 'Mengerti',
  }).then(() => undefined);
}
