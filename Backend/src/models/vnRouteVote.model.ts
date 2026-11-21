import { Schema, model, Types } from 'mongoose';
import { VN_ROUTE_TYPES, VnRouteType } from '../services/vnRouteVotes.js';

export interface IVnRouteVote {
  route: Types.ObjectId;
  mediaId: string;
  user: Types.ObjectId;
  /** 1 when the route exists, -1 when it does not */
  vote: 1 | -1;
  /** Proposed route type. Only positive votes have one. */
  type: VnRouteType | null;
  /** Proposed spoiler level: 0 none, 1 minor, 2 major */
  spoiler: number;
  createdAt: Date;
  updatedAt: Date;
}

const VnRouteVoteSchema = new Schema<IVnRouteVote>(
  {
    route: { type: Schema.Types.ObjectId, ref: 'VnRoute', required: true },
    mediaId: { type: String, required: true, maxlength: 20 },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vote: { type: Number, enum: [1, -1], required: true },
    type: { type: String, enum: [...VN_ROUTE_TYPES, null], default: null },
    spoiler: { type: Number, default: 0, min: 0, max: 2 },
  },
  { timestamps: true }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnRouteVoteSchema.index({ route: 1, user: 1 }, { unique: true });
  VnRouteVoteSchema.index({ user: 1, mediaId: 1 });
}

export default model<IVnRouteVote>('VnRouteVote', VnRouteVoteSchema);
