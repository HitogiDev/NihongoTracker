import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import {
  activityNotificationLink,
  getActivityById,
  listActivityComments,
} from '../services/activity.service.js';

const mocks = vi.hoisted(() => ({
  activityFindById: vi.fn(),
  canViewActivity: vi.fn(),
  commentFind: vi.fn(),
  commentFindOne: vi.fn(),
  commentCount: vi.fn(),
}));

vi.mock('../models/activity.model.js', () => ({
  default: { findById: mocks.activityFindById },
}));
vi.mock('../models/activityComment.model.js', () => ({
  default: {
    find: mocks.commentFind,
    findOne: mocks.commentFindOne,
    countDocuments: mocks.commentCount,
  },
}));
vi.mock('../models/activityCommentLike.model.js', () => ({
  default: { find: () => query([]) },
}));
vi.mock('../models/activityReaction.model.js', () => ({ default: {} }));
vi.mock('../models/log.model.js', () => ({ default: {} }));
vi.mock('../models/media.model.js', () => ({ MediaBase: {} }));
vi.mock('../services/socialVisibility.service.js', () => ({
  buildVisibleActivityFilter: vi.fn(),
  canCommentOnUserLogs: vi.fn().mockResolvedValue(true),
  canViewActivity: mocks.canViewActivity,
  getFollowerUserIds: vi.fn().mockResolvedValue([]),
  getFollowedUserIds: vi.fn().mockResolvedValue([]),
}));

function query<T>(value: T) {
  const chain: Record<string, unknown> = {
    lean: () => Promise.resolve(value),
  };
  for (const method of ['populate', 'select', 'sort', 'skip', 'limit']) {
    chain[method] = () => chain;
  }
  return chain;
}

const activityId = new Types.ObjectId();
const viewerId = new Types.ObjectId();

function comment(parentComment: Types.ObjectId | null = null) {
  return { _id: new Types.ObjectId(), parentComment, content: 'text' };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.canViewActivity.mockResolvedValue(true);
  mocks.activityFindById.mockResolvedValue({ _id: activityId });
  mocks.commentCount.mockResolvedValue(30);
});

describe('listActivityComments with a focused comment', () => {
  it('adds the focused reply and its parents when the page lacks them', async () => {
    const recent = comment();
    const root = comment();
    const reply = comment(root._id);
    const stored = [root, reply];
    mocks.commentFind.mockReturnValue(query([recent]));
    mocks.commentFindOne.mockImplementation((filter) => {
      expect(filter.activity).toBe(activityId);
      return query(stored.find((item) => item._id.equals(filter._id)) ?? null);
    });

    const result = await listActivityComments(
      activityId,
      viewerId,
      1,
      20,
      reply._id
    );

    expect(result.comments.map((item) => String(item._id))).toEqual(
      [recent, reply, root].map((item) => String(item._id))
    );
  });

  it('does not repeat a comment that the page already has', async () => {
    const recent = comment();
    mocks.commentFind.mockReturnValue(query([recent]));

    const result = await listActivityComments(
      activityId,
      viewerId,
      1,
      20,
      recent._id
    );

    expect(result.comments).toHaveLength(1);
    expect(mocks.commentFindOne).not.toHaveBeenCalled();
  });

  it('ignores a comment that does not exist on the activity', async () => {
    mocks.commentFind.mockReturnValue(query([comment()]));
    mocks.commentFindOne.mockReturnValue(query(null));

    const result = await listActivityComments(
      activityId,
      viewerId,
      1,
      20,
      new Types.ObjectId()
    );

    expect(result.comments).toHaveLength(1);
  });
});

describe('getActivityById', () => {
  it('hides an activity that the viewer cannot see', async () => {
    mocks.canViewActivity.mockResolvedValue(false);
    await expect(getActivityById(activityId, viewerId)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe('activityNotificationLink', () => {
  it('adds the comment only when there is one', () => {
    expect(activityNotificationLink('a')).toBe('/?feed=following&activity=a');
    expect(activityNotificationLink('a', 'c')).toBe(
      '/?feed=following&activity=a&comment=c'
    );
  });
});
