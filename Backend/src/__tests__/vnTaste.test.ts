import { describe, expect, it } from 'vitest';
import {
  addTagVote,
  buildTasteProfile,
  historyWeight,
  isTasteTag,
  rarityWeights,
  scoreTasteCandidate,
  vnTagsFromVotes,
  type TagInfo,
  type TagVoteTotal,
  type VnTasteFeatures,
} from '../services/vnTaste.js';

const vote = (vid: string, tag: string, value: number, extra: Partial<Record<'spoiler' | 'ignore' | 'lie', string>> = {}) => ({
  vid,
  tag,
  vote: String(value),
  spoiler: extra.spoiler ?? '0',
  ignore: extra.ignore ?? 'f',
  lie: extra.lie ?? 'f',
});

const tags = new Map<string, TagInfo>([
  ['g1', { name: 'Time Loop', cat: 'cont', applicable: true }],
  ['g2', { name: 'ADV', cat: 'tech', applicable: true }],
  ['g3', { name: 'Sex in Public', cat: 'ero', applicable: true }],
  ['g4', { name: 'Twist Ending', cat: 'cont', applicable: true }],
  ['g5', { name: 'Meta Tag', cat: 'cont', applicable: false }],
]);

describe('tag votes', () => {
  it('keeps taste tags with a high average and no spoilers or lies', () => {
    const totals = new Map<string, TagVoteTotal>();
    for (const row of [
      vote('v1', 'g1', 3),
      vote('v1', 'g1', 2),
      vote('v1', 'g1', -3, { ignore: 't' }),
      vote('v1', 'g2', 3),
      vote('v1', 'g3', 3),
      vote('v1', 'g4', 3, { spoiler: '2' }),
      vote('v1', 'g5', 3),
      vote('v2', 'g1', 1),
      vote('v3', 'g1', 3),
    ]) {
      addTagVote(totals, row);
    }
    const byVn = vnTagsFromVotes(totals, tags, new Set(['v1', 'v2']));
    expect(byVn.get('v1')).toEqual([{ id: 'g1', name: 'Time Loop', w: 0.83 }]);
    expect(byVn.has('v2')).toBe(false);
    expect(byVn.has('v3')).toBe(false);
  });

  it('excludes the format tags of NOT_A_TASTE and sexual tags', () => {
    expect(isTasteTag(tags.get('g1'))).toBe(true);
    expect(isTasteTag(tags.get('g2'))).toBe(false);
    expect(isTasteTag(tags.get('g3'))).toBe(false);
  });
});

const vn = (patch: Partial<VnTasteFeatures>): VnTasteFeatures => ({
  tags: [],
  writers: [],
  directors: [],
  seiyuu: [],
  developers: [],
  ...patch,
});

describe('taste scoring', () => {
  const loop = { id: 'g1', name: 'Time Loop', w: 1 };
  const school = { id: 'g9', name: 'School', w: 1 };
  const writer = { id: 's1', name: 'Writer A', w: 1 };
  const pool = [
    vn({ tags: [school] }),
    vn({ tags: [school] }),
    vn({ tags: [school, loop] }),
    vn({ tags: [school], writers: [writer] }),
  ];

  it('weights rare features above common ones', () => {
    const { idf } = rarityWeights(pool);
    expect(idf.get('tag:g1')!).toBeGreaterThan(idf.get('tag:g9')!);
  });

  it('ranks a shared writer and a rare tag first and names them', () => {
    const { idf } = rarityWeights(pool);
    const profile = buildTasteProfile([{ features: vn({ tags: [loop, school], writers: [writer] }), minutes: 600 }], idf, 1);
    const sameWriter = scoreTasteCandidate(profile, vn({ tags: [school], writers: [writer] }), idf, 1);
    const onlySchool = scoreTasteCandidate(profile, vn({ tags: [school] }), idf, 1);
    const nothing = scoreTasteCandidate(profile, vn({ tags: [{ id: 'g7', name: 'Mecha', w: 1 }] }), idf, 1);
    expect(sameWriter.score).toBeGreaterThan(onlySchool.score);
    expect(sameWriter.reasons[0]).toEqual({ kind: 'writer', name: 'Writer A' });
    expect(nothing).toEqual({ score: 0, reasons: [] });
  });

  it('gives longer reads more weight with diminishing returns', () => {
    expect(historyWeight(0)).toBe(0.5);
    expect(historyWeight(60 * 40)).toBeGreaterThan(historyWeight(60 * 4));
    expect(historyWeight(60 * 40) / historyWeight(60 * 4)).toBeLessThan(10);
  });
});
