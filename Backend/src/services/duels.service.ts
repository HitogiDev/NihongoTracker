import { FilterQuery, Types } from 'mongoose';
import Duel from '../models/duel.model.js';
import Log from '../models/log.model.js';
import { MediaBase } from '../models/media.model.js';
import User from '../models/user.model.js';
import { apiError } from '../i18n/errorCodes.js';
import {
  DUEL_METRICS,
  DUEL_SCOPES,
  DUEL_VISIBILITIES,
  DuelMetric,
  DuelParticipantStatus,
  DuelScope,
  DuelVisibility,
  IClubMedia,
  IDuel,
  IDuelMedia,
  IDuelParticipant,
  ILog,
  NotificationType,
} from '../types.js';
import { createActivity } from './activity.service.js';
import { checkAchievements } from './achievements/achievementEngine.js';
import { aggregateVisibleLogMetricByUser } from './clubLogMetrics.service.js';
import { isValidGoalMediaType } from './goalMediaType.js';
import {
  createNotification,
  removeNotifications,
} from './notifications.service.js';
import {
  addDaysToKey,
  getDayKeyStartUtc,
  getUserDayKey,
  resolveDayStartHour,
} from './streaks.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const DUEL_PENDING_HOURS = 72;
export const MAX_OPEN_DUELS_PER_USER = 10;
export const MAX_OPEN_DUELS_PER_PAIR = 3;
export const MAX_DUEL_DURATION_DAYS = 90;
export const MAX_DUEL_PARTICIPANTS = 10;
export const MAX_DUEL_SHARED_MEDIA = 10;
export const MAX_DUEL_PERSONAL_MEDIA = 5;

type UserSummary = { _id: Types.ObjectId; username: string; avatar?: string };
type DuelActor = { _id: Types.ObjectId; username: string; avatar?: string };
type MediaInput = { mediaId?: unknown; mediaType?: unknown };

/** Participants who play the duel. Forfeited players count as losers. */
const COMPETING: DuelParticipantStatus[] = ['accepted', 'forfeited'];

export interface DuelInput {
  invitees: Types.ObjectId[];
  visibility?: unknown;
  metric: unknown;
  target?: unknown;
  scope?: unknown;
  /** Legacy single media type. */
  mediaType?: unknown;
  mediaTypes?: unknown;
  media?: unknown;
  /** The creator's own works in the `personal` scope. */
  personalMedia?: unknown;
  durationDays: unknown;
}

export interface DuelProgress {
  challenger: number;
  opponent: number;
}

export interface SerializedDuelParticipant {
  user: UserSummary;
  status: DuelParticipantStatus;
  joinedAt?: Date;
  media: IDuelMedia[];
  progress: number;
  /** True when a streak participant missed a day. */
  broken: boolean;
}

export interface SerializedDuel {
  _id: string;
  challenger: UserSummary;
  /** Legacy field for older app builds: the first other participant. */
  opponent: UserSummary;
  participants: SerializedDuelParticipant[];
  visibility: DuelVisibility;
  scope: DuelScope;
  metric: DuelMetric;
  target: number;
  /** Legacy field for older app builds. */
  mediaType: string | null;
  mediaTypes: string[];
  media: IDuelMedia[];
  durationDays: number;
  status: IDuel['status'];
  startDate?: Date;
  endDate?: Date;
  acceptedAt?: Date;
  finishedAt?: Date;
  expiresAt: Date;
  winner: string | null;
  isDraw: boolean;
  drawn: string[];
  callOffVotes: string[];
  rematchOf: string | null;
  createdAt: Date;
  /** Legacy field for older app builds. */
  progress: DuelProgress;
}

// ── Participants and scope ──────────────────────────────────────────────

/** Returns the participants, and derives them for legacy one-on-one duels. */
export function participantsOf(
  duel: Pick<IDuel, 'participants' | 'challenger' | 'opponent' | 'status'>
): IDuelParticipant[] {
  if (duel.participants?.length) return duel.participants;
  let opponentStatus: DuelParticipantStatus = 'accepted';
  if (duel.status === 'pending') opponentStatus = 'invited';
  else if (duel.status === 'declined') opponentStatus = 'declined';
  else if (duel.status === 'expired' || duel.status === 'cancelled') {
    opponentStatus = 'expired';
  }
  const participants: IDuelParticipant[] = [
    { user: duel.challenger, status: 'accepted', media: [] },
  ];
  if (duel.opponent) {
    participants.push({ user: duel.opponent, status: opponentStatus, media: [] });
  }
  return participants;
}

function competitorsOf(duel: IDuel) {
  return participantsOf(duel).filter((p) => COMPETING.includes(p.status));
}

function playingOf(duel: IDuel) {
  return participantsOf(duel).filter((p) => p.status === 'accepted');
}

function findParticipant(duel: IDuel, userId: Types.ObjectId) {
  return participantsOf(duel).find((p) => p.user.equals(userId));
}

export function scopeOf(duel: Pick<IDuel, 'scope' | 'mediaType'>): DuelScope {
  if (duel.scope) return duel.scope;
  return duel.mediaType ? 'types' : 'any';
}

export function typesOf(duel: Pick<IDuel, 'mediaTypes' | 'mediaType'>) {
  if (duel.mediaTypes?.length) return [...duel.mediaTypes];
  return duel.mediaType ? [duel.mediaType] : [];
}

/** The works that count for a participant, or null when works do not limit the duel. */
function mediaFor(duel: IDuel, participant: IDuelParticipant) {
  const scope = scopeOf(duel);
  if (scope === 'media') return duel.media ?? [];
  if (scope === 'personal') return participant.media ?? [];
  return null;
}

function logQueryFor(
  duel: IDuel,
  participant: IDuelParticipant
): FilterQuery<ILog> | null {
  const media = mediaFor(duel, participant);
  if (media) {
    if (media.length === 0) return null;
    return {
      $or: media.map((item) => ({ mediaId: item.mediaId, type: item.mediaType })),
    };
  }
  const types = scopeOf(duel) === 'types' ? typesOf(duel) : [];
  return types.length > 0 ? { type: { $in: types } } : {};
}

function logCounts(
  duel: IDuel,
  participant: IDuelParticipant,
  log: Pick<ILog, 'type'> & { mediaId?: string | null }
) {
  const media = mediaFor(duel, participant);
  if (media) {
    return media.some(
      (item) => item.mediaId === log.mediaId && item.mediaType === log.type
    );
  }
  const types = scopeOf(duel) === 'types' ? typesOf(duel) : [];
  return types.length === 0 || types.includes(log.type);
}

/** Matches duels where the user takes part, invited or playing. */
function memberFilter(
  userId: Types.ObjectId,
  statuses: DuelParticipantStatus[] = ['invited', 'accepted', 'forfeited']
): FilterQuery<IDuel> {
  const legacy: FilterQuery<IDuel>[] = [{ challenger: userId }];
  if (statuses.includes('invited') || statuses.includes('accepted')) {
    legacy.push({ opponent: userId });
  }
  return {
    $or: [
      { participants: { $elemMatch: { user: userId, status: { $in: statuses } } } },
      { 'participants.0': { $exists: false }, $or: legacy },
    ],
  };
}

/** Matches duels whose end date is still ahead, and open-ended duels. */
function runningFilter(now: Date): FilterQuery<IDuel> {
  return { $or: [{ endDate: { $gt: now } }, { endDate: null }] };
}

export function duelMemberFilter(userId: Types.ObjectId) {
  return memberFilter(userId);
}

export function duelIncomingFilter(userId: Types.ObjectId): FilterQuery<IDuel> {
  return {
    status: 'pending',
    $or: [
      { participants: { $elemMatch: { user: userId, status: 'invited' } } },
      { 'participants.0': { $exists: false }, opponent: userId },
    ],
  };
}

/** Stores derived participants on a legacy duel before a change. */
async function withStoredParticipants(duel: IDuel) {
  if (duel.participants?.length) return duel;
  const stored = await Duel.findOneAndUpdate(
    { _id: duel._id, 'participants.0': { $exists: false } },
    { $set: { participants: participantsOf(duel) } },
    { new: true }
  );
  return stored ?? (await Duel.findById(duel._id)) ?? duel;
}

// ── Input parsing ───────────────────────────────────────────────────────

async function resolveDuelMedia(value: unknown, max: number) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) {
    throw apiError('duel.invalidMedia', 400, 'Invalid works for the duel', {
      max,
    });
  }
  const keys = new Map<string, { mediaId: string; mediaType: string }>();
  for (const item of value as MediaInput[]) {
    if (
      !item ||
      typeof item.mediaId !== 'string' ||
      !item.mediaId ||
      !isValidGoalMediaType(item.mediaType)
    ) {
      throw apiError('duel.invalidMedia', 400, 'Invalid works for the duel', {
        max,
      });
    }
    keys.set(`${item.mediaType}:${item.mediaId}`, {
      mediaId: item.mediaId,
      mediaType: item.mediaType,
    });
  }
  if (keys.size === 0) return [];
  const docs = await MediaBase.find({
    contentId: { $in: [...keys.values()].map((item) => item.mediaId) },
  })
    .select('contentId type title contentImage isAdult')
    .lean();
  const byKey = new Map(docs.map((doc) => [`${doc.type}:${doc.contentId}`, doc]));
  return [...keys.keys()].map((key): IDuelMedia => {
    const doc = byKey.get(key);
    if (!doc) {
      throw apiError('duel.invalidMedia', 400, 'Invalid works for the duel', {
        max,
      });
    }
    return {
      mediaId: doc.contentId,
      mediaType: doc.type,
      title: {
        contentTitleNative: doc.title.contentTitleNative,
        contentTitleRomaji: doc.title.contentTitleRomaji ?? null,
        contentTitleEnglish: doc.title.contentTitleEnglish ?? null,
      },
      image: doc.contentImage ?? null,
      isAdult: doc.isAdult ?? false,
    };
  });
}

async function resolvePersonalMedia(value: unknown) {
  const media = await resolveDuelMedia(value, MAX_DUEL_PERSONAL_MEDIA);
  if (media.length === 0) {
    throw apiError('duel.mediaRequired', 400, 'Choose at least one work');
  }
  return media;
}

async function parseDuelSettings(input: DuelInput) {
  if (!DUEL_METRICS.includes(input.metric as DuelMetric)) {
    throw apiError('duel.invalidMetric', 400, 'Invalid duel metric');
  }
  const metric = input.metric as DuelMetric;
  const durationDays = Number(input.durationDays);
  const openEnded = metric === 'streak' && durationDays === 0;
  if (
    !openEnded &&
    (!Number.isInteger(durationDays) ||
    durationDays < 1 ||
      durationDays > MAX_DUEL_DURATION_DAYS)
  ) {
    throw apiError(
      'duel.invalidDuration',
      400,
      `Duel duration must be between 1 and ${MAX_DUEL_DURATION_DAYS} days`,
      { max: MAX_DUEL_DURATION_DAYS }
    );
  }
  // A streak duel has no goal: each day of the duration is a goal.
  // An open-ended streak duel has a target of 0.
  let target = durationDays;
  if (metric !== 'streak') {
    target = Number(input.target);
    if (!Number.isFinite(target) || target <= 0 || target > 1_000_000) {
      throw apiError('duel.invalidTarget', 400, 'Duel target must be positive');
    }
  }

  let rawTypes: unknown[] = [];
  if (Array.isArray(input.mediaTypes)) rawTypes = input.mediaTypes;
  else if (input.mediaType) rawTypes = [input.mediaType];
  if (!rawTypes.every(isValidGoalMediaType)) {
    throw apiError('duel.invalidMediaType', 400, 'Invalid duel media type');
  }
  const mediaTypes = [...new Set(rawTypes as string[])];

  let scope: DuelScope = mediaTypes.length > 0 ? 'types' : 'any';
  if (input.scope !== undefined && input.scope !== null && input.scope !== '') {
    if (!DUEL_SCOPES.includes(input.scope as DuelScope)) {
      throw apiError('duel.invalidScope', 400, 'Invalid duel scope');
    }
    scope = input.scope as DuelScope;
  }
  if (scope === 'types' && mediaTypes.length === 0) {
    throw apiError('duel.invalidMediaType', 400, 'Invalid duel media type');
  }

  const media =
    scope === 'media'
      ? await resolveDuelMedia(input.media, MAX_DUEL_SHARED_MEDIA)
      : [];
  if (scope === 'media' && media.length === 0) {
    throw apiError('duel.mediaRequired', 400, 'Choose at least one work');
  }

  let visibility: DuelVisibility = 'private';
  if (input.visibility !== undefined && input.visibility !== null) {
    if (!DUEL_VISIBILITIES.includes(input.visibility as DuelVisibility)) {
      throw apiError('duel.invalidVisibility', 400, 'Invalid duel visibility');
    }
    visibility = input.visibility as DuelVisibility;
  }

  return {
    metric,
    target,
    durationDays,
    scope,
    visibility,
    mediaTypes: scope === 'types' ? mediaTypes : [],
    media,
  };
}

// ── Users and limits ────────────────────────────────────────────────────

async function loadUsers(ids: Types.ObjectId[]) {
  const users = await User.find({ _id: { $in: ids } })
    .select('username displayName avatar')
    .lean();
  return new Map(users.map((user) => [String(user._id), user]));
}

function userSummary(
  users: Map<string, { _id: Types.ObjectId; username: string; avatar?: string }>,
  id: Types.ObjectId
): UserSummary {
  const user = users.get(String(id));
  return {
    _id: id,
    username: user?.username ?? 'unknown',
    avatar: user?.avatar,
  };
}

/** Names the rivals in a notification, such as "ann, bob +2". */
function rivalLabel(names: string[]) {
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}

async function countOpenDuels(filter: FilterQuery<IDuel>) {
  return Duel.countDocuments({
    ...filter,
    status: { $in: ['pending', 'active'] },
  });
}

const openMember = (userId: Types.ObjectId) =>
  memberFilter(userId, ['invited', 'accepted']);

async function assertCanOpenDuel(
  creatorId: Types.ObjectId,
  invitees: Types.ObjectId[]
) {
  const tooMany = () =>
    apiError('duel.tooMany', 409, 'Too many open duels', {
      max: MAX_OPEN_DUELS_PER_USER,
    });
  const [mine, ...counts] = await Promise.all([
    countOpenDuels(openMember(creatorId)),
    ...invitees.map((id) => countOpenDuels(openMember(id))),
    ...invitees.map((id) =>
      countOpenDuels({ $and: [openMember(creatorId), openMember(id)] })
    ),
  ]);
  if (mine >= MAX_OPEN_DUELS_PER_USER) throw tooMany();
  const theirs = counts.slice(0, invitees.length);
  const pairs = counts.slice(invitees.length);
  if (
    theirs.some((count) => count >= MAX_OPEN_DUELS_PER_USER) ||
    pairs.some((count) => count >= MAX_OPEN_DUELS_PER_PAIR)
  ) {
    throw tooMany();
  }
}

async function assertCanJoinDuel(userId: Types.ObjectId) {
  const active = await Duel.countDocuments({
    ...memberFilter(userId, ['accepted']),
    status: { $in: ['pending', 'active'] },
  });
  if (active >= MAX_OPEN_DUELS_PER_USER) {
    throw apiError('duel.tooMany', 409, 'Too many open duels', {
      max: MAX_OPEN_DUELS_PER_USER,
    });
  }
}

async function notifyMany(
  duel: IDuel,
  recipients: Types.ObjectId[],
  actor: UserSummary,
  type: NotificationType,
  titleKey: string,
  title: string,
  groupKey?: string
) {
  await Promise.all(
    recipients.map((recipient) =>
      createNotification({
        recipient,
        actor: actor._id,
        type,
        title,
        titleKey,
        link: '/duels',
        entityType: 'duel',
        entityId: duel._id.toString(),
        groupKey,
        meta: { username: actor.username, avatar: actor.avatar ?? '' },
      })
    )
  );
}

async function removeChallengeNotifications(
  duel: IDuel,
  recipients: Types.ObjectId[]
) {
  await Promise.all(
    recipients.map((recipient) =>
      removeNotifications({
        recipient,
        type: 'duel_challenge',
        entityType: 'duel',
        entityId: duel._id.toString(),
      })
    )
  );
}

// ── Creating and joining ────────────────────────────────────────────────

export async function createDuel(
  creator: DuelActor,
  input: DuelInput,
  rematchOf: Types.ObjectId | null = null
) {
  const inviteeIds = [
    ...new Map(input.invitees.map((id) => [String(id), id])).values(),
  ];
  if (inviteeIds.some((id) => id.equals(creator._id))) {
    throw apiError('duel.self', 400, 'You cannot duel yourself');
  }
  if (inviteeIds.length > MAX_DUEL_PARTICIPANTS - 1) {
    throw apiError('duel.full', 409, 'This duel is full', {
      max: MAX_DUEL_PARTICIPANTS,
    });
  }
  const settings = await parseDuelSettings(input);
  if (settings.visibility === 'private' && inviteeIds.length === 0) {
    throw apiError('duel.opponentRequired', 400, 'Choose an opponent');
  }
  const invitees = await User.find({ _id: { $in: inviteeIds } })
    .select('username displayName avatar moderation')
    .lean();
  if (
    invitees.length !== inviteeIds.length ||
    invitees.some((user) => user.moderation?.banned)
  ) {
    throw apiError('user.notFound', 404, 'User not found');
  }
  const creatorMedia =
    settings.scope === 'personal'
      ? await resolvePersonalMedia(input.personalMedia)
      : [];
  await assertCanOpenDuel(creator._id, inviteeIds);

  const now = new Date();
  const duel = await Duel.create({
    challenger: creator._id,
    opponent: null,
    participants: [
      {
        user: creator._id,
        status: 'accepted',
        joinedAt: now,
        respondedAt: now,
        media: creatorMedia,
      },
      ...inviteeIds.map((user) => ({ user, status: 'invited', media: [] })),
    ],
    ...settings,
    status: 'pending',
    rematchOf,
    expiresAt: new Date(now.getTime() + DUEL_PENDING_HOURS * 60 * 60 * 1000),
  });

  await Promise.all(
    inviteeIds.map((recipient) =>
      createNotification({
        recipient,
        actor: creator._id,
        type: 'duel_challenge',
        title: `${creator.username} challenged you to a duel`,
        titleKey: 'duel.challenged',
        link: '/duels',
        entityType: 'duel',
        entityId: duel._id.toString(),
        groupKey: `duel:${duel._id.toString()}`,
        meta: { username: creator.username, avatar: creator.avatar ?? '' },
      })
    )
  );
  return duel;
}

async function loadPendingDuel(duelId: Types.ObjectId) {
  const found = await Duel.findById(duelId);
  if (!found) throw apiError('duel.notFound', 404, 'Duel not found');
  const duel = await withStoredParticipants(found);
  if (duel.status !== 'pending') {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  if (duel.expiresAt <= new Date()) {
    if ((await settleExpiredPendingDuel(duel)) === 'started') {
      throw apiError('duel.notPending', 409, 'This duel is no longer pending');
    }
    throw apiError('duel.expired', 410, 'This challenge has expired');
  }
  return duel;
}

/**
 * Starts a private duel when nobody has an open invitation. It ends the duel
 * as declined when only the creator is left.
 */
async function settleAfterResponse(duel: IDuel, skipNotify: Types.ObjectId[]) {
  if (duel.visibility === 'public') return duel;
  const participants = participantsOf(duel);
  if (participants.some((p) => p.status === 'invited')) return duel;
  if (playingOf(duel).length >= 2) {
    return (await startDuel(duel, skipNotify)) ?? duel;
  }
  const declined = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'pending' },
    { $set: { status: 'declined', finishedAt: new Date() } },
    { new: true }
  );
  return declined ?? duel;
}

async function acceptInvitation(
  duel: IDuel,
  user: DuelActor,
  media: IDuelMedia[],
  fromStatuses: DuelParticipantStatus[]
) {
  const now = new Date();
  const updated = await Duel.findOneAndUpdate(
    {
      _id: duel._id,
      status: 'pending',
      participants: {
        $elemMatch: { user: user._id, status: { $in: fromStatuses } },
      },
    },
    {
      $set: {
        'participants.$.status': 'accepted',
        'participants.$.respondedAt': now,
        'participants.$.joinedAt': now,
        'participants.$.media': media,
      },
    },
    { new: true }
  );
  if (!updated) {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  return updated;
}

export async function acceptDuel(
  duelId: Types.ObjectId,
  user: DuelActor,
  options: { media?: unknown } = {}
) {
  const duel = await loadPendingDuel(duelId);
  const participant = findParticipant(duel, user._id);
  if (!participant) {
    throw apiError('duel.notOpponent', 403, 'Only the challenged user can respond');
  }
  if (participant.status === 'accepted') {
    throw apiError('duel.alreadyJoined', 409, 'You already joined this duel');
  }
  if (participant.status !== 'invited') {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  const media =
    scopeOf(duel) === 'personal' ? await resolvePersonalMedia(options.media) : [];
  await assertCanJoinDuel(user._id);
  const updated = await acceptInvitation(duel, user, media, ['invited']);

  await removeChallengeNotifications(duel, [user._id]);
  await notifyMany(
    duel,
    [duel.challenger],
    user,
    'duel_accepted',
    'duel.accepted',
    `${user.username} accepted your duel`
  );
  // A one-on-one challenge starts at once. The creator already gets the accepted notice.
  const skip = [user._id];
  if (playingOf(updated).length <= 2) skip.push(duel.challenger);
  return settleAfterResponse(updated, skip);
}

/** Joins an open room. An invitation to the room is accepted the same way. */
export async function joinDuel(
  duelId: Types.ObjectId,
  user: DuelActor,
  options: { media?: unknown } = {}
) {
  const duel = await loadPendingDuel(duelId);
  const participant = findParticipant(duel, user._id);
  if (participant?.status === 'accepted') {
    throw apiError('duel.alreadyJoined', 409, 'You already joined this duel');
  }
  if (duel.visibility !== 'public') {
    if (participant?.status === 'invited') return acceptDuel(duelId, user, options);
    throw apiError('duel.private', 403, 'This duel is private');
  }
  const open = participantsOf(duel).filter(
    (p) => p.status === 'accepted' || p.status === 'invited'
  ).length;
  if (!participant && open >= MAX_DUEL_PARTICIPANTS) {
    throw apiError('duel.full', 409, 'This duel is full', {
      max: MAX_DUEL_PARTICIPANTS,
    });
  }
  const media =
    scopeOf(duel) === 'personal' ? await resolvePersonalMedia(options.media) : [];
  await assertCanJoinDuel(user._id);

  let updated: IDuel | null;
  if (participant) {
    updated = await acceptInvitation(duel, user, media, [
      'invited',
      'declined',
      'expired',
    ]);
  } else {
    const now = new Date();
    updated = await Duel.findOneAndUpdate(
      {
        _id: duel._id,
        status: 'pending',
        visibility: 'public',
        'participants.user': { $ne: user._id },
      },
      {
        $push: {
          participants: {
            user: user._id,
            status: 'accepted',
            joinedAt: now,
            respondedAt: now,
            media,
          },
        },
      },
      { new: true }
    );
  }
  if (!updated) {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  await removeChallengeNotifications(duel, [user._id]);
  await notifyMany(
    duel,
    [duel.challenger],
    user,
    'duel_joined',
    'duel.joined',
    `${user.username} joined your duel`
  );
  return updated;
}

/** Declines an invitation, or leaves a duel that has not started. */
export async function declineDuel(duelId: Types.ObjectId, user: DuelActor) {
  const duel = await loadPendingDuel(duelId);
  const participant = findParticipant(duel, user._id);
  if (!participant) {
    throw apiError('duel.notOpponent', 403, 'Only the challenged user can respond');
  }
  if (duel.challenger.equals(user._id)) {
    throw apiError('duel.creatorLeave', 409, 'Cancel the duel instead');
  }
  const updated = await Duel.findOneAndUpdate(
    {
      _id: duel._id,
      status: 'pending',
      participants: {
        $elemMatch: { user: user._id, status: { $in: ['invited', 'accepted'] } },
      },
    },
    {
      $set: {
        'participants.$.status': 'declined',
        'participants.$.respondedAt': new Date(),
      },
    },
    { new: true }
  );
  if (!updated) {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  await removeChallengeNotifications(duel, [user._id]);
  await notifyMany(
    duel,
    [duel.challenger],
    user,
    'duel_declined',
    'duel.declined',
    `${user.username} declined your duel`
  );
  return settleAfterResponse(updated, []);
}

export async function cancelDuel(duelId: Types.ObjectId, userId: Types.ObjectId) {
  const found = await Duel.findById(duelId);
  if (!found) throw apiError('duel.notFound', 404, 'Duel not found');
  const duel = await withStoredParticipants(found);
  if (!duel.challenger.equals(userId)) {
    throw apiError('duel.notChallenger', 403, 'Only the challenger can cancel');
  }
  const updated = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'pending' },
    { $set: { status: 'cancelled', finishedAt: new Date() } },
    { new: true }
  );
  if (!updated) {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  await removeChallengeNotifications(
    duel,
    participantsOf(duel)
      .filter((p) => p.status === 'invited')
      .map((p) => p.user)
  );
  return updated;
}

/** Starts a pending duel before every invitation is answered. Only the creator can. */
export async function startDuelNow(duelId: Types.ObjectId, userId: Types.ObjectId) {
  const duel = await loadPendingDuel(duelId);
  if (!duel.challenger.equals(userId)) {
    throw apiError('duel.notChallenger', 403, 'Only the challenger can start');
  }
  if (playingOf(duel).length < 2) {
    throw apiError(
      'duel.notEnoughParticipants',
      409,
      'At least two participants must join'
    );
  }
  const started = await startDuel(duel, [userId]);
  if (!started) {
    throw apiError('duel.notPending', 409, 'This duel is no longer pending');
  }
  return started;
}

async function userTimezones(ids: Types.ObjectId[]) {
  const users = await User.find({ _id: { $in: ids } })
    .select('settings.timezone settings.dayStartHour')
    .lean();
  return new Map(
    users.map((user) => [
      String(user._id),
      {
        timezone: user.settings?.timezone || 'UTC',
        dayStartHour: resolveDayStartHour(user.settings?.dayStartHour),
      },
    ])
  );
}

/**
 * A streak duel counts full days after the start day. It ends when the last
 * day of the duration ends for every participant.
 */
async function streakEndDate(duel: IDuel, startDate: Date) {
  const players = playingOf(duel);
  const zones = await userTimezones(players.map((p) => p.user));
  let end = 0;
  for (const player of players) {
    const zone = zones.get(String(player.user)) ?? {
      timezone: 'UTC',
      dayStartHour: 0,
    };
    const startKey = getUserDayKey(startDate, zone.timezone, zone.dayStartHour);
    const endKey = addDaysToKey(startKey, duel.durationDays + 1);
    end = Math.max(
      end,
      getDayKeyStartUtc(endKey, zone.timezone, zone.dayStartHour).getTime()
    );
  }
  if (end <= startDate.getTime()) {
    end = startDate.getTime() + (duel.durationDays + 1) * DAY_MS;
  }
  return new Date(end);
}

/**
 * Starts a pending duel with the participants who joined. Open invitations
 * expire. It notifies every player except the users in `skipNotify`.
 */
async function startDuel(duel: IDuel, skipNotify: Types.ObjectId[]) {
  const now = new Date();
  const participants = participantsOf(duel).map((p) => ({
    user: p.user,
    status: p.status === 'invited' ? 'expired' : p.status,
    joinedAt: p.joinedAt,
    respondedAt: p.respondedAt,
    media: p.media ?? [],
  }));
  // An open-ended streak duel has no end date.
  let endDate: Date | null = null;
  if (duel.metric !== 'streak') {
    endDate = new Date(now.getTime() + duel.durationDays * DAY_MS);
  } else if (duel.durationDays > 0) {
    endDate = await streakEndDate(duel, now);
  }
  const started = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'pending', updatedAt: duel.updatedAt },
    {
      $set: {
        status: 'active',
        acceptedAt: now,
        startDate: now,
        participants,
        ...(endDate ? { endDate } : {}),
      },
    },
    { new: true }
  );
  if (!started) return null;

  await removeChallengeNotifications(
    duel,
    participantsOf(duel)
      .filter((p) => p.status === 'invited')
      .map((p) => p.user)
  );
  const users = await loadUsers([duel.challenger]);
  const recipients = playingOf(started)
    .map((p) => p.user)
    .filter((id) => !skipNotify.some((skip) => skip.equals(id)));
  await Promise.all(
    recipients.map((recipient) =>
      createNotification({
        recipient,
        actor: duel.challenger,
        allowSelf: true,
        type: 'duel_started',
        title: 'Your duel has started',
        titleKey: 'duel.started',
        link: '/duels',
        entityType: 'duel',
        entityId: duel._id.toString(),
        meta: {
          username: userSummary(users, duel.challenger).username,
          avatar: userSummary(users, duel.challenger).avatar ?? '',
        },
      })
    )
  );
  return started;
}

async function settleExpiredPendingDuel(duel: IDuel) {
  const stored = await withStoredParticipants(duel);
  if (playingOf(stored).length >= 2) {
    return (await startDuel(stored, [])) ? 'started' : 'skipped';
  }
  const expired = await Duel.updateOne(
    { _id: stored._id, status: 'pending' },
    { $set: { status: 'expired', finishedAt: new Date() } }
  );
  await removeChallengeNotifications(
    stored,
    participantsOf(stored)
      .filter((p) => p.status === 'invited')
      .map((p) => p.user)
  );
  return expired.modifiedCount > 0 ? 'expired' : 'skipped';
}

// ── Ending early ────────────────────────────────────────────────────────

async function loadActiveDuelForPlayer(
  duelId: Types.ObjectId,
  userId: Types.ObjectId
) {
  const found = await Duel.findById(duelId);
  if (!found) throw apiError('duel.notFound', 404, 'Duel not found');
  const duel = await withStoredParticipants(found);
  const participant = findParticipant(duel, userId);
  if (!participant || !COMPETING.includes(participant.status)) {
    throw apiError('duel.notParticipant', 403, 'You are not part of this duel');
  }
  if (duel.status !== 'active') {
    throw apiError('duel.notActive', 409, 'This duel is not active');
  }
  if (participant.status !== 'accepted') {
    throw apiError('duel.notParticipant', 403, 'You are not part of this duel');
  }
  return duel;
}

/** Cancels the duel without a result when every remaining player agreed. */
async function callOffIfAgreed(duel: IDuel, actor: DuelActor) {
  const players = playingOf(duel);
  const votes = duel.callOffVotes ?? [];
  if (
    players.length === 0 ||
    !players.every((p) => votes.some((vote) => vote.equals(p.user)))
  ) {
    return null;
  }
  const cancelled = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'active' },
    { $set: { status: 'cancelled', finishedAt: new Date() } },
    { new: true }
  );
  if (!cancelled) return null;
  await removeNotifications({
    type: 'duel_call_off',
    entityType: 'duel',
    entityId: duel._id.toString(),
  });
  await notifyMany(
    cancelled,
    players.map((p) => p.user).filter((id) => !id.equals(actor._id)),
    actor,
    'duel_called_off',
    'duel.calledOff',
    'Your duel was called off'
  );
  return cancelled;
}

/**
 * Votes to call off an active duel, or withdraws the vote. The duel ends
 * without a result when every remaining player agrees.
 */
export async function voteCallOff(
  duelId: Types.ObjectId,
  user: DuelActor,
  agree: boolean
) {
  const duel = await loadActiveDuelForPlayer(duelId, user._id);
  const updated = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'active' },
    agree
      ? { $addToSet: { callOffVotes: user._id } }
      : { $pull: { callOffVotes: user._id } },
    { new: true }
  );
  if (!updated) throw apiError('duel.notActive', 409, 'This duel is not active');
  if (!agree) {
    await removeNotifications({
      actor: user._id,
      type: 'duel_call_off',
      entityType: 'duel',
      entityId: duel._id.toString(),
    });
    return updated;
  }
  const cancelled = await callOffIfAgreed(updated, user);
  if (cancelled) return cancelled;
  await notifyMany(
    updated,
    playingOf(updated)
      .map((p) => p.user)
      .filter((id) => !id.equals(user._id)),
    user,
    'duel_call_off',
    'duel.callOff',
    `${user.username} wants to call off your duel`
  );
  return updated;
}

/** Gives up an active duel. The last player left wins. */
export async function forfeitDuel(duelId: Types.ObjectId, user: DuelActor) {
  const duel = await loadActiveDuelForPlayer(duelId, user._id);
  const updated = await Duel.findOneAndUpdate(
    {
      _id: duel._id,
      status: 'active',
      participants: { $elemMatch: { user: user._id, status: 'accepted' } },
    },
    {
      $set: {
        'participants.$.status': 'forfeited',
        'participants.$.respondedAt': new Date(),
      },
      $pull: { callOffVotes: user._id },
    },
    { new: true }
  );
  if (!updated) throw apiError('duel.notActive', 409, 'This duel is not active');
  await removeNotifications({
    actor: user._id,
    type: 'duel_call_off',
    entityType: 'duel',
    entityId: duel._id.toString(),
  });

  const remaining = playingOf(updated);
  if (remaining.length === 1) {
    return (
      (await finishDuel(updated, {
        winner: remaining[0].user,
        isDraw: false,
        drawn: [],
      })) ?? updated
    );
  }
  await notifyMany(
    updated,
    remaining.map((p) => p.user),
    user,
    'duel_forfeit',
    'duel.forfeit',
    `${user.username} gave up your duel`
  );
  const cancelled = await callOffIfAgreed(updated, user);
  if (cancelled) return cancelled;
  const outcome = await resolveDuel(updated, false);
  if (outcome) return (await finishDuel(updated, outcome)) ?? updated;
  return updated;
}

export async function rematchDuel(duelId: Types.ObjectId, user: DuelActor) {
  const previous = await Duel.findById(duelId);
  if (!previous) throw apiError('duel.notFound', 404, 'Duel not found');
  const competitors = competitorsOf(previous);
  const own = competitors.find((p) => p.user.equals(user._id));
  if (!own) {
    throw apiError('duel.notParticipant', 403, 'You are not part of this duel');
  }
  if (previous.status !== 'completed') {
    throw apiError('duel.notFinished', 409, 'Only finished duels can be replayed');
  }
  return createDuel(
    user,
    {
      invitees: competitors
        .map((p) => p.user)
        .filter((id) => !id.equals(user._id)),
      visibility: previous.visibility ?? 'private',
      metric: previous.metric,
      target: previous.target,
      scope: scopeOf(previous),
      mediaTypes: typesOf(previous),
      media: (previous.media ?? []).map(({ mediaId, mediaType }) => ({
        mediaId,
        mediaType,
      })),
      personalMedia: (own.media ?? []).map(({ mediaId, mediaType }) => ({
        mediaId,
        mediaType,
      })),
      durationDays: previous.durationDays,
    },
    previous._id
  );
}

// ── Progress ────────────────────────────────────────────────────────────

function logMetricValue(
  log: Pick<ILog, 'type' | 'time' | 'episodes' | 'chars' | 'pages'>,
  metric: DuelMetric
) {
  if (metric === 'chars') return log.chars ?? 0;
  if (metric === 'pages') return log.pages ?? 0;
  if (metric === 'episodes') return log.episodes ?? 0;
  if (metric === 'streak') return 0;
  if (
    (log.type === 'anime' || log.type === 'tv show') &&
    !log.time &&
    (log.episodes ?? 0) > 0
  ) {
    return (log.episodes ?? 0) * 24;
  }
  return log.time ?? 0;
}

/** A finished duel keeps the progress it had when it ended. */
function windowEnd(duel: IDuel) {
  if (!duel.endDate) {
    return duel.status === 'active' ? undefined : duel.finishedAt;
  }
  if (
    duel.status !== 'active' &&
    duel.finishedAt &&
    duel.finishedAt.getTime() < duel.endDate.getTime()
  ) {
    return duel.finishedAt;
  }
  return duel.endDate;
}

async function getUserProgress(duel: IDuel, participant: IDuelParticipant) {
  if (!duel.startDate || !duel.endDate || duel.metric === 'streak') return 0;
  const media = mediaFor(duel, participant);
  if (media && media.length === 0) return 0;
  const types = scopeOf(duel) === 'types' ? typesOf(duel) : [];
  const rows = await aggregateVisibleLogMetricByUser({
    ownerIds: [participant.user],
    viewerId: participant.user,
    metric: duel.metric,
    startDate: duel.startDate,
    endDate: windowEnd(duel),
    mediaTypes: types.length > 0 ? types : undefined,
    media: media
      ? media.map((item) => ({
          mediaId: item.mediaId,
          mediaType: item.mediaType as IClubMedia['mediaType'],
        }))
      : undefined,
  });
  return rows[0]?.value ?? 0;
}

async function getProgressMap(duel: IDuel, players: IDuelParticipant[]) {
  const values = await Promise.all(
    players.map((player) => getUserProgress(duel, player))
  );
  return new Map(players.map((player, index) => [String(player.user), values[index]]));
}

/** Returns the instant at which the user's logs first reached the target. */
async function getCrossingTime(duel: IDuel, participant: IDuelParticipant) {
  const query = logQueryFor(duel, participant);
  if (!query) return Number.POSITIVE_INFINITY;
  const logs = await Log.find({
    user: participant.user,
    unknownDate: { $ne: true },
    date: { $gte: duel.startDate, $lte: windowEnd(duel) },
    ...query,
  })
    .sort({ date: 1 })
    .select('date type time episodes chars pages')
    .lean();
  let total = 0;
  for (const log of logs) {
    total += logMetricValue(log, duel.metric);
    if (total >= duel.target) return new Date(log.date).getTime();
  }
  return Number.POSITIVE_INFINITY;
}

export type StreakDay = 'logged' | 'missed' | 'open';

export interface StreakPlayer {
  user: Types.ObjectId;
  days: StreakDay[];
}

/**
 * Reads each day of a streak duel for every player. Day 1 is the day after
 * the start day in the player's timezone. `forceEnded` treats every day as over.
 * An open-ended duel reads the days up to today, or up to its finish.
 */
async function getStreakPlayers(
  duel: IDuel,
  players: IDuelParticipant[],
  forceEnded: boolean
): Promise<StreakPlayer[]> {
  if (!duel.startDate) {
    return players.map((p) => ({ user: p.user, days: [] }));
  }
  const zones = await userTimezones(players.map((p) => p.user));
  const end = windowEnd(duel) ?? new Date();
  const openEnded = duel.durationDays === 0;
  const now = new Date(Math.min(Date.now(), end.getTime()));
  return Promise.all(
    players.map(async (player) => {
      const zone = zones.get(String(player.user)) ?? {
        timezone: 'UTC',
        dayStartHour: 0,
      };
      const query = logQueryFor(duel, player);
      const logs = query
        ? await Log.find({
            user: player.user,
            unknownDate: { $ne: true },
            date: { $gte: duel.startDate, $lte: end },
            ...query,
          })
            .select('date')
            .lean()
        : [];
      const logged = new Set(
        logs.map((log) =>
          getUserDayKey(new Date(log.date), zone.timezone, zone.dayStartHour)
        )
      );
      const startKey = getUserDayKey(
        duel.startDate as Date,
        zone.timezone,
        zone.dayStartHour
      );
      const todayKey = getUserDayKey(now, zone.timezone, zone.dayStartHour);
      const days: StreakDay[] = [];
      for (let index = 1; ; index += 1) {
        const key = addDaysToKey(startKey, index);
        if (openEnded ? key > todayKey : index > duel.durationDays) break;
        if (logged.has(key)) days.push('logged');
        else if (forceEnded || todayKey > key) days.push('missed');
        else days.push('open');
      }
      return { user: player.user, days };
    })
  );
}

interface DuelOutcome {
  winner: Types.ObjectId | null;
  isDraw: boolean;
  drawn: Types.ObjectId[];
}

const drawOf = (users: Types.ObjectId[]): DuelOutcome => ({
  winner: null,
  isDraw: true,
  drawn: users,
});
const winOf = (user: Types.ObjectId): DuelOutcome => ({
  winner: user,
  isDraw: false,
  drawn: [],
});

/**
 * Decides a streak duel day by day. A player who misses a day is out.
 * The last player left wins. Players who go out on the same day draw.
 * It returns null while a day that could change the result is still open.
 * An open-ended duel continues while at least two players keep their streak.
 */
export function decideStreak(
  players: StreakPlayer[],
  openEnded = false
): DuelOutcome | null {
  let remaining = players;
  if (remaining.length === 0) return drawOf([]);
  if (remaining.length === 1) return winOf(remaining[0].user);
  const days = Math.max(...remaining.map((player) => player.days.length));
  for (let index = 0; index < days; index += 1) {
    if (remaining.some((player) => (player.days[index] ?? 'open') === 'open')) {
      return null;
    }
    const survivors = remaining.filter((player) => player.days[index] === 'logged');
    if (survivors.length === 0) return drawOf(remaining.map((p) => p.user));
    if (survivors.length === 1) return winOf(survivors[0].user);
    remaining = survivors;
  }
  return openEnded ? null : drawOf(remaining.map((p) => p.user));
}

/** The days a streak player kept in a row from day 1, and whether they went out. */
function streakSummary(days: StreakDay[]) {
  let kept = 0;
  while (days[kept] === 'logged') kept += 1;
  return { kept, broken: days[kept] === 'missed' };
}

/**
 * Decides a duel from current progress. While the duel runs, it returns null
 * until someone reaches the target. At expiry, the higher progress wins.
 */
async function resolveDuel(
  duel: IDuel,
  expired: boolean
): Promise<DuelOutcome | null> {
  const players = playingOf(duel);
  if (players.length === 0) return drawOf([]);
  if (players.length === 1) return winOf(players[0].user);

  if (duel.metric === 'streak') {
    return decideStreak(
      await getStreakPlayers(duel, players, expired),
      duel.durationDays === 0
    );
  }

  const progress = await getProgressMap(duel, players);
  const valueOf = (player: IDuelParticipant) =>
    progress.get(String(player.user)) ?? 0;
  const reached = players.filter((player) => valueOf(player) >= duel.target);

  if (reached.length === 1) return winOf(reached[0].user);
  if (reached.length > 1) {
    const times = await Promise.all(
      reached.map((player) => getCrossingTime(duel, player))
    );
    const first = Math.min(...times);
    const tied = reached.filter((_player, index) => times[index] === first);
    return tied.length === 1 ? winOf(tied[0].user) : drawOf(tied.map((p) => p.user));
  }
  if (!expired) return null;
  const best = Math.max(...players.map(valueOf));
  const top = players.filter((player) => valueOf(player) === best);
  return top.length === 1 ? winOf(top[0].user) : drawOf(top.map((p) => p.user));
}

export type DuelResult = 'won' | 'lost' | 'draw';

export function duelResultFor(
  duel: Pick<IDuel, 'winner' | 'isDraw' | 'drawn'>,
  userId: Types.ObjectId
): DuelResult {
  if (duel.winner?.equals(userId)) return 'won';
  if (
    duel.isDraw &&
    (!duel.drawn?.length || duel.drawn.some((id) => id.equals(userId)))
  ) {
    return 'draw';
  }
  return 'lost';
}

async function finishDuel(duel: IDuel, outcome: DuelOutcome) {
  const updated = await Duel.findOneAndUpdate(
    { _id: duel._id, status: 'active' },
    {
      $set: {
        status: 'completed',
        winner: outcome.winner,
        isDraw: outcome.isDraw,
        drawn: outcome.drawn,
        finishedAt: new Date(),
      },
    },
    { new: true }
  );
  if (!updated) return null;

  const competitors = competitorsOf(duel).map((p) => p.user);
  const users = await loadUsers(competitors);
  const duelId = duel._id.toString();

  for (const recipient of playingOf(duel).map((p) => p.user)) {
    const others = competitors.filter((id) => !id.equals(recipient));
    const label = rivalLabel(others.map((id) => userSummary(users, id).username));
    const firstOther = others[0]
      ? userSummary(users, others[0])
      : userSummary(users, recipient);
    const result = duelResultFor(updated, recipient);
    const type = {
      draw: 'duel_draw',
      won: 'duel_won',
      lost: 'duel_lost',
    }[result] as NotificationType;
    const title = {
      draw: `Your duel with ${label} ended in a draw`,
      won: `You won your duel against ${label}`,
      lost: `You lost your duel against ${label}`,
    }[result];
    await createNotification({
      recipient,
      actor: firstOther._id,
      type,
      title,
      titleKey: `duel.${result === 'draw' ? 'drew' : result}`,
      link: '/duels',
      entityType: 'duel',
      entityId: duelId,
      meta: { username: label, avatar: firstOther.avatar ?? '' },
    });
  }

  if (outcome.winner) {
    const winner = outcome.winner;
    const losers = competitors.filter((id) => !id.equals(winner));
    await createActivity({
      actor: winner,
      type: 'duel_won',
      targetType: 'duel',
      targetId: duel._id,
      metadata: {
        metric: duel.metric,
        goal: duel.target,
        logType: typesOf(duel)[0] ?? undefined,
        opponentUsername: rivalLabel(
          losers.map((id) => userSummary(users, id).username)
        ),
      },
      importance: 'important',
      dedupeKey: `duelWon:${duelId}`,
    });
    try {
      await checkAchievements(winner, { trigger: 'duelComplete' });
    } catch (error) {
      console.error('Duel achievement check failed:', error);
    }
  }
  return updated;
}

/**
 * Best-effort check after a user's logs change. Never throws.
 * Returns the duels that this check finished.
 */
export async function evaluateDuelsForUser(userId: Types.ObjectId) {
  const finished: IDuel[] = [];
  try {
    const duels = await Duel.find({
      status: 'active',
      $and: [runningFilter(new Date())],
      ...memberFilter(userId, ['accepted']),
    });
    for (const duel of duels) {
      const outcome = await resolveDuel(duel, false);
      if (!outcome) continue;
      const updated = await finishDuel(duel, outcome);
      if (updated) finished.push(updated);
    }
  } catch (error) {
    console.error('Duel evaluation failed:', error);
  }
  return finished;
}

export interface DuelCelebrationItem {
  _id: string;
  metric: DuelMetric;
  target: number;
  mediaType: string | null;
  rival: { username: string; avatar?: string };
  /** Number of other participants besides `rival`. */
  others: number;
  /** Value this log added to the duel metric. */
  gained: number;
  you: number;
  rivalProgress: number;
  outcome: DuelResult | null;
}

const MAX_CELEBRATION_DUELS = 3;

/**
 * Builds the duel progress shown after a log. It covers the duels this log
 * counted toward, plus the duels that this log just finished. Streak duels
 * are left out. Never throws.
 */
export async function getDuelCelebration(
  userId: Types.ObjectId,
  log: Pick<ILog, 'type' | 'date' | 'time' | 'episodes' | 'chars' | 'pages'> & {
    unknownDate?: boolean;
    mediaId?: string | null;
  },
  finished: IDuel[]
): Promise<DuelCelebrationItem[]> {
  try {
    if (log.unknownDate) return [];
    const logTime = new Date(log.date).getTime();
    const active = await Duel.find({
      status: 'active',
      endDate: { $gt: new Date() },
      ...memberFilter(userId, ['accepted']),
    });
    const counted = (duel: IDuel) => {
      const self = findParticipant(duel, userId);
      return (
        duel.metric !== 'streak' &&
        !!self &&
        logCounts(duel, self, log) &&
        duel.startDate != null &&
        duel.endDate != null &&
        logTime >= new Date(duel.startDate).getTime() &&
        logTime <= new Date(duel.endDate).getTime()
      );
    };

    const candidates = [
      ...finished.filter(counted),
      ...active.filter(counted),
    ].slice(0, MAX_CELEBRATION_DUELS);
    if (candidates.length === 0) return [];

    const users = await loadUsers(
      candidates.flatMap((duel) => competitorsOf(duel).map((p) => p.user))
    );
    return await Promise.all(
      candidates.map(async (duel) => {
        const competitors = competitorsOf(duel);
        const progress = await getProgressMap(duel, competitors);
        const others = competitors.filter((p) => !p.user.equals(userId));
        // The rival is the other participant closest to the goal.
        const rivalPlayer = [...others].sort(
          (a, b) =>
            (progress.get(String(b.user)) ?? 0) -
            (progress.get(String(a.user)) ?? 0)
        )[0];
        const rival = userSummary(users, rivalPlayer?.user ?? userId);
        return {
          _id: duel._id.toString(),
          metric: duel.metric,
          target: duel.target,
          mediaType: typesOf(duel)[0] ?? null,
          rival: { username: rival.username, avatar: rival.avatar },
          others: Math.max(others.length - 1, 0),
          gained: logMetricValue(log, duel.metric),
          you: progress.get(String(userId)) ?? 0,
          rivalProgress: rivalPlayer
            ? (progress.get(String(rivalPlayer.user)) ?? 0)
            : 0,
          outcome:
            duel.status === 'completed' ? duelResultFor(duel, userId) : null,
        };
      })
    );
  } catch (error) {
    console.error('Duel celebration failed:', error);
    return [];
  }
}

export async function finalizeExpiredDuels() {
  const now = new Date();
  const expiredPending = await Duel.find({
    status: 'pending',
    expiresAt: { $lte: now },
  });
  let expired = 0;
  let started = 0;
  for (const duel of expiredPending) {
    try {
      const result = await settleExpiredPendingDuel(duel);
      if (result === 'expired') expired += 1;
      if (result === 'started') started += 1;
    } catch (error) {
      console.error(`Duel ${duel._id.toString()} failed to settle:`, error);
    }
  }

  let finished = 0;
  const resolveAll = async (duels: IDuel[], isOver: boolean) => {
    for (const duel of duels) {
      try {
        const outcome = await resolveDuel(duel, isOver);
        if (outcome && (await finishDuel(duel, outcome))) finished += 1;
      } catch (error) {
        console.error(`Duel ${duel._id.toString()} failed to finalize:`, error);
      }
    }
  };
  await resolveAll(
    await Duel.find({ status: 'active', endDate: { $lte: now } }),
    true
  );
  // A streak can break when a day ends, without a new log.
  await resolveAll(
    await Duel.find({ status: 'active', metric: 'streak', ...runningFilter(now) }),
    false
  );
  return { expired, started, finished };
}

// ── Serialization ───────────────────────────────────────────────────────

async function participantProgress(duel: IDuel) {
  const competitors = competitorsOf(duel);
  const result = new Map<string, { progress: number; broken: boolean }>();
  const started =
    !!duel.startDate &&
    (duel.status === 'active' ||
      duel.status === 'completed' ||
      duel.status === 'cancelled');
  if (!started) return result;
  if (duel.metric === 'streak') {
    const players = await getStreakPlayers(duel, competitors, false);
    for (const player of players) {
      const { kept, broken } = streakSummary(player.days);
      result.set(String(player.user), { progress: kept, broken });
    }
    return result;
  }
  const progress = await getProgressMap(duel, competitors);
  for (const [id, value] of progress) {
    result.set(id, { progress: value, broken: false });
  }
  return result;
}

export async function serializeDuels(
  duels: IDuel[]
): Promise<SerializedDuel[]> {
  const ids = duels.flatMap((duel) => [
    duel.challenger,
    ...participantsOf(duel).map((p) => p.user),
  ]);
  const users = await loadUsers(ids);
  return Promise.all(
    duels.map(async (duel) => {
      const participants = participantsOf(duel);
      const progress = await participantProgress(duel);
      const serializedParticipants = participants.map((p) => ({
        user: userSummary(users, p.user),
        status: p.status,
        joinedAt: p.joinedAt,
        media: p.media ?? [],
        progress: progress.get(String(p.user))?.progress ?? 0,
        broken: progress.get(String(p.user))?.broken ?? false,
      }));
      const opponent =
        participants.find((p) => !p.user.equals(duel.challenger))?.user ??
        duel.challenger;
      return {
        _id: duel._id.toString(),
        challenger: userSummary(users, duel.challenger),
        opponent: userSummary(users, opponent),
        participants: serializedParticipants,
        visibility: duel.visibility ?? 'private',
        scope: scopeOf(duel),
        metric: duel.metric,
        target: duel.target,
        mediaType: typesOf(duel)[0] ?? null,
        mediaTypes: typesOf(duel),
        media: duel.media ?? [],
        durationDays: duel.durationDays,
        status: duel.status,
        startDate: duel.startDate,
        endDate: duel.endDate,
        acceptedAt: duel.acceptedAt,
        finishedAt: duel.finishedAt,
        expiresAt: duel.expiresAt,
        winner: duel.winner ? duel.winner.toString() : null,
        isDraw: duel.isDraw,
        drawn: (duel.drawn ?? []).map(String),
        callOffVotes: (duel.callOffVotes ?? []).map(String),
        rematchOf: duel.rematchOf ? duel.rematchOf.toString() : null,
        createdAt: duel.createdAt,
        progress: {
          challenger: progress.get(String(duel.challenger))?.progress ?? 0,
          opponent: progress.get(String(opponent))?.progress ?? 0,
        },
      };
    })
  );
}

// ── Records ─────────────────────────────────────────────────────────────

export interface DuelRecord {
  wins: number;
  losses: number;
  draws: number;
  total: number;
}

function emptyRecord(): DuelRecord {
  return { wins: 0, losses: 0, draws: 0, total: 0 };
}

function addResult(record: DuelRecord, result: DuelResult) {
  record.total += 1;
  if (result === 'draw') record.draws += 1;
  else if (result === 'won') record.wins += 1;
  else record.losses += 1;
}

const competitorFilter = (userId: Types.ObjectId) =>
  memberFilter(userId, COMPETING);

const RECORD_FIELDS =
  'challenger opponent participants status winner isDraw drawn metric mediaType finishedAt';

export async function getHeadToHead(
  viewerId: Types.ObjectId,
  otherId: Types.ObjectId
): Promise<DuelRecord> {
  const duels = await Duel.find({
    status: 'completed',
    $and: [competitorFilter(viewerId), competitorFilter(otherId)],
  })
    .select(RECORD_FIELDS)
    .lean<IDuel[]>();
  const record = emptyRecord();
  for (const duel of duels) {
    const competitors = competitorsOf(duel);
    if (
      competitors.some((p) => p.user.equals(viewerId)) &&
      competitors.some((p) => p.user.equals(otherId))
    ) {
      addResult(record, duelResultFor(duel, viewerId));
    }
  }
  return record;
}

export async function getDuelStats(userId: Types.ObjectId) {
  const [duels, open] = await Promise.all([
    Duel.find({ status: 'completed', ...competitorFilter(userId) })
      .sort({ finishedAt: 1 })
      .select(RECORD_FIELDS)
      .limit(2000)
      .lean<IDuel[]>(),
    countOpenDuels(openMember(userId)),
  ]);

  const record = emptyRecord();
  const rivals = new Map<string, DuelRecord>();
  let currentStreak = 0;
  let bestStreak = 0;

  for (const duel of duels) {
    const result = duelResultFor(duel, userId);
    addResult(record, result);
    for (const rival of competitorsOf(duel)) {
      if (rival.user.equals(userId)) continue;
      const rivalId = String(rival.user);
      const rivalRecord = rivals.get(rivalId) ?? emptyRecord();
      addResult(rivalRecord, result);
      rivals.set(rivalId, rivalRecord);
    }

    if (result === 'won') {
      currentStreak += 1;
      bestStreak = Math.max(bestStreak, currentStreak);
    } else {
      currentStreak = 0;
    }
  }

  const rivalIds = [...rivals.keys()].map((id) => new Types.ObjectId(id));
  const users = await loadUsers(rivalIds);
  const rivalList = [...rivals.entries()]
    .map(([id, rivalRecord]) => ({
      user: userSummary(users, new Types.ObjectId(id)),
      ...rivalRecord,
    }))
    .sort((a, b) => b.total - a.total || b.wins - a.wins);

  const bestRival = rivalList
    .filter((rival) => rival.wins > 0)
    .sort((a, b) => b.wins - a.wins || b.total - a.total)[0];

  return {
    ...record,
    winRate: record.total > 0 ? record.wins / record.total : 0,
    currentStreak,
    bestStreak,
    openDuels: open,
    rivals: rivalList.slice(0, 20),
    bestRival: bestRival ?? null,
    mostFrequentRival: rivalList[0] ?? null,
  };
}
