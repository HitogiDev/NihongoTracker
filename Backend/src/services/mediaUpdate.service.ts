import { HydratedDocument } from 'mongoose';
import { apiError } from '../i18n/errorCodes.js';
import { IMediaDocument } from '../types.js';
import { fetchJitenDeckDetail } from './jiten.js';
import { addMediaToIndex } from './meilisearch/mediaIndex.js';

/** Apply a moderator edit to a media document. Fields that the update omits do not change. */
export async function applyMediaUpdate(
  media: HydratedDocument<IMediaDocument>,
  body: Partial<IMediaDocument>
): Promise<void> {
  if (body.jitenDeckId === null) {
    media.jitenDeckId = null;
    media.jitenDifficulty = null;
    media.jitenSyncedAt = null;
  } else if (body.jitenDeckId !== undefined) {
    const deckId = Number(body.jitenDeckId);
    if (!Number.isSafeInteger(deckId) || deckId <= 0) {
      throw apiError('admin.fieldMustBeNumber', 400, 'jitenDeckId must be a positive integer', {
        field: 'jitenDeckId',
      });
    }
    const jiten = await fetchJitenDeckDetail(deckId);
    if (!jiten) {
      throw apiError('admin.mediaNotFound', 404, 'Jiten deck not found');
    }
    media.jitenDeckId = deckId;
    media.jitenDifficulty = jiten.data.mainDeck.difficultyRaw;
    media.jitenSyncedAt = new Date();
  }

  // Title (merge with existing so partial updates keep other fields).
  if (body.title && typeof body.title === 'object') {
    const native =
      typeof body.title.contentTitleNative === 'string'
        ? body.title.contentTitleNative.trim()
        : media.title.contentTitleNative;
    if (!native) throw apiError('admin.nativeTitleRequired', 400, 'Native title cannot be empty');
    media.title = {
      contentTitleNative: native,
      contentTitleRomaji:
        typeof body.title.contentTitleRomaji === 'string'
          ? body.title.contentTitleRomaji.trim() || null
          : media.title.contentTitleRomaji,
      contentTitleEnglish:
        typeof body.title.contentTitleEnglish === 'string'
          ? body.title.contentTitleEnglish.trim() || null
          : media.title.contentTitleEnglish,
    } as typeof media.title;
  }

  if (typeof body.coverImage === 'string')
    media.coverImage = body.coverImage.trim() || undefined;
  if (typeof body.contentImage === 'string')
    media.contentImage = body.contentImage.trim() || undefined;
  if (typeof body.isAdult === 'boolean') media.isAdult = body.isAdult;
  if (Array.isArray(body.genres))
    media.genres = body.genres.map((g) => String(g).trim()).filter(Boolean);
  if (Array.isArray(body.synonyms))
    media.synonyms = body.synonyms
      .map((s) => String(s).trim())
      .filter(Boolean);
  if (Array.isArray(body.description)) media.description = body.description;

  // Type-specific numeric fields. Assigned dynamically. Only ones present in
  // the hydrated discriminator's schema are persisted by Mongoose.
  const numericFields: (keyof IMediaDocument)[] = [
    'episodes',
    'episodeDuration',
    'chapters',
    'volumes',
    'characters',
    'seasons',
    'runtime',
    'pageCount',
  ];
  const mediaRecord = media as unknown as Record<string, unknown>;
  for (const field of numericFields) {
    if (body[field] === null) {
      mediaRecord[field] = null;
    } else if (body[field] !== undefined) {
      const value = Number(body[field]);
      if (Number.isNaN(value)) {
        throw apiError(
          'admin.fieldMustBeNumber',
          400,
          `${field} must be a number`,
          { field }
        );
      }
      mediaRecord[field] = value;
    }
  }

  if (Array.isArray(body.platforms)) {
    mediaRecord.platforms = body.platforms
      .map((p) => String(p).trim())
      .filter(Boolean);
  }

  await media.save();

  // Keep the search index in sync with the edited document.
  try {
    await addMediaToIndex({
      _id: media._id,
      contentId: media.contentId,
      title: media.title,
      contentImage: media.contentImage,
      coverImage: media.coverImage,
      isAdult: media.isAdult,
      isAdultImage: media.isAdultImage,
      synonyms: media.synonyms,
      type: media.type,
    });
  } catch (indexError) {
    console.warn('Failed to re-index edited media:', indexError);
  }
}
