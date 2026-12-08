import { describe, expect, it, vi } from 'vitest';
import {
  normalizeVndbUserQuery,
  parseUlistPage,
  statusFromLabels,
} from '../services/vndbUserList.js';
import {
  importState,
  parseApplyItems,
} from '../services/vndbImport.service.js';

vi.mock('../models/media.model.js', () => ({ MediaBase: { find: vi.fn() } }));
vi.mock('../models/userMediaStatus.model.js', () => ({
  default: { find: vi.fn(), bulkWrite: vi.fn() },
}));
vi.mock('../services/achievements/achievementEngine.js', () => ({
  checkAchievements: vi.fn(),
}));

describe('VNDB list import', () => {
  it('maps built-in labels to one list status', () => {
    expect(statusFromLabels([{ id: 1 }, { id: 2 }])).toBe('completed');
    expect(statusFromLabels([{ id: 5 }])).toBe('planning');
    expect(statusFromLabels([{ id: 3 }, { id: 1 }])).toBe('paused');
    expect(statusFromLabels([{ id: 12 }])).toBeNull();
    expect(statusFromLabels([{ id: 2 }, { id: 6 }])).toBeNull();
  });

  it('accepts user IDs, profile links, and usernames', () => {
    expect(normalizeVndbUserQuery('U42')).toBe('u42');
    expect(normalizeVndbUserQuery('https://vndb.org/u17/ulist')).toBe('u17');
    expect(normalizeVndbUserQuery(' yorhel ')).toBe('yorhel');
    expect(normalizeVndbUserQuery('a b')).toBeNull();
    expect(normalizeVndbUserQuery(3)).toBeNull();
  });

  it('keeps only VNs with a mapped status', () => {
    const page = parseUlistPage({
      more: true,
      results: [
        { id: 'v1', labels: [{ id: 2 }], finished: '2024-03-01' },
        { id: 'v2', labels: [{ id: 10 }] },
        { id: 'x3', labels: [{ id: 2 }] },
        { id: 'v4', labels: [{ id: 5 }], finished: 'bad' },
      ],
    });
    expect(page.more).toBe(true);
    expect(page.entries).toEqual([
      { vnId: 'v1', status: 'completed', finished: '2024-03-01' },
      { vnId: 'v4', status: 'planning', finished: null },
    ]);
  });

  it('compares the imported status with the current one', () => {
    expect(importState(null, 'planning')).toBe('new');
    expect(importState('planning', 'planning')).toBe('same');
    expect(importState('completed', 'planning')).toBe('conflict');
  });

  it('validates and deduplicates apply items', () => {
    expect(
      parseApplyItems([
        { mediaId: 'v1', status: 'planning' },
        { mediaId: 'v1', status: 'completed', finished: '2024-01-02' },
      ])
    ).toEqual([{ mediaId: 'v1', status: 'completed', finished: '2024-01-02' }]);
    expect(() => parseApplyItems([{ mediaId: 'v1', status: 'x' }])).toThrow();
    expect(() => parseApplyItems('v1')).toThrow();
  });
});
