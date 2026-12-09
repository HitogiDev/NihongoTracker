/**
 * Finishes duels whose deadline passed, and starts or expires unanswered
 * challenges. Duels that someone wins early finish when the winner logs.
 * Streak duels are checked on each run because a day can end without a log.
 * A run that overruns the interval is skipped rather than overlapped.
 */

import { CronJob } from 'cron';
import { finalizeExpiredDuels } from './duels.service.js';

/** Cron expression: every 15 minutes. */
const DUEL_SCHEDULE = '*/15 * * * *';

let isRunning = false;

export function initDuelScheduler(): void {
  new CronJob(
    DUEL_SCHEDULE,
    () => {
      if (isRunning) {
        console.warn('Duel finalization still running, skipping this tick');
        return;
      }
      isRunning = true;
      finalizeExpiredDuels()
        .then(({ expired, started, finished }) => {
          if (expired > 0 || started > 0 || finished > 0) {
            console.log(
              `⚔️ Duels: ${finished} finished, ${started} started, ${expired} expired`
            );
          }
        })
        .catch((error) => console.error('Duel finalization error:', error))
        .finally(() => {
          isRunning = false;
        });
    },
    null,
    true,
    'UTC'
  );

  console.log('⚔️ Duel finalization scheduled (every 15 minutes)');
}
