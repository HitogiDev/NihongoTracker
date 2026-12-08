import {
  NOT_A_TASTE,
  TASTE_MAX_TAGS,
  TASTE_MIN_TAG_SCORE,
  TASTE_TAG_CATEGORIES,
} from './vndbFilterPolicy.js';

/**
 * Taste features of VNs from the VNDB dump, and the scoring of "For you"
 * recommendations. Everything here is pure so it has unit tests.
 */

export type TasteKind = 'tag' | 'writer' | 'director' | 'seiyuu' | 'developer';

export interface TasteFeature {
  /** VNDB ID: "g12" for a tag, "s34" for staff, "p56" for a producer. */
  id: string;
  name: string;
  /** Strength from 0 to 1. Tags use their average vote, people and studios use 1. */
  w: number;
}

export interface VnTasteFeatures {
  tags: TasteFeature[];
  writers: TasteFeature[];
  directors: TasteFeature[];
  seiyuu: TasteFeature[];
  developers: TasteFeature[];
}

export interface TagInfo {
  name: string;
  cat: string;
  applicable: boolean;
}

/** Sum of the votes on one tag of one VN. */
export interface TagVoteTotal {
  sum: number;
  count: number;
  spoiler: number;
  lies: number;
}

/**
 * Adds one `tags_vn` row. Ignored votes do not count. The key is
 * `<vid>|<tag>`.
 */
export function addTagVote(
  totals: Map<string, TagVoteTotal>,
  row: { tag: string | null; vid: string | null; vote: string | null; spoiler: string | null; ignore: string | null; lie: string | null }
): void {
  if (!row.tag || !row.vid || row.ignore === 't') return;
  const vote = Number(row.vote);
  if (!Number.isFinite(vote) || vote === 0) return;
  const key = `${row.vid}|${row.tag}`;
  const total = totals.get(key) ?? { sum: 0, count: 0, spoiler: 0, lies: 0 };
  total.sum += vote;
  total.count += 1;
  total.spoiler += Number(row.spoiler) || 0;
  if (row.lie === 't') total.lies += 1;
  totals.set(key, total);
}

/** Whether a tag can describe taste. */
export function isTasteTag(info: TagInfo | undefined): info is TagInfo {
  return Boolean(
    info &&
      info.applicable &&
      (TASTE_TAG_CATEGORIES as readonly string[]).includes(info.cat) &&
      !NOT_A_TASTE.has(info.name.trim().toLowerCase())
  );
}

/**
 * The taste tags of each VN from the vote totals, best first. A tag needs
 * an average of `TASTE_MIN_TAG_SCORE`. Tags that are mostly lies or major
 * spoilers are left out, so a reason never spoils the story.
 */
export function vnTagsFromVotes(
  totals: Map<string, TagVoteTotal>,
  tags: Map<string, TagInfo>,
  allowedVnIds: Set<string>
): Map<string, TasteFeature[]> {
  const byVn = new Map<string, TasteFeature[]>();
  for (const [key, total] of totals) {
    const [vid, tagId] = key.split('|');
    if (!allowedVnIds.has(vid)) continue;
    const info = tags.get(tagId);
    if (!isTasteTag(info)) continue;
    const score = total.sum / total.count;
    if (score < TASTE_MIN_TAG_SCORE) continue;
    if (total.lies * 2 >= total.count) continue;
    if (total.spoiler / total.count >= 1.5) continue;
    const list = byVn.get(vid) ?? [];
    if (list.length === 0) byVn.set(vid, list);
    list.push({ id: tagId, name: info.name, w: Math.round((Math.min(score, 3) / 3) * 100) / 100 });
  }
  for (const [vid, list] of byVn) {
    list.sort((a, b) => b.w - a.w || a.id.localeCompare(b.id));
    byVn.set(vid, list.slice(0, TASTE_MAX_TAGS));
  }
  return byVn;
}

/** How much each kind counts. A shared writer says more than a shared tag. */
export const TASTE_KIND_WEIGHT: Record<TasteKind, number> = {
  tag: 1,
  writer: 2.5,
  director: 2,
  developer: 1.5,
  seiyuu: 0.5,
};

const KIND_FIELDS: [TasteKind, keyof VnTasteFeatures][] = [
  ['tag', 'tags'],
  ['writer', 'writers'],
  ['director', 'directors'],
  ['seiyuu', 'seiyuu'],
  ['developer', 'developers'],
];

const featureKey = (kind: TasteKind, id: string) => `${kind}:${id}`;

/** Each feature of a VN with its kind. */
export function* featuresOf(vn: VnTasteFeatures): Generator<[string, TasteKind, TasteFeature]> {
  for (const [kind, field] of KIND_FIELDS) {
    for (const feature of vn[field] ?? []) yield [featureKey(kind, feature.id), kind, feature];
  }
}

/**
 * Rarity of each feature in a pool of VNs: `ln((N + 1) / (df + 1)) + 0.5`.
 * Rare tags count more than tags that most VNs have.
 */
export function rarityWeights(pool: Iterable<VnTasteFeatures>): { idf: Map<string, number>; size: number } {
  const df = new Map<string, number>();
  let size = 0;
  for (const vn of pool) {
    size += 1;
    for (const [key] of featuresOf(vn)) df.set(key, (df.get(key) ?? 0) + 1);
  }
  const idf = new Map<string, number>();
  for (const [key, count] of df) idf.set(key, Math.log((size + 1) / (count + 1)) + 0.5);
  return { idf, size };
}

/** The weight of a VN in the profile: more hours count more, with diminishing returns. */
export function historyWeight(minutes: number): number {
  return Math.max(0.5, Math.log1p(Math.max(0, minutes) / 60));
}

export interface TasteProfile {
  weights: Map<string, number>;
  names: Map<string, { kind: TasteKind; name: string }>;
}

/** The user's taste: the features of the VNs they logged, weighted by time and rarity. */
export function buildTasteProfile(
  history: { features: VnTasteFeatures; minutes: number }[],
  idf: Map<string, number>,
  fallbackIdf: number
): TasteProfile {
  const weights = new Map<string, number>();
  const names = new Map<string, { kind: TasteKind; name: string }>();
  for (const { features, minutes } of history) {
    const weight = historyWeight(minutes);
    for (const [key, kind, feature] of featuresOf(features)) {
      const value = weight * feature.w * (idf.get(key) ?? fallbackIdf) * TASTE_KIND_WEIGHT[kind];
      weights.set(key, (weights.get(key) ?? 0) + value);
      names.set(key, { kind, name: feature.name });
    }
  }
  return { weights, names };
}

export interface TasteReason {
  kind: TasteKind;
  name: string;
}

/**
 * How well a VN matches a profile: cosine-like, so a VN with many tags does
 * not win only by having more of them. Returns the three features that
 * contribute most, as reasons.
 */
export function scoreTasteCandidate(
  profile: TasteProfile,
  candidate: VnTasteFeatures,
  idf: Map<string, number>,
  fallbackIdf: number
): { score: number; reasons: TasteReason[] } {
  let dot = 0;
  let norm = 0;
  const parts: { key: string; value: number }[] = [];
  for (const [key, kind, feature] of featuresOf(candidate)) {
    const x = feature.w * (idf.get(key) ?? fallbackIdf) * TASTE_KIND_WEIGHT[kind];
    norm += x * x;
    const p = profile.weights.get(key);
    if (p) {
      const value = p * x;
      dot += value;
      parts.push({ key, value });
    }
  }
  if (dot === 0 || norm === 0) return { score: 0, reasons: [] };
  parts.sort((a, b) => b.value - a.value);
  const reasons = parts.slice(0, 3).flatMap(({ key }) => {
    const known = profile.names.get(key);
    return known ? [{ kind: known.kind, name: known.name }] : [];
  });
  return { score: dot / Math.sqrt(norm), reasons };
}

/** A small preference for well-known titles when two match equally. */
export function popularityFactor(votes: number | null): number {
  return 1 + 0.04 * Math.log1p(Math.max(0, votes ?? 0));
}
