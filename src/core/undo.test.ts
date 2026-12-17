import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoController } from './undo';

describe('UndoController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mengembalikan payload bila diambil sebelum batas waktu', () => {
    const controller = new UndoController<string>(5000);
    const onExpire = vi.fn();
    controller.begin('tugas-1', onExpire);
    expect(controller.active).toBe(true);

    vi.advanceTimersByTime(4999);
    expect(controller.take()).toBe('tugas-1');
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10_000);
    expect(onExpire).not.toHaveBeenCalled();
    expect(controller.active).toBe(false);
  });

  it('menjalankan callback kedaluwarsa setelah 5 detik bila tidak diambil', () => {
    const controller = new UndoController<string>(5000);
    const onExpire = vi.fn();
    controller.begin('tugas-2', onExpire);

    vi.advanceTimersByTime(4999);
    expect(onExpire).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(controller.active).toBe(false);
    expect(controller.take()).toBeNull();
  });

  it('setelah kedaluwarsa, take() tidak lagi mengembalikan apa pun', () => {
    const controller = new UndoController<number>(5000);
    controller.begin(42, () => undefined);
    vi.advanceTimersByTime(5000);
    expect(controller.take()).toBeNull();
  });

  it('begin() berikutnya membatalkan jendela sebelumnya tanpa callback', () => {
    const controller = new UndoController<string>(5000);
    const firstExpire = vi.fn();
    const secondExpire = vi.fn();
    controller.begin('pertama', firstExpire);
    vi.advanceTimersByTime(2000);
    controller.begin('kedua', secondExpire);

    vi.advanceTimersByTime(5000);
    expect(firstExpire).not.toHaveBeenCalled();
    expect(secondExpire).toHaveBeenCalledTimes(1);
  });

  it('cancel() menutup jendela tanpa callback kedaluwarsa', () => {
    const controller = new UndoController<string>(5000);
    const onExpire = vi.fn();
    controller.begin('tugas-3', onExpire);
    controller.cancel();
    vi.advanceTimersByTime(10_000);
    expect(onExpire).not.toHaveBeenCalled();
    expect(controller.take()).toBeNull();
  });
});
