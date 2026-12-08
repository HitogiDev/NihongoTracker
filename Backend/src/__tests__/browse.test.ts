import { describe, expect, it } from 'vitest';
import {
  BROWSE_MAX_LIMIT,
  mediaYear,
  parseBrowseGenres,
  parseBrowseJiten,
  parseBrowseLimit,
  parseBrowseSort,
  parseBrowseTypes,
  parseBrowseYear,
  weightedRating,
} from '../services/browse.service.js';

describe('browse parameter parsing', () => {
  it('keeps only valid, unique media types', () => {
    expect(parseBrowseTypes('vn, anime,video,vn,bogus')).toEqual(['vn', 'anime']);
    expect(parseBrowseTypes(undefined)).toEqual([]);
  });

  it('limits genres to five unique values', () => {
    expect(parseBrowseGenres('a,b,a,c,d,e,f')).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('rejects years outside the supported range', () => {
    expect(parseBrowseYear('2020')).toBe(2020);
    expect(parseBrowseYear('1800')).toBeUndefined();
    expect(parseBrowseYear('abc')).toBeUndefined();
  });

  it('clamps Jiten bounds to the 0-5 scale', () => {
    expect(parseBrowseJiten('7')).toBe(5);
    expect(parseBrowseJiten('-1')).toBe(0);
    expect(parseBrowseJiten('')).toBeUndefined();
  });

  it('uses relevance only for searches', () => {
    expect(parseBrowseSort(undefined, true)).toBe('relevance');
    expect(parseBrowseSort(undefined, false)).toBe('popular');
    expect(parseBrowseSort('relevance', false)).toBe('popular');
    expect(parseBrowseSort('trending', false)).toBe('trending');
  });

  it('caps the page size', () => {
    expect(parseBrowseLimit('1000')).toBe(BROWSE_MAX_LIMIT);
    expect(parseBrowseLimit('0')).toBe(24);
  });
});

describe('weightedRating', () => {
  it('ranks many good reviews above one perfect review', () => {
    const single = weightedRating(5, 1, 3.5);
    const many = weightedRating(4.5, 20, 3.5);
    expect(many).toBeGreaterThan(single);
  });
});

describe('mediaYear', () => {
  it('reads the year from each media shape', () => {
    expect(mediaYear({ airingStartDate: new Date('2024-04-01T00:00:00Z') })).toBe(2024);
    expect(mediaYear({ releaseYear: 2009 })).toBe(2009);
    expect(mediaYear({ publishedDate: '2015-06' })).toBe(2015);
    expect(mediaYear({})).toBeNull();
  });
});
