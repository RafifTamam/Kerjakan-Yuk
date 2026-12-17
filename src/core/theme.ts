// Resolusi tema: Gelap, Terang, atau Ikuti Windows (PRD F-17).

import type { ThemePreference } from './types';

export type ResolvedTheme = 'light' | 'dark';

export const THEME_PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/** Menentukan tema yang dipakai berdasarkan preferensi dan tema sistem. */
export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'system') return systemPrefersDark ? 'dark' : 'light';
  return preference;
}

/** Label Bahasa Indonesia untuk pilihan tema di Pengaturan. */
export function themePreferenceLabel(preference: ThemePreference): string {
  switch (preference) {
    case 'system':
      return 'Ikuti Windows';
    case 'light':
      return 'Terang';
    case 'dark':
      return 'Gelap';
  }
}
