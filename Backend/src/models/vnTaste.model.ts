import { Schema, model } from 'mongoose';
import type { TasteFeature } from '../services/vnTaste.js';

/** Taste features of one VN, copied from the VNDB dump for "For you" recommendations. */
export interface IVnTaste {
  /** VN contentId, like "v4" */
  mediaId: string;
  tags: TasteFeature[];
  writers: TasteFeature[];
  directors: TasteFeature[];
  seiyuu: TasteFeature[];
  developers: TasteFeature[];
  /** VNDB vote count. Null when the dump has no vote cache. */
  votes: number | null;
  /** VNDB average from 10 to 100. Null when unknown. */
  rating: number | null;
  /** Start time of the sync that wrote the document. Older documents are stale. */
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

const VnTasteSchema = new Schema<IVnTaste>(
  {
    mediaId: { type: String, required: true },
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
  VnTasteSchema.index({ mediaId: 1 }, { unique: true });
  VnTasteSchema.index({ votes: -1 });
}

export default model<IVnTaste>('VnTaste', VnTasteSchema);
