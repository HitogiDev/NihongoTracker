import { MAX_ROUTES_PER_VN } from './vnRoutes.service.js';
import {
  VN_ROUTE_NAME_MAX_LENGTH,
  VnRouteType,
  isVnRouteType,
  normalizeVnRouteName,
} from './vnRouteVotes.js';

export const VN_ROUTE_SEED_CONFIDENCES = ['high', 'medium', 'low'] as const;
export type VnRouteSeedConfidence = (typeof VN_ROUTE_SEED_CONFIDENCES)[number];

export const VN_ROUTE_SEED_SKIP_REASONS = [
  'invalid',
  'confidence',
  'vnNotFound',
  'characterNotFound',
  'duplicate',
  'limit',
] as const;
export type VnRouteSeedSkipReason = (typeof VN_ROUTE_SEED_SKIP_REASONS)[number];

/** One line of the seed file. Fields that the model does not store are not read. */
export interface IVnRouteSeedRecord {
  mediaId: string;
  name: string;
  characterId: string | null;
  type: VnRouteType;
  spoiler: number;
  confidence: VnRouteSeedConfidence;
  support: number;
}

/** The route fields that the seed stores, without `createdBy`. */
export interface IVnRouteSeedRoute {
  mediaId: string;
  name: string;
  normalizedName: string;
  characterId: string | null;
  type: VnRouteType;
  spoiler: number;
}

export interface IExistingVnRoute {
  mediaId: string;
  normalizedName: string;
  characterId: string | null;
  type: VnRouteType;
}

export interface IVnRouteSeedSkip {
  /** Line number in the seed file, from 1 */
  line: number;
  mediaId: string | null;
  name: string | null;
  reason: VnRouteSeedSkipReason;
}

export interface IVnRouteSeedPlanInput {
  /** Parsed lines. `line` is the line number in the file. Invalid lines have `record: null`. */
  records: { line: number; record: IVnRouteSeedRecord | null }[];
  /** contentId of every VN that exists in MediaBase */
  existingVnIds: ReadonlySet<string>;
  /** Routes that already exist in the VNs of the seed */
  existingRoutes: readonly IExistingVnRoute[];
  /** Character IDs that exist in VnCharacter, by mediaId */
  characters: ReadonlyMap<string, ReadonlySet<string>>;
  minConfidence: VnRouteSeedConfidence;
  maxRoutesPerVn?: number;
}

export interface IVnRouteSeedPlan {
  create: IVnRouteSeedRoute[];
  skipped: IVnRouteSeedSkip[];
  /** VNs that the seed has at least one valid line for */
  vnCount: number;
  skippedByReason: Record<VnRouteSeedSkipReason, number>;
}

const CONFIDENCE_RANK: Record<VnRouteSeedConfidence, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function isVnRouteSeedConfidence(value: unknown): value is VnRouteSeedConfidence {
  return (
    typeof value === 'string' &&
    (VN_ROUTE_SEED_CONFIDENCES as readonly string[]).includes(value)
  );
}

/** Check one parsed JSON line. Return null when it cannot become a route. */
export function parseVnRouteSeedRecord(value: unknown): IVnRouteSeedRecord | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;

  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  const characterId = entry.characterId ?? null;
  const spoiler = entry.spoiler;
  const support = entry.support ?? 0;
  if (
    typeof entry.mediaId !== 'string' ||
    !/^v\d+$/.test(entry.mediaId) ||
    !name ||
    name.length > VN_ROUTE_NAME_MAX_LENGTH ||
    (characterId !== null &&
      (typeof characterId !== 'string' || !/^c\d+$/.test(characterId))) ||
    !isVnRouteType(entry.type) ||
    typeof spoiler !== 'number' ||
    !Number.isInteger(spoiler) ||
    spoiler < 0 ||
    spoiler > 2 ||
    !isVnRouteSeedConfidence(entry.confidence) ||
    typeof support !== 'number' ||
    !Number.isFinite(support)
  ) {
    return null;
  }

  return {
    mediaId: entry.mediaId,
    name,
    characterId,
    type: entry.type,
    spoiler,
    confidence: entry.confidence,
    support,
  };
}

function emptyCounts(): Record<VnRouteSeedSkipReason, number> {
  return Object.fromEntries(
    VN_ROUTE_SEED_SKIP_REASONS.map((reason) => [reason, 0])
  ) as Record<VnRouteSeedSkipReason, number>;
}

interface IVnTaken {
  names: Set<string>;
  characterIds: Set<string>;
  hasCommon: boolean;
  count: number;
}

function takenFor(
  byVn: Map<string, IVnTaken>,
  mediaId: string
): IVnTaken {
  let taken = byVn.get(mediaId);
  if (!taken) {
    taken = { names: new Set(), characterIds: new Set(), hasCommon: false, count: 0 };
    byVn.set(mediaId, taken);
  }
  return taken;
}

function addTaken(
  taken: IVnTaken,
  route: { normalizedName: string; characterId: string | null; type: VnRouteType }
): void {
  taken.names.add(route.normalizedName);
  if (route.characterId) taken.characterIds.add(route.characterId);
  if (route.type === 'common') taken.hasCommon = true;
  taken.count += 1;
}

/**
 * Decide which seed routes to create. The function reads no database.
 * A route is a duplicate when its VN already has a route with the same normalized name,
 * the same character, or, for a common route, any common route.
 * Lines of the seed are compared with the earlier accepted lines in the same way.
 * Higher confidence and more guide support go first, so the VN limit drops the weakest routes.
 */
export function planVnRouteSeed(input: IVnRouteSeedPlanInput): IVnRouteSeedPlan {
  const maxRoutes = input.maxRoutesPerVn ?? MAX_ROUTES_PER_VN;
  const minRank = CONFIDENCE_RANK[input.minConfidence];
  const skipped: IVnRouteSeedSkip[] = [];
  const create: IVnRouteSeedRoute[] = [];
  const vnIds = new Set<string>();

  const taken = new Map<string, IVnTaken>();
  for (const route of input.existingRoutes) {
    addTaken(takenFor(taken, route.mediaId), route);
  }

  const skip = (
    line: number,
    record: IVnRouteSeedRecord | null,
    reason: VnRouteSeedSkipReason
  ) => {
    skipped.push({
      line,
      mediaId: record?.mediaId ?? null,
      name: record?.name ?? null,
      reason,
    });
  };

  const candidates: { line: number; record: IVnRouteSeedRecord }[] = [];
  for (const { line, record } of input.records) {
    if (!record) {
      skip(line, null, 'invalid');
      continue;
    }
    vnIds.add(record.mediaId);
    if (CONFIDENCE_RANK[record.confidence] > minRank) {
      skip(line, record, 'confidence');
    } else if (!input.existingVnIds.has(record.mediaId)) {
      skip(line, record, 'vnNotFound');
    } else if (
      record.characterId &&
      !input.characters.get(record.mediaId)?.has(record.characterId)
    ) {
      skip(line, record, 'characterNotFound');
    } else {
      candidates.push({ line, record });
    }
  }

  candidates.sort(
    (a, b) =>
      CONFIDENCE_RANK[a.record.confidence] - CONFIDENCE_RANK[b.record.confidence] ||
      b.record.support - a.record.support ||
      a.line - b.line
  );

  for (const { line, record } of candidates) {
    const route: IVnRouteSeedRoute = {
      mediaId: record.mediaId,
      name: record.name,
      normalizedName: normalizeVnRouteName(record.name),
      characterId: record.characterId,
      type: record.type,
      spoiler: record.spoiler,
    };
    const vnTaken = takenFor(taken, record.mediaId);
    if (
      vnTaken.names.has(route.normalizedName) ||
      (route.characterId !== null && vnTaken.characterIds.has(route.characterId)) ||
      (route.type === 'common' && vnTaken.hasCommon)
    ) {
      skip(line, record, 'duplicate');
    } else if (vnTaken.count >= maxRoutes) {
      skip(line, record, 'limit');
    } else {
      addTaken(vnTaken, route);
      create.push(route);
    }
  }

  const skippedByReason = emptyCounts();
  for (const entry of skipped) skippedByReason[entry.reason] += 1;
  skipped.sort((a, b) => a.line - b.line);

  return { create, skipped, vnCount: vnIds.size, skippedByReason };
}

export const VN_ROUTE_REMOVAL_KEEP_REASONS = [
  'invalid',
  'notFound',
  'otherCreator',
  'otherVotes',
  'completed',
  'usedByLogs',
] as const;
export type VnRouteRemovalKeepReason = (typeof VN_ROUTE_REMOVAL_KEEP_REASONS)[number];

/** One line of the removal file */
export interface IVnRouteRemovalRecord {
  mediaId: string;
  name: string;
  normalizedName: string;
}

/** A route that matches a removal line, with the data that decides if it can go */
export interface IVnRouteRemovalCandidate {
  id: string;
  mediaId: string;
  normalizedName: string;
  name: string;
  createdBy: string;
  /** User IDs of every vote on the route */
  voters: string[];
  /** Completion documents of the route */
  completions: number;
  /** Logs that use the route */
  logs: number;
}

export interface IVnRouteRemovalPlanInput {
  records: { line: number; record: IVnRouteRemovalRecord | null }[];
  routes: readonly IVnRouteRemovalCandidate[];
  seedUserId: string;
}

export interface IVnRouteRemovalKept {
  line: number;
  mediaId: string | null;
  name: string | null;
  reason: VnRouteRemovalKeepReason;
}

export interface IVnRouteRemovalPlan {
  remove: { line: number; id: string; mediaId: string; name: string }[];
  kept: IVnRouteRemovalKept[];
  keptByReason: Record<VnRouteRemovalKeepReason, number>;
}

/** Check one parsed JSON line of the removal file. Return null when it is not usable. */
export function parseVnRouteRemovalRecord(value: unknown): IVnRouteRemovalRecord | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  const source = typeof entry.normalizedName === 'string' ? entry.normalizedName : name;
  const normalizedName = normalizeVnRouteName(source);
  if (typeof entry.mediaId !== 'string' || !/^v\d+$/.test(entry.mediaId) || !normalizedName) {
    return null;
  }
  return { mediaId: entry.mediaId, name: name || normalizedName, normalizedName };
}

/**
 * Decide which seed routes to delete. The function reads no database.
 * A route goes only when the seed account created it, no other user voted on it,
 * no user finished it, and no log uses it. Other routes stay, with the first failed condition.
 */
export function planVnRouteRemoval(input: IVnRouteRemovalPlanInput): IVnRouteRemovalPlan {
  const routesByKey = new Map<string, IVnRouteRemovalCandidate>();
  for (const route of input.routes) {
    routesByKey.set(`${route.mediaId}\u0000${route.normalizedName}`, route);
  }

  const remove: IVnRouteRemovalPlan['remove'] = [];
  const kept: IVnRouteRemovalKept[] = [];
  const planned = new Set<string>();

  for (const { line, record } of input.records) {
    if (!record) {
      kept.push({ line, mediaId: null, name: null, reason: 'invalid' });
      continue;
    }
    const route = routesByKey.get(`${record.mediaId}\u0000${record.normalizedName}`);
    const keep = (reason: VnRouteRemovalKeepReason) =>
      kept.push({ line, mediaId: record.mediaId, name: route?.name ?? record.name, reason });

    if (!route || planned.has(route.id)) {
      keep('notFound');
    } else if (route.createdBy !== input.seedUserId) {
      keep('otherCreator');
    } else if (route.voters.some((voter) => voter !== input.seedUserId)) {
      keep('otherVotes');
    } else if (route.completions > 0) {
      keep('completed');
    } else if (route.logs > 0) {
      keep('usedByLogs');
    } else {
      planned.add(route.id);
      remove.push({ line, id: route.id, mediaId: route.mediaId, name: route.name });
    }
  }

  const keptByReason = Object.fromEntries(
    VN_ROUTE_REMOVAL_KEEP_REASONS.map((reason) => [reason, 0])
  ) as Record<VnRouteRemovalKeepReason, number>;
  for (const entry of kept) keptByReason[entry.reason] += 1;

  return { remove, kept, keptByReason };
}
