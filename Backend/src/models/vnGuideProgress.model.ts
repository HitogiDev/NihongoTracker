import { Schema, model, Types } from 'mongoose';

export interface IVnGuideProgress {
  user: Types.ObjectId;
  guideId: string;
  mediaId: string;
  /** Step IDs. IDs that the guide no longer has are ignored on read. */
  checked: string[];
  updatedAt: Date;
}

const VnGuideProgressSchema = new Schema<IVnGuideProgress>({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  guideId: { type: String, required: true, maxlength: 40 },
  mediaId: { type: String, required: true, maxlength: 20 },
  checked: { type: [String], default: [] },
  updatedAt: { type: Date, default: Date.now },
});

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnGuideProgressSchema.index({ user: 1, guideId: 1 }, { unique: true });
  VnGuideProgressSchema.index({ user: 1, mediaId: 1 });
}

export default model<IVnGuideProgress>('VnGuideProgress', VnGuideProgressSchema);
