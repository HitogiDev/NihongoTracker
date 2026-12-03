import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureLogActivity } from '../services/activityEvents.service.js';

const mocks = vi.hoisted(() => ({
  createActivity: vi.fn(),
  logFindById: vi.fn(),
  userFindById: vi.fn(),
  mediaFindOne: vi.fn(),
  canViewActivity: vi.fn(),
  canViewUserSocialCategory: vi.fn(),
}));

vi.mock('../services/activity.service.js', () => ({
  createActivity: mocks.createActivity,
}));
vi.mock('../models/log.model.js', () => ({
  default: { findById: mocks.logFindById },
}));
vi.mock('../models/user.model.js', () => ({
  default: { findById: mocks.userFindById },
}));
vi.mock('../models/media.model.js', () => ({
  MediaBase: { findOne: mocks.mediaFindOne },
}));
vi.mock('../services/socialVisibility.service.js', () => ({
  canViewActivity: mocks.canViewActivity,
  canViewUserSocialCategory: mocks.canViewUserSocialCategory,
}));

const ownerId = new Types.ObjectId();
const viewerId = new Types.ObjectId();

function log(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(),
    user: ownerId,
    type: 'reading',
    date: new Date('2024-01-01T00:00:00Z'),
    chars: 1000,
    time: 10,
    xp: 20,
    private: false,
    mediaTitle: 'Custom title',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFindById.mockReturnValue({
    select: () => Promise.resolve({ _id: ownerId, settings: {} }),
  });
  mocks.canViewUserSocialCategory.mockResolvedValue(true);
  mocks.canViewActivity.mockResolvedValue(true);
  mocks.createActivity.mockImplementation(async (input) => ({
    _id: new Types.ObjectId(),
    ...input,
  }));
});

describe('ensureLogActivity', () => {
  it('creates the activity with the log date', async () => {
    const item = log();
    mocks.logFindById.mockResolvedValue(item);

    await ensureLogActivity(item._id, viewerId);

    expect(mocks.createActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        dedupeKey: `log:${String(item._id)}`,
        occurredAt: item.date,
        visibility: 'public',
      })
    );
  });

  it('hides private logs from other users', async () => {
    const item = log({ private: true });
    mocks.logFindById.mockResolvedValue(item);

    await expect(ensureLogActivity(item._id, viewerId)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(mocks.createActivity).not.toHaveBeenCalled();
  });

  it('respects the immersion privacy setting', async () => {
    const item = log();
    mocks.logFindById.mockResolvedValue(item);
    mocks.canViewUserSocialCategory.mockResolvedValue(false);

    await expect(ensureLogActivity(item._id, viewerId)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(mocks.createActivity).not.toHaveBeenCalled();
  });

  it('rejects logs with an unknown date', async () => {
    const item = log({ unknownDate: true });
    mocks.logFindById.mockResolvedValue(item);

    await expect(ensureLogActivity(item._id, ownerId)).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
