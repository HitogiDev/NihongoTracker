import type { IMediaDocument, MediaChangeField } from '../types';

export const REPORT_DETAILS_MAX_LENGTH = 1000;

type ChangeKind = 'text' | 'longText' | 'url' | 'number' | 'list' | 'boolean';

interface ChangeFieldRule {
  kind: ChangeKind;
  /** Media types that store the field. A missing value means all types. */
  types?: IMediaDocument['type'][];
}

/** Mirrors CHANGE_KINDS and FIELD_TYPES in Backend/src/services/reportRules.ts. */
export const MEDIA_CHANGE_RULES: Record<MediaChangeField, ChangeFieldRule> = {
  titleNative: { kind: 'text' },
  titleRomaji: { kind: 'text' },
  titleEnglish: { kind: 'text' },
  synonyms: { kind: 'list' },
  contentImage: { kind: 'url' },
  coverImage: { kind: 'url' },
  descriptionEng: { kind: 'longText' },
  descriptionJpn: { kind: 'longText' },
  descriptionSpa: { kind: 'longText' },
  genres: { kind: 'list' },
  isAdult: { kind: 'boolean' },
  episodes: { kind: 'number', types: ['anime', 'tv show'] },
  episodeDuration: { kind: 'number', types: ['anime', 'tv show'] },
  seasons: { kind: 'number', types: ['tv show'] },
  chapters: { kind: 'number', types: ['manga', 'light-novel'] },
  volumes: { kind: 'number', types: ['manga', 'light-novel'] },
  characters: { kind: 'number', types: ['manga', 'light-novel', 'vn'] },
  runtime: { kind: 'number', types: ['movie'] },
  pageCount: { kind: 'number', types: ['book'] },
  platforms: { kind: 'list', types: ['game'] },
};

export function mediaChangeFields(type: IMediaDocument['type']) {
  return (Object.keys(MEDIA_CHANGE_RULES) as MediaChangeField[]).filter(
    (field) => MEDIA_CHANGE_RULES[field].types?.includes(type) ?? true
  );
}

/** Return the stored value as the text that the form edits. Lists use one item per line. */
export function currentMediaValue(
  media: IMediaDocument,
  field: MediaChangeField
): string {
  const description = (language: 'eng' | 'jpn' | 'spa') =>
    media.description?.find((entry) => entry.language === language)
      ?.description ?? '';

  switch (field) {
    case 'titleNative':
      return media.title.contentTitleNative;
    case 'titleRomaji':
      return media.title.contentTitleRomaji ?? '';
    case 'titleEnglish':
      return media.title.contentTitleEnglish ?? '';
    case 'descriptionEng':
      return description('eng');
    case 'descriptionJpn':
      return description('jpn');
    case 'descriptionSpa':
      return description('spa');
    case 'isAdult':
      return String(Boolean(media.isAdult));
    default: {
      const value = media[field];
      if (Array.isArray(value)) return value.join('\n');
      return value === null || value === undefined ? '' : String(value);
    }
  }
}

export function isValidChangeValue(
  field: MediaChangeField,
  value: string
): boolean {
  const text = value.trim();
  if (!text) return false;
  switch (MEDIA_CHANGE_RULES[field].kind) {
    case 'number':
      return Number.isSafeInteger(Number(text)) && Number(text) > 0;
    case 'url':
      try {
        return new URL(text).protocol === 'https:';
      } catch {
        return false;
      }
    default:
      return true;
  }
}
