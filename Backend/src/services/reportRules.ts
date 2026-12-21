import { apiError } from '../i18n/errorCodes.js';
import { IMediaDescription, IMediaDocument } from '../types.js';

export const REPORT_TARGET_TYPES = ['user', 'media'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_STATUSES = ['open', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const USER_REPORT_REASONS = [
  'harassment',
  'hate',
  'inappropriate',
  'impersonation',
  'spam',
  'falseLogs',
  'other',
] as const;
export type UserReportReason = (typeof USER_REPORT_REASONS)[number];

export const MEDIA_REPORT_REASONS = [
  'incorrectInfo',
  'missingInfo',
  'wrongImage',
  'wrongAdultRating',
  'duplicate',
  'other',
] as const;
export type MediaReportReason = (typeof MEDIA_REPORT_REASONS)[number];

export const REPORT_DETAILS_MAX_LENGTH = 1000;

type ChangeKind = 'text' | 'longText' | 'url' | 'number' | 'list' | 'boolean';

/** Values travel as text. Lists use one item per line, because titles can contain commas. */
const CHANGE_KINDS = {
  titleNative: 'text',
  titleRomaji: 'text',
  titleEnglish: 'text',
  synonyms: 'list',
  contentImage: 'url',
  coverImage: 'url',
  descriptionEng: 'longText',
  descriptionJpn: 'longText',
  descriptionSpa: 'longText',
  genres: 'list',
  isAdult: 'boolean',
  episodes: 'number',
  episodeDuration: 'number',
  seasons: 'number',
  chapters: 'number',
  volumes: 'number',
  characters: 'number',
  runtime: 'number',
  pageCount: 'number',
  platforms: 'list',
} as const satisfies Record<string, ChangeKind>;

export type MediaChangeField = keyof typeof CHANGE_KINDS;
export const MEDIA_CHANGE_FIELDS = Object.keys(
  CHANGE_KINDS
) as MediaChangeField[];

/** Fields that only some media types store. Other fields apply to all types. */
const FIELD_TYPES: Partial<
  Record<MediaChangeField, readonly IMediaDocument['type'][]>
> = {
  episodes: ['anime', 'tv show'],
  episodeDuration: ['anime', 'tv show'],
  seasons: ['tv show'],
  chapters: ['manga', 'light-novel'],
  volumes: ['manga', 'light-novel'],
  characters: ['manga', 'light-novel', 'vn'],
  runtime: ['movie'],
  pageCount: ['book'],
  platforms: ['game'],
};

const MAX_LENGTH: Record<ChangeKind, number> = {
  text: 300,
  longText: 5000,
  url: 500,
  number: 12,
  list: 3000,
  boolean: 5,
};

const DESCRIPTION_LANGUAGES = {
  descriptionEng: 'eng',
  descriptionJpn: 'jpn',
  descriptionSpa: 'spa',
} as const satisfies Partial<
  Record<MediaChangeField, IMediaDescription['language']>
>;

const TITLE_KEYS = {
  titleNative: 'contentTitleNative',
  titleRomaji: 'contentTitleRomaji',
  titleEnglish: 'contentTitleEnglish',
} as const;

export interface MediaChange {
  field: MediaChangeField;
  current: string;
  value: string;
}

export function readReportDetails(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.trim().length > REPORT_DETAILS_MAX_LENGTH) {
    throw apiError(
      'report.detailsTooLong',
      400,
      `Details must be text of at most ${REPORT_DETAILS_MAX_LENGTH} characters`,
      { max: REPORT_DETAILS_MAX_LENGTH }
    );
  }
  return value.trim();
}

function splitLines(value: string): string[] {
  return [
    ...new Set(
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    ),
  ];
}

/** Return the stored value of a field as the text that the report form uses. */
export function currentMediaValue(
  media: IMediaDocument,
  field: MediaChangeField
): string {
  if (field in TITLE_KEYS) {
    return media.title[TITLE_KEYS[field as keyof typeof TITLE_KEYS]] ?? '';
  }
  if (field in DESCRIPTION_LANGUAGES) {
    const language =
      DESCRIPTION_LANGUAGES[field as keyof typeof DESCRIPTION_LANGUAGES];
    return (
      media.description?.find((entry) => entry.language === language)
        ?.description ?? ''
    );
  }
  const value = (media as unknown as Record<string, unknown>)[field];
  if (Array.isArray(value)) return value.join('\n');
  if (CHANGE_KINDS[field] === 'boolean') return String(Boolean(value));
  return value === null || value === undefined ? '' : String(value);
}

function invalidChange(field: string) {
  return apiError(
    'report.invalidChange',
    400,
    `The suggested value for ${field} is not valid`,
    { field }
  );
}

function normalizeChangeValue(field: MediaChangeField, raw: unknown): string {
  const kind = CHANGE_KINDS[field];
  if (typeof raw !== 'string') throw invalidChange(field);
  const value = raw.replace(/\r\n/g, '\n').trim();
  if (!value || value.length > MAX_LENGTH[kind]) throw invalidChange(field);

  switch (kind) {
    case 'number': {
      const number = Number(value);
      if (!Number.isSafeInteger(number) || number <= 0) throw invalidChange(field);
      return String(number);
    }
    case 'boolean':
      if (value !== 'true' && value !== 'false') throw invalidChange(field);
      return value;
    case 'url': {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw invalidChange(field);
      }
      if (url.protocol !== 'https:') throw invalidChange(field);
      return url.href;
    }
    case 'list':
      return splitLines(value).join('\n');
    default:
      return value;
  }
}

/** Validate suggested edits. Edits that match the stored value are removed. */
export function parseMediaChanges(
  media: IMediaDocument,
  raw: unknown
): MediaChange[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw invalidChange('changes');

  const changes = new Map<MediaChangeField, MediaChange>();
  for (const entry of raw.slice(0, MEDIA_CHANGE_FIELDS.length)) {
    const field = (entry as { field?: unknown } | null)?.field;
    if (
      typeof field !== 'string' ||
      !MEDIA_CHANGE_FIELDS.includes(field as MediaChangeField)
    ) {
      throw invalidChange(String(field));
    }
    const key = field as MediaChangeField;
    const types = FIELD_TYPES[key];
    if (types && !types.includes(media.type)) throw invalidChange(key);

    const value = normalizeChangeValue(
      key,
      (entry as { value?: unknown }).value
    );
    const current = currentMediaValue(media, key);
    if (value !== current) changes.set(key, { field: key, current, value });
  }
  return [...changes.values()];
}

/** Convert accepted edits to the update that `applyMediaUpdate` takes. */
export function buildMediaUpdate(
  media: IMediaDocument,
  changes: Pick<MediaChange, 'field' | 'value'>[]
): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  const title: Record<string, string> = {};
  let descriptions: IMediaDescription[] | null = null;

  for (const { field, value } of changes) {
    const kind = CHANGE_KINDS[field];
    if (field in TITLE_KEYS) {
      title[TITLE_KEYS[field as keyof typeof TITLE_KEYS]] = value;
    } else if (field in DESCRIPTION_LANGUAGES) {
      const language =
        DESCRIPTION_LANGUAGES[field as keyof typeof DESCRIPTION_LANGUAGES];
      const existing: IMediaDescription[] =
        descriptions ??
        (media.description ?? []).map((entry) => ({
          description: entry.description,
          language: entry.language,
        }));
      descriptions = [
        ...existing.filter((entry) => entry.language !== language),
        { description: value, language },
      ];
    } else if (kind === 'list') {
      update[field] = splitLines(value);
    } else if (kind === 'boolean') {
      update[field] = value === 'true';
    } else if (kind === 'number') {
      update[field] = Number(value);
    } else {
      update[field] = value;
    }
  }

  if (Object.keys(title).length > 0) update.title = title;
  if (descriptions) update.description = descriptions;
  return update;
}
