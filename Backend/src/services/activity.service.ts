import { FilterQuery, Types } from 'mongoose';
import Activity from '../models/activity.model.js';
import ActivityComment from '../models/activityComment.model.js';
import ActivityCommentLike from '../models/activityCommentLike.model.js';
import ActivityReaction from '../models/activityReaction.model.js';
import Follow from '../models/follow.model.js';
import Log from '../models/log.model.js';
import { MediaBase } from '../models/media.model.js';
import User from '../models/user.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { hasEnthusiastAccess } from './premiumAccess.js';
import { deletedActor } from './deletedUser.js';
import {
  ACTIVITY_REACTIONS,
  ACTIVITY_TYPES,
  ActivityReactionType,
  ActivityType,
  CommentPermission,
  IActivity,
  IActivityComment,
  IClub,
  IUser,
  SocialVisibility,
} from '../types.js';
import {
  buildVisibleActivityFilter,
  canCommentOnUserLogs,
  canViewActivity,
  getFollowerUserIds,
  getFollowedUserIds,
  isVisibilityAllowed,
} from './socialVisibility.service.js';

const REACTION_SET = new Set<string>(ACTIVITY_REACTIONS);
export const ACTIVITY_PAGE_SIZE_MAX = 50;
export const ACTIVITY_COMMENT_MAX_LENGTH = 1000;

interface ActivityActor {
  _id: Types.ObjectId;
  username: string;
  avatar?: string;
  /** The author no longer exists. */
  deleted?: boolean;
  settings?: {
    socialPrivacy?: {
      commenting?: CommentPermission;
    };
  };
}

interface ActivityFeedDocument {
  _id: Types.ObjectId;
  actor: ActivityActor;
  type: ActivityType;
  targetType: string;
  targetId: Types.ObjectId;
  club?: Types.ObjectId | null;
  metadata?: Record<string, unknown>;
  visibility: SocialVisibility;
  importance: 'normal' | 'important';
  reactionCounts: Partial<Record<ActivityReactionType, number>>;
  commentCount: number;
  canComment?: boolean;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface ActivityMediaDocument {
  contentId: string;
  type: string;
  title?: {
    contentTitleEnglish?: string;
    contentTitleRomaji?: string;
    contentTitleNative?: string;
  };
  contentImage?: string;
  coverImage?: string;
  isAdult: boolean;
  isAdultImage?: boolean;
}

function activityMetadataString(
  metadata: Record<string, unknown> | undefined,
  key: string
): string {
  const value = metadata?.[key];
  return typeof value === 'string' ? value : '';
}

function mediaDisplayTitle(media: ActivityMediaDocument): string {
  return (
    media.title?.contentTitleEnglish ||
    media.title?.contentTitleRomaji ||
    media.title?.contentTitleNative ||
    ''
  );
}

/** Add current media presentation data to activity metadata without changing visibility. */
export async function enrichActivityMedia<
  T extends { metadata?: Record<string, unknown> },
>(activities: T[]): Promise<T[]> {
  const references = activities
    .map((activity) => {
      const mediaId = activityMetadataString(activity.metadata, 'mediaId');
      const mediaType =
        activityMetadataString(activity.metadata, 'mediaType') ||
        activityMetadataString(activity.metadata, 'logType');
      return mediaId && mediaType ? { mediaId, mediaType } : null;
    })
    .filter(
      (reference): reference is { mediaId: string; mediaType: string } =>
        reference !== null
    );

  if (references.length === 0) return activities;

  const uniqueReferences = [
    ...new Map(
      references.map((reference) => [
        `${reference.mediaType}:${reference.mediaId}`,
        reference,
      ])
    ).values(),
  ];
  const media = (await MediaBase.find({
    $or: uniqueReferences.map(({ mediaId, mediaType }) => ({
      contentId: mediaId,
      type: mediaType,
    })),
  })
    .select(
      'contentId type title contentImage coverImage isAdult isAdultImage'
    )
    .lean()) as unknown as ActivityMediaDocument[];
  const mediaByKey = new Map(
    media.map((item) => [`${item.type}:${item.contentId}`, item])
  );

  return activities.map((activity) => {
    const mediaId = activityMetadataString(activity.metadata, 'mediaId');
    const mediaType =
      activityMetadataString(activity.metadata, 'mediaType') ||
      activityMetadataString(activity.metadata, 'logType');
    const mediaItem = mediaByKey.get(`${mediaType}:${mediaId}`);
    if (!mediaItem || !activity.metadata) return activity;

    const image = mediaItem.contentImage || mediaItem.coverImage;
    const title = mediaDisplayTitle(mediaItem);
    return {
      ...activity,
      metadata: {
        ...activity.metadata,
        ...(image ? { mediaImage: image } : {}),
        isAdult: mediaItem.isAdult,
        isAdultImage: mediaItem.isAdultImage,
        ...(activityMetadataString(activity.metadata, 'mediaTitle') || !title
          ? {}
          : { mediaTitle: title }),
      },
    };
  });
}

export interface CreateActivityInput {
  actor: Types.ObjectId;
  type: ActivityType;
  targetType: string;
  targetId: Types.ObjectId;
  club?: Types.ObjectId | null;
  metadata?: Record<string, unknown>;
  visibility?: SocialVisibility;
  importance?: 'normal' | 'important';
  occurredAt?: Date;
  dedupeKey: string;
}

/** Activity recording is best-effort and must never break its source action. */
export async function createActivity(
  input: CreateActivityInput
): Promise<IActivity | null> {
  if (Activity.db.readyState !== 1) return null;
  try {
    return await Activity.findOneAndUpdate(
      { dedupeKey: input.dedupeKey },
      {
        $setOnInsert: {
          ...input,
          visibility: input.visibility ?? 'public',
          importance: input.importance ?? 'normal',
          occurredAt: input.occurredAt ?? new Date(),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    console.error('Failed to create social activity:', error);
    return null;
  }
}

export function parseActivityLimit(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.min(parsed, ACTIVITY_PAGE_SIZE_MAX)
    : 20;
}

function parseBefore(
  value: unknown
): { occurredAt: Date; id?: Types.ObjectId } | undefined {
  if (typeof value !== 'string' || !value) return undefined;
  const separatorIndex = value.lastIndexOf('|');
  const dateValue = separatorIndex >= 0 ? value.slice(0, separatorIndex) : value;
  const idValue = separatorIndex >= 0 ? value.slice(separatorIndex + 1) : '';
  const parsed = new Date(dateValue);
  if (Number.isNaN(parsed.getTime())) {
    throw apiError('activity.invalidCursor', 400, 'Invalid activity cursor');
  }
  if (idValue && !Types.ObjectId.isValid(idValue)) {
    throw apiError('activity.invalidCursor', 400, 'Invalid activity cursor');
  }
  return {
    occurredAt: parsed,
    ...(idValue ? { id: new Types.ObjectId(idValue) } : {}),
  };
}

/** Read an optional comma-separated list of activity types. Unknown types are rejected. */
export function parseActivityTypes(value: unknown): ActivityType[] | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') {
    throw apiError('activity.invalidType', 400, 'Invalid activity type');
  }
  const types = [...new Set(value.split(',').map((type) => type.trim()))];
  if (
    types.length === 0 ||
    !types.every((type) => (ACTIVITY_TYPES as readonly string[]).includes(type))
  ) {
    throw apiError('activity.invalidType', 400, 'Invalid activity type');
  }
  return types as ActivityType[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Match global reviews by active members about club media, written during its consumption period.
 * The period includes the whole UTC end day, because reviews have a time and end dates are midnight.
 */
export function buildClubMediaReviewFilter(
  club: Pick<IClub, 'members' | 'currentMedia'>
): FilterQuery<IActivity> | null {
  const memberIds = (club.members ?? [])
    .filter((member) => member.status === 'active')
    .map((member) => member.user);
  const periods = (club.currentMedia ?? []).flatMap((media) =>
    media.mediaId && media.startDate && media.endDate
      ? [
          {
            'metadata.mediaId': media.mediaId,
            'metadata.mediaType': media.mediaType,
            occurredAt: {
              $gte: new Date(media.startDate),
              $lt: new Date(new Date(media.endDate).getTime() + DAY_MS),
            },
          },
        ]
      : []
  );
  if (memberIds.length === 0 || periods.length === 0) return null;
  return {
    type: 'media_review',
    club: null,
    actor: { $in: memberIds },
    $or: periods,
  };
}

const CLUB_FEED_LOG_TYPES: ActivityType[] = [
  'immersion_log',
  'notable_immersion_session',
];

/** Match global immersion log activities by active members, so member logs appear in the club feed. */
export function buildClubMemberLogFilter(
  club: Pick<IClub, 'members'>
): FilterQuery<IActivity> | null {
  const memberIds = (club.members ?? [])
    .filter((member) => member.status === 'active')
    .map((member) => member.user);
  if (memberIds.length === 0) return null;
  return {
    type: { $in: CLUB_FEED_LOG_TYPES },
    club: null,
    actor: { $in: memberIds },
  };
}

export async function getActivityFeed(input: {
  viewerId: Types.ObjectId;
  clubIds: Types.ObjectId[];
  scope: 'global' | 'following' | 'clubs' | 'user';
  clubId?: Types.ObjectId;
  /** Extra activities without a club that belong in the club feed. */
  clubGlobalActivities?: (FilterQuery<IActivity> | null)[];
  targetUserId?: Types.ObjectId;
  /** Limit the feed to these activity types. */
  types?: ActivityType[];
  /** Leave these activity types out of the feed. */
  excludeTypes?: ActivityType[];
  before?: unknown;
  limit?: unknown;
}) {
  const limit = parseActivityLimit(input.limit);
  const before = parseBefore(input.before);
  const [followedUserIds, followerUserIds] = await Promise.all([
    getFollowedUserIds(input.viewerId),
    getFollowerUserIds(input.viewerId),
  ]);
  const visibility = buildVisibleActivityFilter(
    input.viewerId,
    followedUserIds,
    followerUserIds
  );
  const clauses: FilterQuery<IActivity>[] = [{ type: { $ne: 'club_joined' } }];
  if (input.types) clauses.push({ type: { $in: input.types } });
  if (input.excludeTypes) clauses.push({ type: { $nin: input.excludeTypes } });
  let pinnedActivityId: Types.ObjectId | null = null;

  if (input.scope === 'global') {
    clauses.push({ visibility: 'public' });
  } else if (input.scope === 'following') {
    clauses.push({
      actor: { $in: [input.viewerId, ...followedUserIds] },
    });
    clauses.push(visibility);
  } else if (input.scope === 'clubs') {
    const allowedClubIds = input.clubId ? [input.clubId] : input.clubIds;
    if (
      input.clubId &&
      !input.clubIds.some((clubId) => clubId.equals(input.clubId))
    ) {
      throw apiError(
        'activity.clubMembershipRequired',
        403,
        'You must be a member to view this club feed'
      );
    }
    const clubClause: FilterQuery<IActivity> = {
      club: { $in: allowedClubIds },
    };
    const globalClauses = input.clubId
      ? (input.clubGlobalActivities ?? []).filter(
          (clause): clause is FilterQuery<IActivity> => clause !== null
        )
      : [];
    clauses.push(
      globalClauses.length > 0
        ? { $or: [clubClause, ...globalClauses] }
        : clubClause
    );
    clauses.push(visibility);
  } else {
    if (!input.targetUserId) {
      throw apiError('user.notFound', 404, 'User not found');
    }
    clauses.push({ actor: input.targetUserId });
    clauses.push(visibility);
    const owner = await User.findById(input.targetUserId)
      .select('pinnedActivity')
      .lean();
    pinnedActivityId = owner?.pinnedActivity ?? null;
    // The pinned activity shows above the feed, so it is not repeated in its place.
    if (pinnedActivityId) clauses.push({ _id: { $ne: pinnedActivityId } });
  }

  if (before) {
    clauses.push(
      before.id
        ? {
            $or: [
              { occurredAt: { $lt: before.occurredAt } },
              { occurredAt: before.occurredAt, _id: { $lt: before.id } },
            ],
          }
        : { occurredAt: { $lt: before.occurredAt } }
    );
  }

  const activities = (await Activity.find({ $and: clauses })
    .populate(
      'actor',
      'username displayName avatar settings.socialPrivacy.commenting'
    )
    .sort({ occurredAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean()) as unknown as ActivityFeedDocument[];
  const hasMore = activities.length > limit;
  const pageItems = hasMore ? activities.slice(0, limit) : activities;
  const followedIdSet = new Set(followedUserIds.map((id) => id.toString()));
  const followerIdSet = new Set(followerUserIds.map((id) => id.toString()));

  // Send the pinned activity only with the first page of the feed.
  const pinnedActivity =
    pinnedActivityId && !before
      ? await findVisiblePinnedActivity({
          ownerId: input.targetUserId!,
          activityId: pinnedActivityId,
          viewerId: input.viewerId,
          followedIdSet,
          followerIdSet,
        })
      : null;
  const decorated = await decorateFeedActivities(
    pinnedActivity ? [pinnedActivity, ...pageItems] : pageItems,
    input.viewerId,
    followedIdSet,
    followerIdSet
  );

  return {
    pinned: pinnedActivity ? (decorated[0] ?? null) : null,
    activities: pinnedActivity ? decorated.slice(1) : decorated,
    nextCursor: hasMore
      ? `${pageItems[pageItems.length - 1]?.occurredAt.toISOString()}|${pageItems[pageItems.length - 1]?._id.toString()}`
      : null,
  };
}

export interface LogSocialSummary {
  /** Null when the log has no activity yet. The first like, comment, or pin creates it. */
  activityId: string | null;
  likes: number;
  commentCount: number;
  currentReaction: ActivityReactionType | null;
  canComment: boolean;
}

export interface LogSocialSource {
  _id: Types.ObjectId | string;
  private?: boolean;
  unknownDate?: boolean;
}

/**
 * Find the feed activity of each log, so log cards can show likes and comments.
 * A log without an activity gets a summary with a null activityId when it could have one.
 * Logs with an unknown date cannot have an activity, so they are left out.
 * The result includes only activities that the viewer can see.
 */
export async function getLogSocialSummaries(
  ownerId: Types.ObjectId,
  logs: LogSocialSource[],
  viewerId?: Types.ObjectId
): Promise<Map<string, LogSocialSummary>> {
  const summaries = new Map<string, LogSocialSummary>();
  if (logs.length === 0) return summaries;
  const logIds = logs.map((log) => String(log._id));
  const isOwner = Boolean(viewerId?.equals(ownerId));
  const [activities, owner, viewerFollowsOwner, ownerFollowsViewer] =
    await Promise.all([
      Activity.find({
        dedupeKey: { $in: logIds.map((id) => `log:${id}`) },
      })
        .select('_id targetId visibility reactionCounts commentCount')
        .lean(),
      User.findById(ownerId).select('settings.socialPrivacy').lean(),
      viewerId && !isOwner
        ? Follow.exists({ follower: viewerId, following: ownerId })
        : null,
      viewerId && !isOwner
        ? Follow.exists({ follower: ownerId, following: viewerId })
        : null,
    ]);
  const visible = activities.filter((activity) =>
    isVisibilityAllowed(
      ownerId,
      activity.visibility,
      viewerId,
      Boolean(viewerFollowsOwner),
      Boolean(ownerFollowsViewer)
    )
  );
  const reactions = viewerId && visible.length > 0
    ? await ActivityReaction.find({
        activity: { $in: visible.map((activity) => activity._id) },
        user: viewerId,
      })
        .select('activity type')
        .lean()
    : [];
  const reactionByActivity = new Map(
    reactions.map((reaction) => [reaction.activity.toString(), reaction.type])
  );
  const permission = owner?.settings?.socialPrivacy?.commenting ?? 'everyone';
  const canComment =
    Boolean(viewerId) &&
    (permission === 'everyone' ||
      (permission === 'followers' && Boolean(viewerFollowsOwner)) ||
      (permission === 'following' && Boolean(ownerFollowsViewer)));
  for (const activity of visible) {
    summaries.set(activity.targetId.toString(), {
      activityId: activity._id.toString(),
      likes: activity.reactionCounts?.like ?? 0,
      commentCount: activity.commentCount ?? 0,
      currentReaction: reactionByActivity.get(activity._id.toString()) ?? null,
      canComment,
    });
  }
  // Older logs and imports have no activity. Offer one when the viewer could see it.
  const withActivity = new Set(activities.map((activity) => activity.targetId.toString()));
  const defaultVisibility = owner?.settings?.socialPrivacy?.immersionActivity ?? 'public';
  for (const log of logs) {
    const logId = String(log._id);
    if (log.unknownDate || withActivity.has(logId)) continue;
    const visibility = log.private ? 'private' : defaultVisibility;
    if (
      !isVisibilityAllowed(
        ownerId,
        visibility,
        viewerId,
        Boolean(viewerFollowsOwner),
        Boolean(ownerFollowsViewer)
      )
    ) {
      continue;
    }
    summaries.set(logId, {
      activityId: null,
      likes: 0,
      commentCount: 0,
      currentReaction: null,
      canComment,
    });
  }
  return summaries;
}

/** Activity types that show a log card. */
export const LOG_ACTIVITY_TYPES: ActivityType[] = [
  'immersion_log',
  'notable_immersion_session',
];

/**
 * Pin one of the user's own activities, such as a post or a log, to the top of their profile.
 * A new pin replaces the previous one.
 * A pin stays after a downgrade, but only Enthusiast, Consumer, and admin users can set a new one.
 */
export async function pinActivity(
  activityId: Types.ObjectId,
  user: Pick<IUser, 'roles' | 'patreon'> & { _id: Types.ObjectId }
) {
  if (!hasEnthusiastAccess(user)) {
    throw apiError(
      'activity.pinTierRequired',
      403,
      'Pinning to your profile requires an Enthusiast or Consumer membership'
    );
  }
  const activity = await Activity.findOne({ _id: activityId, actor: user._id })
    .select('_id')
    .lean();
  if (!activity) {
    throw apiError('activity.notFound', 404, 'Activity not found');
  }
  await User.updateOne({ _id: user._id }, { $set: { pinnedActivity: activityId } });
}

/** Remove the pin. Users can always unpin, also after a downgrade. */
export async function unpinActivity(userId: Types.ObjectId): Promise<void> {
  await User.updateOne({ _id: userId }, { $set: { pinnedActivity: null } });
}

interface FeedLogMedia {
  contentId: string;
  type: string;
  title?: {
    contentTitleNative?: string;
    contentTitleRomaji?: string;
    contentTitleEnglish?: string;
  };
  contentImage?: string;
  isAdult?: boolean;
  isAdultImage?: boolean;
}

/**
 * Load the current logs of log activities in the shape of the profile log list.
 * The activity metadata is a snapshot from creation, so log cards read the log itself.
 */
async function loadFeedLogs(logIds: Types.ObjectId[]) {
  if (logIds.length === 0) return new Map<string, Record<string, unknown>>();
  const logs = await Log.find({ _id: { $in: logIds } })
    .select(
      'type mediaId xp xpBreakdown description mediaTitle playlistBatchId episodes volume pages chars time date unknownDate tags private'
    )
    .populate('tags', 'name color')
    .lean();
  const mediaIds = [
    ...new Set(logs.map((log) => log.mediaId).filter((id): id is string => Boolean(id))),
  ];
  const media = mediaIds.length
    ? ((await MediaBase.find({ contentId: { $in: mediaIds } })
        .select('contentId title contentImage type isAdult isAdultImage')
        .lean()) as unknown as FeedLogMedia[])
    : [];
  const byLog = new Map<string, Record<string, unknown>>();
  for (const log of logs) {
    const candidates = media.filter((item) => item.contentId === log.mediaId);
    const match =
      candidates.find((item) => item.type === log.type) ?? candidates[0] ?? null;
    const mediaTitle =
      match?.title?.contentTitleNative ||
      match?.title?.contentTitleRomaji ||
      match?.title?.contentTitleEnglish ||
      log.mediaTitle?.trim() ||
      '';
    byLog.set(String(log._id), {
      ...log,
      description: log.description?.trim() ? log.description : mediaTitle,
      media: match
        ? {
            contentId: match.contentId,
            type: match.type,
            title: match.title,
            contentImage: match.contentImage,
            isAdult: match.isAdult,
            isAdultImage: match.isAdultImage,
          }
        : undefined,
    });
  }
  return byLog;
}

async function findVisiblePinnedActivity(input: {
  ownerId: Types.ObjectId;
  activityId: Types.ObjectId;
  viewerId: Types.ObjectId;
  followedIdSet: Set<string>;
  followerIdSet: Set<string>;
}): Promise<ActivityFeedDocument | null> {
  const activity = (await Activity.findOne({
    _id: input.activityId,
    actor: input.ownerId,
  })
    .populate('actor', 'username displayName avatar settings.socialPrivacy.commenting')
    .lean()) as unknown as ActivityFeedDocument | null;
  if (!activity) return null;
  const ownerId = input.ownerId.toString();
  const allowed = isVisibilityAllowed(
    input.ownerId,
    activity.visibility,
    input.viewerId,
    input.followedIdSet.has(ownerId),
    input.followerIdSet.has(ownerId)
  );
  return allowed ? activity : null;
}

/** Add media details, the viewer's reaction, and the comment permission to feed items. */
async function decorateFeedActivities(
  items: ActivityFeedDocument[],
  viewerId: Types.ObjectId,
  followedIdSet: Set<string>,
  followerIdSet: Set<string>
) {
  // Activities can outlive their author. Show them as written by a deleted user.
  const withActors = items.map((activity) =>
    activity.actor ? activity : { ...activity, actor: deletedActor() }
  );
  const enriched = await enrichActivityMedia(withActors);
  const logsById = await loadFeedLogs(
    enriched
      .filter((activity) => LOG_ACTIVITY_TYPES.includes(activity.type))
      .map((activity) => activity.targetId)
  );
  const viewerReactions = await ActivityReaction.find({
    activity: { $in: enriched.map((activity) => activity._id) },
    user: viewerId,
  })
    .select('activity type')
    .lean();
  const reactionByActivity = new Map(
    viewerReactions.map((reaction) => [
      reaction.activity.toString(),
      reaction.type,
    ])
  );
  return enriched.map((activity) => ({
    ...activity,
    log: logsById.get(activity.targetId.toString()) ?? null,
    currentReaction: reactionByActivity.get(activity._id.toString()) ?? null,
    canComment: canCommentForActivityActor(
      activity.actor,
      followedIdSet,
      followerIdSet
    ),
  }));
}

function canCommentForActivityActor(
  actor: ActivityActor,
  followedIds: Set<string>,
  followerIds: Set<string>
): boolean {
  if (actor.deleted) return false;
  const permission = actor.settings?.socialPrivacy?.commenting ?? 'everyone';
  if (permission === 'nobody' || permission === 'everyone') {
    return permission === 'everyone';
  }
  const actorId = actor._id.toString();
  return permission === 'followers'
    ? followedIds.has(actorId)
    : followerIds.has(actorId);
}

async function requireVisibleActivity(
  activityId: Types.ObjectId,
  viewerId: Types.ObjectId
) {
  const activity = await Activity.findById(activityId);
  if (!activity) {
    throw apiError('activity.notFound', 404, 'Activity not found');
  }
  if (!(await canViewActivity(activity, viewerId))) {
    throw apiError('activity.notFound', 404, 'Activity not found');
  }
  return activity;
}

/** Return one activity in the shape of a feed item. */
export async function getActivityById(
  activityId: Types.ObjectId,
  viewerId: Types.ObjectId
) {
  await requireVisibleActivity(activityId, viewerId);
  const [activity, followedUserIds, followerUserIds] = await Promise.all([
    Activity.findById(activityId)
      .populate(
        'actor',
        'username displayName avatar settings.socialPrivacy.commenting'
      )
      .lean() as unknown as Promise<ActivityFeedDocument | null>,
    getFollowedUserIds(viewerId),
    getFollowerUserIds(viewerId),
  ]);
  if (!activity) {
    throw apiError('activity.notFound', 404, 'Activity not found');
  }
  const [decorated] = await decorateFeedActivities(
    [activity],
    viewerId,
    new Set(followedUserIds.map(String)),
    new Set(followerUserIds.map(String))
  );
  return decorated;
}

/**
 * The link of a notification about an activity or one of its comments.
 * Installed app builds without the activity page open the Home feed with it.
 * The client maps it to `/activity/:activityId`.
 */
export function activityNotificationLink(
  activityId: unknown,
  commentId?: unknown
): string {
  const link = `/?feed=following&activity=${String(activityId)}`;
  return commentId ? `${link}&comment=${String(commentId)}` : link;
}

export function parseReaction(value: unknown): ActivityReactionType {
  if (typeof value !== 'string' || !REACTION_SET.has(value)) {
    throw apiError('activity.invalidReaction', 400, 'Invalid reaction');
  }
  return value as ActivityReactionType;
}

export async function setActivityReaction(
  activityId: Types.ObjectId,
  userId: Types.ObjectId,
  type: ActivityReactionType
) {
  const activity = await requireVisibleActivity(activityId, userId);
  const existing = await ActivityReaction.findOne({
    activity: activityId,
    user: userId,
  });

  if (existing?.type === type) {
    return { activity, reaction: existing, changed: false };
  }

  if (existing) {
    const previousType = existing.type;
    existing.type = type;
    await existing.save();
    await Activity.updateOne(
      { _id: activityId },
      {
        $inc: {
          [`reactionCounts.${previousType}`]: -1,
          [`reactionCounts.${type}`]: 1,
        },
      }
    );
    return { activity, reaction: existing, changed: true };
  }

  try {
    const reaction = await ActivityReaction.create({
      activity: activityId,
      user: userId,
      type,
    });
    await Activity.updateOne(
      { _id: activityId },
      { $inc: { [`reactionCounts.${type}`]: 1 } }
    );
    return { activity, reaction, changed: true };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      return setActivityReaction(activityId, userId, type);
    }
    throw error;
  }
}

export async function removeActivityReaction(
  activityId: Types.ObjectId,
  userId: Types.ObjectId
) {
  const activity = await requireVisibleActivity(activityId, userId);
  const reaction = await ActivityReaction.findOneAndDelete({
    activity: activityId,
    user: userId,
  });
  if (reaction) {
    await Activity.updateOne(
      { _id: activityId },
      { $inc: { [`reactionCounts.${reaction.type}`]: -1 } }
    );
  }
  return { activity, reaction };
}

export function parseCommentContent(value: unknown): string {
  const content = typeof value === 'string' ? value.trim() : '';
  if (!content) {
    throw apiError('activity.commentRequired', 400, 'Comment is required');
  }
  if (content.length > ACTIVITY_COMMENT_MAX_LENGTH) {
    throw apiError(
      'activity.commentTooLong',
      400,
      `Comment must be ${ACTIVITY_COMMENT_MAX_LENGTH} characters or less`
    );
  }
  return content;
}

/** The longest reply chain that is loaded above a focused comment. */
const FOCUSED_THREAD_MAX_DEPTH = 20;

/**
 * Load the focused comment and the comments above it that the page does not have.
 * An old comment can be outside the first page.
 */
async function loadFocusedThread(
  activityId: Types.ObjectId,
  focusId: Types.ObjectId,
  loaded: IActivityComment[]
): Promise<IActivityComment[]> {
  const loadedById = new Map(
    loaded.map((comment) => [String(comment._id), comment])
  );
  const missing: IActivityComment[] = [];
  let nextId: Types.ObjectId | null | undefined = focusId;
  for (let depth = 0; nextId && depth < FOCUSED_THREAD_MAX_DEPTH; depth += 1) {
    let comment: IActivityComment | null | undefined = loadedById.get(
      String(nextId)
    );
    if (!comment) {
      comment = (await ActivityComment.findOne({
        _id: nextId,
        activity: activityId,
      })
        .populate('user', 'username displayName avatar')
        .lean()) as unknown as IActivityComment | null;
      if (!comment) break;
      missing.push(comment);
    }
    nextId = comment.parentComment;
  }
  return missing;
}

export async function listActivityComments(
  activityId: Types.ObjectId,
  viewerId: Types.ObjectId,
  page: number,
  limit: number,
  focusId?: Types.ObjectId
) {
  const activity = await requireVisibleActivity(activityId, viewerId);
  const [pageComments, total] = await Promise.all([
    ActivityComment.find({ activity: activityId })
      .populate('user', 'username displayName avatar')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    ActivityComment.countDocuments({ activity: activityId }),
  ]);
  const comments = focusId
    ? [
        ...pageComments,
        ...(await loadFocusedThread(
          activityId,
          focusId,
          pageComments as unknown as IActivityComment[]
        )),
      ]
    : pageComments;
  const commentIds = comments.map((comment) => comment._id);
  const parentCommentIds = comments
    .map((comment) => comment.parentComment)
    .filter((commentId): commentId is Types.ObjectId => Boolean(commentId));
  const parentComments = parentCommentIds.length
    ? await ActivityComment.find({ _id: { $in: parentCommentIds } })
        .populate('user', 'username displayName avatar')
        .select('user content')
        .lean()
    : [];
  const parentCommentById = new Map(
    parentComments.map((comment) => [comment._id.toString(), comment])
  );
  const viewerLikes =
    commentIds.length > 0
      ? await ActivityCommentLike.find({
          comment: { $in: commentIds },
          user: viewerId,
        })
          .select('comment')
          .lean()
      : [];
  const likedCommentIds = new Set(
    viewerLikes.map((like) => like.comment.toString())
  );
  return {
    comments: comments.map((comment) => ({
      ...comment,
      parentComment: comment.parentComment?.toString() ?? null,
      parentCommentPreview: comment.parentComment
        ? (parentCommentById.get(comment.parentComment.toString()) ?? null)
        : null,
      currentUserLiked: likedCommentIds.has(comment._id.toString()),
    })),
    total,
    canComment: await canCommentOnUserLogs(activity.actor, viewerId),
  };
}

export async function createActivityComment(
  activityId: Types.ObjectId,
  userId: Types.ObjectId,
  content: string,
  parentCommentId?: Types.ObjectId
) {
  const activity = await requireVisibleActivity(activityId, userId);
  if (!(await canCommentOnUserLogs(activity.actor, userId))) {
    throw apiError(
      'activity.commentingNotAllowed',
      403,
      'This user does not allow you to comment on their activity'
    );
  }
  const parentComment = parentCommentId
    ? await ActivityComment.findOne({
        _id: parentCommentId,
        activity: activityId,
      }).select('user')
    : null;
  if (parentCommentId && !parentComment) {
    throw apiError('activity.commentNotFound', 404, 'Comment not found');
  }
  const comment = await ActivityComment.create({
    activity: activityId,
    user: userId,
    parentComment: parentCommentId ?? null,
    content,
  });
  await Activity.updateOne(
    { _id: activityId },
    { $inc: { commentCount: 1 } }
  );
  await comment.populate('user', 'username displayName avatar');
  return { activity, comment, parentComment };
}

export async function editActivityComment(
  commentId: Types.ObjectId,
  userId: Types.ObjectId,
  content: string
) {
  const comment = await ActivityComment.findOne({
    _id: commentId,
    user: userId,
  });
  if (!comment) {
    throw apiError(
      'activity.commentNotFoundOrForbidden',
      404,
      'Comment not found or you are not the author'
    );
  }
  const previousContent = comment.content;
  comment.content = content;
  comment.editedAt = new Date();
  await comment.save();
  await comment.populate('user', 'username displayName avatar');
  const activity = await Activity.findById(comment.activity).select(
    'actor visibility'
  );
  return { comment, previousContent, activity };
}

export async function deleteActivityComment(
  commentId: Types.ObjectId,
  userId: Types.ObjectId,
  canModerate: boolean
) {
  const comment = await ActivityComment.findById(commentId);
  if (!comment) {
    throw apiError('activity.commentNotFound', 404, 'Comment not found');
  }
  if (!comment.user.equals(userId) && !canModerate) {
    throw apiError('auth.forbidden', 403, 'Forbidden');
  }
  await comment.deleteOne();
  await Promise.all([
    ActivityCommentLike.deleteMany({ comment: comment._id }),
    ActivityComment.updateMany(
      { parentComment: comment._id },
      { $set: { parentComment: null } }
    ),
    Activity.updateOne(
      { _id: comment.activity },
      { $inc: { commentCount: -1 } }
    ),
  ]);
  return comment;
}

async function requireVisibleComment(
  activityId: Types.ObjectId,
  commentId: Types.ObjectId,
  viewerId: Types.ObjectId
) {
  const activity = await requireVisibleActivity(activityId, viewerId);
  const comment = await ActivityComment.findOne({
    _id: commentId,
    activity: activityId,
  });
  if (!comment) {
    throw apiError('activity.commentNotFound', 404, 'Comment not found');
  }
  return { activity, comment };
}

export async function likeActivityComment(
  activityId: Types.ObjectId,
  commentId: Types.ObjectId,
  userId: Types.ObjectId
) {
  const { activity, comment } = await requireVisibleComment(
    activityId,
    commentId,
    userId
  );
  const existing = await ActivityCommentLike.findOne({
    comment: commentId,
    user: userId,
  });
  if (existing) return { activity, comment, changed: false };

  try {
    await ActivityCommentLike.create({ comment: commentId, user: userId });
    const updatedComment = await ActivityComment.findByIdAndUpdate(
      commentId,
      { $inc: { likeCount: 1 } },
      { new: true }
    );
    return { activity, comment: updatedComment ?? comment, changed: true };
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      return { activity, comment, changed: false };
    }
    throw error;
  }
}

export async function unlikeActivityComment(
  activityId: Types.ObjectId,
  commentId: Types.ObjectId,
  userId: Types.ObjectId
) {
  const { activity, comment } = await requireVisibleComment(
    activityId,
    commentId,
    userId
  );
  const like = await ActivityCommentLike.findOneAndDelete({
    comment: commentId,
    user: userId,
  });
  if (like) {
    const updatedComment = await ActivityComment.findByIdAndUpdate(
      commentId,
      [
        {
          $set: {
            likeCount: { $max: [0, { $subtract: ['$likeCount', 1] }] },
          },
        },
      ],
      { new: true }
    );
    return {
      activity,
      comment: updatedComment ?? comment,
      changed: true,
    };
  }
  return { activity, comment, changed: false };
}

export async function deleteActivitiesBySource(
  targetType: string,
  targetIds: Types.ObjectId[]
): Promise<void> {
  if (targetIds.length === 0) return;
  const activities = await Activity.find({
    targetType,
    targetId: { $in: targetIds },
  })
    .select('_id')
    .lean();
  const activityIds = activities.map((activity) => activity._id);
  if (activityIds.length === 0) return;
  const commentIds = await ActivityComment.find({
    activity: { $in: activityIds },
  }).distinct('_id');
  await Promise.all([
    ActivityReaction.deleteMany({ activity: { $in: activityIds } }),
    ActivityCommentLike.deleteMany({ comment: { $in: commentIds } }),
    ActivityComment.deleteMany({ activity: { $in: activityIds } }),
    Activity.deleteMany({ _id: { $in: activityIds } }),
    User.updateMany(
      { pinnedActivity: { $in: activityIds } },
      { $set: { pinnedActivity: null } }
    ),
  ]);
}

export async function deleteSocialDataForUser(
  userId: Types.ObjectId
): Promise<void> {
  const authoredActivities = await Activity.find({ actor: userId })
    .select('_id')
    .lean();
  const authoredIds = authoredActivities.map((activity) => activity._id);
  const deletedCommentIds = await ActivityComment.find({
    $or: [
      { user: userId },
      ...(authoredIds.length > 0
        ? [{ activity: { $in: authoredIds } }]
        : []),
    ],
  }).distinct('_id');
  const otherActivityFilter =
    authoredIds.length > 0 ? { activity: { $nin: authoredIds } } : {};

  const [reactionCounts, commentCounts, commentLikeCounts] = await Promise.all([
    ActivityReaction.aggregate<{
      _id: { activity: Types.ObjectId; type: ActivityReactionType };
      count: number;
    }>([
      { $match: { user: userId, ...otherActivityFilter } },
      { $group: { _id: { activity: '$activity', type: '$type' }, count: { $sum: 1 } } },
    ]),
    ActivityComment.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { user: userId, ...otherActivityFilter } },
      { $group: { _id: '$activity', count: { $sum: 1 } } },
    ]),
    ActivityCommentLike.aggregate<{ _id: Types.ObjectId; count: number }>([
      {
        $match: {
          user: userId,
          ...(deletedCommentIds.length > 0
            ? { comment: { $nin: deletedCommentIds } }
            : {}),
        },
      },
      { $group: { _id: '$comment', count: { $sum: 1 } } },
    ]),
  ]);

  const countUpdates = [
    ...reactionCounts.map((entry) => ({
      updateOne: {
        filter: { _id: entry._id.activity },
        update: {
          $inc: { [`reactionCounts.${entry._id.type}`]: -entry.count },
        },
      },
    })),
    ...commentCounts.map((entry) => ({
      updateOne: {
        filter: { _id: entry._id },
        update: { $inc: { commentCount: -entry.count } },
      },
    })),
  ];
  if (countUpdates.length > 0) await Activity.bulkWrite(countUpdates);
  if (commentLikeCounts.length > 0) {
    await ActivityComment.bulkWrite(
      commentLikeCounts.map((entry) => ({
        updateOne: {
          filter: { _id: entry._id },
          update: { $inc: { likeCount: -entry.count } },
        },
      }))
    );
  }

  const authoredFilter =
    authoredIds.length > 0 ? { activity: { $in: authoredIds } } : null;
  await Promise.all([
    ActivityReaction.deleteMany({
      $or: [
        { user: userId },
        ...(authoredFilter ? [authoredFilter] : []),
      ],
    }),
    ActivityComment.deleteMany({
      $or: [
        { user: userId },
        ...(authoredFilter ? [authoredFilter] : []),
      ],
    }),
    ActivityCommentLike.deleteMany({
      $or: [
        { user: userId },
        ...(deletedCommentIds.length > 0
          ? [{ comment: { $in: deletedCommentIds } }]
          : []),
      ],
    }),
    Activity.deleteMany({ actor: userId }),
  ]);
  // Load on demand, because the posts service imports this module.
  const { deletePostsForUser } = await import('./posts.service.js');
  await deletePostsForUser(userId);
  const { deleteVnRouteDataForUser } = await import('./vnRoutes.service.js');
  await deleteVnRouteDataForUser(userId);
  const { deleteVnGuideDataForUser } = await import('./vnGuides.service.js');
  await deleteVnGuideDataForUser(userId);
}

export async function syncImmersionActivityVisibility(
  actorId: Types.ObjectId,
  visibility: SocialVisibility
): Promise<void> {
  const privateLogIds = await Log.find({ user: actorId, private: true }).distinct(
    '_id'
  );
  const activityFilter = {
    actor: actorId,
    type: { $in: ['immersion_log', 'notable_immersion_session'] },
  };

  await Activity.updateMany(activityFilter, { $set: { visibility } });
  if (privateLogIds.length > 0) {
    await Activity.updateMany(
      { ...activityFilter, targetType: 'log', targetId: { $in: privateLogIds } },
      { $set: { visibility: 'private', 'metadata.sourcePrivate': true } }
    );
  }
}
