import { PipelineStage, Types } from 'mongoose';
import { Club } from '../models/club.model.js';
import { metricExpression } from './clubLogMetrics.service.js';
import { PUBLIC_RANKING_USER_MATCH } from './rankingEligibility.js';
import { RankingDateRange } from './rankingPeriod.js';

export const CLUBS_RANKING_METRICS = [
  'xp',
  'time',
  'chars',
  'reading',
  'listening',
] as const;
export type ClubsRankingMetric = (typeof CLUBS_RANKING_METRICS)[number];

export const CLUBS_RANKING_VIEWS = ['total', 'average'] as const;
export type ClubsRankingView = (typeof CLUBS_RANKING_VIEWS)[number];

/** Small clubs do not get a position in the average view. */
export const MIN_MEMBERS_FOR_AVERAGE = 3;

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;

export interface ClubRankingStats {
  _id: string;
  name: string;
  avatar?: string;
  isPublic: boolean;
  activeMemberIds: string[];
  /** Active members with public statistics and no ranking ban. */
  eligibleMembers: number;
  totals: Record<ClubsRankingMetric, number>;
}

export interface ClubsRankingEntry {
  /** Null when the club has no position in this view. */
  rank: number | null;
  value: number;
  memberCount: number;
  club: { _id: string; name: string; avatar?: string; isPublic: boolean };
}

type ClubTotalsRow = Record<ClubsRankingMetric, number> & {
  _id: Types.ObjectId;
  eligibleMembers: number;
};

const cache = new Map<
  string,
  { expiresAt: number; totals: Promise<ClubTotalsRow[]> }
>();

export function buildClubTotalsPipeline(
  range?: RankingDateRange
): PipelineStage[] {
  const metricSums = Object.fromEntries(
    CLUBS_RANKING_METRICS.map((metric) => [
      metric,
      { $sum: metricExpression(metric) },
    ])
  );
  const clubSums = Object.fromEntries(
    CLUBS_RANKING_METRICS.map((metric) => [
      metric,
      { $sum: { $ifNull: [{ $first: `$logTotals.${metric}` }, 0] } },
    ])
  );

  return [
    { $match: { isActive: true } },
    { $project: { members: 1 } },
    { $unwind: '$members' },
    { $match: { 'members.status': 'active' } },
    {
      $lookup: {
        from: 'users',
        localField: 'members.user',
        foreignField: '_id',
        pipeline: [
          { $match: PUBLIC_RANKING_USER_MATCH },
          { $project: { _id: 1 } },
        ],
        as: 'eligibleUser',
      },
    },
    { $match: { 'eligibleUser.0': { $exists: true } } },
    {
      $lookup: {
        from: 'logs',
        localField: 'members.user',
        foreignField: 'user',
        // Logs can hold a date without a time, so the full join day counts.
        let: {
          joinedDay: {
            $dateTrunc: {
              date: { $ifNull: ['$members.joinedAt', new Date(0)] },
              unit: 'day',
            },
          },
        },
        pipeline: [
          {
            $match: {
              private: { $ne: true },
              unknownDate: { $ne: true },
              ...(range ? { date: range } : {}),
              $expr: { $gte: ['$date', '$$joinedDay'] },
            },
          },
          { $group: { _id: null, ...metricSums } },
        ],
        as: 'logTotals',
      },
    },
    { $group: { _id: '$_id', eligibleMembers: { $sum: 1 }, ...clubSums } },
  ];
}

async function getClubStats(
  range?: RankingDateRange
): Promise<ClubRankingStats[]> {
  const [clubs, rows] = await Promise.all([
    Club.find({ isActive: true })
      .select('name avatar isPublic members.user members.status')
      .lean(),
    getClubTotals(range),
  ]);
  const rowByClub = new Map(rows.map((row) => [row._id.toString(), row]));

  return clubs.map((club) => {
    const id = String(club._id);
    const row = rowByClub.get(id);
    return {
      _id: id,
      name: club.name,
      avatar: club.avatar,
      isPublic: club.isPublic,
      activeMemberIds: club.members
        .filter((member) => member.status === 'active')
        .map((member) => member.user.toString()),
      eligibleMembers: row?.eligibleMembers ?? 0,
      totals: {
        xp: row?.xp ?? 0,
        time: row?.time ?? 0,
        chars: row?.chars ?? 0,
        reading: row?.reading ?? 0,
        listening: row?.listening ?? 0,
      },
    };
  });
}

function getClubTotals(range?: RankingDateRange): Promise<ClubTotalsRow[]> {
  const now = Date.now();
  const key = `${range?.$gte?.getTime() ?? ''}:${range?.$lt?.getTime() ?? ''}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now) return cached.totals;

  cache.delete(key);
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  const totals = Club.aggregate<ClubTotalsRow>(
    buildClubTotalsPipeline(range)
  ).exec();
  const entry = { expiresAt: now + CACHE_TTL_MS, totals };
  cache.set(key, entry);
  const discard = () => {
    if (cache.get(key) === entry) cache.delete(key);
  };
  // Clubs without logs still give a row. No rows means that no club exists yet.
  totals.then((rows) => {
    if (rows.length === 0) discard();
  }, discard);
  return totals;
}

export function rankClubs(
  stats: ClubRankingStats[],
  metric: ClubsRankingMetric,
  view: ClubsRankingView,
  viewerId?: string
): { rankings: ClubsRankingEntry[]; myClubs: ClubsRankingEntry[] } {
  const entries = stats
    .map((club) => {
      const total = club.totals[metric];
      const divisor =
        view === 'average' ? Math.max(club.eligibleMembers, 1) : 1;
      const value = total / divisor;
      const ranked =
        value > 0 &&
        (view === 'total' || club.eligibleMembers >= MIN_MEMBERS_FOR_AVERAGE);
      const entry: ClubsRankingEntry = {
        rank: null,
        value,
        memberCount: club.activeMemberIds.length,
        club: {
          _id: club._id,
          name: club.name,
          avatar: club.avatar,
          isPublic: club.isPublic,
        },
      };
      return {
        entry,
        ranked,
        mine: Boolean(viewerId && club.activeMemberIds.includes(viewerId)),
      };
    })
    .sort(
      (left, right) =>
        Number(right.ranked) - Number(left.ranked) ||
        right.entry.value - left.entry.value ||
        left.entry.club.name.localeCompare(right.entry.club.name)
    );

  entries.forEach((item, index) => {
    if (item.ranked) item.entry.rank = index + 1;
  });
  return {
    rankings: entries.filter((item) => item.ranked).map((item) => item.entry),
    myClubs: entries.filter((item) => item.mine).map((item) => item.entry),
  };
}

export async function getClubsRanking(input: {
  metric: ClubsRankingMetric;
  view: ClubsRankingView;
  range?: RankingDateRange;
  viewerId?: string;
}) {
  const stats = await getClubStats(input.range);
  return rankClubs(stats, input.metric, input.view, input.viewerId);
}
