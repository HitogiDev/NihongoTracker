import { Types } from 'mongoose';
import { MediaBase } from '../models/media.model.js';
import VnRoute, { IVnRoute } from '../models/vnRoute.model.js';
import VnRouteVote from '../models/vnRouteVote.model.js';
import VnRouteCompletion from '../models/vnRouteCompletion.model.js';
import VnCharacter, { IVnCharacter } from '../models/vnCharacter.model.js';
import VnEnding from '../models/vnEnding.model.js';
import Log from '../models/log.model.js';
import { apiError } from '../i18n/errorCodes.js';
import { IUser, userRoles } from '../types.js';
import { VN_CHARACTER_ROLES, compareVndbImageIds } from './vndbFilterPolicy.js';
import {
  VN_COMMON_ROUTE_NAME,
  VN_ROUTE_NAME_MAX_LENGTH,
  VnRouteType,
  isVnRouteType,
  normalizeVnRouteName,
  summarizeVnRouteVotes,
} from './vnRouteVotes.js';
import { IVnEndingsResponse, groupVnEndings } from './vnEndings.js';

/** Limit the routes of one VN so a single user cannot flood it. */
export const MAX_ROUTES_PER_VN = 60;

export interface IVnRouteView {
  _id: string;
  name: string;
  characterId: string | null;
  type: VnRouteType;
  spoiler: number;
  score: number;
  voteCount: number;
  completedCount: number;
  myVote: { vote: 1 | -1; type: VnRouteType | null; spoiler: number } | null;
  completedByMe: boolean;
  canDelete: boolean;
  /** Median characters of the users who logged and finished the route */
  charStats: { median: number; readers: number } | null;
}

export type IVnCharacterView = Omit<IVnCharacter, 'mediaId' | 'syncedAt'>;

export interface IVnRoutesResponse {
  characters: IVnCharacterView[];
  routes: IVnRouteView[];
  /** Route of the viewer's most recent log of this VN, to preselect it */
  myLastRouteId: string | null;
}

export interface IVnRouteCreateResult extends IVnRoutesResponse {
  /** The new route, or the existing one when `reuseExisting` matched it */
  routeId: string;
}

interface IVnRouteVoteBody {
  vote?: unknown;
  type?: unknown;
  spoiler?: unknown;
}

function isModerator(user: IUser | undefined): boolean {
  return Boolean(
    user?.roles?.includes(userRoles.admin) || user?.roles?.includes(userRoles.mod)
  );
}

function parseSpoiler(value: unknown): number {
  if (value === undefined || value === null) return 0;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 2) {
    throw apiError('vnRoute.invalidSpoiler', 400, 'Spoiler must be 0, 1, or 2');
  }
  return parsed;
}

function parseType(value: unknown): VnRouteType {
  if (!isVnRouteType(value)) {
    throw apiError('vnRoute.invalidType', 400, 'Invalid route type');
  }
  return value;
}

export function parseVnRouteId(value: unknown): Types.ObjectId {
  if (typeof value !== 'string' || !Types.ObjectId.isValid(value)) {
    throw apiError('vnRoute.notFound', 404, 'Route not found');
  }
  return new Types.ObjectId(value);
}

async function assertVnExists(mediaId: string): Promise<void> {
  const exists =
    /^v\d+$/.test(mediaId) &&
    (await MediaBase.exists({ contentId: mediaId, type: 'vn' }));
  if (!exists) {
    throw apiError('vnRoute.mediaNotFound', 404, 'Visual novel not found');
  }
}

/** Sort by role importance, then by spoiler level, then by VNDB ID. */
function compareCharacters(a: IVnCharacterView, b: IVnCharacterView): number {
  return (
    VN_CHARACTER_ROLES.indexOf(a.role) - VN_CHARACTER_ROLES.indexOf(b.role) ||
    a.spoiler - b.spoiler ||
    compareVndbImageIds(a.characterId, b.characterId)
  );
}

async function getVnCharacters(mediaId: string): Promise<IVnCharacterView[]> {
  const characters = await VnCharacter.find({ mediaId })
    .select('-_id -mediaId -syncedAt')
    .lean<IVnCharacterView[]>();
  return characters.sort(compareCharacters);
}

async function findRoute(routeId: Types.ObjectId): Promise<IVnRoute> {
  const route = await VnRoute.findById(routeId).lean<IVnRoute>();
  if (!route) throw apiError('vnRoute.notFound', 404, 'Route not found');
  return route;
}

/** Recalculate the cached vote and completion summary of one route. */
export async function refreshVnRouteStats(routeId: Types.ObjectId) {
  const [votes, completedCount, route] = await Promise.all([
    VnRouteVote.find({ route: routeId }).select('vote type spoiler').lean(),
    VnRouteCompletion.countDocuments({ route: routeId }),
    VnRoute.findById(routeId).select('type').lean(),
  ]);
  if (!route) return;

  const summary = summarizeVnRouteVotes(votes, route.type);
  await VnRoute.updateOne(
    { _id: routeId },
    { $set: { ...summary, completedCount } }
  );
}

export function median(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/**
 * Estimate the length of each route from the characters that users logged for it.
 * Count only users who also marked the route as finished, so partial reads do not lower the value.
 * Private logs are left out, because a small sample could show the value of one user.
 */
async function getRouteCharStats(
  routeIds: Types.ObjectId[]
): Promise<Map<string, { median: number; readers: number }>> {
  const stats = new Map<string, { median: number; readers: number }>();
  if (routeIds.length === 0) return stats;

  const [totals, completions] = await Promise.all([
    Log.aggregate<{ _id: { route: Types.ObjectId; user: Types.ObjectId }; chars: number }>([
      { $match: { vnRoute: { $in: routeIds }, private: { $ne: true }, chars: { $gt: 0 } } },
      { $group: { _id: { route: '$vnRoute', user: '$user' }, chars: { $sum: '$chars' } } },
    ]),
    VnRouteCompletion.find({ route: { $in: routeIds } }).select('route user').lean(),
  ]);

  const finished = new Set(completions.map((entry) => `${entry.route}:${entry.user}`));
  const valuesByRoute = new Map<string, number[]>();
  for (const total of totals) {
    if (!finished.has(`${total._id.route}:${total._id.user}`)) continue;
    const key = String(total._id.route);
    valuesByRoute.set(key, [...(valuesByRoute.get(key) ?? []), total.chars]);
  }
  for (const [key, values] of valuesByRoute) {
    stats.set(key, { median: median(values), readers: values.length });
  }
  return stats;
}

export async function listVnRoutes(
  mediaId: string,
  viewer?: IUser
): Promise<IVnRoutesResponse> {
  await assertVnExists(mediaId);
  const [characters, routes] = await Promise.all([
    getVnCharacters(mediaId),
    VnRoute.find({ mediaId })
      .sort({ score: -1, createdAt: 1 })
      .lean<IVnRoute[]>(),
  ]);

  const routeIds = routes.map((route) => route._id);
  const [myVotes, myCompletions, lastLog, charStats] = await Promise.all([
    viewer
      ? VnRouteVote.find({ user: viewer._id, route: { $in: routeIds } }).lean()
      : [],
    viewer
      ? VnRouteCompletion.find({ user: viewer._id, route: { $in: routeIds } }).lean()
      : [],
    viewer
      ? Log.findOne({
          user: viewer._id,
          mediaId,
          type: 'vn',
          vnRoute: { $type: 'objectId' },
        })
          .sort({ date: -1, createdAt: -1 })
          .select('vnRoute')
          .lean()
      : null,
    getRouteCharStats(routeIds),
  ]);

  const voteByRoute = new Map(myVotes.map((vote) => [String(vote.route), vote]));
  const completed = new Set(myCompletions.map((entry) => String(entry.route)));
  const moderator = isModerator(viewer);

  const views: IVnRouteView[] = routes.map((route) => {
    const myVote = voteByRoute.get(String(route._id));
    const isCreator = viewer ? route.createdBy.equals(viewer._id) : false;
    return {
      _id: String(route._id),
      name: route.name,
      characterId: route.characterId,
      type: route.type,
      spoiler: route.spoiler,
      score: route.score,
      voteCount: route.voteCount,
      completedCount: route.completedCount,
      myVote: myVote
        ? { vote: myVote.vote, type: myVote.type, spoiler: myVote.spoiler }
        : null,
      completedByMe: completed.has(String(route._id)),
      // The creator can remove a mistake while no other user has voted.
      canDelete:
        moderator || (isCreator && route.voteCount <= 1 && route.completedCount === 0),
      charStats: charStats.get(String(route._id)) ?? null,
    };
  });

  const lastRouteId = lastLog?.vnRoute ? String(lastLog.vnRoute) : null;
  return {
    characters,
    routes: views,
    myLastRouteId: views.some((route) => route._id === lastRouteId) ? lastRouteId : null,
  };
}

export async function createVnRoute(
  mediaId: string,
  user: IUser,
  body: {
    name?: unknown;
    characterId?: unknown;
    type?: unknown;
    spoiler?: unknown;
    reuseExisting?: unknown;
  }
): Promise<Types.ObjectId> {
  await assertVnExists(mediaId);

  const type = parseType(body.type);
  let name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name && type === 'common') name = VN_COMMON_ROUTE_NAME;
  if (!name || name.length > VN_ROUTE_NAME_MAX_LENGTH) {
    throw apiError('vnRoute.invalidName', 400, 'Enter a route name', {
      max: VN_ROUTE_NAME_MAX_LENGTH,
    });
  }
  const spoiler = parseSpoiler(body.spoiler);

  let characterId: string | null = null;
  if (body.characterId !== undefined && body.characterId !== null && body.characterId !== '') {
    if (
      typeof body.characterId !== 'string' ||
      !(await VnCharacter.exists({ mediaId, characterId: body.characterId }))
    ) {
      throw apiError('vnRoute.invalidCharacter', 400, 'Invalid character');
    }
    characterId = body.characterId;
  }

  const normalizedName = normalizeVnRouteName(name);
  const [existing, count] = await Promise.all([
    VnRoute.exists({ mediaId, normalizedName }),
    VnRoute.countDocuments({ mediaId }),
  ]);
  // The log form sends `reuseExisting`, so a name that already exists links to that route.
  if (existing && body.reuseExisting === true) return existing._id;
  if (existing) {
    throw apiError('vnRoute.exists', 409, 'This route already exists');
  }
  if (count >= MAX_ROUTES_PER_VN) {
    throw apiError('vnRoute.tooMany', 400, 'This visual novel has too many routes', {
      max: MAX_ROUTES_PER_VN,
    });
  }

  let route: IVnRoute;
  try {
    route = (
      await VnRoute.create({
        mediaId,
        name,
        normalizedName,
        characterId,
        createdBy: user._id,
        type,
        spoiler,
      })
    ).toObject();
  } catch (error) {
    if ((error as { code?: number }).code === 11000) {
      const raced = await VnRoute.exists({ mediaId, normalizedName });
      if (raced && body.reuseExisting === true) return raced._id;
      throw apiError('vnRoute.exists', 409, 'This route already exists');
    }
    throw error;
  }

  // Creating a route counts as the creator's positive vote, like a VNDB tag.
  await VnRouteVote.create({
    route: route._id,
    mediaId,
    user: user._id,
    vote: 1,
    type,
    spoiler,
  });
  await refreshVnRouteStats(route._id);
  return route._id;
}

/**
 * Check the route of a log. Only VN logs can have one, and the route must belong to the log's VN.
 * Empty values clear the route.
 */
export async function resolveLogVnRoute(
  value: unknown,
  logType: string | undefined,
  mediaId: string | null | undefined
): Promise<Types.ObjectId | null> {
  if (value === undefined || value === null || value === '') return null;
  if (
    logType !== 'vn' ||
    !mediaId ||
    typeof value !== 'string' ||
    !Types.ObjectId.isValid(value)
  ) {
    throw apiError('vnRoute.invalidForLog', 400, 'This route does not belong to the logged visual novel');
  }
  const route = await VnRoute.exists({ _id: value, mediaId });
  if (!route) {
    throw apiError('vnRoute.invalidForLog', 400, 'This route does not belong to the logged visual novel');
  }
  return route._id;
}

export async function voteVnRoute(
  routeId: Types.ObjectId,
  user: IUser,
  body: IVnRouteVoteBody
): Promise<void> {
  const route = await findRoute(routeId);
  const vote = Number(body.vote);
  if (vote !== 1 && vote !== -1) {
    throw apiError('vnRoute.invalidVote', 400, 'Vote must be 1 or -1');
  }

  const update =
    vote === 1
      ? {
          vote,
          type: body.type === undefined ? route.type : parseType(body.type),
          spoiler: body.spoiler === undefined ? route.spoiler : parseSpoiler(body.spoiler),
        }
      : { vote, type: null, spoiler: 0 };

  await VnRouteVote.updateOne(
    { route: routeId, user: user._id },
    { $set: update, $setOnInsert: { mediaId: route.mediaId } },
    { upsert: true }
  );
  await refreshVnRouteStats(routeId);
}

export async function removeVnRouteVote(
  routeId: Types.ObjectId,
  user: IUser
): Promise<void> {
  await findRoute(routeId);
  await VnRouteVote.deleteOne({ route: routeId, user: user._id });
  await refreshVnRouteStats(routeId);
}

export async function setVnRouteCompletion(
  routeId: Types.ObjectId,
  user: IUser,
  completed: boolean
): Promise<void> {
  const route = await findRoute(routeId);
  if (completed) {
    await VnRouteCompletion.updateOne(
      { route: routeId, user: user._id },
      { $setOnInsert: { mediaId: route.mediaId } },
      { upsert: true }
    );
  } else {
    await VnRouteCompletion.deleteOne({ route: routeId, user: user._id });
  }
  await refreshVnRouteStats(routeId);
}

export async function deleteVnRoute(
  routeId: Types.ObjectId,
  user: IUser
): Promise<void> {
  const route = await findRoute(routeId);
  const isCreator = route.createdBy.equals(user._id);
  const allowed =
    isModerator(user) ||
    (isCreator && route.voteCount <= 1 && route.completedCount === 0);
  if (!allowed) {
    throw apiError('vnRoute.deleteForbidden', 403, 'You cannot delete this route');
  }

  await Promise.all([
    VnRoute.deleteOne({ _id: routeId }),
    VnRouteVote.deleteMany({ route: routeId }),
    VnRouteCompletion.deleteMany({ route: routeId }),
    Log.updateMany({ vnRoute: routeId }, { $set: { vnRoute: null } }),
    VnEnding.updateMany(
      { mediaId: route.mediaId, route: routeId },
      { $set: { route: null } }
    ),
  ]);
}

/** Endings of one VN, grouped by character with the count of each kind. */
export async function listVnEndings(mediaId: string): Promise<IVnEndingsResponse> {
  await assertVnExists(mediaId);
  const endings = await VnEnding.find({ mediaId })
    .select('characterId route name kind order spoiler')
    .lean();
  return groupVnEndings(endings);
}

/** Remove the votes and completions of a user, then refresh the routes they touched. */
export async function deleteVnRouteDataForUser(userId: Types.ObjectId) {
  const [votedRoutes, completedRoutes] = await Promise.all([
    VnRouteVote.find({ user: userId }).distinct('route'),
    VnRouteCompletion.find({ user: userId }).distinct('route'),
  ]);
  await Promise.all([
    VnRouteVote.deleteMany({ user: userId }),
    VnRouteCompletion.deleteMany({ user: userId }),
  ]);

  const touched = new Map<string, Types.ObjectId>();
  for (const id of [...votedRoutes, ...completedRoutes]) {
    touched.set(String(id), id as Types.ObjectId);
  }
  for (const id of touched.values()) {
    await refreshVnRouteStats(id);
  }
  // A route that no other user supports or logs has no value. Remove it.
  const unsupported = await VnRoute.find({
    _id: { $in: [...touched.values()] },
    voteCount: 0,
    completedCount: 0,
  }).distinct('_id');
  const stillLogged = await Log.find({
    vnRoute: { $in: unsupported },
    user: { $ne: userId },
  }).distinct('vnRoute');
  const logged = new Set(stillLogged.map(String));
  const removable = unsupported.filter((id) => !logged.has(String(id)));
  await Promise.all([
    VnRoute.deleteMany({ _id: { $in: removable } }),
    Log.updateMany({ vnRoute: { $in: removable } }, { $set: { vnRoute: null } }),
    VnEnding.updateMany({ route: { $in: removable } }, { $set: { route: null } }),
  ]);
}
