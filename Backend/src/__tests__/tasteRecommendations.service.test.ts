import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import {
  getTasteRecommendations,
  parseTasteRecommendationLimit,
  resetTasteRecommendationCache,
} from '../services/tasteRecommendations.service.js';

const mocks = vi.hoisted(() => ({
  aggregate: vi.fn(),
  tasteFind: vi.fn(),
  mediaFind: vi.fn(),
  dismissalFind: vi.fn(),
}));

vi.mock('../models/log.model.js', () => ({ default: { aggregate: mocks.aggregate } }));
vi.mock('../models/vnTaste.model.js', () => ({ default: { find: mocks.tasteFind } }));
vi.mock('../models/media.model.js', () => ({ MediaBase: { find: mocks.mediaFind } }));
vi.mock('../models/levelRecommendationDismissal.model.js', () => ({
  default: { find: mocks.dismissalFind },
}));

const lean = (result: unknown[]) => ({ lean: vi.fn(async () => result) });

const feature = (id: string, name: string) => ({ id, name, w: 1 });
const taste = (mediaId: string, patch: Record<string, unknown> = {}) => ({
  mediaId,
  tags: [],
  writers: [],
  directors: [],
  seiyuu: [],
  developers: [],
  votes: 500,
  rating: 80,
  ...patch,
});
const media = (contentId: string, isAdult = false) => ({
  contentId,
  title: { contentTitleNative: contentId },
  contentImage: null,
  coverImage: null,
  isAdult,
  isAdultImage: false,
});

const loop = feature('g1', 'Time Loop');
const school = feature('g2', 'School');
const writer = feature('s1', 'Writer A');

const pool = [
  taste('v1', { tags: [loop, school], writers: [writer] }),
  taste('v2', { tags: [school], writers: [writer] }),
  taste('v3', { tags: [school] }),
  taste('v4', { tags: [loop] }),
  taste('v5', { tags: [feature('g9', 'Mecha')] }),
  taste('v6', { tags: [loop], writers: [writer] }),
];

const user = { _id: new Types.ObjectId(), settings: { hideAdultFromSearch: true } };

beforeEach(() => {
  vi.clearAllMocks();
  resetTasteRecommendationCache();
  mocks.aggregate.mockResolvedValue([{ _id: 'v1', minutes: 1200 }]);
  mocks.tasteFind.mockImplementation((filter: { mediaId?: { $in: string[] } }) =>
    lean(filter.mediaId ? pool.filter((entry) => filter.mediaId!.$in.includes(entry.mediaId)) : pool)
  );
  mocks.dismissalFind.mockReturnValue(lean([{ mediaId: 'v4' }]));
  mocks.mediaFind.mockImplementation((filter: { contentId: { $in: string[] }; isAdult?: unknown }) =>
    lean(
      filter.contentId.$in
        .map((id) => media(id, id === 'v6'))
        .filter((doc) => !(filter.isAdult && doc.isAdult))
    )
  );
});

describe('getTasteRecommendations', () => {
  it('ranks shared writers first and skips logged, hidden, adult, and unrelated VNs', async () => {
    const result = await getTasteRecommendations(user, 10);
    expect(result.basedOn).toBe(1);
    expect(result.items.map((item) => item.contentId)).toEqual(['v2', 'v3']);
    expect(result.items[0]).toMatchObject({ match: 100, reasons: [{ kind: 'writer', name: 'Writer A' }, { kind: 'tag', name: 'School' }] });
    expect(mocks.mediaFind.mock.calls[0][0]).toMatchObject({ isAdult: { $ne: true } });
  });

  it('returns nothing without a VN history', async () => {
    mocks.aggregate.mockResolvedValue([]);
    expect(await getTasteRecommendations(user, 10)).toEqual({ basedOn: 0, items: [] });
    expect(mocks.tasteFind).not.toHaveBeenCalled();
  });

  it('parses the limit', () => {
    expect(parseTasteRecommendationLimit('5')).toBe(5);
    expect(parseTasteRecommendationLimit('500')).toBe(30);
    expect(parseTasteRecommendationLimit('x')).toBe(12);
  });
});
