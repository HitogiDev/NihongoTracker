import { VN_ROUTE_NAME_MAX_LENGTH, normalizeVnRouteName } from './vnRouteVotes.js';

export const VN_ENDING_KINDS = ['main', 'good', 'true', 'normal', 'bad', 'harem', 'other'] as const;
export type VnEndingKind = (typeof VN_ENDING_KINDS)[number];

export const VN_ENDING_SOURCES = ['guide', 'user'] as const;
export type VnEndingSource = (typeof VN_ENDING_SOURCES)[number];

export const VN_ENDING_STATUSES = ['approved', 'pending'] as const;
export type VnEndingStatus = (typeof VN_ENDING_STATUSES)[number];

/** Limit the endings of one VN, pending proposals included, so a single user cannot flood it. */
export const MAX_ENDINGS_PER_VN = 120;

/** Spoiler level of a new ending. Ending names usually tell what happens. */
export const VN_ENDING_DEFAULT_SPOILER = 2;

export function isVnEndingKind(value: unknown): value is VnEndingKind {
  return (
    typeof value === 'string' && (VN_ENDING_KINDS as readonly string[]).includes(value)
  );
}

/** One line of the endings seed file. Fields that the model does not store are not read. */
export interface IVnEndingSeedRecord {
  mediaId: string;
  characterId: string | null;
  name: string;
  kind: VnEndingKind;
  order: number;
  support: number;
}

/** The ending fields that the seed stores, without `createdBy`. */
export interface IVnEndingSeedEnding {
  mediaId: string;
  characterId: string | null;
  /** ID of the linked VnRoute, or null */
  route: string | null;
  name: string;
  normalizedName: string;
  kind: VnEndingKind;
  order: number;
  spoiler: number;
  source: 'guide';
}

export const VN_ENDING_SEED_SKIP_REASONS = [
  'invalid',
  'support',
  'vnNotFound',
  'characterNotFound',
  'duplicate',
] as const;
export type VnEndingSeedSkipReason = (typeof VN_ENDING_SEED_SKIP_REASONS)[number];

/** An ending in the database. The seed changes only endings with `source: guide`. */
export interface IVnEndingSeedExisting {
  id?: string;
  mediaId: string;
  normalizedName: string;
  characterId: string | null;
  source?: string;
  kind?: VnEndingKind;
  order?: number;
  route?: string | null;
}

/** New values for a guide ending that the seed file changed. */
export interface IVnEndingSeedUpdate {
  id: string;
  kind: VnEndingKind;
  order: number;
  route: string | null;
}

export interface IVnEndingSeedPlanInput {
  records: { line: number; record: IVnEndingSeedRecord | null }[];
  /** contentId of every VN that exists in MediaBase */
  existingVnIds: ReadonlySet<string>;
  /** Character IDs that exist in VnCharacter, by mediaId */
  characters: ReadonlyMap<string, ReadonlySet<string>>;
  /** Endings that already exist in the VNs of the seed */
  existingEndings: readonly IVnEndingSeedExisting[];
  /** Route ID of each character, by `vnEndingCharacterKey` */
  routes: ReadonlyMap<string, string>;
  minSupport: number;
}

export interface IVnEndingSeedPlan {
  create: IVnEndingSeedEnding[];
  update: IVnEndingSeedUpdate[];
  /** IDs of guide endings that no line of the file keeps */
  prune: string[];
  skipped: { line: number; mediaId: string | null; name: string | null; reason: VnEndingSeedSkipReason }[];
  skippedByReason: Record<VnEndingSeedSkipReason, number>;
  createdByKind: Record<VnEndingKind, number>;
  /** VNs that the seed has at least one valid line for */
  vnCount: number;
}

export function vnEndingCharacterKey(mediaId: string, characterId: string): string {
  return `${mediaId}\u0000${characterId}`;
}

function vnEndingKey(ending: {
  mediaId: string;
  normalizedName: string;
  characterId: string | null;
}): string {
  return `${ending.mediaId}\u0000${ending.normalizedName}\u0000${ending.characterId ?? ''}`;
}

function countBy<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

/** Check one parsed JSON line. Return null when it cannot become an ending. */
export function parseVnEndingSeedRecord(value: unknown): IVnEndingSeedRecord | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  const characterId = entry.characterId ?? null;
  const order = entry.order ?? 0;
  const support = entry.support ?? 1;
  if (
    typeof entry.mediaId !== 'string' ||
    !/^v\d+$/.test(entry.mediaId) ||
    !name ||
    name.length > VN_ROUTE_NAME_MAX_LENGTH ||
    (characterId !== null &&
      (typeof characterId !== 'string' || !/^c\d+$/.test(characterId))) ||
    !isVnEndingKind(entry.kind) ||
    typeof order !== 'number' ||
    !Number.isFinite(order) ||
    typeof support !== 'number' ||
    !Number.isFinite(support)
  ) {
    return null;
  }
  return { mediaId: entry.mediaId, characterId, name, kind: entry.kind, order, support };
}

/**
 * Decide which seed endings to create, update, and prune. The function reads no database.
 * An ending is a duplicate when its VN already has an ending with the same normalized name and character.
 * A duplicate guide ending gets the kind, order, and route of the file. User endings never change.
 * Each ending links to the route of its character. Endings without a character or a route get no route.
 */
export function planVnEndingSeed(input: IVnEndingSeedPlanInput): IVnEndingSeedPlan {
  const existingByKey = new Map(input.existingEndings.map((ending) => [vnEndingKey(ending), ending]));
  const taken = new Set(existingByKey.keys());
  const kept = new Set<string>();
  const create: IVnEndingSeedEnding[] = [];
  const update: IVnEndingSeedUpdate[] = [];
  const skipped: IVnEndingSeedPlan['skipped'] = [];
  const vnIds = new Set<string>();

  for (const { line, record } of input.records) {
    const skip = (reason: VnEndingSeedSkipReason) =>
      skipped.push({ line, mediaId: record?.mediaId ?? null, name: record?.name ?? null, reason });
    if (!record) {
      skip('invalid');
      continue;
    }
    vnIds.add(record.mediaId);

    const ending: IVnEndingSeedEnding = {
      mediaId: record.mediaId,
      characterId: record.characterId,
      route: record.characterId
        ? (input.routes.get(vnEndingCharacterKey(record.mediaId, record.characterId)) ?? null)
        : null,
      name: record.name,
      normalizedName: normalizeVnRouteName(record.name),
      kind: record.kind,
      order: record.order,
      spoiler: VN_ENDING_DEFAULT_SPOILER,
      source: 'guide',
    };

    if (record.support < input.minSupport) {
      skip('support');
    } else if (!input.existingVnIds.has(record.mediaId)) {
      skip('vnNotFound');
    } else if (
      record.characterId &&
      !input.characters.get(record.mediaId)?.has(record.characterId)
    ) {
      skip('characterNotFound');
    } else if (taken.has(vnEndingKey(ending))) {
      const existing = existingByKey.get(vnEndingKey(ending));
      const changed =
        existing?.id &&
        existing.source === 'guide' &&
        !kept.has(existing.id) &&
        (existing.kind !== ending.kind ||
          existing.order !== ending.order ||
          (existing.route ?? null) !== ending.route);
      if (existing?.id) kept.add(existing.id);
      if (changed && existing.id) {
        update.push({ id: existing.id, kind: ending.kind, order: ending.order, route: ending.route });
      } else {
        skip('duplicate');
      }
    } else {
      taken.add(vnEndingKey(ending));
      create.push(ending);
    }
  }

  const skippedByReason = countBy(VN_ENDING_SEED_SKIP_REASONS);
  for (const entry of skipped) skippedByReason[entry.reason] += 1;
  const createdByKind = countBy(VN_ENDING_KINDS);
  for (const ending of create) createdByKind[ending.kind] += 1;

  const prune = input.existingEndings.flatMap((ending) =>
    ending.id && ending.source === 'guide' && !kept.has(ending.id) ? [ending.id] : []
  );

  return { create, update, prune, skipped, skippedByReason, createdByKind, vnCount: vnIds.size };
}

export interface IVnEndingView {
  _id: string;
  name: string;
  kind: VnEndingKind;
  order: number;
  spoiler: number;
  route: string | null;
  /** Median characters of the users who logged the ending */
  charStats: { median: number; readers: number } | null;
  /** Characters that the viewer logged for the ending, private logs included */
  myChars: number;
}

export interface IVnEndingGroup {
  /** Null for the endings of the whole VN */
  characterId: string | null;
  counts: Record<VnEndingKind, number>;
  endings: IVnEndingView[];
}

export interface IVnEndingProposalView {
  _id: string;
  characterId: string | null;
  name: string;
  kind: VnEndingKind;
  spoiler: number;
  createdAt: string;
  proposedBy: { username: string; displayName?: string | null } | null;
  mine: boolean;
}

export interface IVnEndingsResponse {
  groups: IVnEndingGroup[];
  total: number;
  /** Pending proposals: all of them for moderators, only their own for other users */
  pending?: IVnEndingProposalView[];
  canModerate?: boolean;
}

/**
 * Group endings by character, with the count of each kind.
 * Character groups keep the order of their first ending. The group without a character goes last.
 */
export function groupVnEndings(
  endings: readonly {
    _id: { toString(): string };
    characterId: string | null;
    route?: { toString(): string } | null;
    name: string;
    kind: VnEndingKind;
    order: number;
    spoiler: number;
  }[],
  charStats: ReadonlyMap<string, { median: number; readers: number }> = new Map(),
  myChars: ReadonlyMap<string, number> = new Map()
): IVnEndingsResponse {
  const groups = new Map<string, IVnEndingGroup>();
  for (const ending of endings) {
    const key = ending.characterId ?? '';
    let group = groups.get(key);
    if (!group) {
      group = { characterId: ending.characterId, counts: countBy(VN_ENDING_KINDS), endings: [] };
      groups.set(key, group);
    }
    group.counts[ending.kind] += 1;
    group.endings.push({
      _id: ending._id.toString(),
      name: ending.name,
      kind: ending.kind,
      order: ending.order,
      spoiler: ending.spoiler,
      route: ending.route ? ending.route.toString() : null,
      charStats: charStats.get(ending._id.toString()) ?? null,
      myChars: myChars.get(ending._id.toString()) ?? 0,
    });
  }

  const list = [...groups.values()];
  for (const group of list) {
    group.endings.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  }
  list.sort((a, b) => Number(a.characterId === null) - Number(b.characterId === null));
  return { groups: list, total: endings.length };
}
