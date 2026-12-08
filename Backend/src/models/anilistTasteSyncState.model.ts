import { Schema, model } from 'mongoose';

/** The single state document of the AniList taste sync. */
export interface IAnilistTasteSyncState {
  key: 'default';
  lastRunAt: Date | null;
  lastSuccessAt: Date | null;
  /** Last fetch of the most popular titles. */
  lastDiscoveryAt: Date | null;
  lastError: string | null;
  lastRequests: number;
  lastUpdated: number;
  lastCreatedMedia: number;
}

const AnilistTasteSyncStateSchema = new Schema<IAnilistTasteSyncState>(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    lastRunAt: { type: Date, default: null },
    lastSuccessAt: { type: Date, default: null },
    lastDiscoveryAt: { type: Date, default: null },
    lastError: { type: String, default: null },
    lastRequests: { type: Number, default: 0 },
    lastUpdated: { type: Number, default: 0 },
    lastCreatedMedia: { type: Number, default: 0 },
  },
  { versionKey: false, collection: 'anilisttastesyncstates' }
);

export default model<IAnilistTasteSyncState>('AnilistTasteSyncState', AnilistTasteSyncStateSchema);
