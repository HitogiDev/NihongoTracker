import { Schema, model, Types } from 'mongoose';

export const PRESENCE_SOURCES = ['desktop', 'extension'] as const;
export type PresenceSource = (typeof PRESENCE_SOURCES)[number];

export interface ICompanionPresence {
  owner: Types.ObjectId;
  active: boolean;
  source: PresenceSource;
  mediaTitle: string;
  /** The client replaced the title with a generic text (adult, unlinked, or private work). */
  titleHidden: boolean;
  mediaType: string;
  mediaId?: string | null;
  startedAt: Date;
  elapsedSeconds: number;
  updatedAt: Date;
  expiresAt: Date;
}

const CompanionPresenceSchema = new Schema<ICompanionPresence>(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    active: { type: Boolean, default: false, required: true },
    source: { type: String, enum: PRESENCE_SOURCES, default: 'desktop' },
    mediaTitle: { type: String, default: '' },
    titleHidden: { type: Boolean, default: false },
    mediaType: { type: String, default: '' },
    mediaId: { type: String, default: null },
    startedAt: { type: Date, default: Date.now },
    elapsedSeconds: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, required: true, expires: 0 },
  },
  { timestamps: true }
);

export default model<ICompanionPresence>('CompanionPresence', CompanionPresenceSchema);
