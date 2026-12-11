import { describe, expect, it } from 'vitest';
import {
  MAX_COSMETICS_USERNAMES,
  parseCosmeticsUsernames,
} from '../controllers/userCosmetics.controller.js';

describe('parseCosmeticsUsernames', () => {
  it('splits comma-separated and repeated values', () => {
    expect(parseCosmeticsUsernames(['a,b', ' c ', 'a'])).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('ignores empty, long, and non-string values', () => {
    expect(
      parseCosmeticsUsernames([',,', 'x'.repeat(65), { a: 1 }, 'ok'])
    ).toEqual(['ok']);
    expect(parseCosmeticsUsernames(undefined)).toEqual([]);
  });

  it('caps the number of usernames', () => {
    const many = Array.from({ length: 150 }, (_, i) => `u${i}`).join(',');
    expect(parseCosmeticsUsernames(many)).toHaveLength(MAX_COSMETICS_USERNAMES);
  });
});
