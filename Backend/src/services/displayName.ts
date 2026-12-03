import { apiError } from '../i18n/errorCodes.js';

/** The longest display name, counted in Unicode code points. */
export const DISPLAY_NAME_MAX_LENGTH = 32;

/**
 * Validate a display name, such as ひとぎ, and return the value to store.
 * The display name is free text and is not unique. Profile links and mentions keep using the username.
 * Control and format characters are removed, because they can hide text or reverse its direction.
 * The zero width joiner stays, because emoji sequences need it.
 * An empty value returns null, which removes the display name.
 */
export function normalizeDisplayName(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw apiError('user.displayNameInvalid', 400, 'Invalid display name');
  }
  const cleaned = value
    .normalize('NFC')
    .replace(/\s+/gu, ' ')
    .replace(/(?!‍)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!cleaned) return null;
  if ([...cleaned].length > DISPLAY_NAME_MAX_LENGTH) {
    throw apiError(
      'user.displayNameTooLong',
      400,
      `Display name must be ${DISPLAY_NAME_MAX_LENGTH} characters or less`
    );
  }
  return cleaned;
}
