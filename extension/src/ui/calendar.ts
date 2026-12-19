// Kalender pop-up kecil untuk memilih/mengubah tenggat (adaptasi ekstensi).
//
// Fitur: navigasi bulan, penyorotan hari ini dan tanggal terpilih, tombol
// "Hari ini" dan "Hapus tenggat", dukungan keyboard (panah, Enter, Esc),
// penutupan saat klik di luar. Hanya satu kalender dapat terbuka pada satu waktu.
// "Hari ini" diambil dari snapshot service worker agar konsisten dengan tanggal lokal.

import {
  MONTH_NAMES_ID,
  WEEKDAY_NAMES_SHORT_ID,
  addDays,
  parseDateParts,
  toDateString,
} from '../../../src/core/dates';
import { clearNode, el } from '../../../src/ui/dom';

export interface CalendarOptions {
  selected: string | null;
  allowClear: boolean;
  today: string;
  anchor: HTMLElement;
  onPick: (date: string) => void;
  onClear: () => void;
}

let activeClose: (() => void) | null = null;

export function closeActiveCalendar(): void {
  activeClose?.();
}

export function openCalendar(options: CalendarOptions): void {
  closeActiveCalendar();

  const today = options.today;
  let cursor = options.selected ?? today;
  const cursorParts = parseDateParts(cursor) ?? parseDateParts(today);
  if (!cursorParts) return;
  let visibleYear = cursorParts.year;
  let visibleMonth = cursorParts.month;

  const monthLabel = el('div', { className: 'cal-month-label' });
  const grid = el('div', { className: 'cal-grid' });

  const popup = el('div', { className: 'calendar-popup', role: 'dialog' }, [
    el('div', { className: 'cal-header' }, [
      el('button', {
        className: 'btn-icon cal-nav',
        title: 'Bulan sebelumnya',
        ariaLabel: 'Bulan sebelumnya',
        type: 'button',
        text: '‹',
        on: { click: () => shiftMonth(-1) },
      }),
      monthLabel,
      el('button', {
        className: 'btn-icon cal-nav',
        title: 'Bulan berikutnya',
        ariaLabel: 'Bulan berikutnya',
        type: 'button',
        text: '›',
        on: { click: () => shiftMonth(1) },
      }),
    ]),
    el(
      'div',
      { className: 'cal-weekdays' },
      WEEKDAY_NAMES_SHORT_ID.map((name) => el('span', { className: 'cal-weekday', text: name })),
    ),
    grid,
    el('div', { className: 'cal-footer' }, [
      el('button', {
        className: 'btn-link',
        text: 'Hari ini',
        type: 'button',
        on: { click: () => pick(today) },
      }),
      options.allowClear
        ? el('button', {
            className: 'btn-link',
            text: 'Hapus tenggat',
            type: 'button',
            on: { click: () => finish(true) },
          })
        : null,
    ]),
  ]);
  popup.setAttribute('aria-label', 'Pilih tenggat');
  popup.tabIndex = -1;

  function shiftMonth(delta: number): void {
    const date = new Date(visibleYear, visibleMonth - 1 + delta, 1);
    visibleYear = date.getFullYear();
    visibleMonth = date.getMonth() + 1;
    renderGrid();
  }

  function moveCursor(days: number): void {
    cursor = addDays(cursor, days);
    const parts = parseDateParts(cursor);
    if (parts && (parts.year !== visibleYear || parts.month !== visibleMonth)) {
      visibleYear = parts.year;
      visibleMonth = parts.month;
      renderGrid();
    } else {
      markSelection();
    }
  }

  function pick(date: string): void {
    options.onPick(date);
    finish(false);
  }

  function renderGrid(): void {
    clearNode(grid);
    monthLabel.textContent = `${MONTH_NAMES_ID[visibleMonth - 1] ?? ''} ${visibleYear}`;
    const firstOfMonth = new Date(visibleYear, visibleMonth - 1, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Senin = 0
    const daysInMonth = new Date(visibleYear, visibleMonth, 0).getDate();
    const weekCount = Math.ceil((startOffset + daysInMonth) / 7);
    for (let index = 0; index < weekCount * 7; index += 1) {
      const dayNumber = index - startOffset + 1;
      if (dayNumber < 1 || dayNumber > daysInMonth) {
        grid.append(el('span', { className: 'cal-cell cal-cell-empty' }));
        continue;
      }
      const date = toDateString(visibleYear, visibleMonth, dayNumber);
      const cell = el('button', {
        className: 'cal-cell cal-day',
        text: String(dayNumber),
        type: 'button',
        data: { date },
        ariaLabel: `${dayNumber} ${MONTH_NAMES_ID[visibleMonth - 1] ?? ''} ${visibleYear}`,
        on: { click: () => pick(date) },
      });
      grid.append(cell);
    }
    markSelection();
  }

  function markSelection(): void {
    for (const cell of grid.querySelectorAll<HTMLButtonElement>('.cal-day')) {
      const date = cell.dataset['date'] ?? '';
      cell.classList.toggle('is-today', date === today);
      cell.classList.toggle('is-selected', date === options.selected);
      cell.classList.toggle('is-cursor', date === cursor);
      cell.tabIndex = date === cursor ? 0 : -1;
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveCursor(-1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        moveCursor(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        moveCursor(-7);
        break;
      case 'ArrowDown':
        event.preventDefault();
        moveCursor(7);
        break;
      case 'Enter':
        event.preventDefault();
        pick(cursor);
        break;
      case 'Escape':
        event.preventDefault();
        finish(false);
        break;
      default:
        break;
    }
  }

  function onDocumentMouseDown(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (popup.contains(target) || target === options.anchor || options.anchor.contains(target)) return;
    finish(false);
  }

  function onWindowBlurOrResize(): void {
    finish(false);
  }

  function finish(clearRequested: boolean): void {
    if (clearRequested) options.onClear();
    document.removeEventListener('mousedown', onDocumentMouseDown, true);
    window.removeEventListener('resize', onWindowBlurOrResize);
    window.removeEventListener('blur', onWindowBlurOrResize);
    window.removeEventListener('scroll', onWindowBlurOrResize, true);
    popup.removeEventListener('keydown', onKeyDown);
    popup.remove();
    activeClose = null;
  }

  activeClose = () => finish(false);

  renderGrid();
  popup.addEventListener('keydown', onKeyDown);
  document.body.append(popup);
  positionPopup(popup, options.anchor);
  popup.focus();

  // Penundaan pendaftaran listener agar klik/pemicu pembuka tidak langsung menutupnya.
  setTimeout(() => {
    document.addEventListener('mousedown', onDocumentMouseDown, true);
    window.addEventListener('resize', onWindowBlurOrResize);
    window.addEventListener('blur', onWindowBlurOrResize);
    window.addEventListener('scroll', onWindowBlurOrResize, true);
  }, 0);
}

function positionPopup(popup: HTMLElement, anchor: HTMLElement): void {
  const margin = 8;
  const rect = anchor.getBoundingClientRect();
  const width = popup.offsetWidth;
  const height = popup.offsetHeight;
  let left = rect.left;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - margin) {
    top = rect.top - height - 6;
  }
  if (top < margin) top = margin;
  const maxLeft = window.innerWidth - width - margin;
  if (left > maxLeft) left = maxLeft;
  if (left < margin) left = margin;
  popup.style.left = `${Math.round(left)}px`;
  popup.style.top = `${Math.round(top)}px`;
}
