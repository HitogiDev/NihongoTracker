/** Must match `DISPLAY_NAME_MAX_LENGTH` in `Backend/src/services/displayName.ts`. */
export const DISPLAY_NAME_MAX_LENGTH = 32;

interface NamedUser {
  username?: string | null;
  displayName?: string | null;
}

/**
 * The name to show for a user: the display name when set, otherwise the username.
 * Profile links, mentions, and other identifiers keep using the username.
 */
export function displayNameOf(user: NamedUser | null | undefined): string {
  return user?.displayName?.trim() || user?.username || '';
}

/** True when the user has a display name that differs from the username. */
export function hasDisplayName(user: NamedUser | null | undefined): boolean {
  const name = user?.displayName?.trim();
  return Boolean(name && name !== user?.username);
}

/** Count code points, as the server does, so 𠮷 counts as one character. */
export function displayNameLength(value: string): number {
  return [...value.trim()].length;
}
