import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  IVnEndingSeedPlanInput,
  IVnEndingSeedRecord,
  groupVnEndings,
  parseVnEndingSeedRecord,
  planVnEndingSeed,
  vnEndingCharacterKey,
} from '../services/vnEndings.js';
import { getVnEndings } from '../controllers/vnRoutes.controller.js';
import vnRoutesRouter from '../routes/vnRoutes.routes.js';

const mocks = vi.hoisted(() => ({
  mediaExists: vi.fn(),
  endingFind: vi.fn(),
}));

vi.mock('../models/media.model.js', () => ({
  MediaBase: { exists: mocks.mediaExists },
}));
vi.mock('../models/vnEnding.model.js', () => ({
  default: { find: mocks.endingFind, updateMany: vi.fn() },
}));
vi.mock('../models/log.model.js', () => ({
  default: {
    aggregate: vi.fn().mockResolvedValue([]),
    updateMany: vi.fn().mockResolvedValue({}),
  },
}));
vi.mock('../models/vnRouteCompletion.model.js', () => ({
  default: { find: () => ({ select: () => ({ lean: () => Promise.resolve([]) }) }) },
}));
vi.mock('../services/meilisearch/meiliClient.js', () => ({ default: {} }));

const AKANE = 'c94338';
const MITSUKI = 'c94339';
const AKANE_ROUTE = new Types.ObjectId().toString();

function ending(overrides: Partial<IVnEndingSeedRecord> = {}): IVnEndingSeedRecord {
  return {
    mediaId: 'v94',
    characterId: AKANE,
    name: '茜エンド',
    kind: 'main',
    order: 0,
    support: 1,
    ...overrides,
  };
}

function plan(records: IVnEndingSeedRecord[], overrides: Partial<IVnEndingSeedPlanInput> = {}) {
  return planVnEndingSeed({
    records: records.map((record, index) => ({ line: index + 1, record })),
    existingVnIds: new Set(['v94']),
    characters: new Map([['v94', new Set([AKANE, MITSUKI])]]),
    existingEndings: [],
    routes: new Map([[vnEndingCharacterKey('v94', AKANE), AKANE_ROUTE]]),
    minSupport: 1,
    ...overrides,
  });
}

describe('planVnEndingSeed', () => {
  it('links an ending to the route of its character', () => {
    const result = plan([ending()]);
    expect(result.create).toEqual([
      {
        mediaId: 'v94',
        characterId: AKANE,
        route: AKANE_ROUTE,
        name: '茜エンド',
        normalizedName: '茜エンド',
        kind: 'main',
        order: 0,
        spoiler: 2,
        source: 'guide',
      },
    ]);
  });

  it('leaves the route empty when the character has no route', () => {
    const result = plan([ending({ characterId: MITSUKI, name: '水月エンド' })]);
    expect(result.create[0]).toMatchObject({ characterId: MITSUKI, route: null });
  });

  it('leaves the route empty for an ending without a character', () => {
    const result = plan([ending({ characterId: null, name: 'END3', kind: 'other' })]);
    expect(result.create[0]).toMatchObject({ characterId: null, route: null });
  });

  it('skips an ending that already exists', () => {
    const result = plan([ending({ name: '茜ｴﾝﾄﾞ' })], {
      existingEndings: [{ mediaId: 'v94', normalizedName: '茜エンド', characterId: AKANE }],
    });
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('keeps endings with the same name for different characters', () => {
    const result = plan([
      ending({ name: 'BAD END', kind: 'bad' }),
      ending({ name: 'BAD END', kind: 'bad', characterId: MITSUKI }),
      ending({ name: 'BAD END', kind: 'bad' }),
    ]);
    expect(result.create.map((entry) => entry.characterId)).toEqual([AKANE, MITSUKI]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('skips a character that does not exist in the VN', () => {
    const result = plan([ending({ characterId: 'c1' })]);
    expect(result.create).toEqual([]);
    expect(result.skippedByReason.characterNotFound).toBe(1);
  });

  it('skips a VN that does not exist', () => {
    const result = plan([ending({ mediaId: 'v1' })]);
    expect(result.skippedByReason.vnNotFound).toBe(1);
  });

  it('skips endings below the minimum support', () => {
    const result = plan([ending({ support: 1 }), ending({ name: 'B', support: 2 })], {
      minSupport: 2,
    });
    expect(result.create.map((entry) => entry.name)).toEqual(['B']);
    expect(result.skippedByReason.support).toBe(1);
  });

  it('updates the kind, order, and route of a changed guide ending', () => {
    const result = plan([ending({ kind: 'true', order: 2 })], {
      existingEndings: [
        {
          id: 'e1',
          mediaId: 'v94',
          normalizedName: '茜エンド',
          characterId: AKANE,
          source: 'guide',
          kind: 'main',
          order: 0,
          route: null,
        },
      ],
    });
    expect(result.create).toEqual([]);
    expect(result.update).toEqual([{ id: 'e1', kind: 'true', order: 2, route: AKANE_ROUTE }]);
    expect(result.prune).toEqual([]);
  });

  it('never updates a user ending', () => {
    const result = plan([ending({ kind: 'bad' })], {
      existingEndings: [
        {
          id: 'e1',
          mediaId: 'v94',
          normalizedName: '茜エンド',
          characterId: AKANE,
          source: 'user',
          kind: 'main',
          order: 0,
          route: null,
        },
      ],
    });
    expect(result.update).toEqual([]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('lists unchanged guide endings as duplicates', () => {
    const result = plan([ending()], {
      existingEndings: [
        {
          id: 'e1',
          mediaId: 'v94',
          normalizedName: '茜エンド',
          characterId: AKANE,
          source: 'guide',
          kind: 'main',
          order: 0,
          route: AKANE_ROUTE,
        },
      ],
    });
    expect(result.update).toEqual([]);
    expect(result.skippedByReason.duplicate).toBe(1);
  });

  it('prunes only guide endings that no line keeps', () => {
    const existing = (id: string, name: string, source: string) => ({
      id,
      mediaId: 'v94',
      normalizedName: name,
      characterId: AKANE,
      source,
      kind: 'main' as const,
      order: 0,
      route: AKANE_ROUTE,
    });
    const result = plan([ending()], {
      existingEndings: [
        existing('kept', '茜エンド', 'guide'),
        existing('old', '茜trueエンド', 'guide'),
        existing('mine', '茜妊娠エンド', 'user'),
      ],
    });
    expect(result.prune).toEqual(['old']);
  });

  it('counts the created endings by kind', () => {
    const result = plan([
      ending(),
      ending({ name: '茜バッドエンド1', kind: 'bad' }),
      ending({ name: '茜バッドエンド2', kind: 'bad' }),
    ]);
    expect(result.createdByKind).toMatchObject({ main: 1, bad: 2, true: 0 });
  });
});

describe('parseVnEndingSeedRecord', () => {
  const line = {
    mediaId: 'v2002',
    characterId: 'c6487',
    characterName: '牧瀬 紅莉栖',
    vndbRole: 'primary',
    name: ' TRUE END ',
    kind: 'true',
    order: 1,
    support: 1,
    source: 'https://example.com/guide.html',
  };

  it('reads only the stored and planning fields', () => {
    expect(parseVnEndingSeedRecord(line)).toEqual({
      mediaId: 'v2002',
      characterId: 'c6487',
      name: 'TRUE END',
      kind: 'true',
      order: 1,
      support: 1,
    });
  });

  it('rejects invalid lines', () => {
    expect(parseVnEndingSeedRecord(null)).toBeNull();
    expect(parseVnEndingSeedRecord({ ...line, kind: 'happy' })).toBeNull();
    expect(parseVnEndingSeedRecord({ ...line, mediaId: '2002' })).toBeNull();
    expect(parseVnEndingSeedRecord({ ...line, name: 'x'.repeat(81) })).toBeNull();
  });
});

describe('groupVnEndings', () => {
  it('groups endings by character, counts kinds, and puts the VN group last', () => {
    const id = () => new Types.ObjectId();
    const result = groupVnEndings([
      { _id: id(), characterId: null, name: 'END3', kind: 'other', order: 0, spoiler: 2 },
      { _id: id(), characterId: AKANE, name: 'B', kind: 'bad', order: 2, spoiler: 2 },
      { _id: id(), characterId: AKANE, name: 'A', kind: 'main', order: 1, spoiler: 2, route: null },
    ]);
    expect(result.total).toBe(3);
    expect(result.groups.map((group) => group.characterId)).toEqual([AKANE, null]);
    expect(result.groups[0].counts).toMatchObject({ main: 1, bad: 1, true: 0 });
    expect(result.groups[0].endings.map((entry) => entry.name)).toEqual(['A', 'B']);
  });
});

describe('GET /api/vn-routes/media/:mediaId/endings', () => {
  function response() {
    const res = { status: vi.fn(), json: vi.fn(), locals: {} };
    res.status.mockReturnValue(res);
    return res;
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('is a read route with optional authentication', () => {
    const route = vnRoutesRouter.stack.find(
      (layer) => layer.route?.path === '/media/:mediaId/endings'
    )?.route;
    expect(route?.stack.map((layer: { method: string }) => layer.method)).toEqual(['get', 'get']);
    expect(route?.stack.map((layer: { name: string }) => layer.name)).toEqual([
      'optionalProtect',
      'getVnEndings',
    ]);
  });

  it('returns the endings of the VN grouped by character', async () => {
    const routeId = new Types.ObjectId();
    const endingId = new Types.ObjectId();
    const select = vi.fn().mockReturnValue({
      lean: () =>
        Promise.resolve([
          {
            _id: endingId,
            characterId: 'c6487',
            route: routeId,
            name: 'TRUE END',
            kind: 'true',
            order: 1,
            spoiler: 2,
          },
        ]),
    });
    mocks.mediaExists.mockResolvedValue({ _id: new Types.ObjectId() });
    mocks.endingFind.mockReturnValue({ select });
    const res = response();
    const next = vi.fn();

    await getVnEndings({ params: { mediaId: 'v2002' } } as never, res as never, next);

    expect(mocks.mediaExists).toHaveBeenCalledWith({ contentId: 'v2002', type: 'vn' });
    expect(mocks.endingFind).toHaveBeenCalledWith({ mediaId: 'v2002' });
    expect(next).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith({
      total: 1,
      groups: [
        {
          characterId: 'c6487',
          counts: { main: 0, good: 0, true: 1, normal: 0, bad: 0, harem: 0, other: 0 },
          endings: [
            {
              _id: String(endingId),
              name: 'TRUE END',
              kind: 'true',
              order: 1,
              spoiler: 2,
              route: String(routeId),
              charStats: null,
              myChars: 0,
            },
          ],
        },
      ],
    });
  });

  it('returns 404 for a VN that does not exist', async () => {
    mocks.mediaExists.mockResolvedValue(null);
    const next = vi.fn();
    await getVnEndings(
      { params: { mediaId: 'v999999' } } as never,
      response() as never,
      next
    );
    expect(mocks.endingFind).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
  });
});
