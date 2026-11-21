import { describe, it, expect } from 'vitest';
import {
  normalizeVnRouteName,
  summarizeVnRouteVotes,
} from '../services/vnRouteVotes.js';
import {
  buildVnCharacters,
  mergeVnCharacterRef,
  parseVndbSpoiler,
  IVnCharacterRef,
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
  it('keeps the lowest spoiler level of a repeated character', () => {
    const refs: IVnCharacterRef[] = [];
    mergeVnCharacterRef(refs, { id: 'c1', spoiler: 2 });
    mergeVnCharacterRef(refs, { id: 'c1', spoiler: 0 });
    expect(refs).toEqual([{ id: 'c1', spoiler: 0 }]);
  });

  it('treats unknown spoiler values as major spoilers', () => {
    expect(parseVndbSpoiler('1')).toBe(1);
    expect(parseVndbSpoiler(null)).toBe(2);
    expect(parseVndbSpoiler('x')).toBe(2);
  });

  it('builds entries sorted by spoiler and skips characters without a name', () => {
    const characters = buildVnCharacters(
      [
        { id: 'c20', spoiler: 2 },
        { id: 'c3', spoiler: 0 },
        { id: 'c9', spoiler: 0 },
      ],
      new Map([
        ['c20', 'ch5'],
        ['c3', 'ch7'],
        ['c9', null],
      ]),
      new Map([
        ['c20', { name: 'Ushio', original: '汐' }],
        ['c3', { name: 'Nagisa', original: '渚' }],
      ]),
      new Map([['ch7', { width: 256, height: 300, sexualAvg: 0, violenceAvg: 0 }]])
    );

    expect(characters.map((entry) => entry.id)).toEqual(['c3', 'c20']);
    expect(characters[0]).toMatchObject({
      image: 'https://t.vndb.org/ch/07/7.jpg',
      isAdultImage: false,
    });
    expect(characters[1].isAdultImage).toBe(true);
  });
});
