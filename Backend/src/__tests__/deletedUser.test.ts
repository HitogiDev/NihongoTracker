import { describe, expect, it } from 'vitest';
import {
  DELETED_USERNAME,
  deletedActor,
  isReservedUsername,
} from '../services/deletedUser.js';

describe('deleted user placeholder', () => {
  it('reserves the deleted username in any letter case', () => {
    expect(isReservedUsername('deleted')).toBe(true);
    expect(isReservedUsername('Deleted')).toBe(true);
    expect(isReservedUsername(' DELETED ')).toBe(true);
    expect(isReservedUsername('deleted_user')).toBe(false);
  });

  it('builds an actor that the feed can render without a user document', () => {
    const actor = deletedActor();
    expect(actor.username).toBe(DELETED_USERNAME);
    expect(actor.deleted).toBe(true);
    expect(actor._id.toString()).toHaveLength(24);
  });
});
