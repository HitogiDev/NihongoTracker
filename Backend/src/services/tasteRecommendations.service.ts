import { Types } from 'mongoose';
import Log from '../models/log.model.js';
import { MediaBase } from '../models/media.model.js';
import VnTaste, { IVnTaste } from '../models/vnTaste.model.js';
import AnilistTaste from '../models/anilistTaste.model.js';
import LevelRecommendationDismissal from '../models/levelRecommendationDismissal.model.js';
import UserMediaStatus from '../models/userMediaStatus.model.js';
import type { IMediaDocument } from '../types.js';
import { TASTE_MIN_VOTES } from './vndbFilterPolicy.js';
import {
  ANILIST_TASTE_MIN_POPULARITY,
  ANILIST_TASTE_TYPES,
  isAnilistTasteType,
} from './anilistTaste.js';
import { customError } from '../middlewares/errorMiddleware.js';
import {
  buildTasteProfile,
  popularityFactor,
  rarityWeights,
  scoreTasteCandidate,
  type TasteReason,
  type VnTasteFeatures,
} from './vnTaste.js';

export const TASTE_RECOMMENDATION_DEFAULT_LIMIT = 12;
export const TASTE_RECOMMENDATION_MAX_LIMIT = 30;
export const TASTE_RECOMMENDATION_TYPES = ['vn', ...ANILIST_TASTE_TYPES] as const;
export type TasteRecommendationType = (typeof TASTE_RECOMMENDATION_TYPES)[number];
export const TASTE_RECOMMENDATION_SORTS = ['match', 'rating', 'popularity'] as const;
export type TasteRecommendationSort = (typeof TASTE_RECOMMENDATION_SORTS)[number];
export const TASTE_FILTER_MAX_GENRES = 5;
/**
 * VNDB has no genres. These taste tags work as genres. The most common
 * VNDB tags are character traits, so they do not.
 */
const VN_GENRE_TAGS = new Set([
  'Action',
  'Comedy',
  'Crime',
  'Cyberpunk',
  'Dark Fantasy',
  'Drama',
  'Dystopia',
  'Fantasy',
  'High Fantasy',
  'Horror',
  'Magic',
  'Mecha',
  'Military',
  'Murder Mystery',
  'Mystery',
  'Nakige',
  'Otome Game',
  'Philosophy',
  'Psychological Horror',
  'Romance',
  'Science Fiction',
  'Slice of Life',
  'Sports',
  'Superpowers',
  'Suspense',
  'Thriller',
  'Time Travel',
  'Utsuge',
  'War',
]);
/** Other sorts reorder this many of the best matches, so every title still fits the taste. */
const SORT_CANDIDATES = 100;
/** The titles of the profile: the ones with the most logged time. */
const HISTORY_LIMIT = 200;
const POOL_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
/** Candidates whose media is loaded, so adult and missing titles can be skipped. */
const MEDIA_LOOKUP_FACTOR = 4;

type TastePoolEntry = Pick<IVnTaste, 'mediaId' | 'votes' | 'rating'> & VnTasteFeatures;

interface TastePool {
  entries: TastePoolEntry[];
  idf: Map<string, number>;
  /** The rarity of a feature that no pool VN has: the rarest possible. */
  fallbackIdf: number;
  /** The genres that the filter offers, most common first. */
  genres: string[];
  expiresAt: number;
}

const poolCache = new Map<TasteRecommendationType, TastePool>();
const poolRequests = new Map<TasteRecommendationType, Promise<TastePool>>();

const FEATURE_PROJECTION = {
  _id: 0,
  mediaId: 1,
  tags: 1,
  writers: 1,
  directors: 1,
  seiyuu: 1,
  developers: 1,
  votes: 1,
  rating: 1,
} as const;

/** The taste features of the given titles of one family: VNs or AniList titles. */
function findFeatures(type: TasteRecommendationType, mediaIds: string[]): Promise<TastePoolEntry[]> {
  const filter = { mediaId: { $in: mediaIds } };
  return type === 'vn'
    ? VnTaste.find(filter, FEATURE_PROJECTION).lean<TastePoolEntry[]>()
    : AnilistTaste.find(filter, FEATURE_PROJECTION).lean<TastePoolEntry[]>();
}

async function loadPool(type: TasteRecommendationType): Promise<TastePool> {
  // Without a vote cache in the dump, `votes` is null and every VN can be recommended.
  const entries =
    type === 'vn'
      ? await VnTaste.find(
          { $or: [{ votes: { $gte: TASTE_MIN_VOTES } }, { votes: null }] },
          FEATURE_PROJECTION
        ).lean<TastePoolEntry[]>()
      : await AnilistTaste.find(
          { mediaType: type, votes: { $gte: ANILIST_TASTE_MIN_POPULARITY } },
          FEATURE_PROJECTION
        ).lean<TastePoolEntry[]>();
  const { idf, size } = rarityWeights(entries);
  const genreCounts = new Map<string, number>();
  for (const entry of entries) {
    for (const genre of entryGenres(type, entry)) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  }
  const genres = [...genreCounts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name]) => name);
  return {
    entries,
    idf,
    fallbackIdf: Math.log(size + 1) + 0.5,
    genres,
    expiresAt: Date.now() + POOL_CACHE_TTL_MS,
  };
}

/** AniList genres have an "ag:" feature ID. VNs use the taste tags of `VN_GENRE_TAGS`. */
function entryGenres(type: TasteRecommendationType, entry: Pick<TastePoolEntry, 'tags'>): string[] {
  const tags = entry.tags ?? [];
  return type === 'vn'
    ? tags.filter((tag) => VN_GENRE_TAGS.has(tag.name)).map((tag) => tag.name)
    : tags.filter((tag) => tag.id.startsWith('ag:')).map((tag) => tag.name);
}

/** The recommendation pool of one type and its rarity weights, cached for 6 hours. */
async function getPool(type: TasteRecommendationType): Promise<TastePool> {
  const cached = poolCache.get(type);
  if (cached && cached.expiresAt > Date.now()) return cached;
  let request = poolRequests.get(type);
  if (!request) {
    request = loadPool(type)
      .then((pool) => {
        // Do not cache an empty pool, so data from the first sync shows at once.
        if (pool.entries.length > 0) poolCache.set(type, pool);
        return pool;
      })
      .finally(() => {
        poolRequests.delete(type);
      });
    poolRequests.set(type, request);
  }
  return request;
}

export function resetTasteRecommendationCache(): void {
  poolCache.clear();
  poolRequests.clear();
}

/** The type of "For you" recommendations. VN is the default. */
export function parseTasteRecommendationType(value: unknown): TasteRecommendationType {
  if (value === undefined || value === '') return 'vn';
  if (value === 'vn' || isAnilistTasteType(value)) return value;
  throw new customError('Invalid recommendation type', 400);
}

export function parseTasteRecommendationLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return TASTE_RECOMMENDATION_DEFAULT_LIMIT;
  return Math.min(parsed, TASTE_RECOMMENDATION_MAX_LIMIT);
}

export interface TasteRecommendationFilters {
  /** Every genre must match. */
  genres?: string[];
  /** Minimum VNDB or AniList average, from 10 to 100. */
  minRating?: number;
  sort?: TasteRecommendationSort;
  /** Leave out titles with a status in the user's immersion list. */
  hideListed?: boolean;
}

export function parseTasteRecommendationFilters(query: Record<string, unknown>): TasteRecommendationFilters {
  const filters: TasteRecommendationFilters = {};
  if (typeof query.genres === 'string') {
    const genres = [
      ...new Set(
        query.genres
          .split(',')
          .map((genre) => genre.trim().slice(0, 80))
          .filter(Boolean)
      ),
    ];
    if (genres.length > TASTE_FILTER_MAX_GENRES) {
      throw new customError(`Choose at most ${TASTE_FILTER_MAX_GENRES} genres`, 400);
    }
    if (genres.length) filters.genres = genres;
  }
  if (query.minScore !== undefined && query.minScore !== '') {
    const score = Number(query.minScore);
    if (!Number.isFinite(score) || score < 0 || score > 10) {
      throw new customError('The minimum score must be from 0 to 10', 400);
    }
    if (score > 0) filters.minRating = Math.round(score * 10);
  }
  if (query.sort !== undefined && query.sort !== '') {
    if (!(TASTE_RECOMMENDATION_SORTS as readonly unknown[]).includes(query.sort)) {
      throw new customError('Invalid sort', 400);
    }
    filters.sort = query.sort as TasteRecommendationSort;
  }
  if (query.hideListed === 'true' || query.hideListed === '1') filters.hideListed = true;
  return filters;
}

export interface TasteRecommendationItem {
  contentId: string;
  type: TasteRecommendationType;
  title: IMediaDocument['title'];
  contentImage: string | null;
  coverImage: string | null;
  isAdult: boolean;
  isAdultImage: boolean;
  votes: number | null;
  /** VNDB or AniList average from 10 to 100. */
  rating: number | null;
  /** Match from 0 to 100, relative to the best match of this list. */
  match: number;
  reasons: TasteReason[];
}

export interface TasteRecommendationsResult {
  /** Titles of the user's history that have taste data. */
  basedOn: number;
  items: TasteRecommendationItem[];
  /** The genres that the filter offers for this type. */
  availableGenres: string[];
}

interface TasteRecommendationUser {
  _id: Types.ObjectId;
  settings?: { hideAdultFromSearch?: boolean } | null;
}

/**
 * Logged minutes per title, most first. Private logs count, because only the owner sees the result.
 * AniList titles share one profile, because anime, manga, and light novels share tags and staff.
 */
async function loadHistory(userId: Types.ObjectId, type: TasteRecommendationType): Promise<Map<string, number>> {
  const types = type === 'vn' ? ['vn'] : [...ANILIST_TASTE_TYPES];
  const rows = await Log.aggregate<{ _id: string; minutes: number }>([
    { $match: { user: userId, type: { $in: types }, mediaId: { $nin: [null, ''] } } },
    { $group: { _id: '$mediaId', minutes: { $sum: { $ifNull: ['$time', 0] } } } },
    { $sort: { minutes: -1 } },
    { $limit: HISTORY_LIMIT },
  ]);
  return new Map(rows.map((row) => [row._id, row.minutes]));
}

/**
 * "For you": titles with a similar taste profile to the titles the user logged.
 * VNs use VNDB data. Anime, manga, and light novels use AniList data.
 * Tags weigh by rarity, and shared writers, directors, studios, and seiyuu
 * count too. Each item names the features that matched.
 */
export async function getTasteRecommendations(
  user: TasteRecommendationUser,
  limit: number,
  type: TasteRecommendationType = 'vn',
  filters: TasteRecommendationFilters = {}
): Promise<TasteRecommendationsResult> {
  const history = await loadHistory(user._id, type);
  if (history.size === 0) return { basedOn: 0, items: [], availableGenres: [] };

  const [pool, historyFeatures, dismissed, listed] = await Promise.all([
    getPool(type),
    findFeatures(type, [...history.keys()]),
    LevelRecommendationDismissal.find({ user: user._id, mediaType: type }, { mediaId: 1 }).lean(),
    filters.hideListed
      ? UserMediaStatus.find(
          { user: user._id, type, $or: [{ status: { $ne: null } }, { completed: true }] },
          { mediaId: 1 }
        ).lean()
      : Promise.resolve([]),
  ]);
  if (historyFeatures.length === 0) return { basedOn: 0, items: [], availableGenres: pool.genres };

  const profile = buildTasteProfile(
    historyFeatures.map((features) => ({ features, minutes: history.get(features.mediaId) ?? 0 })),
    pool.idf,
    pool.fallbackIdf
  );
  const hidden = new Set([...dismissed, ...listed].map((entry) => String(entry.mediaId)));
  const genres = filters.genres ?? [];
  const minRating = filters.minRating ?? 0;
  const sort = filters.sort ?? 'match';

  const scored: { entry: TastePoolEntry; score: number; reasons: TasteReason[] }[] = [];
  for (const entry of pool.entries) {
    if (history.has(entry.mediaId) || hidden.has(entry.mediaId)) continue;
    if (minRating > 0 && (entry.rating ?? 0) < minRating) continue;
    if (genres.length > 0) {
      const own = new Set(entryGenres(type, entry));
      if (!genres.every((genre) => own.has(genre))) continue;
    }
    const { score, reasons } = scoreTasteCandidate(profile, entry, pool.idf, pool.fallbackIdf);
    if (score <= 0 || reasons.length === 0) continue;
    scored.push({ entry, score: score * popularityFactor(entry.votes), reasons });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.mediaId.localeCompare(b.entry.mediaId));
  const best = scored[0]?.score ?? 1;
  let top = scored.slice(0, sort === 'match' ? limit * MEDIA_LOOKUP_FACTOR : SORT_CANDIDATES);
  if (sort !== 'match') {
    const key = (entry: TastePoolEntry) => (sort === 'rating' ? entry.rating : entry.votes) ?? -1;
    top = [...top].sort((a, b) => key(b.entry) - key(a.entry) || b.score - a.score);
  }

  const hideAdult = user.settings?.hideAdultFromSearch === true;
  const media = await MediaBase.find(
    {
      contentId: { $in: top.map(({ entry }) => entry.mediaId) },
      type,
      ...(hideAdult ? { isAdult: { $ne: true } } : {}),
    },
    { contentId: 1, title: 1, contentImage: 1, coverImage: 1, isAdult: 1, isAdultImage: 1 }
  ).lean<IMediaDocument[]>();
  const byId = new Map(media.map((doc) => [doc.contentId, doc]));

  const items: TasteRecommendationItem[] = [];
  for (const { entry, score, reasons } of top) {
    const doc = byId.get(entry.mediaId);
    if (!doc) continue;
    items.push({
      contentId: entry.mediaId,
      type,
      title: doc.title,
      contentImage: doc.contentImage ?? null,
      coverImage: doc.coverImage ?? null,
      isAdult: Boolean(doc.isAdult),
      isAdultImage: Boolean(doc.isAdultImage),
      votes: entry.votes ?? null,
      rating: entry.rating ?? null,
      match: Math.max(1, Math.round((score / best) * 100)),
      reasons,
    });
    if (items.length >= limit) break;
  }
  return { basedOn: historyFeatures.length, items, availableGenres: pool.genres };
}
