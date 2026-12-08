import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickRandomMedia } from './immersionList.ts';

const item = (contentId: string, mediaStatus?: 'planning' | 'in_progress' | 'paused' | 'dropped' | 'completed') => ({
  type: 'vn' as const,
  contentId,
  mediaStatus,
  isCompleted: false,
});

describe('pickRandomMedia', () => {
  const list = [item('a', 'planning'), item('b', 'in_progress'), item('c', 'dropped'), item('d', 'paused'), item('e')];

  it('draws only from the scope', () => {
    assert.equal(pickRandomMedia(list, 'planning', null, () => 0.99)?.contentId, 'a');
    const backlog = new Set([0, 0.4, 0.99].map((r) => pickRandomMedia(list, 'backlog', null, () => r)?.contentId));
    assert.deepEqual(backlog, new Set(['a', 'b', 'd']));
  });

  it('changes the title on a new pick when it can', () => {
    assert.equal(pickRandomMedia(list, 'backlog', 'vn:a', () => 0)?.contentId, 'b');
    assert.equal(pickRandomMedia(list, 'planning', 'vn:a', () => 0)?.contentId, 'a');
  });

  it('returns null for an empty scope', () => {
    assert.equal(pickRandomMedia([item('c', 'dropped')], 'backlog'), null);
  });
});
