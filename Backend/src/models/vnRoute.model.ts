import { Schema, model, Types } from 'mongoose';
import {
  VN_ROUTE_NAME_MAX_LENGTH,
  VN_ROUTE_TYPES,
  VnRouteType,
} from '../services/vnRouteVotes.js';

export interface IVnRoute {
  _id: Types.ObjectId;
  /** VN contentId, like "v17" */
  mediaId: string;
  name: string;
  normalizedName: string;
  /** VNDB character ID when the route belongs to one character */
  characterId: string | null;
  createdBy: Types.ObjectId;
  /** Cached vote summary. `refreshVnRouteStats` keeps it current. */
  score: number;
  voteCount: number;
  type: VnRouteType;
  spoiler: number;
  completedCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const VnRouteSchema = new Schema<IVnRoute>(
  {
    mediaId: { type: String, required: true, trim: true, maxlength: 20 },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: VN_ROUTE_NAME_MAX_LENGTH,
    },
    normalizedName: { type: String, required: true },
    characterId: { type: String, default: null, maxlength: 20 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    score: { type: Number, default: 0 },
    voteCount: { type: Number, default: 0 },
    type: { type: String, enum: VN_ROUTE_TYPES, default: 'other' },
    spoiler: { type: Number, default: 0, min: 0, max: 2 },
    completedCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnRouteSchema.index({ mediaId: 1, normalizedName: 1 }, { unique: true });
}

export default model<IVnRoute>('VnRoute', VnRouteSchema);
