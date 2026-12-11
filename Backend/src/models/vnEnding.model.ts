import { Schema, model, Types } from 'mongoose';
import {
  VN_ENDING_KINDS,
  VN_ENDING_SOURCES,
  VN_ENDING_STATUSES,
  VnEndingKind,
  VnEndingSource,
  VnEndingStatus,
} from '../services/vnEndings.js';
import { VN_ROUTE_NAME_MAX_LENGTH } from '../services/vnRouteVotes.js';

export interface IVnEnding {
  _id: Types.ObjectId;
  /** VN contentId, like "v94" */
  mediaId: string;
  /** VNDB character ID, or null for an ending of the whole VN */
  characterId: string | null;
  /** Route of the character. Null when the character has no route or the ending has no character. */
  route: Types.ObjectId | null;
  name: string;
  normalizedName: string;
  kind: VnEndingKind;
  /** Position of the ending among the endings of its character */
  order: number;
  /** 0 none, 1 minor, 2 major. Ending names are usually spoilers. */
  spoiler: number;
  source: VnEndingSource;
  /** User proposals stay pending until a moderator approves them. A missing value means approved. */
  status: VnEndingStatus;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const VnEndingSchema = new Schema<IVnEnding>(
  {
    mediaId: { type: String, required: true, trim: true, maxlength: 20 },
    characterId: { type: String, default: null, maxlength: 20 },
    route: { type: Schema.Types.ObjectId, ref: 'VnRoute', default: null },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: VN_ROUTE_NAME_MAX_LENGTH,
    },
    normalizedName: { type: String, required: true },
    kind: { type: String, enum: VN_ENDING_KINDS, required: true },
    order: { type: Number, default: 0 },
    spoiler: { type: Number, default: 2, min: 0, max: 2 },
    source: { type: String, enum: VN_ENDING_SOURCES, required: true },
    status: { type: String, enum: VN_ENDING_STATUSES, default: 'approved' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

// In production, create indexes with npm run migrate:indexes:prod.
// Queries by mediaId use the prefix of this index.
if (process.env.NODE_ENV === 'development') {
  VnEndingSchema.index(
    { mediaId: 1, normalizedName: 1, characterId: 1 },
    { unique: true }
  );
}

export default model<IVnEnding>('VnEnding', VnEndingSchema);
