import { TASTE_MAX_TAGS } from './vndbFilterPolicy.js';
import type { TasteFeature, VnTasteFeatures } from './vnTaste.js';

/**
 * Taste features of anime, manga, and light novels from AniList, for "For
 * you" recommendations. Everything here is pure so it has unit tests.
 * Feature IDs have an "a" prefix, so they never match VNDB IDs.
 */

export const ANILIST_TASTE_TYPES = ['anime', 'manga', 'light-novel'] as const;
export type AnilistTasteType = (typeof ANILIST_TASTE_TYPES)[number];

/** A tag needs this AniList rank (0 to 100) to describe a title. */
export const ANILIST_TASTE_MIN_TAG_RANK = 60;
/** Genres are broad, so they count less than a tag with a high rank. */
export const ANILIST_GENRE_WEIGHT = 0.6;
/** A title needs this many AniList list entries to be recommended. */
export const ANILIST_TASTE_MIN_POPULARITY = 500;

const EXCLUDED_TAG_CATEGORIES = new Set(['Sexual Content']);
const EXCLUDED_GENRES = new Set(['Hentai']);
const WRITER_ROLES = new Set([
  'Original Creator',
  'Original Story',
  'Story',
  'Story & Art',
  'Series Composition',
  'Script',
]);
const DIRECTOR_ROLES = new Set(['Director', 'Chief Director']);

export interface AnilistTasteTag {
  id: number;
  name: string;
  rank: number | null;
  category: string | null;
  isMediaSpoiler: boolean | null;
  isGeneralSpoiler: boolean | null;
  isAdult: boolean | null;
}

/** The taste fields of one AniList media, as the GraphQL API returns them. */
export interface AnilistTasteMedia {
  id: number;
  genres: string[] | null;
  tags: AnilistTasteTag[] | null;
  staff: { edges: { role: string | null; node: { id: number; name: { full: string | null } } | null }[] | null } | null;
  studios: { nodes: { id: number; name: string; isAnimationStudio: boolean }[] | null } | null;
  popularity: number | null;
  averageScore: number | null;
}

/** "Script (eps 1-3)" becomes "Script". */
export function normalizeStaffRole(role: string): string {
  return role.replace(/\s*\([^)]*\)/g, '').trim();
}

function isTasteTag(tag: AnilistTasteTag): boolean {
  return (
    (tag.rank ?? 0) >= ANILIST_TASTE_MIN_TAG_RANK &&
    !tag.isMediaSpoiler &&
    !tag.isGeneralSpoiler &&
    !tag.isAdult &&
    !EXCLUDED_TAG_CATEGORIES.has(tag.category ?? '')
  );
}

function staffWithRoles(media: AnilistTasteMedia, roles: Set<string>): TasteFeature[] {
  const seen = new Map<string, TasteFeature>();
  for (const edge of media.staff?.edges ?? []) {
    const node = edge.node;
    if (!node || !edge.role || !node.name.full) continue;
    if (!roles.has(normalizeStaffRole(edge.role))) continue;
    const id = `as${node.id}`;
    if (!seen.has(id)) seen.set(id, { id, name: node.name.full, w: 1 });
  }
  return [...seen.values()];
}

/**
 * The taste features of one AniList media. Tags without enough rank,
 * spoiler tags, and adult tags are left out, so a reason never spoils the story.
 * AniList does not give voice actors in page queries, so `seiyuu` is empty.
 */
export function anilistTasteFeatures(media: AnilistTasteMedia): VnTasteFeatures {
  const tags: TasteFeature[] = (media.tags ?? [])
    .filter(isTasteTag)
    .map((tag) => ({ id: `at${tag.id}`, name: tag.name, w: Math.round(tag.rank ?? 0) / 100 }))
    .sort((a, b) => b.w - a.w || a.id.localeCompare(b.id))
    .slice(0, TASTE_MAX_TAGS);
  for (const genre of media.genres ?? []) {
    if (EXCLUDED_GENRES.has(genre)) continue;
    tags.push({ id: `ag:${genre}`, name: genre, w: ANILIST_GENRE_WEIGHT });
  }
  const developers = (media.studios?.nodes ?? [])
    .filter((studio) => studio.isAnimationStudio)
    .map((studio) => ({ id: `ast${studio.id}`, name: studio.name, w: 1 }));
  return {
    tags,
    writers: staffWithRoles(media, WRITER_ROLES),
    directors: staffWithRoles(media, DIRECTOR_ROLES),
    seiyuu: [],
    developers,
  };
}

/** AniList scores go from 0 to 100. Zero means no score. */
export function anilistRating(averageScore: number | null): number | null {
  return averageScore && averageScore > 0 ? averageScore : null;
}

export function isAnilistTasteType(value: unknown): value is AnilistTasteType {
  return typeof value === 'string' && (ANILIST_TASTE_TYPES as readonly string[]).includes(value);
}
