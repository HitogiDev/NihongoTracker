import { Types } from 'mongoose';
import Log from '../models/log.model.js';
import MediaReview from '../models/mediaReview.model.js';
import { MediaBase } from '../models/media.model.js';
import { IMediaDocument } from '../types.js';
import { multiSearchDocuments } from './meilisearch/meiliSearch.js';

type MediaType = IMediaDocument['type'];

export const BROWSE_MEDIA_TYPES: MediaType[] = [
  'anime',
  'manga',
  'light-novel',
  'vn',
  'game',
  'movie',
  'tv show',
  'book',
];

export const BROWSE_SORTS = [
  'relevance',
  'trending',
  'popular',
  'rated',
  'easiest',
  'hardest',
] as const;
export type BrowseSort = (typeof BROWSE_SORTS)[number];

export const BROWSE_DEFAULT_LIMIT = 24;
export const BROWSE_MAX_LIMIT = 48;
export const BROWSE_MAX_PAGE = 50;
export const BROWSE_MAX_GENRES = 5;
export const BROWSE_MIN_YEAR = 1900;
export const BROWSE_JITEN_MAX = 5;

const TRENDING_WINDOW_DAYS = 7;
const POPULAR_WINDOW_DAYS = 365;
const TRENDING_CACHE_TTL_MS = 60 * 60 * 1000;
const POPULAR_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RATING_CACHE_TTL_MS = 60 * 60 * 1000;
const GENRE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RANKING_MAX_ENTRIES = 5000;
const SEARCH_HITS_PER_INDEX = 100;
const GENRES_LIMIT = 80;
/** Weight of the global mean in the Bayesian rating, in reviews. */
const RATING_PRIOR_WEIGHT = 3;

const TYPE_TO_INDEX: Record<string, string> = {
  anime: 'anime',
  manga: 'manga',
  'light-novel': 'light-novel',
  vn: 'vn',
  movie: 'movie',
  'tv show': 'tv_show',
  game: 'game',
  book: 'book',
};

export interface BrowseFilters {
  q?: string;
  types: MediaType[];
  genres: string[];
  year?: number;
  minJiten?: number;
  maxJiten?: number;
  sort: BrowseSort;
  page: number;
  limit: number;
}

export interface BrowseViewer {
  _id: Types.ObjectId;
  settings?: { hideAdultFromSearch?: boolean } | null;
}

export interface BrowseItem {
  contentId: string;
  type: MediaType;
  title: IMediaDocument['title'];
  contentImage: string | null;
  coverImage: string | null;
  isAdult: boolean;
  isAdultImage: boolean;
  jitenDifficulty: number | null;
  genres: string[];
  year: number | null;
  /** Distinct public loggers in the last year. */
  readers: number;
  /** Distinct public loggers in the last 7 days. */
  trendingReaders: number;
  rating: number | null;
  reviewCount: number;
}

export interface BrowseResult {
  items: BrowseItem[];
  page: number;
  hasMore: boolean;
}

type RankingMap = Map<string, number>;

interface CachedRanking {
  expiresAt: number;
  value: RankingMap;
}

const rankingCache = new Map<string, CachedRanking>();
const rankingRequests = new Map<string, Promise<RankingMap>>();
const genreCache = new Map<string, { expiresAt: number; value: string[] }>();

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function parseBrowseTypes(value: unknown): MediaType[] {
  if (typeof value !== 'string') return [];
  const types = value
    .split(',')
    .map((part) => part.trim())
    .filter((part): part is MediaType =>
      (BROWSE_MEDIA_TYPES as string[]).includes(part)
    );
  return [...new Set(types)];
}

export function parseBrowseGenres(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const genres = value
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && part.length <= 60);
  return [...new Set(genres)].slice(0, BROWSE_MAX_GENRES);
}

export function parseBrowseYear(value: unknown): number | undefined {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return undefined;
  const maxYear = new Date().getUTCFullYear() + 2;
  if (parsed < BROWSE_MIN_YEAR || parsed > maxYear) return undefined;
  return parsed;
}

export function parseBrowseJiten(value: unknown): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.round(clamp(parsed, 0, BROWSE_JITEN_MAX) * 100) / 100;
}

/** A search orders by relevance by default. Other browsing orders by popularity. */
export function parseBrowseSort(value: unknown, hasQuery: boolean): BrowseSort {
  const fallback: BrowseSort = hasQuery ? 'relevance' : 'popular';
  if (!(BROWSE_SORTS as readonly unknown[]).includes(value)) return fallback;
  if (value === 'relevance' && !hasQuery) return fallback;
  return value as BrowseSort;
}

export function parseBrowsePage(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(Math.floor(parsed), BROWSE_MAX_PAGE);
}

export function parseBrowseLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return BROWSE_DEFAULT_LIMIT;
  return Math.min(Math.floor(parsed), BROWSE_MAX_LIMIT);
}

/**
 * Bayesian average that pulls titles with few reviews toward the global mean.
 * One 5-star review does not outrank many 4.5-star reviews.
 */
export function weightedRating(
  average: number,
  count: number,
  globalMean: number,
  priorWeight = RATING_PRIOR_WEIGHT
): number {
  if (count <= 0) return globalMean;
  return (priorWeight * globalMean + average * count) / (priorWeight + count);
}

/** Anime use the airing date, VNs the release year, and books the publication date. */
export function buildYearFilter(year: number): Record<string, unknown> {
  return {
    $or: [
      {
        airingStartDate: {
          $gte: new Date(Date.UTC(year, 0, 1)),
          $lt: new Date(Date.UTC(year + 1, 0, 1)),
        },
      },
      { releaseYear: year },
      { publishedDate: { $regex: `^${year}` } },
    ],
  };
}

export function mediaYear(media: {
  airingStartDate?: Date | null;
  releaseYear?: number | null;
  publishedDate?: string | null;
}): number | null {
  if (media.airingStartDate) {
    const date = new Date(media.airingStartDate);
    if (!Number.isNaN(date.getTime())) return date.getUTCFullYear();
  }
  if (typeof media.releaseYear === 'number') return media.releaseYear;
  const published = /^(\d{4})/.exec(media.publishedDate ?? '');
  return published ? Number(published[1]) : null;
}

async function cachedRanking(
  key: string,
  ttlMs: number,
  load: () => Promise<RankingMap>
): Promise<RankingMap> {
  const cached = rankingCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  let request = rankingRequests.get(key);
  if (!request) {
    request = load()
      .then((value) => {
        rankingCache.set(key, { expiresAt: Date.now() + ttlMs, value });
        return value;
      })
      .finally(() => rankingRequests.delete(key));
    rankingRequests.set(key, request);
  }
  return request;
}

/** Distinct users with public logs per media ID, most logged first. */
async function loadLoggers(windowDays: number): Promise<RankingMap> {
  const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const rows = await Log.aggregate<{ _id: string; users: number }>([
    {
      $match: {
        date: { $gte: cutoff },
        mediaId: { $nin: [null, ''] },
        private: { $ne: true },
      },
    },
    { $group: { _id: { mediaId: '$mediaId', user: '$user' } } },
    { $group: { _id: '$_id.mediaId', users: { $sum: 1 } } },
    { $sort: { users: -1, _id: 1 } },
    { $limit: RANKING_MAX_ENTRIES },
  ]).allowDiskUse(true);
  return new Map(rows.map((row) => [row._id, row.users]));
}

function getTrendingLoggers(): Promise<RankingMap> {
  return cachedRanking('trending', TRENDING_CACHE_TTL_MS, () =>
    loadLoggers(TRENDING_WINDOW_DAYS)
  );
}

function getPopularLoggers(): Promise<RankingMap> {
  return cachedRanking('popular', POPULAR_CACHE_TTL_MS, () =>
    loadLoggers(POPULAR_WINDOW_DAYS)
  );
}

/** Weighted review score per media ID, best first. */
function getRatingRanking(): Promise<RankingMap> {
  return cachedRanking('rated', RATING_CACHE_TTL_MS, async () => {
    const rows = await MediaReview.aggregate<{
      _id: string;
      average: number;
      count: number;
    }>([
      { $match: { rating: { $gte: 0.5 } } },
      {
        $group: {
          _id: '$mediaContentId',
          average: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]);
    const totalCount = rows.reduce((sum, row) => sum + row.count, 0);
    const globalMean = totalCount
      ? rows.reduce((sum, row) => sum + row.average * row.count, 0) / totalCount
      : 0;
    return new Map(
      rows
        .map(
          (row) =>
            [row._id, weightedRating(row.average, row.count, globalMean)] as const
        )
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, RANKING_MAX_ENTRIES)
    );
  });
}

export function resetBrowseCaches(): void {
  rankingCache.clear();
  rankingRequests.clear();
  genreCache.clear();
}

/**
 * Content IDs in relevance order. Equal scores rank popular titles first.
 * Falls back to a title match when Meilisearch fails.
 */
async function searchContentIds(
  query: string,
  types: MediaType[],
  popular: RankingMap
): Promise<string[]> {
  try {
    const result = await multiSearchDocuments(
      types.map((type) => ({
        indexUid: TYPE_TO_INDEX[type],
        q: query,
        limit: SEARCH_HITS_PER_INDEX,
        showRankingScore: true,
      }))
    );
    const hits = result.results
      .flatMap((entry) => entry.hits as { contentId?: string; _rankingScore?: number }[])
      .sort(
        (a, b) =>
          (b._rankingScore ?? 0) - (a._rankingScore ?? 0) ||
          (popular.get(b.contentId ?? '') ?? 0) -
            (popular.get(a.contentId ?? '') ?? 0)
      );
    return [
      ...new Set(
        hits
          .map((hit) => hit.contentId)
          .filter((id): id is string => typeof id === 'string')
      ),
    ];
  } catch (error) {
    console.warn('Browse search fell back to MongoDB:', error);
    const pattern = new RegExp(escapeRegex(query), 'i');
    const rows = await MediaBase.find({
      type: { $in: types },
      $or: [
        { 'title.contentTitleNative': pattern },
        { 'title.contentTitleRomaji': pattern },
        { 'title.contentTitleEnglish': pattern },
      ],
    })
      .select('contentId')
      .limit(SEARCH_HITS_PER_INDEX)
      .lean<{ contentId: string }[]>();
    return rows.map((row) => row.contentId);
  }
}

const ITEM_FIELDS =
  'contentId type title contentImage coverImage isAdult isAdultImage jitenDifficulty genres airingStartDate releaseYear publishedDate';

type BrowseMedia = Pick<
  IMediaDocument,
  | 'contentId'
  | 'type'
  | 'title'
  | 'contentImage'
  | 'coverImage'
  | 'isAdult'
  | 'isAdultImage'
  | 'jitenDifficulty'
  | 'genres'
  | 'airingStartDate'
  | 'releaseYear'
  | 'publishedDate'
>;

/** Orders media by the position of their content ID in `orderedIds`. */
function orderByIds(media: BrowseMedia[], orderedIds: string[]): BrowseMedia[] {
  const position = new Map(orderedIds.map((id, index) => [id, index]));
  return [...media].sort(
    (a, b) =>
      (position.get(a.contentId) ?? Number.MAX_SAFE_INTEGER) -
      (position.get(b.contentId) ?? Number.MAX_SAFE_INTEGER)
  );
}

/**
 * Pages over ranked IDs first, in rank order.
 * When a ranking runs out, `fillUnranked` continues with media that have no rank.
 */
async function pageRanked(
  filter: Record<string, unknown>,
  rankedIds: string[],
  offset: number,
  limit: number,
  fillUnranked: boolean
): Promise<{ media: BrowseMedia[]; hasMore: boolean }> {
  const matchedRanked = rankedIds.length
    ? orderByIds(
        await MediaBase.find({ ...filter, contentId: { $in: rankedIds } })
          .select(ITEM_FIELDS)
          .lean<BrowseMedia[]>(),
        rankedIds
      )
    : [];
  const rankedPage = matchedRanked.slice(offset, offset + limit + 1);
  if (rankedPage.length > limit || !fillUnranked) {
    return {
      media: rankedPage.slice(0, limit),
      hasMore: rankedPage.length > limit,
    };
  }

  const tailOffset = Math.max(0, offset - matchedRanked.length);
  const tailLimit = limit - rankedPage.length;
  const tail = await MediaBase.find({
    ...filter,
    contentId: { $nin: rankedIds },
  })
    .select(ITEM_FIELDS)
    .sort({ _id: -1 })
    .skip(tailOffset)
    .limit(tailLimit + 1)
    .lean<BrowseMedia[]>();
  return {
    media: [...rankedPage, ...tail.slice(0, tailLimit)],
    hasMore: tail.length > tailLimit,
  };
}

async function loadReviewStats(
  contentIds: string[]
): Promise<Map<string, { average: number; count: number }>> {
  if (!contentIds.length) return new Map();
  const rows = await MediaReview.aggregate<{
    _id: string;
    average: number;
    count: number;
  }>([
    { $match: { mediaContentId: { $in: contentIds }, rating: { $gte: 0.5 } } },
    {
      $group: {
        _id: '$mediaContentId',
        average: { $avg: '$rating' },
        count: { $sum: 1 },
      },
    },
  ]);
  return new Map(
    rows.map((row) => [row._id, { average: row.average, count: row.count }])
  );
}

export async function browseMedia(
  filters: BrowseFilters,
  viewer: BrowseViewer | null
): Promise<BrowseResult> {
  const types = filters.types.length ? filters.types : BROWSE_MEDIA_TYPES;
  const offset = (filters.page - 1) * filters.limit;

  const conditions: Record<string, unknown>[] = [{ type: { $in: types } }];
  // Visitors without an account never see adult titles.
  if (!viewer || viewer.settings?.hideAdultFromSearch) {
    conditions.push({ isAdult: { $ne: true } });
  }
  if (filters.genres.length) conditions.push({ genres: { $all: filters.genres } });
  if (filters.year !== undefined) conditions.push(buildYearFilter(filters.year));
  if (filters.minJiten !== undefined || filters.maxJiten !== undefined) {
    conditions.push({
      jitenDifficulty: {
        $ne: null,
        ...(filters.minJiten !== undefined ? { $gte: filters.minJiten } : {}),
        ...(filters.maxJiten !== undefined ? { $lte: filters.maxJiten } : {}),
      },
    });
  }
  if (filters.sort === 'easiest' || filters.sort === 'hardest') {
    conditions.push({ jitenDifficulty: { $ne: null } });
  }

  const [trending, popular] = await Promise.all([
    getTrendingLoggers(),
    getPopularLoggers(),
  ]);

  const query = filters.q?.trim();
  let searchIds: string[] = [];
  if (query) {
    searchIds = await searchContentIds(query, types, popular);
    if (!searchIds.length) return { items: [], page: filters.page, hasMore: false };
    conditions.push({ contentId: { $in: searchIds } });
  }
  const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };

  let page: { media: BrowseMedia[]; hasMore: boolean };
  if (filters.sort === 'easiest' || filters.sort === 'hardest') {
    const rows = await MediaBase.find(filter)
      .select(ITEM_FIELDS)
      .sort({ jitenDifficulty: filters.sort === 'easiest' ? 1 : -1, _id: 1 })
      .skip(offset)
      .limit(filters.limit + 1)
      .lean<BrowseMedia[]>();
    page = { media: rows.slice(0, filters.limit), hasMore: rows.length > filters.limit };
  } else if (filters.sort === 'relevance') {
    page = await pageRanked(filter, searchIds, offset, filters.limit, false);
  } else {
    let ranking = popular;
    if (filters.sort === 'trending') ranking = trending;
    if (filters.sort === 'rated') ranking = await getRatingRanking();
    // A search keeps unranked matches. Trending and top rated show only ranked titles.
    const fillUnranked = Boolean(query) || filters.sort === 'popular';
    page = await pageRanked(
      filter,
      [...ranking.keys()],
      offset,
      filters.limit,
      fillUnranked
    );
  }

  const reviews = await loadReviewStats(page.media.map((media) => media.contentId));
  return {
    page: filters.page,
    hasMore: page.hasMore && filters.page < BROWSE_MAX_PAGE,
    items: page.media.map((media) => {
      const review = reviews.get(media.contentId);
      return {
        contentId: media.contentId,
        type: media.type,
        title: media.title,
        contentImage: media.contentImage ?? null,
        coverImage: media.coverImage ?? null,
        isAdult: Boolean(media.isAdult),
        isAdultImage: Boolean(media.isAdultImage),
        jitenDifficulty:
          typeof media.jitenDifficulty === 'number' ? media.jitenDifficulty : null,
        genres: (media.genres ?? []).slice(0, 3),
        year: mediaYear(media),
        readers: popular.get(media.contentId) ?? 0,
        trendingReaders: trending.get(media.contentId) ?? 0,
        rating: review ? Math.round(review.average * 10) / 10 : null,
        reviewCount: review?.count ?? 0,
      };
    }),
  };
}

/** Most common genres of the media types, cached for 6 hours. */
export async function getBrowseGenres(types: MediaType[]): Promise<string[]> {
  const selected = types.length ? [...types].sort() : [...BROWSE_MEDIA_TYPES].sort();
  const key = selected.join(',');
  const cached = genreCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const rows = await MediaBase.aggregate<{ _id: string }>([
    { $match: { type: { $in: selected }, 'genres.0': { $exists: true } } },
    { $unwind: '$genres' },
    { $group: { _id: '$genres', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: GENRES_LIMIT },
  ]).allowDiskUse(true);
  const value = rows
    .map((row) => row._id)
    .filter((genre): genre is string => typeof genre === 'string' && genre.length > 0)
    .sort((a, b) => a.localeCompare(b));
  genreCache.set(key, { expiresAt: Date.now() + GENRE_CACHE_TTL_MS, value });
  return value;
}
