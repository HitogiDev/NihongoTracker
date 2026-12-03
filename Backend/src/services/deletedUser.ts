import { Types } from 'mongoose';

/** The name shown for content whose author no longer exists. */
export const DELETED_USERNAME = 'deleted';

/** Usernames that nobody can register or change to. */
const RESERVED_USERNAMES = new Set([DELETED_USERNAME]);

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username.trim().toLowerCase());
}

/**
 * The actor of an activity whose author was removed from the database.
 * Populate returns null for that reference, so feeds use this placeholder.
 */
export function deletedActor() {
  return {
    _id: new Types.ObjectId('000000000000000000000000'),
    username: DELETED_USERNAME,
    deleted: true as const,
  };
}
