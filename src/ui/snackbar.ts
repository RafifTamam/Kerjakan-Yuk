// Snackbar aksi (dipakai untuk Undo penghapusan tugas, PRD F-08).

import { el } from './dom';

export interface SnackbarOptions {
  message: string;
  actionLabel: string;
  onAction: () => void;
  durationMs: number;
}

export class Snackbar {
  private node: HTMLElement | null = null;

  constructor(private readonly host: HTMLElement) {}

  show(options: SnackbarOptions): void {
    this.hide();
    const progress = el('div', { className: 'snackbar-progress' });
    progress.style.animationDuration = `${options.durationMs}ms`;
    const bar = el('div', { className: 'snackbar', role: 'status' }, [
      el('span', { className: 'snackbar-message', text: options.message }),
      el('button', {
        className: 'snackbar-action',
        text: options.actionLabel,
        type: 'button',
        on: {
          click: () => {
            options.onAction();
            this.hide();
          },
        },
      }),
      progress,
    ]);
    this.host.append(bar);
    this.node = bar;
  }

  hide(): void {
    this.node?.remove();
    this.node = null;
  }

  get visible(): boolean {
    return this.node !== null;
  }
}
