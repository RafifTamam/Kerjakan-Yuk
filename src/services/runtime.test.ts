import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTauri } from './runtime';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('deteksi runtime Tauri', () => {
  it('aman tanpa window', () => {
    expect(isTauri()).toBe(false);
  });

  it('mengenali flag Tauri v2 tanpa withGlobalTauri', () => {
    vi.stubGlobal('window', {});
    expect(isTauri()).toBe(false);
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    expect(isTauri()).toBe(true);
  });
});
