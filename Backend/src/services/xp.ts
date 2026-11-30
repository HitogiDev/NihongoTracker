import { Types } from 'mongoose';
import Log from '../models/log.model.js';
import { MediaBase } from '../models/media.model.js';
import { ILog, IXpBreakdown } from '../types.js';

/**
 * Formula v3 uses immersion time as its base.
 * Each hour earns the same base XP, regardless of reading speed.
 * Characters validate time claims and estimate missing time from the user's reading speed.
 * Jiten difficulty can add up to 30% when it exceeds category comfort.
 * The formula never reduces XP.
 */

export const XP_FORMULA_VERSION = 3;

/** Base earn rate: 135 XP per immersion hour. */
export const XP_PER_HOUR = 135;
export const XP_PER_MINUTE = XP_PER_HOUR / 60;

/** Reference reading speed (chars/hour). Break-even point of the v1 formula. */
export const FALLBACK_READING_SPEED_CPH = 9450;
/** Clamp for a user's personal speed estimate (chars/hour). */
export const MIN_PERSONAL_SPEED_CPH = 3000;
export const MAX_PERSONAL_SPEED_CPH = 30000;
/**
 * Validation floor: when a log carries both time and chars, credited time is
 * capped at chars / MIN_PLAUSIBLE_SPEED_CPH.
 * This prevents a log with 500 characters and 2 hours from earning 2 hours of XP.
 * The floor still allows genuinely slow readers.
 */
export const MIN_PLAUSIBLE_SPEED_CPH = 800;

/** Rough chars-per-page estimate used when a log only carries pages. */
export const CHARS_PER_PAGE = 250;
/** Average chars per manga page, derived from average chars and pages per volume. */
export const MANGA_CHARS_PER_PAGE = 86;
/** Minutes credited per episode when an anime/tv show log has no time. */
export const EPISODE_MINUTES = 24;
/** Game time is partially non-language gameplay unless chars prove otherwise. */
export const GAME_TIME_FACTOR = 0.75;

/** Difficulty bonus: max +30%, reachable at every level (normalized gap). */
export const MAX_DIFFICULTY_BONUS = 0.3;
/** Jiten's native difficulty scale runs 0-5, topping out at 5 ("Expert"). */
export const JITEN_MAX_DIFFICULTY = 5;
/** Curve constant for comfort difficulty: Dc(L) = 100 * L / (L + K). */
export const COMFORT_CURVE_K = 25;
/** Full bonus is reached 0.5 Jiten points above effective comfort. */
export const CHALLENGE_TARGET_GAP = 10;
/** Recent history may calibrate level comfort by at most 0.25 Jiten. */
export const HISTORY_COMFORT_ADJUSTMENT_LIMIT = 5;

/**
 * Recent difficulty, weighted by immersion hours, adjusts category comfort.
 * This is a small calibration. It does not measure comprehension.
 */
export const CONSUMED_DIFFICULTY_WINDOW_DAYS = 90;
export const CONSUMED_DIFFICULTY_MIN_HOURS = 10;
export const CONSUMED_DIFFICULTY_PERCENTILE = 0.5;

// Must mirror services/calculateLevel.ts (xpVar / xpDiff).
const LEVEL_XP_VAR = 0.07;
const LEVEL_XP_DIFF = 1.75;

export const LISTENING_TYPES: ILog['type'][] = [
  'anime',
  'video',
  'movie',
  'tv show',
  'audio',
];
export const READING_TYPES: ILog['type'][] = [
  'light-novel',
  'reading',
  'manga',
  'vn',
  'game',
  'book',
];

export type LogCategory = 'reading' | 'listening' | null;

export function getLogCategory(type: ILog['type']): LogCategory {
  if (READING_TYPES.includes(type)) return 'reading';
  if (LISTENING_TYPES.includes(type)) return 'listening';
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Unrounded level value for a category XP total.
 * This uses the curve in services/calculateLevel.ts without Math.floor.
 * The difficulty multiplier then decays smoothly across level-ups.
 */
export function continuousLevel(xp: number): number {
  if (!xp || xp <= 0) return 0;
  return xp ** (1 / LEVEL_XP_DIFF) * LEVEL_XP_VAR;
}

/**
 * Difficulty (0-100) a user of the given category level handles comfortably.
 * Saturates below 100 so top-difficulty content stays challenging forever.
 */
export function comfortDifficulty(categoryLevel: number): number {
  const level = Math.max(0, categoryLevel);
  return (100 * level) / (level + COMFORT_CURVE_K);
}

/** Native Jiten difficulty (0-5) converted to the engine's 0-100 scale. */
export function normalizeJitenDifficulty(
  difficulty: number | null | undefined
): number | null {
  if (difficulty === null || difficulty === undefined || difficulty < 0) {
    return null;
  }
  return clamp((difficulty / JITEN_MAX_DIFFICULTY) * 100, 0, 100);
}

/**
 * Weighted percentile: smallest value whose cumulative weight reaches the
 * given fraction of the total. Null when there are no positive weights.
 */
export function weightedPercentile(
  samples: { value: number; weight: number }[],
  percentile: number
): number | null {
  const valid = samples.filter((s) => s.weight > 0);
  if (!valid.length) return null;
  const sorted = [...valid].sort((a, b) => a.value - b.value);
  const total = sorted.reduce((sum, s) => sum + s.weight, 0);
  const target = total * percentile;
  let cumulative = 0;
  for (const sample of sorted) {
    cumulative += sample.weight;
    if (cumulative >= target) return sample.value;
  }
  return sorted[sorted.length - 1].value;
}

/**
 * Effective comfort point: level estimate plus a bounded calibration from the
 * hours-weighted median of recently consumed difficulty.
 */
export function effectiveComfort(
  categoryLevel: number,
  consumedDifficulty?: number | null
): number {
  const levelComfort = comfortDifficulty(categoryLevel);
  if (consumedDifficulty === null || consumedDifficulty === undefined) {
    return levelComfort;
  }
  const history = clamp(consumedDifficulty, 0, 100);
  const adjustment = clamp(
    history - levelComfort,
    -HISTORY_COMFORT_ADJUSTMENT_LIMIT,
    HISTORY_COMFORT_ADJUSTMENT_LIMIT
  );
  return clamp(levelComfort + adjustment, 0, 100);
}

export function challengeTargetDifficulty(comfort: number): number {
  return Math.min(clamp(comfort, 0, 100) + CHALLENGE_TARGET_GAP, 100);
}

export function multiplierFromComfort(
  difficulty: number | null | undefined,
  comfort: number
): number {
  if (difficulty === null || difficulty === undefined) return 1;
  const d = clamp(difficulty, 0, 100);
  const target = challengeTargetDifficulty(comfort);
  const targetGap = target - comfort;
  if (targetGap <= 0) return 1;
  const normalizedGap = clamp((d - comfort) / targetGap, 0, 1);
  return 1 + MAX_DIFFICULTY_BONUS * normalizedGap;
}

/**
 * Multiplier for content difficulty relative to the user's comfort point.
 * The max bonus is reached 10 normalized points (0.5 Jiten) above comfort,
 * or at difficulty 100 when comfort is above 90.
 * Content at or below comfort is neutral. Content with no difficulty data is also neutral.
 * (1.0): the bonus only rewards, never punishes.
 */
export function difficultyMultiplier(
  difficulty: number | null | undefined,
  categoryLevel: number,
  consumedDifficulty?: number | null
): number {
  return multiplierFromComfort(
    difficulty,
    effectiveComfort(categoryLevel, consumedDifficulty)
  );
}

export interface IXpComputationInput {
  type: ILog['type'];
  time?: number | null;
  chars?: number | null;
  pages?: number | null;
  episodes?: number | null;
}

export interface IXpComputationContext {
  /** User's personal reading speed (chars/hour). Null → fallback constant. */
  personalSpeedCph?: number | null;
  /** Jiten difficulty of the media, normalized 0-100. Null → neutral. */
  difficulty?: number | null;
  /** Continuous level in the log's category at computation time. */
  categoryLevel?: number;
  /**
   * Hours-weighted median of the difficulty consumed recently in the category
   * (0-100). Null when there is not enough tagged history.
   */
  consumedDifficulty?: number | null;
  /**
   * Fixed comfort point (0-100): used when editing a log to reuse the
   * comfort snapshotted at creation instead of recomputing it.
   */
  comfortAt?: number | null;
}

export interface IXpComputationResult {
  xp: number;
  breakdown: IXpBreakdown;
}

function isPositive(value?: number | null): value is number {
  return typeof value === 'number' && value > 0;
}

function estimateCharsFromPages(type: ILog['type'], pages: number): number {
  const charsPerPage = type === 'manga' ? MANGA_CHARS_PER_PAGE : CHARS_PER_PAGE;
  return pages * charsPerPage;
}

function estimateMinutesFromChars(
  chars: number,
  personalSpeedCph?: number | null
): number {
  const speed = isPositive(personalSpeedCph)
    ? clamp(personalSpeedCph, MIN_PERSONAL_SPEED_CPH, MAX_PERSONAL_SPEED_CPH)
    : FALLBACK_READING_SPEED_CPH;
  return (chars / speed) * 60;
}

/**
 * Minutes of immersion this log gets credit for, plus whether the credited
 * time is backed by chars (affects the game gameplay-dilution factor).
 */
function creditedMinutes(
  input: IXpComputationInput,
  context: IXpComputationContext
): { minutes: number; charsBacked: boolean } {
  const { type } = input;
  const category = getLogCategory(type);

  // The 'other' type earns 0 XP. It does not describe an immersion category.
  if (type === 'other') {
    return { minutes: 0, charsBacked: false };
  }

  if (category === 'listening') {
    if (isPositive(input.time)) {
      return { minutes: input.time, charsBacked: false };
    }
    if (
      (type === 'anime' || type === 'tv show') &&
      isPositive(input.episodes)
    ) {
      return { minutes: input.episodes * EPISODE_MINUTES, charsBacked: false };
    }
    return { minutes: 0, charsBacked: false };
  }

  // Reading category: time is authoritative, chars validate/estimate it.
  if (isPositive(input.time)) {
    if (isPositive(input.chars)) {
      const maxPlausibleMinutes = (input.chars / MIN_PLAUSIBLE_SPEED_CPH) * 60;
      return {
        minutes: Math.min(input.time, maxPlausibleMinutes),
        charsBacked: true,
      };
    }
    return { minutes: input.time, charsBacked: false };
  }

  if (isPositive(input.chars)) {
    return {
      minutes: estimateMinutesFromChars(input.chars, context.personalSpeedCph),
      charsBacked: true,
    };
  }

  if (
    isPositive(input.pages) &&
    (type === 'reading' ||
      type === 'light-novel' ||
      type === 'manga' ||
      type === 'book')
  ) {
    const estimatedChars = estimateCharsFromPages(type, input.pages);
    return {
      minutes: estimateMinutesFromChars(
        estimatedChars,
        context.personalSpeedCph
      ),
      charsBacked: false,
    };
  }

  return { minutes: 0, charsBacked: false };
}

export function computeXp(
  input: IXpComputationInput,
  context: IXpComputationContext = {}
): IXpComputationResult {
  const { minutes, charsBacked } = creditedMinutes(input, context);

  const gameFactor =
    input.type === 'game' && !charsBacked ? GAME_TIME_FACTOR : 1;
  const baseXp = Math.floor(minutes * XP_PER_MINUTE * gameFactor);

  const categoryLevel = context.categoryLevel ?? 0;
  const comfort =
    context.comfortAt ??
    effectiveComfort(categoryLevel, context.consumedDifficulty);
  const multiplier = multiplierFromComfort(context.difficulty, comfort);
  const xp = Math.floor(baseXp * multiplier);

  return {
    xp,
    breakdown: {
      baseXp,
      timeCreditedMin: Math.round(minutes * 100) / 100,
      difficulty: context.difficulty ?? null,
      categoryLevelAt: Math.round(categoryLevel * 10000) / 10000,
      comfortAt: Math.round(comfort * 10000) / 10000,
      targetDifficulty: Math.round(challengeTargetDifficulty(comfort) * 10000) / 10000,
      multiplier: Math.round(multiplier * 1000) / 1000,
      version: XP_FORMULA_VERSION,
    },
  };
}

/** Rough immersion minutes for weighting difficulty samples. */
export function roughLogMinutes(input: IXpComputationInput): number {
  if (isPositive(input.time)) return input.time;
  if (
    (input.type === 'anime' || input.type === 'tv show') &&
    isPositive(input.episodes)
  ) {
    return input.episodes * EPISODE_MINUTES;
  }
  if (isPositive(input.chars)) {
    return (input.chars / FALLBACK_READING_SPEED_CPH) * 60;
  }
  if (
    isPositive(input.pages) &&
    (input.type === 'reading' ||
      input.type === 'light-novel' ||
      input.type === 'manga' ||
      input.type === 'book')
  ) {
    return (
      (estimateCharsFromPages(input.type, input.pages) /
        FALLBACK_READING_SPEED_CPH) *
      60
    );
  }
  return 0;
}

/**
 * Hours-weighted median of the Jiten difficulty (normalized 0-100) the user
 * consumed in the category within the recent window. Null when less than
 * CONSUMED_DIFFICULTY_MIN_HOURS of difficulty-tagged immersion exists:
 * callers then fall back to the level-based comfort alone.
 */
export async function getUserConsumedDifficulty(
  userId: Types.ObjectId | string,
  category: Exclude<LogCategory, null>
): Promise<number | null> {
  const types = category === 'reading' ? READING_TYPES : LISTENING_TYPES;
  const cutoff = new Date(
    Date.now() - CONSUMED_DIFFICULTY_WINDOW_DAYS * 24 * 60 * 60 * 1000
  );

  const logs = await Log.find({
    user: userId,
    type: { $in: types },
    date: { $gte: cutoff },
    mediaId: { $ne: null },
  })
    .select('mediaId type time chars episodes pages')
    .lean();

  if (!logs.length) return null;

  const mediaIds = Array.from(new Set(logs.map((log) => log.mediaId)));
  const medias = await MediaBase.find({
    contentId: { $in: mediaIds },
    jitenDifficulty: { $ne: null },
  })
    .select('contentId jitenDifficulty')
    .lean();

  const difficultyByContentId = new Map<string, number>();
  for (const media of medias) {
    const normalized = normalizeJitenDifficulty(media.jitenDifficulty);
    if (normalized !== null) {
      difficultyByContentId.set(media.contentId, normalized);
    }
  }

  const samples: { value: number; weight: number }[] = [];
  let totalHours = 0;
  for (const log of logs) {
    const difficulty = log.mediaId
      ? difficultyByContentId.get(log.mediaId)
      : undefined;
    if (difficulty !== undefined) {
      const hours =
        roughLogMinutes({
          type: log.type as ILog['type'],
          time: log.time,
          chars: log.chars,
          episodes: log.episodes,
          pages: log.pages,
        }) / 60;
      if (hours > 0) {
        totalHours += hours;
        samples.push({ value: difficulty, weight: hours });
      }
    }
  }

  if (totalHours < CONSUMED_DIFFICULTY_MIN_HOURS) return null;

  return weightedPercentile(samples, CONSUMED_DIFFICULTY_PERCENTILE);
}

const PERSONAL_SPEED_SAMPLE_SIZE = 50;
/**
 * Minimum same-type samples before the type-specific speed is trusted over
 * the category-wide one: reading speed differs a lot between manga, novels,
 * VNs and games, but a median over fewer samples than this is noise.
 */
export const MIN_SPEED_SAMPLES = 5;

export function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

async function querySpeedSamples(
  userId: Types.ObjectId | string,
  typeFilter: ILog['type'] | ILog['type'][]
): Promise<number[]> {
  const logs = await Log.find({
    user: userId,
    type: Array.isArray(typeFilter) ? { $in: typeFilter } : typeFilter,
    chars: { $gt: 0 },
    time: { $gt: 0 },
  })
    .sort({ date: -1 })
    .limit(PERSONAL_SPEED_SAMPLE_SIZE)
    .select('chars time')
    .lean();

  return logs.map((log) => ((log.chars as number) / (log.time as number)) * 60);
}

/**
 * Median reading speed (chars/hour) over the user's recent logs that carry
 * both chars and time. Prefers logs of the given type (each medium reads at
 * its own pace). Falls back to the whole reading category when there are
 * fewer than MIN_SPEED_SAMPLES same-type logs. Null when there is no usable
 * history at all: callers then use FALLBACK_READING_SPEED_CPH.
 */
export async function getUserReadingSpeedCph(
  userId: Types.ObjectId | string,
  type?: ILog['type']
): Promise<number | null> {
  if (type && READING_TYPES.includes(type)) {
    const specific = await querySpeedSamples(userId, type);
    if (specific.length >= MIN_SPEED_SAMPLES) {
      return medianOf(specific);
    }
  }
  return medianOf(await querySpeedSamples(userId, READING_TYPES));
}
