import { Schema, model, Types } from 'mongoose';
import {
  IVnGuideStep,
  IVnGuideSummary,
  VN_GUIDE_QUALITIES,
  VN_GUIDE_SOURCE_KINDS,
  VnGuideQuality,
  VnGuideSourceKind,
} from '../services/vnGuides.js';

export interface IVnGuideSource {
  kind: VnGuideSourceKind;
  /** Importer source, like "sagaoz" */
  key: string;
  siteName: string;
  homepage: string;
  /** Page of the original guide */
  url: string;
  platform: string;
}

export interface IVnGuideRoute {
  id: string;
  order: number;
  name: string;
  /** VNDB character ID when the source names one character */
  characterId: string | null;
  vnRoute: Types.ObjectId | null;
  /** Save ID, like "01", or free text. Null when the route continues from the previous one. */
  startFrom: string | null;
  endings: string[];
  steps: IVnGuideStep[];
}

export interface IVnGuide {
  _id: Types.ObjectId;
  /** Stable ID from the source URL. It does not change between imports. */
  guideId: string;
  /** VN contentId, like "v4" */
  mediaId: string;
  title: string;
  source: IVnGuideSource;
  /** Writer of a guide with `source.kind: 'user'` */
  author: Types.ObjectId | null;
  quality: VnGuideQuality;
  summary: IVnGuideSummary;
  routes: IVnGuideRoute[];
  /** A moderator can withdraw a guide. Imports keep this value. */
  hidden: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const VnGuideSourceSchema = new Schema<IVnGuideSource>(
  {
    kind: { type: String, enum: VN_GUIDE_SOURCE_KINDS, required: true },
    key: { type: String, default: '' },
    siteName: { type: String, default: '' },
    homepage: { type: String, default: '' },
    url: { type: String, default: '' },
    platform: { type: String, default: 'pc' },
  },
  { _id: false }
);

const VnGuideRouteSchema = new Schema(
  {
    id: { type: String, required: true },
    order: { type: Number, default: 0 },
    name: { type: String, required: true },
    characterId: { type: String, default: null },
    vnRoute: { type: Schema.Types.ObjectId, ref: 'VnRoute', default: null },
    startFrom: { type: String, default: null },
    endings: { type: [String], default: [] },
    // Mongoose reserves the path name `save`, and a guide can have thousands of steps.
    // `parseVnGuideSeedRecord` validates the steps before the write.
    steps: { type: [Schema.Types.Mixed], default: [] },
  },
  { _id: false, id: false }
);

const VnGuideSchema = new Schema<IVnGuide>(
  {
    guideId: { type: String, required: true, maxlength: 40 },
    mediaId: { type: String, required: true, trim: true, maxlength: 20 },
    title: { type: String, required: true },
    source: { type: VnGuideSourceSchema, required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    quality: { type: String, enum: VN_GUIDE_QUALITIES, required: true },
    summary: {
      routes: { type: Number, default: 0 },
      choices: { type: Number, default: 0 },
      endings: { type: Number, default: 0 },
      saves: { type: Number, default: 0 },
      scenes: { type: Number, default: 0 },
    },
    routes: { type: [VnGuideRouteSchema], default: [] },
    hidden: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// In production, create indexes with npm run migrate:indexes:prod.
if (process.env.NODE_ENV === 'development') {
  VnGuideSchema.index({ guideId: 1 }, { unique: true });
  VnGuideSchema.index({ mediaId: 1 });
}

export default model<IVnGuide>('VnGuide', VnGuideSchema);
