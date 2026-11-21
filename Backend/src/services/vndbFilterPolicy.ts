/**
 * Maps VNDB's ISO 639-1 language codes to the ISO 639-2 codes used
 * in NihongoTracker's description.language field.
 * Returns null for languages we do not store descriptions for.
 */
export function mapLanguageCode(
  lang: string | null
): 'eng' | 'jpn' | 'spa' | null {
  if (!lang) return null;

  switch (lang.toLowerCase()) {
    case 'en':
      return 'eng';
    case 'ja':
      return 'jpn';
    case 'es':
      return 'spa';
    default:
      return null;
  }
}

/**
 * Build the VNDB cover image URL from an image ID string like "cv81576".
 *
 * URL format: https://t.vndb.org/cv/{last2digits}/{number}.jpg
 * Example: cv81576 → https://t.vndb.org/cv/76/81576.jpg
 *
 * Returns null if the imageId is absent or does not match the expected format.
 */
export function buildVndbImageUrl(imageId: string | null): string | null {
  if (!imageId) return null;

  // Strip prefix: supports "cv", "sf", etc.
  const match = imageId.match(/^[a-z]+(\d+)$/);
  if (!match) return null;

  const prefix = imageId.replace(/\d+$/, ''); // e.g. "cv"
  const number = match[1]; // e.g. "81576"
  const last2 = number.slice(-2).padStart(2, '0'); // e.g. "76"

  return `https://t.vndb.org/${prefix}/${last2}/${number}.jpg`;
}

/**
 * Parse VNDB's pipe-separated or newline-separated alias field into a string array.
 * VNDB uses newlines as separators in the dump.
 */
export function parseVnAliases(alias: string | null): string[] {
  if (!alias) return [];

  return alias
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** Screenshot metadata from the `images` table of the VNDB database dump. */
export interface IVndbScreenshotInfo {
  width: number | null;
  height: number | null;
  /** VNDB sexual rating average, 0 to 200. Unvoted images use 200. */
  sexualAvg: number;
  /** VNDB violence rating average, 0 to 200. Unvoted images use 0. */
  violenceAvg: number;
}

export interface IVnScreenshot {
  url: string;
  thumbnailUrl: string;
  width: number | null;
  height: number | null;
  /** true when the community rates the image suggestive or explicit, or brutal. */
  isAdult: boolean;
}

/**
 * Store at most this many screenshots for each VN.
 * The images stay on the VNDB CDN, so each entry costs only a few bytes.
 */
export const MAX_VN_SCREENSHOTS = 12;

/**
 * Build the full-size and thumbnail URLs of a VNDB screenshot ID like "sf12345".
 * Full size: https://t.vndb.org/sf/{last2}/{number}.jpg
 * Thumbnail: https://t.vndb.org/st/{last2}/{number}.jpg
 */
export function buildVndbScreenshotUrls(
  imageId: string | null
): { url: string; thumbnailUrl: string } | null {
  if (!imageId) return null;
  const match = imageId.match(/^sf(\d+)$/);
  if (!match) return null;

  const number = match[1];
  const last2 = number.slice(-2).padStart(2, '0');
  return {
    url: `https://t.vndb.org/sf/${last2}/${number}.jpg`,
    thumbnailUrl: `https://t.vndb.org/st/${last2}/${number}.jpg`,
  };
}

/** Sort screenshot IDs by number so each sync gives the same order. */
export function compareVndbImageIds(a: string, b: string): number {
  return Number(a.replace(/^\D+/, '')) - Number(b.replace(/^\D+/, ''));
}

/**
 * Convert the screenshot IDs of one VN into stored entries.
 * Unknown IDs are kept as adult, because VNDB treats unvoted images as explicit.
 */
export function buildVnScreenshots(
  imageIds: string[],
  infoMap: Map<string, IVndbScreenshotInfo>
): IVnScreenshot[] {
  const result: IVnScreenshot[] = [];
  const unique = [...new Set(imageIds)].sort(compareVndbImageIds);

  for (const imageId of unique) {
    if (result.length >= MAX_VN_SCREENSHOTS) break;
    const urls = buildVndbScreenshotUrls(imageId);
    if (!urls) continue;

    const info = infoMap.get(imageId);
    result.push({
      ...urls,
      width: info?.width ?? null,
      height: info?.height ?? null,
      isAdult: info ? info.sexualAvg >= 100 || info.violenceAvg >= 150 : true,
    });
  }

  return result;
}

/**
 * Pick a banner image from the screenshots.
 * Use only safe images, and prefer landscape images at least 640 px wide.
 */
export function pickVnBannerScreenshot(
  screenshots: IVnScreenshot[]
): string | null {
  const safe = screenshots.filter((shot) => !shot.isAdult);
  const wide = safe.find(
    (shot) =>
      (shot.width ?? 0) >= 640 && (shot.width ?? 0) >= (shot.height ?? 0)
  );
  return (wide ?? safe[0])?.url ?? null;
}

/** A main character of a VN, kept to suggest routes. */
export interface IVnCharacter {
  /** VNDB character ID, like "c123" */
  id: string;
  name: string;
  original: string | null;
  image: string | null;
  isAdultImage: boolean;
  /** VNDB spoiler level of the character in this VN: 0 none, 1 minor, 2 major */
  spoiler: number;
}

export interface IVnCharacterRef {
  id: string;
  spoiler: number;
}

/** Store at most this many main characters for each VN. */
export const MAX_VN_CHARACTERS = 30;

/** Keep one entry per character with its lowest spoiler level. */
export function mergeVnCharacterRef(
  refs: IVnCharacterRef[],
  ref: IVnCharacterRef
): void {
  const existing = refs.find((entry) => entry.id === ref.id);
  if (!existing) refs.push(ref);
  else existing.spoiler = Math.min(existing.spoiler, ref.spoiler);
}

/** Parse a VNDB spoiler column. Unknown values count as a major spoiler. */
export function parseVndbSpoiler(raw: string | null): number {
  if (raw === null || raw === '') return 2;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) return 2;
  return Math.min(value, 2);
}

/**
 * Convert the main character references of one VN into stored entries.
 * Characters without a name are skipped. Unrated images count as adult.
 */
export function buildVnCharacters(
  refs: IVnCharacterRef[],
  imageByChar: Map<string, string | null>,
  namesByChar: Map<string, { name: string; original: string | null }>,
  imageInfo: Map<string, IVndbScreenshotInfo>
): IVnCharacter[] {
  const result: IVnCharacter[] = [];
  const sorted = [...refs].sort(
    (a, b) => a.spoiler - b.spoiler || compareVndbImageIds(a.id, b.id)
  );

  for (const ref of sorted) {
    if (result.length >= MAX_VN_CHARACTERS) break;
    const names = namesByChar.get(ref.id);
    if (!names) continue;

    const imageId = imageByChar.get(ref.id) ?? null;
    const info = imageId ? imageInfo.get(imageId) : undefined;
    // An image without a rating counts as adult, as VNDB does.
    const isAdultImage = Boolean(imageId) && (info?.sexualAvg ?? 200) >= 100;
    result.push({
      id: ref.id,
      name: names.name,
      original: names.original,
      image: buildVndbImageUrl(imageId),
      isAdultImage,
      spoiler: ref.spoiler,
    });
  }

  return result;
}
