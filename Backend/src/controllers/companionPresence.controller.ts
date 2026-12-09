import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import CompanionPresence, {
  PRESENCE_SOURCES,
  PresenceSource,
} from '../models/companionPresence.model.js';
import Follow from '../models/follow.model.js';
import User from '../models/user.model.js';
import { getDisplayCapabilities, sanitizeCustomizationForDisplay } from '../services/customization.js';
import {
  canViewUserSocialCategory,
  getSocialVisibility,
  isVisibilityAllowed,
} from '../services/socialVisibility.service.js';
import { apiError } from '../i18n/errorCodes.js';
import { IUser } from '../types.js';

const EXPIRY_MS = 90_000;
const MEDIA_ID_PATTERN = /^[\w.:-]{1,64}$/;

function parseSource(value: unknown): PresenceSource {
  return PRESENCE_SOURCES.find((source) => source === value) ?? 'desktop';
}

export async function updateCompanionPresence(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const owner = new Types.ObjectId(res.locals.user._id);
    const source = parseSource(req.body?.source);
    if (req.body?.sharing !== true || req.body?.active !== true) {
      // A stop from one client must not clear the session of another client.
      // Documents from before the source field count as desktop.
      await CompanionPresence.deleteOne({
        owner,
        source: source === 'desktop' ? { $in: ['desktop', null] } : source,
      });
      return res.status(200).json({ active: false });
    }
    const mediaTitle = typeof req.body.mediaTitle === 'string' ? req.body.mediaTitle.trim().slice(0, 180) : '';
    const mediaType = typeof req.body.mediaType === 'string' ? req.body.mediaType.trim().slice(0, 40) : '';
    if (!mediaTitle || !mediaType) return res.status(400).json({ message: 'Media title and type are required' });
    const mediaId =
      typeof req.body.mediaId === 'string' && MEDIA_ID_PATTERN.test(req.body.mediaId)
        ? req.body.mediaId
        : null;
    const titleHidden = req.body.titleHidden === true;
    const startedAt = new Date(req.body.startedAt);
    const elapsedSeconds = Number(req.body.elapsedSeconds);
    const now = new Date();
    await CompanionPresence.findOneAndUpdate(
      { owner },
      { $set: { active: true, source, mediaTitle, titleHidden, mediaType, mediaId: titleHidden ? null : mediaId, startedAt: Number.isNaN(startedAt.getTime()) ? now : startedAt, elapsedSeconds: Number.isFinite(elapsedSeconds) ? Math.max(0, Math.min(elapsedSeconds, 31_536_000)) : 0, expiresAt: new Date(now.getTime() + EXPIRY_MS) } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return res.status(200).json({ active: true });
  } catch (error) {
    return next(error);
  }
}

/**
 * The current session of a user for the profile header.
 * The owner can turn it off with `socialPrivacy.immersionPresence`.
 * The immersion activity visibility also applies.
 * A hidden session gives `{ active: false }`, so the profile cannot tell it from no session.
 */
export async function getUserImmersionPresence(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const user = await User.findOne({ username: req.params.username })
      .select('_id settings.socialPrivacy')
      .lean();
    if (!user) throw apiError('user.notFound', 404, 'User not found');
    const viewer = res.locals.user as IUser | undefined;
    if (user.settings?.socialPrivacy?.immersionPresence === false) {
      return res.status(200).json({ active: false });
    }
    const canView = await canViewUserSocialCategory({
      ownerId: user._id,
      viewerId: viewer?._id,
      settings: user.settings,
      category: 'immersionActivity',
    });
    if (!canView) return res.status(200).json({ active: false });

    const presence = await CompanionPresence.findOne({
      owner: user._id,
      active: true,
      expiresAt: { $gt: new Date() },
    }).lean();
    if (!presence) return res.status(200).json({ active: false });

    // A hidden title holds the generic text of the client language, so the profile shows no title.
    const titleHidden = presence.titleHidden === true;
    return res.status(200).json({
      active: true,
      source: presence.source ?? 'desktop',
      mediaTitle: titleHidden ? null : presence.mediaTitle,
      mediaType: presence.mediaType,
      mediaId: titleHidden ? null : presence.mediaId ?? null,
      startedAt: presence.startedAt,
      elapsedSeconds: presence.elapsedSeconds,
      updatedAt: presence.updatedAt,
    });
  } catch (error) {
    return next(error);
  }
}

export async function getFriendsCompanionPresence(_req: Request, res: Response) {
  const viewerId = new Types.ObjectId(res.locals.user._id);
  const [followed, followers] = await Promise.all([
    Follow.find({ follower: viewerId }).distinct('following'),
    Follow.find({ following: viewerId }).distinct('follower'),
  ]);
  const followerSet = new Set(followers.map((id) => id.toString()));
  const mutualIds = followed.filter((id) => followerSet.has(id.toString()));
  if (!mutualIds.length) return res.status(200).json([]);

  const active = await CompanionPresence.find({ owner: { $in: mutualIds }, active: true, expiresAt: { $gt: new Date() } }).lean();
  const owners = await User.find({ _id: { $in: active.map((item) => item.owner) } })
    .select('username displayName avatar patreon customization settings.socialPrivacy').lean();
  const ownerMap = new Map(owners.map((user) => [user._id.toString(), user]));
  const results = active.flatMap((presence) => {
    const user = ownerMap.get(presence.owner.toString());
    if (!user || !isVisibilityAllowed(user._id, getSocialVisibility(user.settings, 'immersionActivity'), viewerId, true, true)) return [];
    const patreon = user.patreon;
    return [{ username: user.username, avatar: user.avatar, customization: sanitizeCustomizationForDisplay(user.customization, getDisplayCapabilities(patreon)), patreon: { isActive: patreon?.isActive ?? false, tier: patreon?.tier ?? null, customBadgeText: patreon?.customBadgeText, badgeColor: patreon?.badgeColor, badgeTextColor: patreon?.badgeTextColor, hideBadge: patreon?.hideBadge ?? false }, mediaTitle: presence.mediaTitle, mediaType: presence.mediaType, startedAt: presence.startedAt, elapsedSeconds: presence.elapsedSeconds, updatedAt: presence.updatedAt }];
  });
  return res.status(200).json(results);
}
