import { describe, it, expect } from 'vitest';
import {
  normalizeVnRouteName,
  summarizeVnRouteVotes,
} from '../services/vnRouteVotes.js';
import {
  cleanVndbDescription,
  mergeVnCharacterLink,
  parseVndbBirthday,
  parseVndbPositiveInt,
  parseVndbSpoiler,
  IVnCharacterLink,
} from '../services/vndbFilterPolicy.js';

describe('summarizeVnRouteVotes', () => {
  it('adds up and down votes into the score', () => {
    const summary = summarizeVnRouteVotes([
      { vote: 1, type: 'main', spoiler: 0 },
      { vote: 1, type: 'main', spoiler: 0 },
      { vote: -1 },
    ]);
    expect(summary).toMatchObject({ score: 1, voteCount: 3, type: 'main' });
  });

  it('uses the most voted type from positive votes only', () => {
    const summary = summarizeVnRouteVotes([
      { vote: 1, type: 'side' },
      { vote: 1, type: 'bonus' },
      { vote: 1, type: 'bonus' },
      { vote: -1, type: 'main' },
    ]);
    expect(summary.type).toBe('bonus');
  });

  it('breaks type ties by the type order', () => {
    const summary = summarizeVnRouteVotes([
      { vote: 1, type: 'side' },
      { vote: 1, type: 'main' },
    ]);
    expect(summary.type).toBe('main');
  });

  it('rounds the average spoiler level of positive votes', () => {
    const summary = summarizeVnRouteVotes([
      { vote: 1, type: 'true', spoiler: 2 },
      { vote: 1, type: 'true', spoiler: 2 },
      { vote: 1, type: 'true', spoiler: 0 },
      { vote: -1, spoiler: 0 },
    ]);
    expect(summary.spoiler).toBe(1);
  });

  it('keeps the fallback type when no positive vote is left', () => {
    const summary = summarizeVnRouteVotes([{ vote: -1 }], 'side');
    expect(summary).toEqual({ score: -1, voteCount: 1, type: 'side', spoiler: 0 });
  });
});

describe('normalizeVnRouteName', () => {
  it('ignores case, full width characters, and extra spaces', () => {
    expect(normalizeVnRouteName('  Ｓａｂｅｒ   Route ')).toBe('saber route');
  });
});

describe('VN character helpers', () => {
  it('keeps one link per VN with the main role and lowest spoiler', () => {
    const links: IVnCharacterLink[] = [];
    mergeVnCharacterLink(links, { vnId: 'v4', role: 'side', spoiler: 2 });
    mergeVnCharacterLink(links, { vnId: 'v4', role: 'primary', spoiler: 0 });
    mergeVnCharacterLink(links, { vnId: 'v4', role: 'appears', spoiler: 1 });
    mergeVnCharacterLink(links, { vnId: 'v5', role: 'appears', spoiler: 1 });
    expect(links).toEqual([
      { vnId: 'v4', role: 'primary', spoiler: 0 },
      { vnId: 'v5', role: 'appears', spoiler: 1 },
    ]);
  });

  it('treats unknown spoiler values as major spoilers', () => {
    expect(parseVndbSpoiler('1')).toBe(1);
    expect(parseVndbSpoiler(null)).toBe(2);
    expect(parseVndbSpoiler('x')).toBe(2);
  });

  it('reads MMDD birthdays and ignores unknown values', () => {
    expect(parseVndbBirthday('1224')).toEqual({ month: 12, day: 24 });
    expect(parseVndbBirthday('513')).toEqual({ month: 5, day: 13 });
    expect(parseVndbBirthday('0')).toBeNull();
    expect(parseVndbBirthday('1340')).toBeNull();
  });

  it('treats 0 and empty numbers as unknown', () => {
    expect(parseVndbPositiveInt('155')).toBe(155);
    expect(parseVndbPositiveInt('0')).toBeNull();
    expect(parseVndbPositiveInt(null)).toBeNull();
  });

  it('removes links and formatting but keeps spoiler tags', () => {
    expect(
      cleanVndbDescription(
        'She is [b]kind[/b].\n\n\n\n[spoiler]She dies.[/spoiler]\n[Taken from [url=https://example.com]a wiki[/url].]'
      )
    ).toBe('She is kind.\n\n[spoiler]She dies.[/spoiler]\n[Taken from a wiki.]');
    expect(cleanVndbDescription('   ')).toBeNull();
    expect(cleanVndbDescription(null)).toBeNull();
  });
});

describe('median', () => {
  it('returns the middle value or the rounded mean of the two middle values', async () => {
    const { median } = await import('../services/vnRoutes.service.js');
    expect(median([30, 10, 20])).toBe(20);
    expect(median([10, 21])).toBe(16);
  });
});
