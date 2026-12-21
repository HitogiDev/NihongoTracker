import { describe, expect, it } from 'vitest';
import {
  IVnGuideSeedPlanInput,
  IVnGuideSeedRecord,
  parseVnGuideSeedRecord,
  planVnGuideSeed,
  vnGuideRouteKey,
  vnGuideSeedOperation,
} from '../services/vnGuideSeed.js';

const raw = {
  guideId: 'f2443ae37c853513',
  mediaId: 'v17823',
  title: 'ワガママハイスペック',
  source: {
    key: 'sagaoz',
    siteName: 'SAGAO.Z',
    homepage: 'https://sagaoz.net/',
    url: 'https://sagaoz.net/guide.html',
    platform: 'pc',
  },
  quality: 'good',
  summary: { routes: 1, choices: 1, endings: 1, saves: 1, scenes: 0 },
  routes: [
    {
      id: 'b6307d88b59b',
      order: 1,
      name: 'アーシェルート',
      characterId: 'c37365',
      vndbRole: 'primary',
      startFrom: '01',
      endings: ['アーシェEND'],
      steps: [
        { id: '77f705e3bbce', type: 'choice', text: '返す。', checkable: true },
        { id: '3172684eecd7', type: 'save', save: '02', checkable: false },
      ],
    },
  ],
};

function record(overrides: Record<string, unknown> = {}): IVnGuideSeedRecord {
  const parsed = parseVnGuideSeedRecord({ ...raw, ...overrides });
  if (!parsed) throw new Error('The test record is not valid');
  return parsed;
}

function plan(
  records: (IVnGuideSeedRecord | null)[],
  overrides: Partial<IVnGuideSeedPlanInput> = {}
) {
  return planVnGuideSeed({
    records,
    sources: ['sagaoz'],
    quality: 'good',
    existingVnIds: new Set(['v17823']),
    existingGuideIds: new Set(),
    routes: new Map(),
    ...overrides,
  });
}

describe('parseVnGuideSeedRecord', () => {
  it('keeps the step fields and IDs', () => {
    expect(record().routes[0].steps).toEqual(raw.routes[0].steps);
  });

  it('rejects a guide without a link to its source', () => {
    const source = { ...raw.source, url: '' };
    expect(parseVnGuideSeedRecord({ ...raw, source })).toBeNull();
    source.url = 'ftp://sagaoz.net/guide.html';
    expect(parseVnGuideSeedRecord({ ...raw, source })).toBeNull();
  });

  it('rejects an unknown step type', () => {
    const routes = [{ ...raw.routes[0], steps: [{ id: 'a', type: 'other' }] }];
    expect(parseVnGuideSeedRecord({ ...raw, routes })).toBeNull();
  });
});

describe('planVnGuideSeed', () => {
  it('imports nothing without sources', () => {
    const result = plan([record()], { sources: [] });
    expect(result.create).toEqual([]);
    expect(result.update).toEqual([]);
    expect(result.skipped.source).toBe(1);
  });

  it('imports only the named sources', () => {
    const other = record({
      guideId: 'other',
      source: { ...raw.source, key: 'seiya-saiga' },
    });
    const result = plan([record(), other]);
    expect(result.create.map((guide) => guide.guideId)).toEqual([raw.guideId]);
    expect(result.skipped.source).toBe(1);
  });

  it('leaves out partial guides unless the operator asks for them', () => {
    const partial = record({ quality: 'partial' });
    expect(plan([partial]).skipped.quality).toBe(1);
    expect(plan([partial, record({ guideId: 'b' })], { quality: 'partial' }).create).toHaveLength(2);
  });

  it('skips VNs that the site does not have, repeated guides, and invalid lines', () => {
    const result = plan([record(), record(), record({ guideId: 'b', mediaId: 'v1' }), null]);
    expect(result.create).toHaveLength(1);
    expect(result.skipped).toMatchObject({ duplicate: 1, vnNotFound: 1, invalid: 1 });
  });

  it('links a route by VN and character', () => {
    const routes = new Map([[vnGuideRouteKey('v17823', 'c37365'), 'route-id']]);
    const linked = plan([record()], { routes });
    expect(linked.create[0].routes[0].vnRoute).toBe('route-id');
    expect(linked.linkedRoutes).toBe(1);

    const otherVn = new Map([[vnGuideRouteKey('v4', 'c37365'), 'route-id']]);
    expect(plan([record()], { routes: otherVn }).create[0].routes[0].vnRoute).toBeNull();
  });

  it('updates an existing guide', () => {
    const result = plan([record()], { existingGuideIds: new Set([raw.guideId]) });
    expect(result.create).toEqual([]);
    expect(result.update).toHaveLength(1);
  });
});

describe('vnGuideSeedOperation', () => {
  it('replaces the content but sets hidden only on insert', () => {
    const { updateOne } = vnGuideSeedOperation(plan([record()]).create[0]);
    expect(updateOne.filter).toEqual({ guideId: raw.guideId });
    expect(updateOne.upsert).toBe(true);
    expect(updateOne.update.$set).toHaveProperty('routes');
    expect(updateOne.update.$set).not.toHaveProperty('hidden');
    expect(updateOne.update.$setOnInsert.hidden).toBe(false);
  });
});
