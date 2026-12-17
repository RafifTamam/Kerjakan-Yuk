// Tidak bergantung pada withGlobalTauri: flag ini disediakan runtime Tauri v2.
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}
