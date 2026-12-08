import type { UpdateQuery } from 'mongoose';
import os from 'os';
import path from 'path';
import type { IMediaDocument } from '../types.js';
import VndbDumpSyncState, {
  VNDB_DUMP_SYNC_STATE_ID,
  IVndbDumpSyncCounters,
  IVndbDumpSyncState,
} from '../models/vndbDumpSyncState.model.js';
import { MediaBase } from '../models/media.model.js';
import { getVndbDumpFileName, downloadVndbDump } from './vndbDumpClient.js';
import {
  extractVndbDump,
  cleanupDumpDir,
} from './vndbDumpExtractor.js';
import {
  readHeaderFile,
  streamTsvRows,
  parseVndbReleaseYear,
} from './vndbDumpParser.js';
import {
  mapLanguageCode,
  buildVndbImageUrl,
  parseVnAliases,
  buildVnScreenshots,
  pickVnBannerScreenshot,
  IVnScreenshot,
  IVndbScreenshotInfo,
  IVnCharacterLink,
  cleanVndbDescription,
  isVnCharacterRole,
  mergeVnCharacterLink,
  parseVndbBirthday,
  parseVndbPositiveInt,
  parseVndbSpoiler,
  TASTE_MAX_SEIYUU,
} from './vndbFilterPolicy.js';
import VnCharacter from '../models/vnCharacter.model.js';
import VnTaste from '../models/vnTaste.model.js';
import { resetTasteRecommendationCache } from './tasteRecommendations.service.js';
import {
  addTagVote,
  vnTagsFromVotes,
  type TagInfo,
  type TagVoteTotal,
  type TasteFeature,
} from './vnTaste.js';
import { addDocuments, deleteDocuments } from './meilisearch/meiliSearch.js';

export type VndbSyncTrigger = 'manual' | 'scheduled';

export interface IVndbDumpSyncStatusResponse {
  isRunning: boolean;
  currentPhase: string;
  currentMessage: string;
  lastTrigger: 'manual' | 'scheduled' | 'unknown';
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  lastSuccessfulAt: Date | null;
  lastFailedAt: Date | null;
  lastError: string;
  lastDumpFileName: string;
  counters: IVndbDumpSyncCounters;
  updatedAt: Date | null;
}

export interface IStartVndbDumpSyncResult {
  started: boolean;
  message: string;
  status: IVndbDumpSyncStatusResponse;
}

interface IStartVndbDumpSyncOptions {
  force?: boolean;
}

interface INormalizedVnMedia {
  contentId: string;
  type: 'vn';
  title: {
    contentTitleNative: string;
    contentTitleRomaji: string | null;
    contentTitleEnglish: string | null;
  };
  contentImage: string | null;
  /** Banner: the first safe screenshot, hotlinked from the VNDB CDN */
  coverImage: string | null;
  screenshots: IVnScreenshot[];
  description: Array<{ description: string; language: 'eng' | 'jpn' | 'spa' }>;
  synonyms: string[];
  genres: string[];
  isAdult: boolean;
  /** true when VNDB image sexual avg >= 100 (suggestive or explicit) */
  isAdultImage: boolean;
  /** Year of the VN's earliest known release, null when unknown/TBA */
  releaseYear: number | null;
}

/** Titles collected per VN id while streaming vn_titles */
interface IVnTitleInfo {
  native: string | null;
  romaji: string | null;
  english: string | null;
}

let activeSyncPromise: Promise<void> | null = null;

// ---------------------------------------------------------------------------
// Env helpers
// ---------------------------------------------------------------------------

function getBatchSize(): number {
  const raw = Number.parseInt(
    process.env.VNDB_DUMP_SYNC_BATCH_SIZE || '250',
    10
  );
  if (!Number.isFinite(raw) || raw < 1) return 250;
  return Math.min(raw, 5000);
}

function getIndexBatchSize(): number {
  const raw = Number.parseInt(
    process.env.VNDB_DUMP_SYNC_INDEX_BATCH_SIZE || '100',
    10
  );
  if (!Number.isFinite(raw) || raw < 1) return 100;
  return Math.min(raw, 1000);
}

function getLockDurationMs(): number {
  const minutes = Number.parseInt(
    process.env.VNDB_DUMP_SYNC_LOCK_MINUTES || '480',
    10
  );
  if (!Number.isFinite(minutes) || minutes < 5) return 480 * 60 * 1000;
  return minutes * 60 * 1000;
}

function getTempBaseDir(): string {
  return process.env.VNDB_DUMP_TEMP_DIR || os.tmpdir();
}

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

function defaultStatus(): IVndbDumpSyncStatusResponse {
  return {
    isRunning: false,
    currentPhase: '',
    currentMessage: 'No sync has been started yet',
    lastTrigger: 'unknown',
    lastStartedAt: null,
    lastFinishedAt: null,
    lastSuccessfulAt: null,
    lastFailedAt: null,
    lastError: '',
    lastDumpFileName: '',
    counters: { scanned: 0, upserted: 0, skipped: 0, failed: 0 },
    updatedAt: null,
  };
}

function mapStateToStatus(
  state: IVndbDumpSyncState | null
): IVndbDumpSyncStatusResponse {
  if (!state) return defaultStatus();

  return {
    isRunning: state.isRunning,
    currentPhase: state.currentPhase,
    currentMessage: state.currentMessage,
    lastTrigger: state.lastTrigger,
    lastStartedAt: state.lastStartedAt,
    lastFinishedAt: state.lastFinishedAt,
    lastSuccessfulAt: state.lastSuccessfulAt,
    lastFailedAt: state.lastFailedAt,
    lastError: state.lastError,
    lastDumpFileName: state.lastDumpFileName,
    counters: state.counters,
    updatedAt: state.updatedAt || null,
  };
}

async function getStateDocument(): Promise<IVndbDumpSyncState | null> {
  return VndbDumpSyncState.findById(VNDB_DUMP_SYNC_STATE_ID)
    .lean<IVndbDumpSyncState>()
    .exec();
}

async function updateState(
  update: Record<string, unknown>
): Promise<IVndbDumpSyncState | null> {
  return VndbDumpSyncState.findByIdAndUpdate(
    VNDB_DUMP_SYNC_STATE_ID,
    update,
    { new: true, upsert: true, setDefaultsOnInsert: true }
  )
    .lean<IVndbDumpSyncState>()
    .exec();
}

async function acquireLock(
  trigger: VndbSyncTrigger
): Promise<IVndbDumpSyncState | null> {
  const now = new Date();
  const lockUntil = new Date(now.getTime() + getLockDurationMs());

  return VndbDumpSyncState.findOneAndUpdate(
    {
      _id: VNDB_DUMP_SYNC_STATE_ID,
      $or: [
        { lockUntil: { $lte: now } },
        { lockUntil: null },
        { lockUntil: { $exists: false } },
      ],
    },
    {
      $setOnInsert: { _id: VNDB_DUMP_SYNC_STATE_ID },
      $set: {
        isRunning: true,
        lockUntil,
        lastTrigger: trigger,
        lastStartedAt: now,
        currentPhase: 'initializing',
        currentMessage: 'Starting VNDB dump sync',
        lastError: '',
        counters: { scanned: 0, upserted: 0, skipped: 0, failed: 0 },
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  )
    .lean<IVndbDumpSyncState>()
    .exec();
}

async function touchLockAndProgress(
  phase: string,
  message: string,
  counters: IVndbDumpSyncCounters,
  additionalSet: Record<string, unknown> = {}
): Promise<void> {
  const lockUntil = new Date(Date.now() + getLockDurationMs());
  await updateState({
    $set: {
      currentPhase: phase,
      currentMessage: message,
      counters,
      lockUntil,
      ...additionalSet,
    },
  });
}

async function finalizeRunSuccess(
  message: string,
  counters: IVndbDumpSyncCounters,
  extraSet: Record<string, unknown> = {}
): Promise<void> {
  const now = new Date();
  await updateState({
    $set: {
      isRunning: false,
      lockUntil: null,
      currentPhase: 'idle',
      currentMessage: message,
      lastFinishedAt: now,
      lastSuccessfulAt: now,
      lastError: '',
      counters,
      ...extraSet,
    },
  });
}

async function finalizeRunFailure(
  errorMessage: string,
  counters: IVndbDumpSyncCounters
): Promise<void> {
  const now = new Date();
  await updateState({
    $set: {
      isRunning: false,
      lockUntil: null,
      currentPhase: 'error',
      currentMessage: 'VNDB dump sync failed',
      lastFinishedAt: now,
      lastFailedAt: now,
      lastError: errorMessage,
      counters,
    },
  });
}

// ---------------------------------------------------------------------------
// Phase helpers
// ---------------------------------------------------------------------------

function parseImageRating(raw: string | null, fallback: number): number {
  if (raw === null) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

function parseImageDimension(raw: string | null): number | null {
  if (raw === null) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Stream the `images` table once for cover and screenshot metadata.
 * VNDB stores c_sexual_avg and c_violence_avg as 0 to 200 (average vote x 100).
 * Unvoted images use a sexual rating of 200, the conservative VNDB default.
 * A cover is adult when c_sexual_avg >= 100 (suggestive or explicit on average).
 * Only screenshot and character images in `wantedImageIds` are kept, to limit memory use.
 */
async function buildImageMaps(
  dbDir: string,
  wantedImageIds: Set<string>
): Promise<{
  coverRatingMap: Map<string, boolean>;
  screenshotInfoMap: Map<string, IVndbScreenshotInfo>;
}> {
  const coverRatingMap = new Map<string, boolean>();
  const screenshotInfoMap = new Map<string, IVndbScreenshotInfo>();
  const headers = await readHeaderFile(path.join(dbDir, 'images.header'));

  for await (const row of streamTsvRows(path.join(dbDir, 'images'), headers)) {
    const { id } = row;
    if (!id) continue;

    if (id.startsWith('cv')) {
      coverRatingMap.set(id, parseImageRating(row.c_sexual_avg, 200) >= 100);
    } else if (wantedImageIds.has(id)) {
      screenshotInfoMap.set(id, {
        width: parseImageDimension(row.width),
        height: parseImageDimension(row.height),
        sexualAvg: parseImageRating(row.c_sexual_avg, 200),
        violenceAvg: parseImageRating(row.c_violence_avg, 0),
      });
    }
  }

  console.log(
    `✅ VNDB: read ratings for ${coverRatingMap.size} cover(s) and ${screenshotInfoMap.size} screenshot or character image(s)`
  );
  return { coverRatingMap, screenshotInfoMap };
}

/**
 * Stream `vn_screenshots` to map each Japanese VN to its screenshot image IDs.
 * The table holds only references. The image files stay on the VNDB CDN.
 * A dump without the table gives an empty map, so the sync continues.
 */
async function buildScreenshotIdMap(
  dbDir: string,
  japaneseVnIds: Set<string>
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  const headerPath = path.join(dbDir, 'vn_screenshots.header');

  let headers: string[];
  try {
    headers = await readHeaderFile(headerPath);
  } catch {
    console.warn('⚠️  VNDB: vn_screenshots table not found in dump, skipping screenshots');
    return map;
  }

  for await (const row of streamTsvRows(
    path.join(dbDir, 'vn_screenshots'),
    headers
  )) {
    const vnId = row.id;
    const imageId = row.scr;
    if (!vnId || !imageId || !japaneseVnIds.has(vnId)) continue;

    const list = map.get(vnId);
    if (list) list.push(imageId);
    else map.set(vnId, [imageId]);
  }

  console.log(`✅ VNDB: found screenshots for ${map.size} VN(s)`);
  return map;
}

/** Character fields from the `chars` table, kept until the character sync phase. */
interface IVnCharacterDetails {
  image: string | null;
  description: string | null;
  age: number | null;
  height: number | null;
  birthMonth: number | null;
  birthDay: number | null;
  bloodType: string | null;
}

interface IVnCharacterMaps {
  linksByChar: Map<string, IVnCharacterLink[]>;
  detailsByChar: Map<string, IVnCharacterDetails>;
  namesByChar: Map<string, { name: string; original: string | null }>;
}

/**
 * Collect the characters of each Japanese VN, with their names and details.
 * A dump without the character tables gives empty maps, so the sync continues.
 */
async function buildCharacterMaps(
  dbDir: string,
  japaneseVnIds: Set<string>
): Promise<IVnCharacterMaps> {
  const linksByChar = new Map<string, IVnCharacterLink[]>();
  const detailsByChar = new Map<string, IVnCharacterDetails>();
  const namesByChar = new Map<string, { name: string; original: string | null }>();

  let headers: string[];
  try {
    headers = await readHeaderFile(path.join(dbDir, 'chars_vns.header'));
  } catch {
    console.warn('⚠️  VNDB: chars_vns table not found in dump, skipping characters');
    return { linksByChar, detailsByChar, namesByChar };
  }

  for await (const row of streamTsvRows(path.join(dbDir, 'chars_vns'), headers)) {
    const charId = row.id;
    const vnId = row.vid;
    const { role } = row;
    if (!charId || !vnId || !isVnCharacterRole(role)) continue;
    if (!japaneseVnIds.has(vnId)) continue;

    const links = linksByChar.get(charId) ?? [];
    if (links.length === 0) linksByChar.set(charId, links);
    mergeVnCharacterLink(links, { vnId, role, spoiler: parseVndbSpoiler(row.spoil) });
  }

  const charHeaders = await readHeaderFile(path.join(dbDir, 'chars.header'));
  for await (const row of streamTsvRows(path.join(dbDir, 'chars'), charHeaders)) {
    if (!row.id || !linksByChar.has(row.id)) continue;
    const birthday = parseVndbBirthday(row.birthday);
    const bloodType = row.bloodt && ['a', 'b', 'ab', 'o'].includes(row.bloodt)
      ? row.bloodt.toUpperCase()
      : null;
    detailsByChar.set(row.id, {
      image: row.image,
      description: cleanVndbDescription(row.description),
      age: parseVndbPositiveInt(row.age),
      height: parseVndbPositiveInt(row.height),
      birthMonth: birthday?.month ?? null,
      birthDay: birthday?.day ?? null,
      bloodType,
    });
  }

  const nameHeaders = await readHeaderFile(path.join(dbDir, 'chars_names.header'));
  for await (const row of streamTsvRows(path.join(dbDir, 'chars_names'), nameHeaders)) {
    const charId = row.id;
    if (!charId || !linksByChar.has(charId) || !row.name) continue;

    // Prefer the Japanese name. Show its romanization when VNDB has one.
    const known = namesByChar.get(charId);
    if (known && row.lang !== 'ja') continue;
    namesByChar.set(charId, {
      name: row.latin || row.name,
      original: row.latin ? row.name : null,
    });
  }

  console.log(`✅ VNDB: found ${linksByChar.size} character(s) of Japanese VNs`);
  return { linksByChar, detailsByChar, namesByChar };
}

/**
 * Write the characters of the imported VNs to the `vncharacters` collection.
 * Each document gets the start time of this run, so older documents are stale and removed.
 */
async function syncVnCharacters(
  maps: IVnCharacterMaps,
  allowedVnIds: Set<string>,
  imageInfo: Map<string, IVndbScreenshotInfo>,
  runStartedAt: Date
): Promise<number> {
  // Each upsert scans the whole collection without this index, so the sync would take hours.
  // Create it here too, in case the sync runs before `migrate:indexes:prod`. The call is idempotent.
  await VnCharacter.collection.createIndex(
    { mediaId: 1, characterId: 1 },
    { unique: true, name: 'mediaId_1_characterId_1' }
  );

  const batchSize = 1000;
  let operations: Parameters<typeof VnCharacter.bulkWrite>[0] = [];
  let written = 0;

  const flush = async () => {
    if (operations.length === 0) return;
    await VnCharacter.bulkWrite(operations, { ordered: false });
    written += operations.length;
    operations = [];
  };

  for (const [characterId, links] of maps.linksByChar) {
    const names = maps.namesByChar.get(characterId);
    const details = maps.detailsByChar.get(characterId);
    if (!names || !details) continue;

    const info = details.image ? imageInfo.get(details.image) : undefined;
    // An image without a rating counts as adult, as VNDB does.
    const isAdultImage = Boolean(details.image) && (info?.sexualAvg ?? 200) >= 100;

    for (const link of links) {
      if (!allowedVnIds.has(link.vnId)) continue;
      operations.push({
        updateOne: {
          filter: { mediaId: link.vnId, characterId },
          update: {
            $set: {
              name: names.name,
              original: names.original,
              image: buildVndbImageUrl(details.image),
              isAdultImage,
              role: link.role,
              spoiler: link.spoiler,
              description: details.description,
              age: details.age,
              height: details.height,
              birthMonth: details.birthMonth,
              birthDay: details.birthDay,
              bloodType: details.bloodType,
              syncedAt: runStartedAt,
            },
          },
          upsert: true,
        },
      });
      if (operations.length >= batchSize) await flush();
    }
  }
  await flush();

  const stale = await VnCharacter.deleteMany({ syncedAt: { $lt: runStartedAt } });
  console.log(
    `✅ VNDB: wrote ${written} VN character link(s), removed ${stale.deletedCount} stale`
  );
  return written;
}

/** The rows of a dump table, or none when the dump does not have it. */
async function* optionalTable(
  dbDir: string,
  table: string
): AsyncGenerator<Record<string, string | null>> {
  let headers: string[];
  try {
    headers = await readHeaderFile(path.join(dbDir, `${table}.header`));
  } catch {
    console.warn(`⚠️  VNDB: ${table} table not found in dump, skipping it for taste features`);
    return;
  }
  yield* streamTsvRows(path.join(dbDir, table), headers);
}

/** Adds a feature once to the list of a VN. */
function pushFeature(map: Map<string, TasteFeature[]>, vnId: string, feature: TasteFeature): void {
  const list = map.get(vnId) ?? [];
  if (list.length === 0) map.set(vnId, list);
  if (!list.some((known) => known.id === feature.id)) list.push(feature);
}

/**
 * Write the taste features of the imported VNs to the `vntastes` collection:
 * tags from the raw tag votes, writers, directors, seiyuu, developers, and
 * the VNDB vote count. Each document gets the start time of this run, so
 * older documents are stale and removed.
 */
async function syncVnTaste(
  dbDir: string,
  allowedVnIds: Set<string>,
  runStartedAt: Date
): Promise<number> {
  // Upserts by mediaId scan the whole collection without this index.
  await VnTaste.collection.createIndex({ mediaId: 1 }, { unique: true, name: 'mediaId_1' });

  const tagInfo = new Map<string, TagInfo>();
  for await (const row of optionalTable(dbDir, 'tags')) {
    if (!row.id || !row.name || !row.cat) continue;
    tagInfo.set(row.id, { name: row.name, cat: row.cat, applicable: row.applicable !== 'f' });
  }
  const tagTotals = new Map<string, TagVoteTotal>();
  for await (const row of optionalTable(dbDir, 'tags_vn')) {
    if (!row.vid || !allowedVnIds.has(row.vid)) continue;
    addTagVote(tagTotals, {
      tag: row.tag,
      vid: row.vid,
      vote: row.vote,
      spoiler: row.spoiler,
      ignore: row.ignore,
      lie: row.lie,
    });
  }
  const tagsByVn = vnTagsFromVotes(tagTotals, tagInfo, allowedVnIds);
  tagTotals.clear();

  // Staff credits use alias IDs. The names come from staff_alias below.
  const credits: { vnId: string; aid: string; kind: 'writer' | 'director' | 'seiyuu' }[] = [];
  for await (const row of optionalTable(dbDir, 'vn_staff')) {
    if (!row.id || !row.aid || !allowedVnIds.has(row.id)) continue;
    if (row.role === 'scenario') credits.push({ vnId: row.id, aid: row.aid, kind: 'writer' });
    else if (row.role === 'director') credits.push({ vnId: row.id, aid: row.aid, kind: 'director' });
  }
  for await (const row of optionalTable(dbDir, 'vn_seiyuu')) {
    if (!row.id || !row.aid || !allowedVnIds.has(row.id)) continue;
    credits.push({ vnId: row.id, aid: row.aid, kind: 'seiyuu' });
  }
  const wantedAliases = new Set(credits.map((credit) => credit.aid));
  const aliases = new Map<string, { id: string; name: string }>();
  for await (const row of optionalTable(dbDir, 'staff_alias')) {
    if (!row.aid || !row.id || !wantedAliases.has(row.aid)) continue;
    aliases.set(row.aid, { id: row.id, name: row.latin || row.name || row.id });
  }
  const writers = new Map<string, TasteFeature[]>();
  const directors = new Map<string, TasteFeature[]>();
  const seiyuu = new Map<string, TasteFeature[]>();
  const targets = { writer: writers, director: directors, seiyuu };
  for (const credit of credits) {
    const person = aliases.get(credit.aid);
    if (!person) continue;
    const target = targets[credit.kind];
    if (credit.kind === 'seiyuu' && (target.get(credit.vnId)?.length ?? 0) >= TASTE_MAX_SEIYUU) continue;
    pushFeature(target, credit.vnId, { id: person.id, name: person.name, w: 1 });
  }

  // Developers are credited on releases, so map releases to VNs.
  const developersByRelease = new Map<string, string[]>();
  for await (const row of optionalTable(dbDir, 'releases_producers')) {
    if (!row.id || !row.pid || row.developer !== 't') continue;
    const list = developersByRelease.get(row.id) ?? [];
    if (list.length === 0) developersByRelease.set(row.id, list);
    list.push(row.pid);
  }
  const developerIdsByVn = new Map<string, Set<string>>();
  if (developersByRelease.size > 0) {
    for await (const row of optionalTable(dbDir, 'releases_vn')) {
      if (!row.id || !row.vid || !allowedVnIds.has(row.vid)) continue;
      const producers = developersByRelease.get(row.id);
      if (!producers) continue;
      const set = developerIdsByVn.get(row.vid) ?? new Set<string>();
      if (set.size === 0) developerIdsByVn.set(row.vid, set);
      for (const pid of producers) set.add(pid);
    }
  }
  developersByRelease.clear();
  const wantedProducers = new Set([...developerIdsByVn.values()].flatMap((set) => [...set]));
  const producerNames = new Map<string, string>();
  for await (const row of optionalTable(dbDir, 'producers')) {
    if (!row.id || !wantedProducers.has(row.id)) continue;
    producerNames.set(row.id, row.latin || row.name || row.id);
  }

  const votes = new Map<string, { votes: number | null; rating: number | null }>();
  for await (const row of optionalTable(dbDir, 'vn')) {
    if (!row.id || !allowedVnIds.has(row.id)) continue;
    // The averages use the vote x 100 scale (100 to 1000). Stored as 10 to 100.
    const rating = Number(row.c_rating);
    votes.set(row.id, {
      votes: row.c_votecount !== undefined && row.c_votecount !== null ? Number(row.c_votecount) || 0 : null,
      rating: Number.isFinite(rating) && rating > 0 ? Math.round(rating / 10) : null,
    });
  }

  const batchSize = 1000;
  let operations: Parameters<typeof VnTaste.bulkWrite>[0] = [];
  let written = 0;
  const flush = async () => {
    if (operations.length === 0) return;
    await VnTaste.bulkWrite(operations, { ordered: false });
    written += operations.length;
    operations = [];
  };
  for (const vnId of allowedVnIds) {
    const developers = [...(developerIdsByVn.get(vnId) ?? [])].map((pid) => ({
      id: pid,
      name: producerNames.get(pid) ?? pid,
      w: 1,
    }));
    const doc = {
      tags: tagsByVn.get(vnId) ?? [],
      writers: writers.get(vnId) ?? [],
      directors: directors.get(vnId) ?? [],
      seiyuu: seiyuu.get(vnId) ?? [],
      developers,
    };
    // A VN without any feature can never match, so it is not stored.
    if (Object.values(doc).every((list) => list.length === 0)) continue;
    const counts = votes.get(vnId);
    operations.push({
      updateOne: {
        filter: { mediaId: vnId },
        update: {
          $set: {
            ...doc,
            votes: counts?.votes ?? null,
            rating: counts?.rating ?? null,
            syncedAt: runStartedAt,
          },
        },
        upsert: true,
      },
    });
    if (operations.length >= batchSize) await flush();
  }
  await flush();

  const stale = await VnTaste.deleteMany({ syncedAt: { $lt: runStartedAt } });
  console.log(`✅ VNDB: wrote taste features of ${written} VN(s), removed ${stale.deletedCount} stale`);
  return written;
}

/**
 * Stream releases + releases_vn to build two sets:
 *   - japaneseVnIds: VNs with at least one release where olang = 'ja'
 *   - adultVnIds:    VNs with at least one adult release (has_ero OR minage >= 18)
 *
 * Both flags are collected in a single pass through `releases`, then
 * a single pass through `releases_vn` maps release IDs → VN IDs.
 */
async function buildReleaseVnSets(
  dbDir: string,
  counters: IVndbDumpSyncCounters
): Promise<{
  adultVnIds: Set<string>;
  japaneseVnIds: Set<string>;
  vnReleaseYears: Map<string, number>;
}> {
  const adultReleaseIds = new Set<string>();
  const jaReleaseIds = new Set<string>();
  const adultVnIds = new Set<string>();
  const japaneseVnIds = new Set<string>();
  // release id -> release year, for the earliest-release-year rollup below
  const releaseYears = new Map<string, number>();
  const vnReleaseYears = new Map<string, number>();

  // --- Pass 1: single scan of `releases`: collect adult and Japanese release ids ---
  const relHeaders = await readHeaderFile(path.join(dbDir, 'releases.header'));
  for await (const row of streamTsvRows(
    path.join(dbDir, 'releases'),
    relHeaders
  )) {
    counters.scanned += 1;

    const {id} = row;
    if (!id) continue;

    // Japanese: olang (original language of this release) is 'ja'
    if (row.olang === 'ja') {
      jaReleaseIds.add(id);
    }

    // Adult: ero flag or age rating >= 18
    const hasEro = row.has_ero;
    const {minage} = row;
    const isAdult =
      hasEro === 't' ||
      (minage !== null && Number.isFinite(Number(minage)) && Number(minage) >= 18);

    if (isAdult) {
      adultReleaseIds.add(id);
    }

    const year = parseVndbReleaseYear(row.released);
    if (year !== null) {
      releaseYears.set(id, year);
    }
  }

  console.log(
    `✅ VNDB: found ${jaReleaseIds.size} Japanese release(s) and ${adultReleaseIds.size} adult release(s)`
  );

  // --- Pass 2: map release ids → VN ids via releases_vn (single pass for both sets) ---
  const rvHeaders = await readHeaderFile(
    path.join(dbDir, 'releases_vn.header')
  );
  for await (const row of streamTsvRows(
    path.join(dbDir, 'releases_vn'),
    rvHeaders
  )) {
    const releaseId = row.id;
    const vnId = row.vid;

    if (!releaseId || !vnId) continue;

    if (jaReleaseIds.has(releaseId)) {
      japaneseVnIds.add(vnId);
    }
    if (adultReleaseIds.has(releaseId)) {
      adultVnIds.add(vnId);
    }

    // A VN's release year is its earliest release across all platforms/languages
    const year = releaseYears.get(releaseId);
    if (year !== undefined) {
      const known = vnReleaseYears.get(vnId);
      if (known === undefined || year < known) {
        vnReleaseYears.set(vnId, year);
      }
    }
  }

  console.log(
    `✅ VNDB: ${japaneseVnIds.size} VN(s) with a Japanese release, ${adultVnIds.size} adult, ` +
      `${vnReleaseYears.size} with a known release year`
  );

  return { adultVnIds, japaneseVnIds, vnReleaseYears };
}


/**
 * Stream vn_titles to build a per-VN title map.
 * For each VN we store:
 *   - native: title in the original language (lang == olang of the vn, handled during vn pass)
 *   - romaji: latin transcription of the original-language title
 *   - english: official English title (lang == 'en')
 *
 * Since we do not know olang here, we store ALL titles keyed by lang so the
 * vn-processing pass can look up the right native title.
 */
async function buildTitleMap(
  dbDir: string,
  counters: IVndbDumpSyncCounters
): Promise<Map<string, Map<string, { title: string | null; latin: string | null }>>> {
  // Map<vnId, Map<lang, {title, latin}>>
  const map = new Map<
    string,
    Map<string, { title: string | null; latin: string | null }>
  >();

  const headers = await readHeaderFile(
    path.join(dbDir, 'vn_titles.header')
  );

  for await (const row of streamTsvRows(
    path.join(dbDir, 'vn_titles'),
    headers
  )) {
    counters.scanned += 1;

    const vnId = row.id;
    const {lang} = row;
    const {title} = row;
    const {latin} = row;

    if (!vnId || !lang) continue;

    if (!map.has(vnId)) {
      map.set(vnId, new Map());
    }

    map.get(vnId)!.set(lang, { title, latin });
  }

  console.log(`✅ VNDB: built title map for ${map.size} VN(s)`);
  return map;
}

/**
 * Resolve the IVnTitleInfo for a single VN given its olang and title map entry.
 */
function resolveTitles(
  vnId: string,
  olang: string | null,
  titleMap: Map<string, Map<string, { title: string | null; latin: string | null }>>
): IVnTitleInfo {
  const langMap = titleMap.get(vnId);

  if (!langMap) {
    return { native: null, romaji: null, english: null };
  }

  const origLang = olang || 'ja';
  const origEntry = langMap.get(origLang);
  const enEntry = langMap.get('en');

  return {
    native: origEntry?.title ?? null,
    romaji: origEntry?.latin ?? null,
    english: enEntry?.title ?? enEntry?.latin ?? null,
  };
}

/**
 * Normalize one row from the `vn` table into a MongoDB-ready document.
 * Returns null if the row is missing required fields OR has no Japanese release.
 */
function normalizeVnRow(
  row: Record<string, string | null>,
  adultVnIds: Set<string>,
  japaneseVnIds: Set<string>,
  imageRatingMap: Map<string, boolean>,
  screenshotIdMap: Map<string, string[]>,
  screenshotInfoMap: Map<string, IVndbScreenshotInfo>,
  titleMap: Map<string, Map<string, { title: string | null; latin: string | null }>>,
  vnReleaseYears: Map<string, number>
): INormalizedVnMedia | null {
  const {id} = row;
  if (!id) return null;

  // Only import VNs with at least one Japanese release
  if (!japaneseVnIds.has(id)) return null;

  const {olang} = row;
  const { native, romaji, english } = resolveTitles(id, olang, titleMap);

  // Must have at least a native title
  const nativeTitle = native || english || id;

  const imageId = row.image || row.c_image;
  const contentImage = buildVndbImageUrl(imageId);

  // isAdultImage: look up the cover image's community sexual rating.
  // If the image is not in the map (unvoted / no cover), default to false.
  const isAdultImage = imageId ? (imageRatingMap.get(imageId) ?? false) : false;

  const screenshots = buildVnScreenshots(
    screenshotIdMap.get(id) ?? [],
    screenshotInfoMap
  );

  const rawDescription = row.description;
  const mappedLang = mapLanguageCode(olang);
  const descriptionEntries: Array<{
    description: string;
    language: 'eng' | 'jpn' | 'spa';
  }> = [];

  if (rawDescription && mappedLang) {
    descriptionEntries.push({
      description: rawDescription,
      language: mappedLang,
    });
  }

  const synonyms = parseVnAliases(row.alias);
  const isAdult = adultVnIds.has(id);

  return {
    contentId: id,
    type: 'vn',
    title: {
      contentTitleNative: nativeTitle,
      contentTitleRomaji: romaji,
      contentTitleEnglish: english,
    },
    contentImage,
    coverImage: pickVnBannerScreenshot(screenshots),
    screenshots,
    description: descriptionEntries,
    synonyms,
    genres: [],
    isAdult,
    isAdultImage,
    releaseYear: vnReleaseYears.get(id) ?? null,
  };
}

/**
 * Bulk-upsert a batch of VN documents into MongoDB and index into Meilisearch.
 */
async function flushVnBatch(
  batch: INormalizedVnMedia[],
  counters: IVndbDumpSyncCounters
): Promise<void> {
  if (batch.length === 0) return;

  const operations = batch.map((item) => ({
    updateOne: {
      filter: { type: 'vn' as const, contentId: item.contentId },
      // The stored VN fields use null for missing values. The model types use undefined.
      update: { $set: item } as UpdateQuery<IMediaDocument>,
      upsert: true,
    },
  }));

  await MediaBase.bulkWrite(operations, { ordered: false });
  counters.upserted += operations.length;

  const contentIds = batch.map((item) => item.contentId);
  const docsForIndex = await MediaBase.find({
    type: 'vn',
    contentId: { $in: contentIds },
  })
    .select('_id contentId title contentImage coverImage isAdult isAdultImage synonyms type')
    .lean();

  const indexDocuments = docsForIndex.map((doc) => ({
    _id: String(doc._id),
    contentId: doc.contentId,
    title: doc.title,
    contentImage: doc.contentImage,
    coverImage: doc.coverImage,
    isAdult: doc.isAdult,
    isAdultImage: (doc as { isAdultImage?: boolean }).isAdultImage ?? false,
    synonyms: doc.synonyms || [],
    type: doc.type,
  }));

  try {
    const indexBatchSize = getIndexBatchSize();
    for (let i = 0; i < indexDocuments.length; i += indexBatchSize) {
      await addDocuments('vn', indexDocuments.slice(i, i + indexBatchSize));
    }
  } catch (error) {
    console.warn('Meilisearch indexing warning (VNDB sync):', error);
  }
}

/**
 * Delete any `type: 'vn'` docs in MongoDB (with contentId matching VNDB pattern)
 * that are NOT in the allowedContentIds set, then remove from Meilisearch.
 */
async function cleanupOutOfScopeVns(
  allowedContentIds: Set<string>
): Promise<void> {
  const staleDocs = await MediaBase.find({
    type: 'vn',
    contentId: /^v\d+$/,
  })
    .select('_id contentId')
    .lean();

  const docsToDelete = staleDocs.filter(
    (doc) => !allowedContentIds.has(doc.contentId)
  );

  if (docsToDelete.length === 0) return;

  const staleContentIds = docsToDelete.map((doc) => doc.contentId);
  const staleIndexIds = docsToDelete.map((doc) => String(doc._id));
  const deleteBatchSize = getBatchSize();

  for (let i = 0; i < staleContentIds.length; i += deleteBatchSize) {
    await MediaBase.deleteMany({
      type: 'vn',
      contentId: { $in: staleContentIds.slice(i, i + deleteBatchSize) },
    });
  }

  try {
    const indexBatchSize = getIndexBatchSize();
    for (let i = 0; i < staleIndexIds.length; i += indexBatchSize) {
      await deleteDocuments('vn', staleIndexIds.slice(i, i + indexBatchSize));
    }
  } catch (error) {
    console.warn('Meilisearch cleanup warning (VNDB sync):', error);
  }

  console.log(
    `🧹 VNDB sync: removed ${docsToDelete.length} out-of-scope VN(s) from media/index`
  );
}

// ---------------------------------------------------------------------------
// Main sync process
// ---------------------------------------------------------------------------

async function runSyncProcess(
  trigger: VndbSyncTrigger,
  options: IStartVndbDumpSyncOptions
): Promise<void> {
  const runStartedAt = new Date();
  const counters: IVndbDumpSyncCounters = {
    scanned: 0,
    upserted: 0,
    skipped: 0,
    failed: 0,
  };

  const force = options.force === true;
  const tempBase = getTempBaseDir();
  const tempDir = path.join(tempBase, `vndb-dump-${Date.now()}`);
  const archivePath = path.join(tempDir, 'vndb-db-latest.tar.zst');

  let dumpFileName = '';

  try {
    // ------------------------------------------------------------------
    // 1. Check for new dump (change detection)
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'checking',
      'Checking for new VNDB dump',
      counters
    );

    dumpFileName = await getVndbDumpFileName();
    const previousState = await getStateDocument();

    if (!force && dumpFileName === previousState?.lastDumpFileName) {
      await finalizeRunSuccess(
        'No new VNDB dump available',
        counters,
        { lastDumpFileName: dumpFileName }
      );
      console.log(`🗂️  VNDB sync: dump unchanged (${dumpFileName}), skipping`);
      return;
    }

    // ------------------------------------------------------------------
    // 2. Download
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'downloading',
      `Downloading VNDB dump: ${dumpFileName}`,
      counters
    );

    await import('fs/promises').then((fsp) =>
      fsp.mkdir(tempDir, { recursive: true })
    );

    console.log(`⬇️  VNDB sync: downloading ${dumpFileName} to ${archivePath}`);
    await downloadVndbDump(archivePath);
    console.log(`✅ VNDB sync: download complete`);

    // ------------------------------------------------------------------
    // 3. Extract
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'extracting',
      'Extracting VNDB dump archive',
      counters
    );

    console.log(`📦 VNDB sync: extracting archive`);
    await extractVndbDump(archivePath, tempDir);

    // The dump extracts to a "db/" subdirectory
    const dbDir = path.join(tempDir, 'db');
    console.log(`✅ VNDB sync: extraction complete, db dir: ${dbDir}`);

    // ------------------------------------------------------------------
    // 4. Build adult VN id set
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'releases',
      'Scanning releases for adult content flags',
      counters
    );

    const { adultVnIds, japaneseVnIds, vnReleaseYears } =
      await buildReleaseVnSets(dbDir, counters);

    await touchLockAndProgress(
      'releases',
      `Found ${japaneseVnIds.size} Japanese VNs (${adultVnIds.size} adult)`,
      counters
    );

    // ------------------------------------------------------------------
    // 5. Build title map
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'vn_titles',
      'Parsing VN titles',
      counters
    );

    const titleMap = await buildTitleMap(dbDir, counters);

    // ------------------------------------------------------------------
    // 6. Collect screenshot references and image ratings
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'images',
      'Scanning screenshots and image ratings',
      counters
    );

    const screenshotIdMap = await buildScreenshotIdMap(dbDir, japaneseVnIds);
    const characterMaps = await buildCharacterMaps(dbDir, japaneseVnIds);
    const wantedImageIds = new Set<string>();
    for (const ids of screenshotIdMap.values()) {
      for (const imageId of ids) wantedImageIds.add(imageId);
    }
    for (const details of characterMaps.detailsByChar.values()) {
      if (details.image) wantedImageIds.add(details.image);
    }

    const { coverRatingMap: imageRatingMap, screenshotInfoMap } =
      await buildImageMaps(dbDir, wantedImageIds);

    // ------------------------------------------------------------------
    // 7. Stream vn table → normalize → batch upsert
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'vn',
      'Syncing VN entries to media collection',
      counters
    );

    const vnHeaders = await readHeaderFile(path.join(dbDir, 'vn.header'));
    const batchSize = getBatchSize();
    const vnBatch: INormalizedVnMedia[] = [];
    const allowedVnContentIds = new Set<string>();

    for await (const row of streamTsvRows(path.join(dbDir, 'vn'), vnHeaders)) {
      counters.scanned += 1;

      const normalized = normalizeVnRow(
        row,
        adultVnIds,
        japaneseVnIds,
        imageRatingMap,
        screenshotIdMap,
        screenshotInfoMap,
        titleMap,
        vnReleaseYears
      );

      if (!normalized) {
        counters.skipped += 1;
        continue;
      }

      allowedVnContentIds.add(normalized.contentId);
      vnBatch.push(normalized);

      if (vnBatch.length >= batchSize) {
        const chunk = vnBatch.splice(0, vnBatch.length);
        await flushVnBatch(chunk, counters);
        await touchLockAndProgress(
          'vn',
          `Processed ${counters.scanned.toLocaleString()} rows, upserted ${counters.upserted.toLocaleString()}`,
          counters
        );
      }
    }

    // Flush remainder
    if (vnBatch.length > 0) {
      await flushVnBatch(vnBatch.splice(0, vnBatch.length), counters);
    }

    // ------------------------------------------------------------------
    // 7. Cleanup stale documents
    // ------------------------------------------------------------------
    await touchLockAndProgress(
      'cleanup',
      'Removing out-of-scope VN entries',
      counters
    );

    await cleanupOutOfScopeVns(allowedVnContentIds);

    // ------------------------------------------------------------------
    // 8. Sync characters of the imported VNs
    // ------------------------------------------------------------------
    await touchLockAndProgress('characters', 'Syncing VN characters', counters);
    await syncVnCharacters(
      characterMaps,
      allowedVnContentIds,
      screenshotInfoMap,
      runStartedAt
    );

    // ------------------------------------------------------------------
    // 9. Taste features for "For you" recommendations
    // ------------------------------------------------------------------
    await touchLockAndProgress('taste', 'Syncing VN taste features', counters);
    await syncVnTaste(dbDir, allowedVnContentIds, runStartedAt);
    resetTasteRecommendationCache();

    // ------------------------------------------------------------------
    // 10. Finalize
    // ------------------------------------------------------------------
    await finalizeRunSuccess('VNDB dump sync completed', counters, {
      lastDumpFileName: dumpFileName,
    });

    console.log(
      `✅ VNDB dump sync complete (${trigger}) — scanned: ${counters.scanned}, upserted: ${counters.upserted}, skipped: ${counters.skipped}, failed: ${counters.failed}`
    );
  } finally {
    // Always clean up the temp directory
    await cleanupDumpDir(tempDir);
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getVndbDumpSyncStatus(): Promise<IVndbDumpSyncStatusResponse> {
  const state = await getStateDocument();
  return mapStateToStatus(state);
}

export async function startVndbDumpSync(
  trigger: VndbSyncTrigger,
  options: IStartVndbDumpSyncOptions = {}
): Promise<IStartVndbDumpSyncResult> {
  const runLabel = options.force ? 'force VNDB dump sync' : 'VNDB dump sync';

  if (activeSyncPromise) {
    return {
      started: false,
      message: `${runLabel} is already running`,
      status: await getVndbDumpSyncStatus(),
    };
  }

  const lockState = await acquireLock(trigger);

  if (!lockState) {
    return {
      started: false,
      message: `${runLabel} is already running`,
      status: await getVndbDumpSyncStatus(),
    };
  }

  activeSyncPromise = runSyncProcess(trigger, options)
    .catch(async (error) => {
      const errorMessage =
        error instanceof Error ? error.message : 'Unknown VNDB sync error';
      const status = await getVndbDumpSyncStatus();
      await finalizeRunFailure(errorMessage, status.counters);
      console.error('VNDB dump sync failed:', error);
    })
    .finally(() => {
      activeSyncPromise = null;
    });

  return {
    started: true,
    message: options.force
      ? 'Force VNDB dump sync started'
      : 'VNDB dump sync started',
    status: mapStateToStatus(lockState),
  };
}

export function isVndbDumpSyncRunningInProcess(): boolean {
  return activeSyncPromise !== null;
}
