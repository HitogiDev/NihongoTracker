import { describe, expect, it } from 'vitest';
import {
  ClubRankingStats,
  rankClubs,
} from '../services/clubsRanking.service.js';
import { getRankingDateRange } from '../services/rankingPeriod.js';

function club(
  name: string,
  xp: number,
  eligibleMembers: number,
  activeMemberIds: string[] = []
): ClubRankingStats {
  return {
    _id: name,
    name,
    isPublic: true,
    activeMemberIds,
    eligibleMembers,
    totals: { xp, time: 0, chars: 0, reading: 0, listening: 0 },
  };
}

describe('rankClubs', () => {
  it('orders by total, breaks ties by name, and hides clubs without activity', () => {
    const { rankings } = rankClubs(
      [club('B', 100, 1), club('Idle', 0, 5), club('A', 100, 1), club('C', 300, 9)],
      'xp',
      'total'
    );
    expect(rankings.map(({ rank, club: { name } }) => [rank, name])).toEqual([
      [1, 'C'],
      [2, 'A'],
      [3, 'B'],
    ]);
  });

  it('divides by eligible members and requires three of them', () => {
    const { rankings } = rankClubs(
      [club('Solo', 1000, 1), club('Large', 900, 10), club('Small', 600, 3)],
      'xp',
      'average'
    );
    expect(rankings.map(({ club: { name }, value }) => [name, value])).toEqual([
      ['Small', 200],
      ['Large', 90],
    ]);
  });

  it('returns the clubs of the viewer without a position when unranked', () => {
    const stats = [
      club('Top', 500, 3),
      club('Mine', 90, 3, ['viewer']),
      club('Solo', 1000, 1, ['viewer']),
      club('Idle', 0, 3, ['viewer']),
    ];
    const { myClubs } = rankClubs(stats, 'xp', 'average', 'viewer');
    expect(myClubs.map(({ rank, club: { name } }) => [rank, name])).toEqual([
      [2, 'Mine'],
      [null, 'Solo'],
      [null, 'Idle'],
    ]);
    expect(rankClubs(stats, 'xp', 'average').myClubs).toEqual([]);
  });
});

describe('getRankingDateRange', () => {
  // This is Wednesday, 23 December, at 20:00 in New York.
  const now = new Date('2026-12-24T01:00:00.500Z');
  const start = (timeFilter: string) =>
    getRankingDateRange(
      { timeFilter, timezone: 'America/New_York' },
      now
    )?.$gte?.toISOString();

  it('uses local days and weeks that start on Sunday', () => {
    expect(start('today')).toBe('2026-12-23T05:00:00.000Z');
    expect(start('week')).toBe('2026-12-20T05:00:00.000Z');
    expect(start('month')).toBe('2026-12-01T05:00:00.000Z');
    expect(start('all-time')).toBeUndefined();
  });

  it('includes the full end day of a custom range', () => {
    expect(
      getRankingDateRange(
        {
          timeFilter: 'month',
          timezone: 'UTC',
          start: '2026-12-01',
          end: '2026-12-05',
        },
        now
      )
    ).toEqual({
      $gte: new Date('2026-12-01T00:00:00.000Z'),
      $lt: new Date('2026-12-06T00:00:00.000Z'),
    });
  });
});
