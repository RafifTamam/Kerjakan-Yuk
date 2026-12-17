// Pengendali jendela Undo untuk penghapusan tugas (PRD F-08).
//
// Modul ini murni (tanpa DOM) sehingga dapat diuji dengan timer palsu.
// Alur: begin() menampilkan kesempatan undo selama timeoutMs; bila take()
// dipanggil sebelum timeout, tugas dikembalikan; bila tidak, callback onExpire
// dijalankan dan tugas tidak dapat dipulihkan lagi.

export class UndoController<T> {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private payload: T | null = null;
  private expireCallback: (() => void) | null = null;

  constructor(private readonly timeoutMs: number) {}

  /** Memulai jendela undo baru; jendela sebelumnya dibatalkan tanpa callback. */
  begin(payload: T, onExpire: () => void): void {
    this.clear();
    this.payload = payload;
    this.expireCallback = onExpire;
    this.timer = setTimeout(() => {
      const callback = this.expireCallback;
      this.clear();
      callback?.();
    }, this.timeoutMs);
  }

  /** Mengambil payload bila jendela undo masih aktif; setelah itu jendela tertutup. */
  take(): T | null {
    if (this.payload === null) return null;
    const payload = this.payload;
    this.clear();
    return payload;
  }

  /** Menutup jendela undo tanpa menjalankan callback. */
  cancel(): void {
    this.clear();
  }

  get active(): boolean {
    return this.payload !== null;
  }

  private clear(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.payload = null;
    this.expireCallback = null;
  }
}
