import AnilistTaste from '../models/anilistTaste.model.js';
import AnilistTasteSyncState from '../models/anilistTasteSyncState.model.js';
import { Anime, Manga, MediaBase, Reading } from '../models/media.model.js';
import type { AnilistSearchResult } from '../types.js';
import {
  ANILIST_TASTE_TYPES,
  anilistRating,
  anilistTasteFeatures,
  type AnilistTasteMedia,
  type AnilistTasteType,
} from './anilistTaste.js';
import { queueMediaForIndex } from './meilisearch/mediaIndex.js';
import { anilistMediaToDocument } from './searchAnilist.js';
import { resetTasteRecommendationCache } from './tasteRecommendations.service.js';

const ANILIST_URL = 'https://graphql.anilist.co';
const PER_PAGE = 50;
/** AniList allows 30 requests per minute while its API is degraded. */
const REQUEST_SPACING_MS = 2100;
const MAX_ATTEMPTS = 4;
const REQUEST_TIMEOUT_MS = 30_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_AFTER_MS = 30 * DAY_MS;
const DISCOVERY_EVERY_MS = 7 * DAY_MS;

/**
 * The most popular Japanese titles of each type. The sync adds the missing
 * ones to the media collection, so the pool also has titles that nobody logged.
 */
const DISCOVERY: { mediaType: AnilistTasteType; type: 'ANIME' | 'MANGA'; formats: string[]; limit: number }[] = [
  { mediaType: 'anime', type: 'ANIME', formats: ['TV', 'TV_SHORT', 'ONA', 'OVA', 'SPECIAL'], limit: 2500 },
  { mediaType: 'manga', type: 'MANGA', formats: ['MANGA', 'ONE_SHOT'], limit: 2000 },
  { mediaType: 'light-novel', type: 'MANGA', formats: ['NOVEL'], limit: 1000 },
];

const TASTE_FIELDS = `
  id
  popularity
  averageScore
  genres
  tags { id name rank category isMediaSpoiler isGeneralSpoiler isAdult }
  staff(perPage: 25, sort: [RELEVANCE, ID]) { edges { role node { id name { full } } } }
  studios(isMain: true) { nodes { id name isAnimationStudio } }`;

const MEDIA_FIELDS = `
  type
  format
  title { romaji english native }
  coverImage { large }
  bannerImage
  description
  episodes
  duration
  chapters
  volumes
  synonyms
  isAdult
  startDate { year month day }
  endDate { year month day }`;

const IDS_QUERY = `query ($ids: [Int]) {
  Page(perPage: ${PER_PAGE}) { media(id_in: $ids) { ${TASTE_FIELDS} } }
}`;

const POPULAR_QUERY = `query ($page: Int, $type: MediaType, $formats: [MediaFormat]) {
  Page(page: $page, perPage: ${PER_PAGE}) {
    pageInfo { hasNextPage }
    media(type: $type, format_in: $formats, countryOfOrigin: "JP", isAdult: false, sort: POPULARITY_DESC) {
      ${TASTE_FIELDS}
      ${MEDIA_FIELDS}
    }
  }
}`;

type DiscoveredMedia = AnilistTasteMedia & AnilistSearchResult['Page']['media'][number];

interface Budget {
  max: number;
  used: number;
}

interface Counters {
  updated: number;
  createdMedia: number;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

let lastRequestAt = 0;
let running = false;

export function isAnilistTasteSyncRunning(): boolean {
  return running;
}

/** One GraphQL request with request spacing, and retries after rate limits and server errors. */
async function anilistRequest<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const wait = lastRequestAt + REQUEST_SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = Date.now();
    const response = await fetch(ANILIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 429 || response.status >= 500) {
      if (attempt >= MAX_ATTEMPTS) throw new Error(`AniList answered ${response.status}`);
      const retryAfter = Number(response.headers.get('retry-after'));
      const seconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 30 * attempt;
      await sleep(seconds * 1000);
      continue;
    }
    const body = (await response.json()) as { data?: T; errors?: { message?: string }[] };
    if (!response.ok || !body.data) {
      throw new Error(`AniList request failed: ${body.errors?.[0]?.message ?? response.status}`);
    }
    return body.data;
  }
}

async function saveTaste(
  items: { media: AnilistTasteMedia; mediaType: AnilistTasteType }[],
  syncedAt: Date
): Promise<number> {
  if (items.length === 0) return 0;
  await AnilistTaste.bulkWrite(
    items.map(({ media, mediaType }) => ({
      updateOne: {
        filter: { mediaId: String(media.id) },
        update: {
          $set: {
            mediaType,
            ...anilistTasteFeatures(media),
            votes: media.popularity ?? null,
            rating: anilistRating(media.averageScore),
            syncedAt,
          },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return items.length;
}

const MODEL_BY_TYPE = { anime: Anime, manga: Manga, 'light-novel': Reading } as const;

/** Adds the titles that the media collection does not have, and queues them for search. */
async function createMissingMedia(media: DiscoveredMedia[], mediaType: AnilistTasteType): Promise<number> {
  const ids = media.map((item) => String(item.id));
  const existing = new Set(
    (await MediaBase.find({ contentId: { $in: ids } }, { contentId: 1 }).lean()).map((doc) => doc.contentId)
  );
  const docs = media
    .filter((item) => !existing.has(String(item.id)) && item.title?.native)
    .map(anilistMediaToDocument)
    .filter((doc) => doc.type === mediaType);
  if (docs.length === 0) return 0;
  try {
    await MODEL_BY_TYPE[mediaType].insertMany(docs, { ordered: false });
  } catch (error) {
    // Another request can create the same title at the same time. Keep the other inserts.
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  const created = await MediaBase.find({ contentId: { $in: docs.map((doc) => doc.contentId) }, type: mediaType })
    .select('contentId title contentImage coverImage episodes episodeDuration isAdult isAdultImage synonyms type')
    .lean();
  // Search indexing is best effort. The documents are already in MongoDB.
  await queueMediaForIndex(created).catch((error) => console.warn('AniList taste sync: media index failed', error));
  return created.length;
}

/** Fetches the most popular titles. Returns false when the budget ran out first. */
async function discoverPopular(budget: Budget, syncedAt: Date, counters: Counters): Promise<boolean> {
  for (const config of DISCOVERY) {
    const pages = Math.ceil(config.limit / PER_PAGE);
    for (let page = 1; page <= pages; page += 1) {
      if (budget.used >= budget.max) return false;
      budget.used += 1;
      const data = await anilistRequest<{
        Page: { pageInfo: { hasNextPage: boolean }; media: DiscoveredMedia[] };
      }>(POPULAR_QUERY, { page, type: config.type, formats: config.formats });
      const media = data.Page.media;
      counters.createdMedia += await createMissingMedia(media, config.mediaType);
      counters.updated += await saveTaste(
        media.map((item) => ({ media: item, mediaType: config.mediaType })),
        syncedAt
      );
      if (!data.Page.pageInfo.hasNextPage) break;
    }
  }
  return true;
}

/**
 * Refreshes the taste of AniList titles in the media collection, oldest first.
 * Returns false when the budget ran out first.
 */
async function refreshKnownMedia(budget: Budget, syncedAt: Date, counters: Counters): Promise<boolean> {
  const staleBefore = syncedAt.getTime() - REFRESH_AFTER_MS;
  const [media, tastes] = await Promise.all([
    MediaBase.find(
      { type: { $in: ANILIST_TASTE_TYPES }, contentId: { $regex: /^\d+$/ } },
      { contentId: 1, type: 1, _id: 0 }
    ).lean(),
    AnilistTaste.find({}, { mediaId: 1, syncedAt: 1, _id: 0 }).lean(),
  ]);
  const syncedAtById = new Map(tastes.map((taste) => [taste.mediaId, taste.syncedAt.getTime()]));
  const typeById = new Map(media.map((doc) => [doc.contentId, doc.type as AnilistTasteType]));
  const due = media
    .map((doc) => ({ id: doc.contentId, at: syncedAtById.get(doc.contentId) ?? 0 }))
    .filter((item) => item.at < staleBefore)
    .sort((a, b) => a.at - b.at)
    .map((item) => item.id);

  for (let i = 0; i < due.length; i += PER_PAGE) {
    if (budget.used >= budget.max) return false;
    budget.used += 1;
    const ids = due.slice(i, i + PER_PAGE);
    const data = await anilistRequest<{ Page: { media: AnilistTasteMedia[] } }>(IDS_QUERY, {
      ids: ids.map(Number),
    });
    const found = new Map(data.Page.media.map((item) => [String(item.id), item]));
    // A title that AniList no longer has gets empty features, so it waits until the next refresh.
    const items = ids.flatMap((id) => {
      const mediaType = typeById.get(id);
      if (!mediaType) return [];
      const item = found.get(id) ?? {
        id: Number(id),
        genres: [],
        tags: [],
        staff: null,
        studios: null,
        popularity: null,
        averageScore: null,
      };
      return [{ media: item, mediaType }];
    });
    counters.updated += await saveTaste(items, syncedAt);
  }
  return true;
}

export interface AnilistTasteSyncResult {
  requests: number;
  updated: number;
  createdMedia: number;
  /** False when the request budget ran out before all due titles were synced. */
  complete: boolean;
}

/**
 * Syncs taste features from AniList: the most popular titles once a week,
 * then the titles of the media collection that have no data or old data.
 */
export async function runAnilistTasteSync(
  options: { maxRequests?: number; forceDiscovery?: boolean } = {}
): Promise<AnilistTasteSyncResult> {
  if (running) throw new Error('The AniList taste sync is already running');
  running = true;
  const budget: Budget = { max: options.maxRequests ?? Number.POSITIVE_INFINITY, used: 0 };
  const counters: Counters = { updated: 0, createdMedia: 0 };
  const startedAt = new Date();
  try {
    const state = await AnilistTasteSyncState.findOneAndUpdate(
      { key: 'default' },
      { $set: { lastRunAt: startedAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    const lastDiscovery = state?.lastDiscoveryAt?.getTime() ?? 0;
    let complete = true;
    if (options.forceDiscovery || startedAt.getTime() - lastDiscovery >= DISCOVERY_EVERY_MS) {
      complete = await discoverPopular(budget, startedAt, counters);
      if (complete) {
        await AnilistTasteSyncState.updateOne({ key: 'default' }, { $set: { lastDiscoveryAt: startedAt } });
      }
    }
    if (complete) complete = await refreshKnownMedia(budget, startedAt, counters);
    await AnilistTasteSyncState.updateOne(
      { key: 'default' },
      {
        $set: {
          lastSuccessAt: new Date(),
          lastError: null,
          lastRequests: budget.used,
          lastUpdated: counters.updated,
          lastCreatedMedia: counters.createdMedia,
        },
      }
    );
    return { requests: budget.used, ...counters, complete };
  } catch (error) {
    await AnilistTasteSyncState.updateOne(
      { key: 'default' },
      { $set: { lastError: error instanceof Error ? error.message : String(error), lastRequests: budget.used } }
    ).catch(() => undefined);
    throw error;
  } finally {
    running = false;
    if (counters.updated > 0) resetTasteRecommendationCache();
  }
}
