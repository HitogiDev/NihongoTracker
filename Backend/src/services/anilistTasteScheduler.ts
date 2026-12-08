import AnilistTasteSyncState from '../models/anilistTasteSyncState.model.js';
import { isAnilistTasteSyncRunning, runAnilistTasteSync } from './anilistTasteSync.js';

const CHECK_EVERY_MS = 30 * 60 * 1000;
const RUN_EVERY_MS = 6 * 60 * 60 * 1000;
/** About 21 minutes of requests. Each run continues where the last one stopped. */
const MAX_REQUESTS_PER_RUN = 600;

let schedulerTimer: ReturnType<typeof setInterval> | null = null;

function parseBooleanEnv(value: string | undefined, fallback: boolean): boolean {
  if (!value) return fallback;
  const normalized = value.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return fallback;
}

async function checkAndRun(): Promise<void> {
  if (isAnilistTasteSyncRunning()) return;
  const state = await AnilistTasteSyncState.findOne({ key: 'default' }).lean();
  const lastRunAt = state?.lastRunAt?.getTime() ?? 0;
  if (Date.now() - lastRunAt < RUN_EVERY_MS) return;
  const result = await runAnilistTasteSync({ maxRequests: MAX_REQUESTS_PER_RUN });
  console.log(
    `🎌 AniList taste sync: ${result.updated} titles updated, ${result.createdMedia} added, ${result.requests} requests${result.complete ? '' : ' (continues next run)'}`
  );
}

export function initAnilistTasteScheduler(): void {
  if (schedulerTimer) return;
  if (!parseBooleanEnv(process.env.ANILIST_TASTE_SYNC_ENABLED, true)) {
    console.log('🎌 AniList taste scheduler disabled by ANILIST_TASTE_SYNC_ENABLED');
    return;
  }
  if (process.env.NODE_ENV !== 'production') {
    console.log('🎌 AniList taste scheduler disabled outside production');
    return;
  }
  const run = () => {
    void checkAndRun().catch((error) => console.error('🎌 AniList taste sync failed:', error));
  };
  schedulerTimer = setInterval(run, CHECK_EVERY_MS);
  run();
}
