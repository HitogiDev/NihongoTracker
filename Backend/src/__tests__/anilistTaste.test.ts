import { describe, expect, it } from 'vitest';
import {
  ANILIST_GENRE_WEIGHT,
  anilistRating,
  anilistTasteFeatures,
  normalizeStaffRole,
  type AnilistTasteMedia,
  type AnilistTasteTag,
} from '../services/anilistTaste.js';

const tag = (id: number, name: string, rank: number, patch: Partial<AnilistTasteTag> = {}): AnilistTasteTag => ({
  id,
  name,
  rank,
  category: 'Theme-Drama',
  isMediaSpoiler: false,
  isGeneralSpoiler: false,
  isAdult: false,
  ...patch,
});

const staff = (id: number, name: string, role: string) => ({ role, node: { id, name: { full: name } } });

const media = (patch: Partial<AnilistTasteMedia> = {}): AnilistTasteMedia => ({
  id: 1,
  genres: [],
  tags: [],
  staff: { edges: [] },
  studios: { nodes: [] },
  popularity: 1000,
  averageScore: 80,
  ...patch,
});

describe('anilistTasteFeatures', () => {
  it('keeps ranked tags and leaves out spoilers, adult tags, and sexual content', () => {
    const features = anilistTasteFeatures(
      media({
        tags: [
          tag(1, 'Time Loop', 90),
          tag(2, 'Tragedy', 95, { isMediaSpoiler: true }),
          tag(3, 'Twist', 80, { isGeneralSpoiler: true }),
          tag(4, 'Nudity', 90, { category: 'Sexual Content' }),
          tag(5, 'Adult tag', 90, { isAdult: true }),
          tag(6, 'Weak tag', 40),
          tag(7, 'School', 70),
        ],
        genres: ['Drama', 'Hentai'],
      })
    );
    expect(features.tags).toEqual([
      { id: 'at1', name: 'Time Loop', w: 0.9 },
      { id: 'at7', name: 'School', w: 0.7 },
      { id: 'ag:Drama', name: 'Drama', w: ANILIST_GENRE_WEIGHT },
    ]);
  });

  it('maps writer and director roles, and animation studios', () => {
    const features = anilistTasteFeatures(
      media({
        staff: {
          edges: [
            staff(10, 'Creator', 'Original Creator'),
            staff(11, 'Scripter', 'Script (eps 1-3)'),
            staff(11, 'Scripter', 'Script (eps 4-6)'),
            staff(12, 'Chief', 'Director'),
            staff(13, 'Episode', 'Episode Director (ep 2)'),
            staff(14, 'Artist', 'Character Design'),
          ],
        },
        studios: {
          nodes: [
            { id: 20, name: 'Studio A', isAnimationStudio: true },
            { id: 21, name: 'Producer B', isAnimationStudio: false },
          ],
        },
      })
    );
    expect(features.writers.map((item) => item.id)).toEqual(['as10', 'as11']);
    expect(features.directors).toEqual([{ id: 'as12', name: 'Chief', w: 1 }]);
    expect(features.developers).toEqual([{ id: 'ast20', name: 'Studio A', w: 1 }]);
    expect(features.seiyuu).toEqual([]);
  });

  it('accepts missing fields', () => {
    expect(anilistTasteFeatures(media({ genres: null, tags: null, staff: null, studios: null }))).toEqual({
      tags: [],
      writers: [],
      directors: [],
      seiyuu: [],
      developers: [],
    });
  });
});

describe('helpers', () => {
  it('normalizes staff roles', () => {
    expect(normalizeStaffRole('Story ')).toBe('Story');
    expect(normalizeStaffRole('Script (eps 1-3)')).toBe('Script');
  });

  it('treats a zero score as unknown', () => {
    expect(anilistRating(0)).toBeNull();
    expect(anilistRating(null)).toBeNull();
    expect(anilistRating(82)).toBe(82);
  });
});
