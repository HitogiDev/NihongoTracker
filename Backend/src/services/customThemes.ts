import type { IPatreonData, IUserCustomTheme, IUserSettings } from '../types.js';

function hasActiveTier(patreon?: IPatreonData): boolean {
  return Boolean(
    patreon?.isActive &&
    (!patreon.manualTierExpiry || patreon.manualTierExpiry > new Date()),
  );
}

export function canManageCustomThemes(
  patreon?: IPatreonData,
  isAdmin = false,
): boolean {
  return isAdmin || Boolean(
    hasActiveTier(patreon) &&
    (patreon?.tier === 'enthusiast' || patreon?.tier === 'consumer'),
  );
}

export function canShowProfileTheme(
  patreon?: IPatreonData,
  isAdmin = false,
): boolean {
  return isAdmin || Boolean(hasActiveTier(patreon) && patreon?.tier === 'consumer');
}

// Keep this list aligned with the built-in themes in Frontend ThemeSwitcher.
export const PROFILE_BASE_THEMES = [
  'light',
  'dark',
  'winter',
  'cupcake',
  'bumblebee',
  'emerald',
  'corporate',
  'valentine',
  'garden',
  'cmyk',
  'retro',
  'forest',
  'synthwave',
  'halloween',
  'dracula',
  'night',
  'dim',
  'sunset',
  'abyss',
] as const;

// A built-in profile theme is stored as `builtin:<name>`.
// Custom theme IDs cannot contain a colon, so the two never collide.
const BASE_THEME_PREFIX = 'builtin:';

export function getProfileBaseTheme(
  profileThemeId: unknown,
): string | undefined {
  if (
    typeof profileThemeId !== 'string' ||
    !profileThemeId.startsWith(BASE_THEME_PREFIX)
  )
    return undefined;
  const name = profileThemeId.slice(BASE_THEME_PREFIX.length);
  return (PROFILE_BASE_THEMES as readonly string[]).includes(name)
    ? name
    : undefined;
}

export function isValidProfileThemeId(
  profileThemeId: unknown,
  themes: IUserCustomTheme[],
): boolean {
  if (profileThemeId === null) return true;
  if (typeof profileThemeId !== 'string') return false;
  return (
    getProfileBaseTheme(profileThemeId) !== undefined ||
    themes.some((theme) => theme.id === profileThemeId)
  );
}

const COLOR_KEYS = [
  'background',
  'foreground',
  'primary',
  'secondary',
  'accent',
] as const;

export function getSavedCustomThemes(
  settings?: IUserSettings,
): IUserCustomTheme[] {
  const saved = settings?.customThemes ?? [];
  if (saved.length) {
    return saved.map(
      ({ id, name, background, foreground, primary, secondary, accent }) => ({
        id,
        name,
        background,
        foreground,
        primary,
        secondary,
        accent,
      }),
    );
  }
  const legacy = settings?.customTheme;
  return legacy
    ? [
        {
          id: 'legacy',
          name: 'My theme',
          background: legacy.background,
          foreground: legacy.foreground,
          primary: legacy.primary,
          secondary: legacy.secondary,
          accent: legacy.accent,
        },
      ]
    : [];
}

export function parseCustomThemes(value: unknown): IUserCustomTheme[] | null {
  if (!Array.isArray(value) || value.length > 10) return null;
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const result: IUserCustomTheme[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const data = item as Record<string, unknown>;
    if (
      Object.keys(data).length !== 7 ||
      typeof data.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(data.id) ||
      typeof data.name !== 'string'
    )
      return null;
    const name = data.name.trim();
    if (
      !name ||
      name.length > 40 ||
      seenIds.has(data.id) ||
      seenNames.has(name.toLowerCase()) ||
      !COLOR_KEYS.every(
        (key) =>
          typeof data[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(data[key]),
      )
    )
      return null;
    seenIds.add(data.id);
    seenNames.add(name.toLowerCase());
    result.push({
      id: data.id,
      name,
      background: (data.background as string).toLowerCase(),
      foreground: (data.foreground as string).toLowerCase(),
      primary: (data.primary as string).toLowerCase(),
      secondary: (data.secondary as string).toLowerCase(),
      accent: (data.accent as string).toLowerCase(),
    });
  }
  return result;
}

export function getPublicProfileTheme(settings?: IUserSettings) {
  const theme = getSavedCustomThemes(settings).find(
    (item) => item.id === settings?.profileThemeId,
  );
  if (!theme) return undefined;
  const { background, foreground, primary, secondary, accent } = theme;
  return { background, foreground, primary, secondary, accent };
}

export function getPublicProfileBaseTheme(settings?: IUserSettings) {
  return getProfileBaseTheme(settings?.profileThemeId);
}
