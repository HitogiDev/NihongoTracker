import { Schema, model, Types } from 'mongoose';

export interface IVnRouteCompletion {
  route: Types.ObjectId;
  mediaId: string;
  user: Types.ObjectId;
  createdAt: Date;
}

const VnRouteCompletionSchema = new Schema<IVnRouteCompletion>(
  {
    route: { type: Schema.Types.ObjectId, ref: 'VnRoute', required: true },
    mediaId: { type: String, required: true, maxlength: 20 },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnRouteCompletionSchema.index({ route: 1, user: 1 }, { unique: true });
  VnRouteCompletionSchema.index({ user: 1, mediaId: 1 });
}

export default model<IVnRouteCompletion>(
  'VnRouteCompletion',
  VnRouteCompletionSchema
);
