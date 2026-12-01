import type { IMediaDocument } from '../types';
import {
  getMediaStatus,
  mediaSelectionKey,
  type StatusFilter,
  STATUS_FILTERS,
} from './immersionList';

/** Fallback speed when the owner has too few reading logs. Matches the XP calculator default. */
export const DEFAULT_READING_SPEED_CPH = 9450;
/** Episode length when AniList gives no duration. */
const DEFAULT_EPISODE_MINUTES = 24;

const READING_TYPES: IMediaDocument['type'][] = [
  'manga',
  'light-novel',
  'vn',
  'game',
  'book',
];
const WATCH_TYPES: IMediaDocument['type'][] = ['anime', 'movie', 'tv show'];

export interface WorkloadTotals {
  titles: number;
  chars: number;
  /** Reading titles without a character count. */
  charsUnknown: number;
  readMinutes: number;
  episodes: number;
  watchMinutes: number;
  /** Watch titles without an episode count or runtime. */
  watchUnknown: number;
  totalMinutes: number;
}

/** Estimate for one planned or in-progress title. */
export interface TitleEstimate {
  media: IMediaDocument;
  status: 'planning' | 'in_progress';
  /** Characters or episodes left, depending on the type. */
  chars: number | null;
  episodes: number | null;
  minutes: number | null;
  /** Share of the title already logged, from 0 to 1. Null when the length is unknown. */
  progress: number | null;
}

export interface TypeBreakdown {
  type: IMediaDocument['type'];
  total: number;
  byStatus: Record<StatusFilter, number>;
  plannedMinutes: number;
  remainingMinutes: number;
}

export interface ImmersionListStats {
  /** Entries that can have a status. YouTube channels are not counted. */
  total: number;
  byStatus: Record<StatusFilter, number>;
  planned: WorkloadTotals;
  remaining: WorkloadTotals;
  backlog: WorkloadTotals;
  completedChars: number;
  completedWatchMinutes: number;
  byType: TypeBreakdown[];
  /** Planned and in-progress titles, longest estimate first. Unknown lengths come last. */
  titles: TitleEstimate[];
}

function emptyTotals(): WorkloadTotals {
  return {
    titles: 0,
    chars: 0,
    charsUnknown: 0,
    readMinutes: 0,
    episodes: 0,
    watchMinutes: 0,
    watchUnknown: 0,
    totalMinutes: 0,
  };
}

function emptyStatusCounts(): Record<StatusFilter, number> {
  return Object.fromEntries(
    STATUS_FILTERS.map((status) => [status, 0]),
  ) as Record<StatusFilter, number>;
}

function positive(value: number | undefined | null): number {
  return typeof value === 'number' && value > 0 ? value : 0;
}

interface Workload {
  chars: number | null;
  episodes: number | null;
  watchMinutes: number | null;
  progress: number | null;
}

const UNKNOWN: Workload = {
  chars: null,
  episodes: null,
  watchMinutes: null,
  progress: null,
};

function ratio(done: number, total: number): number {
  return Math.min(1, Math.max(0, done / total));
}

/** Return the full size of a title, or its unread part when `subtractLogged` is set. */
function workload(
  media: IMediaDocument,
  subtractLogged: boolean,
  characterCounts: Record<string, number>,
): Workload {
  if (READING_TYPES.includes(media.type)) {
    const total =
      positive(media.characters) ||
      positive(characterCounts[mediaSelectionKey(media)]);
    if (!total) return UNKNOWN;
    const done = subtractLogged ? positive(media.totalChars) : 0;
    return {
      chars: Math.max(0, total - done),
      episodes: null,
      watchMinutes: null,
      progress: ratio(done, total),
    };
  }
  if (media.type === 'movie') {
    const runtime = positive(media.runtime);
    if (!runtime) return UNKNOWN;
    const done = subtractLogged ? positive(media.totalTime) : 0;
    return {
      chars: null,
      episodes: null,
      watchMinutes: Math.max(0, runtime - done),
      progress: ratio(done, runtime),
    };
  }
  if (WATCH_TYPES.includes(media.type)) {
    const episodes = positive(media.episodes);
    if (!episodes) return UNKNOWN;
    const done = subtractLogged ? positive(media.totalEpisodes) : 0;
    const left = Math.max(0, episodes - done);
    const duration = positive(media.episodeDuration) || DEFAULT_EPISODE_MINUTES;
    return {
      chars: null,
      episodes: left,
      watchMinutes: left * duration,
      progress: ratio(done, episodes),
    };
  }
  return UNKNOWN;
}

function readMinutesFor(chars: number, speed: number): number {
  return speed > 0 ? (chars / speed) * 60 : 0;
}

function addWorkload(
  totals: WorkloadTotals,
  media: IMediaDocument,
  item: Workload,
) {
  totals.titles += 1;
  if (READING_TYPES.includes(media.type)) {
    if (item.chars === null) totals.charsUnknown += 1;
    else totals.chars += item.chars;
  } else if (WATCH_TYPES.includes(media.type)) {
    if (item.watchMinutes === null) totals.watchUnknown += 1;
    else {
      totals.watchMinutes += item.watchMinutes;
      totals.episodes += item.episodes ?? 0;
    }
  }
}

function finish(totals: WorkloadTotals, speed: number): WorkloadTotals {
  const readMinutes = readMinutesFor(totals.chars, speed);
  return {
    ...totals,
    readMinutes,
    totalMinutes: readMinutes + totals.watchMinutes,
  };
}

function sumTotals(a: WorkloadTotals, b: WorkloadTotals): WorkloadTotals {
  return {
    titles: a.titles + b.titles,
    chars: a.chars + b.chars,
    charsUnknown: a.charsUnknown + b.charsUnknown,
    readMinutes: a.readMinutes + b.readMinutes,
    episodes: a.episodes + b.episodes,
    watchMinutes: a.watchMinutes + b.watchMinutes,
    watchUnknown: a.watchUnknown + b.watchUnknown,
    totalMinutes: a.totalMinutes + b.totalMinutes,
  };
}

export function buildImmersionListStats(
  media: IMediaDocument[],
  readingSpeedCph: number,
  /** Jiten counts for titles without a stored count, keyed by `type:contentId`. */
  characterCounts: Record<string, number> = {},
): ImmersionListStats {
  const byStatus = emptyStatusCounts();
  const planned = emptyTotals();
  const remaining = emptyTotals();
  const byType = new Map<IMediaDocument['type'], TypeBreakdown>();
  const titles: TitleEstimate[] = [];
  let completedChars = 0;
  let completedWatchMinutes = 0;
  let total = 0;

  for (const item of media) {
    if (item.type === 'video') continue;
    total += 1;
    const status = getMediaStatus(item);
    byStatus[status] += 1;

    let typeEntry = byType.get(item.type);
    if (!typeEntry) {
      typeEntry = {
        type: item.type,
        total: 0,
        byStatus: emptyStatusCounts(),
        plannedMinutes: 0,
        remainingMinutes: 0,
      };
      byType.set(item.type, typeEntry);
    }
    typeEntry.total += 1;
    typeEntry.byStatus[status] += 1;

    if (status === 'planning' || status === 'in_progress') {
      const load = workload(item, status === 'in_progress', characterCounts);
      addWorkload(status === 'planning' ? planned : remaining, item, load);
      const minutes =
        load.chars !== null
          ? readMinutesFor(load.chars, readingSpeedCph)
          : load.watchMinutes;
      if (minutes !== null) {
        if (status === 'planning') typeEntry.plannedMinutes += minutes;
        else typeEntry.remainingMinutes += minutes;
      }
      titles.push({
        media: item,
        status,
        chars: load.chars,
        episodes: load.episodes,
        minutes,
        progress: load.progress,
      });
    } else if (status === 'completed') {
      const full = workload(item, false, characterCounts);
      completedChars += full.chars ?? 0;
      completedWatchMinutes += full.watchMinutes ?? 0;
    }
  }

  titles.sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1));

  const plannedTotals = finish(planned, readingSpeedCph);
  const remainingTotals = finish(remaining, readingSpeedCph);
  return {
    total,
    byStatus,
    planned: plannedTotals,
    remaining: remainingTotals,
    backlog: sumTotals(plannedTotals, remainingTotals),
    completedChars,
    completedWatchMinutes,
    byType: [...byType.values()].sort((a, b) => b.total - a.total),
    titles,
  };
}
