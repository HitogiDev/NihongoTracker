import { Types } from 'mongoose';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getVnGuide,
  listVnGuides,
  updateVnGuideProgress,
} from '../services/vnGuides.service.js';
import { parseVnGuideProgressChange } from '../services/vnGuides.js';
import { IUser, userRoles } from '../types.js';

const mocks = vi.hoisted(() => ({
  mediaFindOne: vi.fn(),
  guideFind: vi.fn(),
  guideFindOne: vi.fn(),
  progressFind: vi.fn(),
  progressFindOne: vi.fn(),
  progressUpdate: vi.fn(),
}));

vi.mock('../models/media.model.js', () => ({
  MediaBase: { findOne: mocks.mediaFindOne },
}));
vi.mock('../models/vnGuide.model.js', () => ({
  default: { find: mocks.guideFind, findOne: mocks.guideFindOne },
}));
vi.mock('../models/vnGuideProgress.model.js', () => ({
  default: {
    find: mocks.progressFind,
    findOne: mocks.progressFindOne,
    findOneAndUpdate: mocks.progressUpdate,
  },
}));

function chain<T>(value: T) {
  const query = {
    select: () => query,
    sort: () => query,
    lean: () => Promise.resolve(value),
  };
  return query;
}

type Stage = {
  $set: {
    checked: {
      $setUnion: [{ $setDifference: [unknown, { $literal: string[] }] }, { $literal: string[] }];
    };
  };
};

/** Apply the set operations of the pipeline, like MongoDB does. */
function applyPipeline(saved: string[], [stage]: Stage[]): string[] {
  const [difference, check] = stage.$set.checked.$setUnion;
  const uncheck = difference.$setDifference[1].$literal;
  const kept = saved.filter((id) => !uncheck.includes(id));
  return [...new Set([...kept, ...check.$literal])];
}

const guide = {
  guideId: 'g1',
  mediaId: 'v4',
  title: 'CLANNAD',
  source: { kind: 'imported', key: 'sagaoz' },
  quality: 'good',
  summary: {},
  hidden: false,
  routes: [
    {
      id: 'r1',
      name: '渚',
      vnRoute: null,
      steps: [
        { id: 'a', type: 'choice', checkable: true },
        { id: 'b', type: 'choice', checkable: true },
        { id: 'c', type: 'ending', checkable: true },
        { id: 's', type: 'save', checkable: false },
      ],
    },
  ],
};

const user = (overrides: Partial<IUser> = {}) =>
  ({ _id: new Types.ObjectId(), roles: [userRoles.user], ...overrides }) as IUser;
const hidesAdult = () =>
  user({ settings: { hideAdultFromSearch: true } as IUser['settings'] });

let saved: string[];

beforeEach(() => {
  vi.resetAllMocks();
  saved = [];
  mocks.mediaFindOne.mockReturnValue(chain({ isAdult: false }));
  mocks.guideFind.mockReturnValue(chain([guide]));
  mocks.guideFindOne.mockReturnValue(chain(guide));
  mocks.progressFind.mockReturnValue(chain([]));
  mocks.progressFindOne.mockReturnValue(chain(null));
  mocks.progressUpdate.mockImplementation((_filter, pipeline) => {
    saved = applyPipeline(saved, pipeline);
    return chain({ checked: saved });
  });
});

describe('parseVnGuideProgressChange', () => {
  const checkable = new Set(['a', 'b']);

  it('accepts checkable steps and removes repeated IDs', () => {
    expect(parseVnGuideProgressChange({ check: ['a', 'a'] }, checkable)).toEqual({
      check: ['a'],
      uncheck: [],
    });
  });

  it.each([
    ['an unknown step', { check: ['z'] }],
    ['a step that is not checkable', { uncheck: ['s'] }],
    ['a value that is not text', { check: [{ $gt: '' }] }],
    ['a value that is not a list', { check: 'a' }],
    ['one step in both lists', { check: ['a'], uncheck: ['a'] }],
    ['no body', undefined],
  ])('rejects %s', (_name, body) => {
    expect(parseVnGuideProgressChange(body, checkable)).toBeNull();
  });
});

describe('updateVnGuideProgress', () => {
  it('rejects steps that do not exist or are not checkable', async () => {
    for (const id of ['z', 's']) {
      await expect(
        updateVnGuideProgress('g1', user(), { check: [id] })
      ).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(mocks.progressUpdate).not.toHaveBeenCalled();
  });

  it('gives the same result when a change arrives twice', async () => {
    saved = ['b'];
    const change = { check: ['a'], uncheck: ['b'] };
    const first = await updateVnGuideProgress('g1', user(), change);
    const second = await updateVnGuideProgress('g1', user(), change);
    expect(first.checked).toEqual(['a']);
    expect(second.checked).toEqual(['a']);
  });

  it('updates again when another request created the progress first', async () => {
    mocks.progressUpdate.mockReturnValueOnce({
      lean: () => Promise.reject(Object.assign(new Error('duplicate'), { code: 11000 })),
    });
    const result = await updateVnGuideProgress('g1', user(), { check: ['a'] });
    expect(result.checked).toEqual(['a']);
  });
});

describe('guide reads', () => {
  it('ignores saved steps that the guide no longer has', async () => {
    mocks.progressFindOne.mockReturnValue(chain({ checked: ['a', 'old'] }));
    mocks.progressFind.mockReturnValue(chain([{ guideId: 'g1', checked: ['a', 'old'] }]));
    expect((await getVnGuide('g1', user())).checked).toEqual(['a']);
    expect((await listVnGuides('v4', user())).guides[0].progress).toBe(33);
  });

  it('gives no progress without a session', async () => {
    expect((await getVnGuide('g1')).checked).toBeNull();
    expect((await listVnGuides('v4')).guides[0].progress).toBeNull();
  });

  it('shows a hidden guide only to moderators', async () => {
    mocks.guideFindOne.mockReturnValue(chain({ ...guide, hidden: true }));
    await expect(getVnGuide('g1', user())).rejects.toMatchObject({ statusCode: 404 });
    const moderator = user({ roles: [userRoles.mod] });
    expect((await getVnGuide('g1', moderator)).hidden).toBe(true);

    await listVnGuides('v4', user());
    expect(mocks.guideFind).toHaveBeenLastCalledWith({ mediaId: 'v4', hidden: { $ne: true } });
  });

  it('gives no adult guides to users who hide adult content', async () => {
    mocks.mediaFindOne.mockReturnValue(chain({ isAdult: true }));
    expect((await listVnGuides('v4', hidesAdult())).guides).toEqual([]);
    await expect(getVnGuide('g1', hidesAdult())).rejects.toMatchObject({ statusCode: 403 });
    expect((await getVnGuide('g1', user())).isAdult).toBe(true);
  });
});
