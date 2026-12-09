import type {
  DuelMetric,
  GoalMediaType,
  IDuel,
  IDuelParticipant,
  IMediaTitle,
} from '../types';

export const DUEL_METRICS: DuelMetric[] = [
  'time',
  'chars',
  'pages',
  'episodes',
  'streak',
];
export const DUEL_DURATIONS = [1, 3, 7, 14, 30];
export const MAX_DUEL_PARTICIPANTS = 10;
export const MAX_DUEL_SHARED_MEDIA = 10;
export const MAX_DUEL_PERSONAL_MEDIA = 5;

/** Mirrors READING_TYPES and LISTENING_TYPES in Backend/src/services/xp.ts. */
export const DUEL_CATEGORY_TYPES: Record<
  'reading' | 'listening',
  GoalMediaType[]
> = {
  reading: ['light-novel', 'reading', 'manga', 'vn', 'game', 'book'],
  listening: ['anime', 'video', 'movie', 'tv show', 'audio'],
};

/** Names the category when the types match one exactly. */
export function duelCategoryOf(
  types: GoalMediaType[]
): 'reading' | 'listening' | null {
  for (const category of ['reading', 'listening'] as const) {
    const expected = DUEL_CATEGORY_TYPES[category];
    if (
      types.length === expected.length &&
      expected.every((type) => types.includes(type))
    ) {
      return category;
    }
  }
  return null;
}

/** Formats a remaining duration as its two largest units, such as "2d 3h". */
export function formatDuelTimeLeft(ms: number): string {
  const totalMinutes = Math.max(Math.floor(ms / 60_000), 0);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export type DuelOutcome = 'won' | 'lost' | 'draw';

/** Mirrors duelResultFor in Backend/src/services/duels.service.ts. */
export function duelResultFor(duel: IDuel, userId: string): DuelOutcome {
  if (duel.winner === userId) return 'won';
  if (duel.isDraw && (!duel.drawn?.length || duel.drawn.includes(userId))) {
    return 'draw';
  }
  return 'lost';
}

export function getDuelOutcome(
  duel: IDuel,
  viewerId: string | undefined
): DuelOutcome | null {
  if (duel.status !== 'completed' || !viewerId) return null;
  const self = duelParticipants(duel).find((p) => p.user._id === viewerId);
  if (!self || !['accepted', 'forfeited'].includes(self.status)) return null;
  return duelResultFor(duel, viewerId);
}

/** Returns the participants. It derives them from legacy fields of older servers. */
export function duelParticipants(duel: IDuel): IDuelParticipant[] {
  if (duel.participants?.length) return duel.participants;
  const started = duel.status === 'active' || duel.status === 'completed';
  return [
    {
      user: duel.challenger,
      status: 'accepted',
      media: [],
      progress: duel.progress.challenger,
      broken: false,
    },
    {
      user: duel.opponent,
      status: started ? 'accepted' : 'invited',
      media: [],
      progress: duel.progress.opponent,
      broken: false,
    },
  ];
}

/** Players who take part in the result. */
export function duelCompetitors(duel: IDuel) {
  return duelParticipants(duel).filter(
    (p) => p.status === 'accepted' || p.status === 'forfeited'
  );
}

/** Mirrors getMediaDisplayTitle for the title snapshot of a duel work. */
export function duelMediaTitle(media: { title: IMediaTitle }): string {
  return (
    media.title?.contentTitleEnglish ||
    media.title?.contentTitleRomaji ||
    media.title?.contentTitleNative ||
    ''
  );
}
