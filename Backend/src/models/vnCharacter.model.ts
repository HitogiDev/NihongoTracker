import { Schema, model } from 'mongoose';
import {
  VN_CHARACTER_ROLES,
  VnCharacterRole,
} from '../services/vndbFilterPolicy.js';

/** One character of one VN, copied from the VNDB dump. */
export interface IVnCharacter {
  /** VN contentId, like "v4" */
  mediaId: string;
  /** VNDB character ID, like "c478" */
  characterId: string;
  name: string;
  original: string | null;
  image: string | null;
  isAdultImage: boolean;
  role: VnCharacterRole;
  /** VNDB spoiler level of the character in this VN: 0 none, 1 minor, 2 major */
  spoiler: number;
  /** Plain text that can contain `[spoiler]` tags */
  description: string | null;
  age: number | null;
  height: number | null;
  birthMonth: number | null;
  birthDay: number | null;
  bloodType: string | null;
  /** Start time of the sync that wrote the document. Older documents are stale. */
  syncedAt: Date;
}

const VnCharacterSchema = new Schema<IVnCharacter>(
  {
    mediaId: { type: String, required: true },
    characterId: { type: String, required: true },
    name: { type: String, required: true },
    original: { type: String, default: null },
    image: { type: String, default: null },
    isAdultImage: { type: Boolean, default: false },
    role: { type: String, enum: VN_CHARACTER_ROLES, required: true },
    spoiler: { type: Number, default: 0 },
    description: { type: String, default: null },
    age: { type: Number, default: null },
    height: { type: Number, default: null },
    birthMonth: { type: Number, default: null },
    birthDay: { type: Number, default: null },
    bloodType: { type: String, default: null },
    syncedAt: { type: Date, required: true },
  },
  { versionKey: false }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnCharacterSchema.index({ mediaId: 1, characterId: 1 }, { unique: true });
}

export default model<IVnCharacter>('VnCharacter', VnCharacterSchema);
