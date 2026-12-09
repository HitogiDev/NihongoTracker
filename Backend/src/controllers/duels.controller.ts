import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import Duel from '../models/duel.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { customError } from '../middlewares/errorMiddleware.js';
import { findSocialUser } from '../services/follow.service.js';
import { requireGoalVisibility } from '../services/goalVisibility.js';
import {
  acceptDuel,
  cancelDuel,
  createDuel,
  declineDuel,
  duelIncomingFilter,
  duelMemberFilter,
  forfeitDuel,
  getDuelStats,
  getHeadToHead,
  joinDuel,
  MAX_DUEL_PARTICIPANTS,
  rematchDuel,
  serializeDuels,
  startDuelNow,
  voteCallOff,
} from '../services/duels.service.js';
import { DuelStatus, IDuel } from '../types.js';

const HISTORY_STATUSES: DuelStatus[] = [
  'completed',
  'declined',
  'cancelled',
  'expired',
];

function parseDuelId(value: unknown) {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw apiError('duel.invalidId', 400, 'Invalid duel ID');
  }
  return new Types.ObjectId(value);
}

function parsePage(value: unknown, fallback: number, max: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
}

export async function createDuelHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const user = res.locals.user;
    const body = req.body as Record<string, unknown>;
    // Older app builds send one `opponentUsername`.
    let usernames: unknown[] = [];
    if (Array.isArray(body.opponentUsernames)) usernames = body.opponentUsernames;
    else if (body.opponentUsername !== undefined) usernames = [body.opponentUsername];
    if (usernames.length > MAX_DUEL_PARTICIPANTS - 1) {
      throw apiError('duel.full', 409, 'This duel is full', {
        max: MAX_DUEL_PARTICIPANTS,
      });
    }
    if (usernames.some((name) => typeof name !== 'string' || !name.trim())) {
      throw apiError('duel.opponentRequired', 400, 'Choose an opponent');
    }
    const invitees = await Promise.all(
      (usernames as string[]).map((name) => findSocialUser(name.trim()))
    );
    const duel = await createDuel(user, {
      invitees: invitees.map((invitee) => invitee._id),
      visibility: body.visibility,
      metric: body.metric,
      target: body.target,
      scope: body.scope,
      mediaType: body.mediaType,
      mediaTypes: body.mediaTypes,
      media: body.media,
      personalMedia: body.personalMedia,
      durationDays: body.durationDays,
    });
    const [serialized] = await serializeDuels([duel]);
    return res.status(201).json(serialized);
  } catch (error) {
    return next(error as customError);
  }
}

export async function listDuels(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = res.locals.user._id as Types.ObjectId;
    const group = String(req.query.status ?? 'active');
    const statusesByGroup: Record<string, DuelStatus[]> = {
      history: HISTORY_STATUSES,
      pending: ['pending'],
    };
    const statuses = statusesByGroup[group] ?? ['active'];
    const page = parsePage(req.query.page, 1, 1000);
    const limit = parsePage(req.query.limit, 20, 50);

    const duels = await Duel.find({
      status: { $in: statuses },
      ...duelMemberFilter(userId),
    })
      .sort(
        group === 'history'
          ? { finishedAt: -1, _id: -1 }
          : { createdAt: -1, _id: -1 }
      )
      .skip((page - 1) * limit)
      .limit(limit + 1);

    const hasMore = duels.length > limit;
    return res.status(200).json({
      duels: await serializeDuels(duels.slice(0, limit)),
      page,
      hasMore,
    });
  } catch (error) {
    return next(error as customError);
  }
}

export async function getDuelCounts(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = res.locals.user._id as Types.ObjectId;
    const [active, incoming, outgoing] = await Promise.all([
      Duel.countDocuments({ status: 'active', ...duelMemberFilter(userId) }),
      Duel.countDocuments(duelIncomingFilter(userId)),
      Duel.countDocuments({ status: 'pending', challenger: userId }),
    ]);
    return res.status(200).json({ active, incoming, outgoing });
  } catch (error) {
    return next(error as customError);
  }
}

export async function getDuel(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const userId = res.locals.user._id as Types.ObjectId;
    const duelId = parseDuelId(req.params.duelId);
    // Anyone can open a public room. Other duels are visible to their members.
    const duel = await Duel.findOne({
      _id: duelId,
      $or: [{ visibility: 'public' }, duelMemberFilter(userId)],
    });
    if (!duel) {
      throw apiError('duel.notFound', 404, 'Duel not found');
    }
    const [serialized] = await serializeDuels([duel]);
    return res.status(200).json(serialized);
  } catch (error) {
    return next(error as customError);
  }
}

export async function listDuelRooms(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const page = parsePage(req.query.page, 1, 1000);
    const limit = parsePage(req.query.limit, 20, 50);
    const rooms = await Duel.find({
      visibility: 'public',
      status: 'pending',
      expiresAt: { $gt: new Date() },
    })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit + 1);
    return res.status(200).json({
      duels: await serializeDuels(rooms.slice(0, limit)),
      page,
      hasMore: rooms.length > limit,
    });
  } catch (error) {
    return next(error as customError);
  }
}

type DuelActor = { _id: Types.ObjectId; username: string; avatar?: string };

function respondWithDuel(
  action: (
    duelId: Types.ObjectId,
    user: DuelActor,
    body: Record<string, unknown>
  ) => Promise<IDuel>,
  status = 200
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const duelId = parseDuelId(req.params.duelId);
      const duel = await action(
        duelId,
        res.locals.user,
        (req.body ?? {}) as Record<string, unknown>
      );
      const [serialized] = await serializeDuels([duel]);
      return res.status(status).json(serialized);
    } catch (error) {
      return next(error as customError);
    }
  };
}

export const acceptDuelHandler = respondWithDuel((duelId, user, body) =>
  acceptDuel(duelId, user, { media: body.media })
);
export const joinDuelHandler = respondWithDuel((duelId, user, body) =>
  joinDuel(duelId, user, { media: body.media })
);
export const declineDuelHandler = respondWithDuel((duelId, user) =>
  declineDuel(duelId, user)
);
export const startDuelHandler = respondWithDuel((duelId, user) =>
  startDuelNow(duelId, user._id)
);
export const callOffDuelHandler = respondWithDuel((duelId, user, body) =>
  voteCallOff(duelId, user, body.agree !== false)
);
export const forfeitDuelHandler = respondWithDuel((duelId, user) =>
  forfeitDuel(duelId, user)
);
export const cancelDuelHandler = respondWithDuel((duelId, user) =>
  cancelDuel(duelId, user._id)
);
export const rematchDuelHandler = respondWithDuel(
  (duelId, user) => rematchDuel(duelId, user),
  201
);

export async function getHeadToHeadHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const viewer = res.locals.user;
    const other = await findSocialUser(req.params.username);
    const record = await getHeadToHead(viewer._id, other._id);
    return res.status(200).json(record);
  } catch (error) {
    return next(error as customError);
  }
}

export async function getDuelStatsHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const viewer = res.locals.user;
    const owner = await findSocialUser(req.params.username);
    await requireGoalVisibility(owner, viewer);
    return res.status(200).json(await getDuelStats(owner._id));
  } catch (error) {
    return next(error as customError);
  }
}
