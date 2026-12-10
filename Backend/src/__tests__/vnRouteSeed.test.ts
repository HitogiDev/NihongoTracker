import { describe, it, expect } from 'vitest';
import {
  IExistingVnRoute,
  IVnRouteSeedPlanInput,
  IVnRouteRemovalCandidate,
  IVnRouteSeedRecord,
  parseVnRouteRemovalRecord,
  parseVnRouteSeedRecord,
  planVnRouteRemoval,
  planVnRouteSeed,
} from '../services/vnRouteSeed.js';

function record(overrides: Partial<IVnRouteSeedRecord> = {}): IVnRouteSeedRecord {
  return {
    mediaId: 'v4',
    name: '一ノ瀬 ことみ',
    characterId: 'c190',
    type: 'main',
    spoiler: 0,
    confidence: 'high',
    support: 3,
    ...overrides,
  };
}

function plan(
  records: IVnRouteSeedRecord[],
  overrides: Partial<IVnRouteSeedPlanInput> = {}
) {
  return planVnRouteSeed({
    records: records.map((entry, index) => ({ line: index + 1, record: entry })),
    existingVnIds: new Set(['v4']),
    existingRoutes: [],
    characters: new Map([['v4', new Set(['c190', 'c488'])]]),
    minConfidence: 'medium',
    ...overrides,
  });
}

function existing(overrides: Partial<IExistingVnRoute> = {}): IExistingVnRoute {
  return {
    mediaId: 'v4',
    normalizedName: 'kotomi',
    characterId: null,
    type: 'main',
    ...overrides,
  };
}

describe('planVnRouteSeed', () => {
  it('creates a valid route with only the model fields', () => {
    const result = plan([record()]);
    expect(result.create).toEqual([
      {
        mediaId: 'v4',
        name: '一ノ瀬 ことみ',
        normalizedName: '一ノ瀬 ことみ',
        characterId: 'c190',
        type: 'main',
        spoiler: 0,
      },
    ]);
    expect(result.skipped).toEqual([]);
  });

  it('skips a route with the same normalized name as an existing route', () => {
    const result = plan([record({ name: 'ＫＯＴＯＭＩ  Route', characterId: null })], {
      existingRoutes: [existing({ normalizedName: 'kotomi route' })],
    });
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('skips a route whose character already has a route with another name', () => {
    const result = plan([record()], {
      existingRoutes: [existing({ normalizedName: 'kotomi', characterId: 'c190' })],
    });
    expect(result.create).toEqual([]);
    expect(result.skipped[0]).toMatchObject({ line: 1, reason: 'duplicate' });
  });

  it('skips a common route when the VN already has one', () => {
    const result = plan(
      [record({ name: 'Common route', characterId: null, type: 'common' })],
      {
        existingRoutes: [
          existing({ normalizedName: 'kyoutsuu', characterId: null, type: 'common' }),
        ],
      }
    );
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('skips duplicates inside the seed file', () => {
    const result = plan([
      record(),
      record({ name: 'Kotomi' }),
      record({ name: 'Common route', characterId: null, type: 'common' }),
      record({ name: 'Shared route', characterId: null, type: 'common' }),
    ]);
    expect(result.create.map((route) => route.name)).toEqual([
      '一ノ瀬 ことみ',
      'Common route',
    ]);
    expect(result.skippedByReason.duplicate).toBe(2);
  });

  it('respects the route limit and keeps the routes with more confidence and support', () => {
    const characters = new Map([
      ['v4', new Set(Array.from({ length: 10 }, (_, index) => `c${index + 1}`))],
    ]);
    const existingRoutes = Array.from({ length: 57 }, (_, index) =>
      existing({ normalizedName: `user route ${index}` })
    );
    const records = [
      record({ name: 'Low support', characterId: 'c1', confidence: 'medium', support: 2 }),
      record({ name: 'High support', characterId: 'c2', confidence: 'medium', support: 5 }),
      record({ name: 'Primary A', characterId: 'c3', support: 1 }),
      record({ name: 'Primary B', characterId: 'c4', support: 1 }),
    ];

    const result = plan(records, { characters, existingRoutes });
    expect(result.create.map((route) => route.name)).toEqual([
      'Primary A',
      'Primary B',
      'High support',
    ]);
    expect(result.skipped).toEqual([
      { line: 1, mediaId: 'v4', name: 'Low support', reason: 'limit' },
    ]);
  });

  it('creates nothing when the VN already has 60 routes', () => {
    const existingRoutes = Array.from({ length: 60 }, (_, index) =>
      existing({ normalizedName: `route ${index}` })
    );
    const result = plan([record()], { existingRoutes });
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.limit).toBe(1);
  });

  it('filters routes below the minimum confidence', () => {
    const records = [
      record({ name: 'A', characterId: null, type: 'true', confidence: 'medium' }),
      record({ name: 'B', characterId: null, type: 'bonus', confidence: 'low' }),
    ];
    expect(plan(records).create.map((route) => route.name)).toEqual(['A']);
    expect(plan(records).skippedByReason.confidence).toBe(1);
    expect(plan(records, { minConfidence: 'high' }).skippedByReason.confidence).toBe(2);
    expect(plan(records, { minConfidence: 'low' }).create).toHaveLength(2);
  });

  it('skips a route whose character does not exist in that VN', () => {
    const result = plan([record({ characterId: 'c999' })]);
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.characterNotFound).toBe(1);
  });

  it('skips a route whose character belongs to another VN', () => {
    const result = plan([record({ mediaId: 'v5' })], {
      existingVnIds: new Set(['v4', 'v5']),
    });
    expect(result.skippedByReason.characterNotFound).toBe(1);
  });

  it('skips routes of VNs that are not in the media collection', () => {
    const result = plan([record({ mediaId: 'v99' })]);
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.vnNotFound).toBe(1);
  });

  it('creates nothing on a second run', () => {
    const records = [
      record(),
      record({ name: 'Common route', characterId: null, type: 'common' }),
    ];
    const first = plan(records);
    const second = plan(records, { existingRoutes: first.create });
    expect(first.create).toHaveLength(2);
    expect(second.create).toEqual([]);
    expect(second.skippedByReason.duplicate).toBe(2);
  });

  it('counts invalid lines', () => {
    const result = planVnRouteSeed({
      records: [{ line: 3, record: null }],
      existingVnIds: new Set(),
      existingRoutes: [],
      characters: new Map(),
      minConfidence: 'medium',
    });
    expect(result.skipped).toEqual([
      { line: 3, mediaId: null, name: null, reason: 'invalid' },
    ]);
  });
});

describe('parseVnRouteSeedRecord', () => {
  const line = {
    mediaId: 'v4',
    characterId: 'c190',
    name: ' 一ノ瀬 ことみ ',
    nameLatin: 'Ichinose Kotomi',
    type: 'main',
    spoiler: 0,
    vndbRole: 'primary',
    guideLabels: ['ことみ ＥＮＤ'],
    support: 7,
    sources: ['https://example.com/guide.html'],
    normalizedName: '一ノ瀬 ことみ',
    confidence: 'high',
  };

  it('reads only the fields that the plan needs', () => {
    expect(parseVnRouteSeedRecord(line)).toEqual({
      mediaId: 'v4',
      name: '一ノ瀬 ことみ',
      characterId: 'c190',
      type: 'main',
      spoiler: 0,
      confidence: 'high',
      support: 7,
    });
  });

  it('rejects lines with invalid values', () => {
    expect(parseVnRouteSeedRecord(null)).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, mediaId: '4' })).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, type: 'harem' })).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, spoiler: 3 })).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, confidence: 'unknown' })).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, name: 'x'.repeat(81) })).toBeNull();
    expect(parseVnRouteSeedRecord({ ...line, characterId: 190 })).toBeNull();
  });
});

describe('planVnRouteRemoval', () => {
  const SEED = 'seed-user';

  function candidate(overrides: Partial<IVnRouteRemovalCandidate> = {}): IVnRouteRemovalCandidate {
    return {
      id: 'r1',
      mediaId: 'v4',
      normalizedName: '春原 陽平',
      name: '春原 陽平',
      createdBy: SEED,
      voters: [SEED],
      completions: 0,
      logs: 0,
      ...overrides,
    };
  }

  function removal(routes: IVnRouteRemovalCandidate[]) {
    return planVnRouteRemoval({
      records: [
        { line: 1, record: { mediaId: 'v4', name: '春原 陽平', normalizedName: '春原 陽平' } },
      ],
      routes,
      seedUserId: SEED,
    });
  }

  it('deletes a seed route that only the seed account voted on', () => {
    const result = removal([candidate()]);
    expect(result.remove).toEqual([{ line: 1, id: 'r1', mediaId: 'v4', name: '春原 陽平' }]);
    expect(result.kept).toEqual([]);
  });

  it('deletes a seed route without votes', () => {
    expect(removal([candidate({ voters: [] })]).remove).toHaveLength(1);
  });

  it('keeps a route that another user voted on', () => {
    for (const voters of [[SEED, 'other'], ['other']]) {
      const result = removal([candidate({ voters })]);
      expect(result.remove).toEqual([]);
      expect(result.kept[0]).toMatchObject({ line: 1, reason: 'otherVotes' });
    }
  });

  it('keeps a route that a user finished', () => {
    const result = removal([candidate({ completions: 1 })]);
    expect(result.remove).toEqual([]);
    expect(result.keptByReason.completed).toBe(1);
  });

  it('keeps a route that a log uses', () => {
    const result = removal([candidate({ logs: 2 })]);
    expect(result.remove).toEqual([]);
    expect(result.keptByReason.usedByLogs).toBe(1);
  });

  it('keeps a route that another account created', () => {
    const result = removal([candidate({ createdBy: 'other', voters: ['other'] })]);
    expect(result.remove).toEqual([]);
    expect(result.keptByReason.otherCreator).toBe(1);
  });

  it('matches the route by VN and normalized name only', () => {
    const result = removal([
      candidate({ id: 'r2', mediaId: 'v5' }),
      candidate({ id: 'r3', normalizedName: '春原 芽衣' }),
    ]);
    expect(result.remove).toEqual([]);
    expect(result.keptByReason.notFound).toBe(1);
  });

  it('counts invalid and repeated lines', () => {
    const entry = { mediaId: 'v4', name: '春原 陽平', normalizedName: '春原 陽平' };
    const result = planVnRouteRemoval({
      records: [
        { line: 1, record: entry },
        { line: 2, record: entry },
        { line: 3, record: null },
      ],
      routes: [candidate()],
      seedUserId: SEED,
    });
    expect(result.remove).toHaveLength(1);
    expect(result.keptByReason).toMatchObject({ notFound: 1, invalid: 1 });
  });
});

describe('parseVnRouteRemovalRecord', () => {
  it('normalizes the name again', () => {
    expect(
      parseVnRouteRemovalRecord({ mediaId: 'v35', name: 'True route', normalizedName: 'True  Route' })
    ).toEqual({ mediaId: 'v35', name: 'True route', normalizedName: 'true route' });
  });

  it('rejects lines without a VN or a name', () => {
    expect(parseVnRouteRemovalRecord({ mediaId: 'x', name: 'A' })).toBeNull();
    expect(parseVnRouteRemovalRecord({ mediaId: 'v1' })).toBeNull();
  });
});
