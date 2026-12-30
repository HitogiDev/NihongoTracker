import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Types } from 'mongoose';
import { listLikes } from '../services/likes.service.js';

const mocks = vi.hoisted(() => ({
  activityFindById: vi.fn(),
  canViewActivity: vi.fn(),
  commentFindById: vi.fn(),
  commentLikeFind: vi.fn(),
  commentLikeCount: vi.fn(),
  listFindById: vi.fn(),
  reactionFind: vi.fn(),
  reactionCount: vi.fn(),
  reviewFindById: vi.fn(),
  userFind: vi.fn(),
}));

vi.mock('../models/activity.model.js', () => ({
  default: { findById: mocks.activityFindById },
}));
vi.mock('../models/activityComment.model.js', () => ({
  default: { findById: mocks.commentFindById },
}));
vi.mock('../models/activityCommentLike.model.js', () => ({
  default: {
    find: mocks.commentLikeFind,
    countDocuments: mocks.commentLikeCount,
  },
}));
vi.mock('../models/activityReaction.model.js', () => ({
  default: { find: mocks.reactionFind, countDocuments: mocks.reactionCount },
}));
vi.mock('../models/mediaList.model.js', () => ({
  default: { findById: mocks.listFindById },
}));
vi.mock('../models/mediaReview.model.js', () => ({
  default: { findById: mocks.reviewFindById },
}));
vi.mock('../models/user.model.js', () => ({
  default: { find: mocks.userFind },
}));
vi.mock('../services/socialVisibility.service.js', () => ({
  canViewActivity: mocks.canViewActivity,
}));

function query(value: unknown) {
  const chain = {
    select: () => chain,
    sort: () => chain,
    skip: () => chain,
    limit: () => chain,
    lean: () => Promise.resolve(value),
  };
  return chain;
}

const [first, second, third] = ['aki', 'ben', 'chie'].map((username) => ({
  _id: new Types.ObjectId(),
  username,
}));
const targetId = new Types.ObjectId();
const viewerId = new Types.ObjectId();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.userFind.mockReturnValue(query([first, second, third]));
});

describe('listLikes', () => {
  it('pages embedded likes with the newest first', async () => {
    mocks.reviewFindById.mockReturnValue(
      query({ likes: [first._id, second._id, third._id] })
    );
    const base = { target: 'review' as const, targetId, limit: 2 };

    const firstPage = await listLikes({ ...base, page: 1 });
    expect(firstPage.users.map((user) => user.username)).toEqual([
      'chie',
      'ben',
    ]);
    expect(firstPage).toMatchObject({ total: 3, hasMore: true });

    const secondPage = await listLikes({ ...base, page: 2 });
    expect(secondPage.users.map((user) => user.username)).toEqual(['aki']);
    expect(secondPage.hasMore).toBe(false);
  });

  it('leaves out accounts that no longer exist', async () => {
    mocks.reviewFindById.mockReturnValue(
      query({ likes: [first._id, new Types.ObjectId()] })
    );
    const result = await listLikes({
      target: 'review',
      targetId,
      page: 1,
      limit: 5,
    });
    expect(result.users.map((user) => user.username)).toEqual(['aki']);
  });

  it('hides the likes of an activity that the viewer cannot see', async () => {
    mocks.activityFindById.mockReturnValue(
      query({ actor: first._id, visibility: 'followers' })
    );
    mocks.canViewActivity.mockResolvedValue(false);
    const input = { target: 'activity' as const, targetId, page: 1, limit: 5 };

    await expect(listLikes({ ...input, viewerId })).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(listLikes(input)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.reactionFind).not.toHaveBeenCalled();
  });

  it('checks the activity of a comment before it lists the likes', async () => {
    const activity = new Types.ObjectId();
    mocks.commentFindById.mockReturnValue(query({ activity }));
    mocks.activityFindById.mockReturnValue(
      query({ actor: first._id, visibility: 'public' })
    );
    mocks.commentLikeFind.mockReturnValue(query([{ user: second._id }]));
    mocks.commentLikeCount.mockResolvedValue(1);

    const result = await listLikes({
      target: 'comment',
      targetId,
      page: 1,
      limit: 5,
    });
    expect(mocks.activityFindById).toHaveBeenCalledWith(activity);
    expect(result.users.map((user) => user.username)).toEqual(['ben']);
  });

  it('shows the likes of a private list only to its owner', async () => {
    mocks.listFindById.mockReturnValue(
      query({ likes: [first._id], isPublic: false, user: viewerId })
    );
    const input = { target: 'list' as const, targetId, page: 1, limit: 5 };

    await expect(listLikes(input)).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      listLikes({ ...input, viewerId: new Types.ObjectId() })
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(listLikes({ ...input, viewerId })).resolves.toMatchObject({
      total: 1,
    });
  });
});
