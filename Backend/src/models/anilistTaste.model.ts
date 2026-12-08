import { Schema, model } from 'mongoose';
import { ANILIST_TASTE_TYPES, type AnilistTasteType } from '../services/anilistTaste.js';
import type { TasteFeature } from '../services/vnTaste.js';

/** Taste features of one anime, manga, or light novel, copied from AniList for "For you" recommendations. */
export interface IAnilistTaste {
  /** AniList ID, the contentId of the media. */
  mediaId: string;
  mediaType: AnilistTasteType;
  tags: TasteFeature[];
  writers: TasteFeature[];
  directors: TasteFeature[];
  seiyuu: TasteFeature[];
  /** Animation studios. The field name matches `VnTaste` so the scoring is shared. */
  developers: TasteFeature[];
  /** AniList popularity: the number of list entries. */
  votes: number | null;
  /** AniList average score from 0 to 100. Null when unknown. */
  rating: number | null;
  /** Time of the sync that wrote the document. Old documents are refreshed. */
  syncedAt: Date;
}

const FeatureSchema = new Schema<TasteFeature>(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    w: { type: Number, required: true },
  },
  { _id: false }
);

const AnilistTasteSchema = new Schema<IAnilistTaste>(
  {
    mediaId: { type: String, required: true },
    mediaType: { type: String, required: true, enum: ANILIST_TASTE_TYPES },
    tags: { type: [FeatureSchema], default: [] },
    writers: { type: [FeatureSchema], default: [] },
    directors: { type: [FeatureSchema], default: [] },
    seiyuu: { type: [FeatureSchema], default: [] },
    developers: { type: [FeatureSchema], default: [] },
    votes: { type: Number, default: null },
    rating: { type: Number, default: null },
    syncedAt: { type: Date, required: true },
  },
  { versionKey: false }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  AnilistTasteSchema.index({ mediaId: 1 }, { unique: true });
  AnilistTasteSchema.index({ mediaType: 1, votes: -1 });
}

export default model<IAnilistTaste>('AnilistTaste', AnilistTasteSchema);
