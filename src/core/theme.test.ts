import { describe, expect, it } from 'vitest';
import { isThemePreference, resolveTheme, themePreferenceLabel } from './theme';

describe('resolveTheme', () => {
  it('mengikuti tema sistem pada preferensi "system"', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('preferensi eksplisit tidak dipengaruhi tema sistem', () => {
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
  });
});

describe('isThemePreference', () => {
  it('menerima hanya nilai yang dikenal', () => {
    expect(isThemePreference('system')).toBe(true);
    expect(isThemePreference('light')).toBe(true);
    expect(isThemePreference('dark')).toBe(true);
    expect(isThemePreference('gelap')).toBe(false);
    expect(isThemePreference(null)).toBe(false);
  });
});

describe('themePreferenceLabel', () => {
  it('memberi label Bahasa Indonesia', () => {
    expect(themePreferenceLabel('system')).toBe('Ikuti Windows');
    expect(themePreferenceLabel('light')).toBe('Terang');
    expect(themePreferenceLabel('dark')).toBe('Gelap');
  });
});
