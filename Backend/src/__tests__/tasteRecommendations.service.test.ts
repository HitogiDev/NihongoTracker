import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import {
  getTasteRecommendations,
  parseTasteRecommendationFilters,
  parseTasteRecommendationLimit,
  parseTasteRecommendationType,
  resetTasteRecommendationCache,
} from '../services/tasteRecommendations.service.js';

const mocks = vi.hoisted(() => ({
  aggregate: vi.fn(),
  tasteFind: vi.fn(),
  anilistFind: vi.fn(),
  mediaFind: vi.fn(),
  dismissalFind: vi.fn(),
  statusFind: vi.fn(),
}));

vi.mock('../models/log.model.js', () => ({ default: { aggregate: mocks.aggregate } }));
vi.mock('../models/vnTaste.model.js', () => ({ default: { find: mocks.tasteFind } }));
vi.mock('../models/anilistTaste.model.js', () => ({ default: { find: mocks.anilistFind } }));
vi.mock('../models/media.model.js', () => ({ MediaBase: { find: mocks.mediaFind } }));
vi.mock('../models/userMediaStatus.model.js', () => ({ default: { find: mocks.statusFind } }));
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

const loop = feature('g1', 'Mystery');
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
    expect(await getTasteRecommendations(user, 10)).toEqual({ basedOn: 0, items: [], availableGenres: [] });
    expect(mocks.tasteFind).not.toHaveBeenCalled();
  });

  it('uses AniList data and a shared anime, manga, and light novel history for AniList types', async () => {
    const studio = feature('ast1', 'Studio A');
    const anilistPool = [
      taste('10', { mediaType: 'manga', tags: [loop], developers: [] }),
      taste('11', { mediaType: 'anime', tags: [loop], developers: [studio] }),
      taste('12', { mediaType: 'anime', tags: [feature('g9', 'Mecha')] }),
    ];
    mocks.aggregate.mockResolvedValue([{ _id: '10', minutes: 300 }]);
    mocks.anilistFind.mockImplementation((filter: { mediaId?: { $in: string[] }; mediaType?: string }) =>
      lean(
        filter.mediaId
          ? anilistPool.filter((entry) => filter.mediaId!.$in.includes(entry.mediaId))
          : anilistPool.filter((entry) => (entry as { mediaType?: string }).mediaType === filter.mediaType)
      )
    );
    mocks.dismissalFind.mockReturnValue(lean([]));

    const result = await getTasteRecommendations(user, 10, 'anime');

    expect(mocks.aggregate.mock.calls[0][0][0].$match.type).toEqual({ $in: ['anime', 'manga', 'light-novel'] });
    expect(mocks.tasteFind).not.toHaveBeenCalled();
    expect(mocks.dismissalFind.mock.calls[0][0]).toMatchObject({ mediaType: 'anime' });
    expect(mocks.mediaFind.mock.calls[0][0]).toMatchObject({ type: 'anime' });
    expect(result).toMatchObject({ basedOn: 1, items: [{ contentId: '11', type: 'anime' }] });
  });

  it('does not cache an empty pool', async () => {
    mocks.tasteFind.mockImplementation((filter: { mediaId?: unknown }) => lean(filter.mediaId ? [pool[0]] : []));
    expect((await getTasteRecommendations(user, 10)).items).toEqual([]);
    mocks.tasteFind.mockImplementation((filter: { mediaId?: { $in: string[] } }) =>
      lean(filter.mediaId ? pool.filter((entry) => filter.mediaId!.$in.includes(entry.mediaId)) : pool)
    );
    expect((await getTasteRecommendations(user, 10)).items.length).toBeGreaterThan(0);
  });

  it('filters by genre, minimum score, and list status, and sorts by score', async () => {
    const ratedPool = [
      taste('v1', { tags: [loop, school], writers: [writer] }),
      taste('v2', { tags: [school], writers: [writer], rating: 70 }),
      taste('v3', { tags: [school, loop], rating: 90 }),
      taste('v7', { tags: [school], writers: [writer], rating: 85 }),
      taste('v8', { tags: [school], rating: 60 }),
    ];
    mocks.tasteFind.mockImplementation((filter: { mediaId?: { $in: string[] } }) =>
      lean(filter.mediaId ? ratedPool.filter((entry) => filter.mediaId!.$in.includes(entry.mediaId)) : ratedPool)
    );
    mocks.statusFind.mockReturnValue(lean([{ mediaId: 'v7' }]));

    const byGenre = await getTasteRecommendations(user, 10, 'vn', { genres: ['Mystery'] });
    expect(byGenre.items.map((item) => item.contentId)).toEqual(['v3']);
    expect(byGenre.availableGenres).toEqual(['Mystery']);

    const byScore = await getTasteRecommendations(user, 10, 'vn', { minRating: 75, sort: 'rating' });
    expect(byScore.items.map((item) => item.contentId)).toEqual(['v3', 'v7']);

    const unlisted = await getTasteRecommendations(user, 10, 'vn', { hideListed: true });
    expect(unlisted.items.map((item) => item.contentId)).not.toContain('v7');
    expect(mocks.statusFind.mock.calls[0][0]).toMatchObject({ type: 'vn' });
  });

  it('parses the filters', () => {
    expect(parseTasteRecommendationFilters({ genres: 'Romance, Drama,,Romance', minScore: '7.5', sort: 'rating', hideListed: 'true' })).toEqual({
      genres: ['Romance', 'Drama'],
      minRating: 75,
      sort: 'rating',
      hideListed: true,
    });
    expect(parseTasteRecommendationFilters({ minScore: '0' })).toEqual({});
    expect(() => parseTasteRecommendationFilters({ minScore: '11' })).toThrow();
    expect(() => parseTasteRecommendationFilters({ sort: 'random' })).toThrow();
    expect(() => parseTasteRecommendationFilters({ genres: 'a,b,c,d,e,f' })).toThrow();
  });

  it('parses the type', () => {
    expect(parseTasteRecommendationType(undefined)).toBe('vn');
    expect(parseTasteRecommendationType('light-novel')).toBe('light-novel');
    expect(() => parseTasteRecommendationType('movie')).toThrow();
  });

  it('parses the limit', () => {
    expect(parseTasteRecommendationLimit('5')).toBe(5);
    expect(parseTasteRecommendationLimit('500')).toBe(30);
    expect(parseTasteRecommendationLimit('x')).toBe(12);
  });
});
