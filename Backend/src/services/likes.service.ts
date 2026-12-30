import { FilterQuery, Model, Types } from 'mongoose';
import Activity from '../models/activity.model.js';
import ActivityComment from '../models/activityComment.model.js';
import ActivityCommentLike from '../models/activityCommentLike.model.js';
import ActivityReaction from '../models/activityReaction.model.js';
import MediaList from '../models/mediaList.model.js';
import MediaReview from '../models/mediaReview.model.js';
import User from '../models/user.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { customError } from '../middlewares/errorMiddleware.js';
import { canViewActivity } from './socialVisibility.service.js';

export const LIKE_TARGETS = ['activity', 'comment', 'review', 'list'] as const;
export type LikeTarget = (typeof LIKE_TARGETS)[number];

export const LIKES_PAGE_SIZE_MAX = 50;

interface LikesPage {
  userIds: Types.ObjectId[];
  total: number;
}

export function isLikeTarget(value: string): value is LikeTarget {
  return (LIKE_TARGETS as readonly string[]).includes(value);
}

async function assertActivityVisible(
  activityId: Types.ObjectId,
  viewerId?: Types.ObjectId
) {
  const activity = await Activity.findById(activityId)
    .select('actor visibility')
    .lean();
  const visible =
    activity &&
    (activity.visibility === 'public' ||
      (viewerId && (await canViewActivity(activity, viewerId))));
  if (!visible) {
    throw apiError('activity.notFound', 404, 'Activity not found');
  }
}

async function pageOfDocuments<T extends { user: Types.ObjectId }>(
  source: Model<T>,
  filter: FilterQuery<T>,
  skip: number,
  limit: number
): Promise<LikesPage> {
  const [likes, total] = await Promise.all([
    source
      .find(filter)
      .select('user')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean<{ user: Types.ObjectId }[]>(),
    source.countDocuments(filter),
  ]);
  return { userIds: likes.map((like) => like.user), total };
}

/** Embedded likes are stored in the order they were given, so the newest is last. */
function pageOfArray(
  likes: Types.ObjectId[],
  skip: number,
  limit: number
): LikesPage {
  return {
    userIds: [...likes].reverse().slice(skip, skip + limit),
    total: likes.length,
  };
}

async function loadLikesPage(
  target: LikeTarget,
  targetId: Types.ObjectId,
  viewerId: Types.ObjectId | undefined,
  skip: number,
  limit: number
): Promise<LikesPage> {
  switch (target) {
    case 'activity':
      await assertActivityVisible(targetId, viewerId);
      return pageOfDocuments(
        ActivityReaction,
        { activity: targetId, type: 'like' },
        skip,
        limit
      );
    case 'comment': {
      const comment = await ActivityComment.findById(targetId)
        .select('activity')
        .lean();
      if (!comment) {
        throw apiError('activity.commentNotFound', 404, 'Comment not found');
      }
      await assertActivityVisible(comment.activity, viewerId);
      return pageOfDocuments(
        ActivityCommentLike,
        { comment: targetId },
        skip,
        limit
      );
    }
    case 'review': {
      const review = await MediaReview.findById(targetId)
        .select('likes')
        .lean();
      if (!review) throw new customError('Review not found', 404);
      return pageOfArray(review.likes ?? [], skip, limit);
    }
    case 'list': {
      const list = await MediaList.findById(targetId)
        .select('likes isPublic user')
        .lean();
      if (!list || (!list.isPublic && !viewerId?.equals(list.user))) {
        throw new customError('List not found', 404);
      }
      return pageOfArray(list.likes ?? [], skip, limit);
    }
    default:
      throw new customError('Invalid like target', 400);
  }
}

/** List the users who liked something that the viewer can see, newest first. */
export async function listLikes(input: {
  target: LikeTarget;
  targetId: Types.ObjectId;
  viewerId?: Types.ObjectId;
  page: number;
  limit: number;
}) {
  const { target, targetId, viewerId, page, limit } = input;
  const { userIds, total } = await loadLikesPage(
    target,
    targetId,
    viewerId,
    (page - 1) * limit,
    limit
  );
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } })
        .select('username displayName avatar')
        .lean()
    : [];
  const userById = new Map(users.map((user) => [user._id.toString(), user]));

  return {
    // A like can outlive its account, so users that no longer exist are left out.
    users: userIds.flatMap((id) => {
      const user = userById.get(id.toString());
      return user
        ? [
            {
              _id: user._id,
              username: user.username,
              displayName: user.displayName,
              avatar: user.avatar,
            },
          ]
        : [];
    }),
    total,
    page,
    limit,
    hasMore: page * limit < total,
  };
}
