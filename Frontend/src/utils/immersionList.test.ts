import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickRandomMedia } from './immersionList.ts';

type Status = 'planning' | 'in_progress' | 'paused' | 'dropped' | 'completed' | null;
const item = (contentId: string, mediaStatus: Status = null, extra: { type?: 'vn' | 'video'; isCompleted?: boolean } = {}) => ({
  type: extra.type ?? ('vn' as const),
  contentId,
  mediaStatus,
  isCompleted: extra.isCompleted ?? false,
});

describe('pickRandomMedia', () => {
  const list = [item('a', 'planning'), item('b', 'in_progress'), item('c', 'dropped'), item('d', 'paused'), item('e')];
  const done = item('f', null, { isCompleted: true });
  const channel = item('g', null, { type: 'video' });

  it('draws only from the scope', () => {
    assert.equal(pickRandomMedia(list, 'planning', null, () => 0.99)?.contentId, 'a');
    const backlog = new Set([0, 0.3, 0.6, 0.99].map((r) => pickRandomMedia([...list, done, channel], 'backlog', null, () => r)?.contentId));
    assert.deepEqual(backlog, new Set(['a', 'b', 'd', 'e']));
  });

  it('counts logged titles without a status as backlog', () => {
    assert.equal(pickRandomMedia([item('e'), done], 'backlog', null, () => 0.99)?.contentId, 'e');
    assert.equal(pickRandomMedia([item('e')], 'planning'), null);
  });

  it('changes the title on a new pick when it can', () => {
    assert.equal(pickRandomMedia(list, 'backlog', 'vn:a', () => 0)?.contentId, 'b');
    assert.equal(pickRandomMedia(list, 'planning', 'vn:a', () => 0)?.contentId, 'a');
  });

  it('returns null for an empty scope', () => {
    assert.equal(pickRandomMedia([item('c', 'dropped'), done, channel], 'backlog'), null);
  });
});
