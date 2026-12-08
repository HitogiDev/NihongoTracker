import { Types } from 'mongoose';
import Log from '../models/log.model.js';
import { MediaBase } from '../models/media.model.js';
import VnTaste, { IVnTaste } from '../models/vnTaste.model.js';
import LevelRecommendationDismissal from '../models/levelRecommendationDismissal.model.js';
import type { IMediaDocument } from '../types.js';
import { TASTE_MIN_VOTES } from './vndbFilterPolicy.js';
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
/** The VNs of the profile: the ones with the most logged time. */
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
  expiresAt: number;
}

let poolCache: TastePool | null = null;
let poolRequest: Promise<TastePool> | null = null;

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

async function loadPool(): Promise<TastePool> {
  // Without a vote cache in the dump, `votes` is null and every VN can be recommended.
  const entries = await VnTaste.find(
    { $or: [{ votes: { $gte: TASTE_MIN_VOTES } }, { votes: null }] },
    FEATURE_PROJECTION
  ).lean<TastePoolEntry[]>();
  const { idf, size } = rarityWeights(entries);
  return {
    entries,
    idf,
    fallbackIdf: Math.log(size + 1) + 0.5,
    expiresAt: Date.now() + POOL_CACHE_TTL_MS,
  };
}

/** The recommendation pool and its rarity weights, cached for 6 hours. */
async function getPool(): Promise<TastePool> {
  if (poolCache && poolCache.expiresAt > Date.now()) return poolCache;
  if (!poolRequest) {
    poolRequest = loadPool()
      .then((pool) => {
        poolCache = pool;
        return pool;
      })
      .finally(() => {
        poolRequest = null;
      });
  }
  return poolRequest;
}

export function resetTasteRecommendationCache(): void {
  poolCache = null;
  poolRequest = null;
}

export function parseTasteRecommendationLimit(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return TASTE_RECOMMENDATION_DEFAULT_LIMIT;
  return Math.min(parsed, TASTE_RECOMMENDATION_MAX_LIMIT);
}

export interface TasteRecommendationItem {
  contentId: string;
  type: 'vn';
  title: IMediaDocument['title'];
  contentImage: string | null;
  coverImage: string | null;
  isAdult: boolean;
  isAdultImage: boolean;
  votes: number | null;
  /** VNDB average from 10 to 100. */
  rating: number | null;
  /** Match from 0 to 100, relative to the best match of this list. */
  match: number;
  reasons: TasteReason[];
}

export interface TasteRecommendationsResult {
  /** VNs of the user's history that have taste data. */
  basedOn: number;
  items: TasteRecommendationItem[];
}

interface TasteRecommendationUser {
  _id: Types.ObjectId;
  settings?: { hideAdultFromSearch?: boolean } | null;
}

/** Logged minutes per VN, most first. Private logs count, because only the owner sees the result. */
async function loadHistory(userId: Types.ObjectId): Promise<Map<string, number>> {
  const rows = await Log.aggregate<{ _id: string; minutes: number }>([
    { $match: { user: userId, type: 'vn', mediaId: { $nin: [null, ''] } } },
    { $group: { _id: '$mediaId', minutes: { $sum: { $ifNull: ['$time', 0] } } } },
    { $sort: { minutes: -1 } },
    { $limit: HISTORY_LIMIT },
  ]);
  return new Map(rows.map((row) => [row._id, row.minutes]));
}

/**
 * "For you": VNs with a similar taste profile to the VNs the user logged.
 * Tags weigh by rarity, and shared writers, directors, studios, and seiyuu
 * count too. Each item names the features that matched.
 */
export async function getTasteRecommendations(
  user: TasteRecommendationUser,
  limit: number
): Promise<TasteRecommendationsResult> {
  const history = await loadHistory(user._id);
  if (history.size === 0) return { basedOn: 0, items: [] };

  const [pool, historyFeatures, dismissed] = await Promise.all([
    getPool(),
    VnTaste.find({ mediaId: { $in: [...history.keys()] } }, FEATURE_PROJECTION).lean<TastePoolEntry[]>(),
    LevelRecommendationDismissal.find({ user: user._id, mediaType: 'vn' }, { mediaId: 1 }).lean(),
  ]);
  if (historyFeatures.length === 0) return { basedOn: 0, items: [] };

  const profile = buildTasteProfile(
    historyFeatures.map((features) => ({ features, minutes: history.get(features.mediaId) ?? 0 })),
    pool.idf,
    pool.fallbackIdf
  );
  const hidden = new Set(dismissed.map((entry) => String(entry.mediaId)));

  const scored: { entry: TastePoolEntry; score: number; reasons: TasteReason[] }[] = [];
  for (const entry of pool.entries) {
    if (history.has(entry.mediaId) || hidden.has(entry.mediaId)) continue;
    const { score, reasons } = scoreTasteCandidate(profile, entry, pool.idf, pool.fallbackIdf);
    if (score <= 0 || reasons.length === 0) continue;
    scored.push({ entry, score: score * popularityFactor(entry.votes), reasons });
  }
  scored.sort((a, b) => b.score - a.score || a.entry.mediaId.localeCompare(b.entry.mediaId));
  const top = scored.slice(0, limit * MEDIA_LOOKUP_FACTOR);

  const hideAdult = user.settings?.hideAdultFromSearch === true;
  const media = await MediaBase.find(
    {
      contentId: { $in: top.map(({ entry }) => entry.mediaId) },
      type: 'vn',
      ...(hideAdult ? { isAdult: { $ne: true } } : {}),
    },
    { contentId: 1, title: 1, contentImage: 1, coverImage: 1, isAdult: 1, isAdultImage: 1 }
  ).lean<IMediaDocument[]>();
  const byId = new Map(media.map((doc) => [doc.contentId, doc]));

  const best = top[0]?.score ?? 1;
  const items: TasteRecommendationItem[] = [];
  for (const { entry, score, reasons } of top) {
    const doc = byId.get(entry.mediaId);
    if (!doc) continue;
    items.push({
      contentId: entry.mediaId,
      type: 'vn',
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
  return { basedOn: historyFeatures.length, items };
}
