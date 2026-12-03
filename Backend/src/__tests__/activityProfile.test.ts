import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getLogSocialSummaries,
  parseActivityTypes,
  pinActivity,
  unpinActivity,
} from '../services/activity.service.js';

const mocks = vi.hoisted(() => ({
  activityFind: vi.fn(),
  activityFindOne: vi.fn(),
  reactionFind: vi.fn(),
  followExists: vi.fn(),
  userFindById: vi.fn(),
  userUpdateOne: vi.fn(),
}));

function lean<T>(value: T) {
  return { select: () => ({ lean: () => Promise.resolve(value) }) };
}

vi.mock('../models/activity.model.js', () => ({
  default: { find: mocks.activityFind, findOne: mocks.activityFindOne },
}));
vi.mock('../models/activityReaction.model.js', () => ({
  default: { find: mocks.reactionFind },
}));
vi.mock('../models/activityComment.model.js', () => ({ default: {} }));
vi.mock('../models/activityCommentLike.model.js', () => ({ default: {} }));
vi.mock('../models/log.model.js', () => ({ default: {} }));
vi.mock('../models/media.model.js', () => ({ MediaBase: {} }));
vi.mock('../models/follow.model.js', () => ({
  default: { exists: mocks.followExists },
}));
vi.mock('../models/user.model.js', () => ({
  default: { findById: mocks.userFindById, updateOne: mocks.userUpdateOne },
}));

const ownerId = new Types.ObjectId();
const viewerId = new Types.ObjectId();

function activity(visibility: string, likes = 0, commentCount = 0) {
  return {
    _id: new Types.ObjectId(),
    targetId: new Types.ObjectId(),
    visibility,
    reactionCounts: { like: likes },
    commentCount,
  };
}

function owner(commenting = 'everyone', immersionActivity = 'public') {
  return lean({ settings: { socialPrivacy: { commenting, immersionActivity } } });
}

const freeUser = { _id: new Types.ObjectId(), roles: ['user'] } as never;
const enthusiast = {
  _id: new Types.ObjectId(),
  roles: ['user'],
  patreon: { isActive: true, tier: 'enthusiast' },
} as never;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.followExists.mockResolvedValue(null);
  mocks.reactionFind.mockReturnValue(lean([]));
  mocks.activityFind.mockReturnValue(lean([]));
  mocks.userFindById.mockReturnValue(owner());
});

describe('parseActivityTypes', () => {
  it('returns undefined without a value', () => {
    expect(parseActivityTypes(undefined)).toBeUndefined();
    expect(parseActivityTypes('')).toBeUndefined();
  });

  it('reads a comma-separated list and removes duplicates', () => {
    expect(parseActivityTypes('post, post,media_review')).toEqual([
      'post',
      'media_review',
    ]);
  });

  it('rejects unknown types', () => {
    expect(() => parseActivityTypes('post,nope')).toThrow();
    expect(() => parseActivityTypes(['post'])).toThrow();
  });
});

describe('getLogSocialSummaries', () => {
  it('returns an empty map without logs', async () => {
    const result = await getLogSocialSummaries(ownerId, [], viewerId);
    expect(result.size).toBe(0);
    expect(mocks.activityFind).not.toHaveBeenCalled();
  });

  it('keeps only activities that the viewer can see', async () => {
    const visible = activity('public', 3, 2);
    const hidden = activity('followers');
    mocks.activityFind.mockReturnValue(lean([visible, hidden]));
    mocks.reactionFind.mockReturnValue(
      lean([{ activity: visible._id, type: 'like' }])
    );

    const result = await getLogSocialSummaries(
      ownerId,
      [{ _id: visible.targetId }, { _id: hidden.targetId }],
      viewerId
    );

    expect(mocks.activityFind).toHaveBeenCalledWith({
      dedupeKey: {
        $in: [`log:${String(visible.targetId)}`, `log:${String(hidden.targetId)}`],
      },
    });
    expect(result.size).toBe(1);
    expect(result.get(String(visible.targetId))).toEqual({
      activityId: String(visible._id),
      likes: 3,
      commentCount: 2,
      currentReaction: 'like',
      canComment: true,
    });
  });

  it('applies the comment rule of the owner', async () => {
    const item = activity('followers');
    mocks.activityFind.mockReturnValue(lean([item]));
    mocks.userFindById.mockReturnValue(owner('following'));
    mocks.followExists.mockImplementation(async (query) =>
      String(query.follower) === String(viewerId) ? { _id: 1 } : null
    );

    const result = await getLogSocialSummaries(
      ownerId,
      [{ _id: item.targetId }],
      viewerId
    );

    expect(result.get(String(item.targetId))?.canComment).toBe(false);
  });

  it('offers an empty summary for visible logs without an activity', async () => {
    const logId = new Types.ObjectId();
    const unknownDateId = new Types.ObjectId();
    const privateId = new Types.ObjectId();

    const result = await getLogSocialSummaries(
      ownerId,
      [
        { _id: logId },
        { _id: unknownDateId, unknownDate: true },
        { _id: privateId, private: true },
      ],
      viewerId
    );

    expect(result.get(String(logId))).toEqual({
      activityId: null,
      likes: 0,
      commentCount: 0,
      currentReaction: null,
      canComment: true,
    });
    expect(result.has(String(unknownDateId))).toBe(false);
    expect(result.has(String(privateId))).toBe(false);
  });

  it('shows private logs without an activity to their owner', async () => {
    const privateId = new Types.ObjectId();
    const result = await getLogSocialSummaries(
      ownerId,
      [{ _id: privateId, private: true }],
      ownerId
    );
    expect(result.get(String(privateId))?.activityId).toBeNull();
  });

  it('gives anonymous viewers public counts without comments or reactions', async () => {
    const item = activity('public', 1);
    mocks.activityFind.mockReturnValue(lean([item]));

    const result = await getLogSocialSummaries(ownerId, [{ _id: item.targetId }]);

    expect(result.get(String(item.targetId))).toMatchObject({
      likes: 1,
      currentReaction: null,
      canComment: false,
    });
    expect(mocks.reactionFind).not.toHaveBeenCalled();
    expect(mocks.followExists).not.toHaveBeenCalled();
  });
});

describe('pinned activities', () => {
  it('rejects free users before it reads the activity', async () => {
    await expect(pinActivity(new Types.ObjectId(), freeUser)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(mocks.activityFindOne).not.toHaveBeenCalled();
    expect(mocks.userUpdateOne).not.toHaveBeenCalled();
  });

  it('pins an own activity for supporters', async () => {
    const user = enthusiast as unknown as { _id: Types.ObjectId };
    const activityId = new Types.ObjectId();
    mocks.activityFindOne.mockReturnValue(lean({ _id: activityId }));

    await pinActivity(activityId, enthusiast);

    expect(mocks.activityFindOne).toHaveBeenCalledWith({
      _id: activityId,
      actor: user._id,
    });
    expect(mocks.userUpdateOne).toHaveBeenCalledWith(
      { _id: user._id },
      { $set: { pinnedActivity: activityId } }
    );
  });

  it('does not pin an activity of another user', async () => {
    mocks.activityFindOne.mockReturnValue(lean(null));
    await expect(pinActivity(new Types.ObjectId(), enthusiast)).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(mocks.userUpdateOne).not.toHaveBeenCalled();
  });

  it('lets any user unpin', async () => {
    const userId = new Types.ObjectId();
    await unpinActivity(userId);
    expect(mocks.userUpdateOne).toHaveBeenCalledWith(
      { _id: userId },
      { $set: { pinnedActivity: null } }
    );
  });
});
