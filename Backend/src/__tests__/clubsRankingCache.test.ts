import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getClubsRanking } from '../services/clubsRanking.service.js';

const { aggregate, find } = vi.hoisted(() => ({
  aggregate: vi.fn(),
  find: vi.fn(),
}));
vi.mock('../models/club.model.js', () => ({
  Club: {
    aggregate: (...args: unknown[]) => ({ exec: () => aggregate(...args) }),
    find: () => ({ select: () => ({ lean: find }) }),
  },
}));

const club = {
  _id: 'club-1',
  name: 'Club',
  isPublic: true,
  members: [{ user: 'user-1', status: 'active' }],
};
const row = {
  _id: 'club-1',
  eligibleMembers: 1,
  xp: 10,
  time: 0,
  chars: 0,
  reading: 0,
  listening: 0,
};
const load = () => getClubsRanking({ metric: 'xp', view: 'total' });

describe('clubs ranking cache', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not keep an empty result, and then caches the totals', async () => {
    find.mockResolvedValueOnce([]).mockResolvedValue([club]);
    aggregate.mockResolvedValueOnce([]).mockResolvedValue([row]);

    expect((await load()).rankings).toEqual([]);
    expect((await load()).rankings).toHaveLength(1);
    expect((await load()).rankings).toHaveLength(1);
    expect(aggregate).toHaveBeenCalledTimes(2);
  });
});
