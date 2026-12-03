import { describe, expect, it } from 'vitest';
import {
  DISPLAY_NAME_MAX_LENGTH,
  normalizeDisplayName,
} from '../services/displayName.js';

describe('normalizeDisplayName', () => {
  it('accepts kanji, kana, spaces, and emoji', () => {
    expect(normalizeDisplayName('ひとぎ')).toBe('ひとぎ');
    expect(normalizeDisplayName('  日本語 学習者  ')).toBe('日本語 学習者');
    expect(normalizeDisplayName('👨‍👩‍👧 家族')).toBe('👨‍👩‍👧 家族');
  });

  it('removes the display name for empty values', () => {
    expect(normalizeDisplayName('')).toBeNull();
    expect(normalizeDisplayName('   ')).toBeNull();
    expect(normalizeDisplayName(null)).toBeNull();
  });

  it('removes control and direction characters and collapses spaces', () => {
    expect(normalizeDisplayName('a‮b​c')).toBe('abc');
    expect(normalizeDisplayName('a\n\tb')).toBe('a b');
  });

  it('counts code points for the length limit', () => {
    expect(normalizeDisplayName('𠮷'.repeat(DISPLAY_NAME_MAX_LENGTH))).toHaveLength(
      DISPLAY_NAME_MAX_LENGTH * 2
    );
    expect(() => normalizeDisplayName('あ'.repeat(DISPLAY_NAME_MAX_LENGTH + 1))).toThrow();
  });

  it('rejects values that are not text', () => {
    expect(() => normalizeDisplayName(42)).toThrow();
  });
});
