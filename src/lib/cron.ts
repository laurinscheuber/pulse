import cron from 'node-cron';
import { getDb } from '@/db';
import { syncLogs } from '@/db/schema';
import { runFullSync } from '@/lib/sync';

interface GlobalCronState {
  cronInitialized?: boolean;
}

const globalForCron = globalThis as unknown as GlobalCronState;

export function initCronJobs(): void {
  if (globalForCron.cronInitialized) {
    return;
  }

  const configuredExpr = process.env.SYNC_CRON_SCHEDULE?.trim() || '0 6 * * *';
  const expression = cron.validate(configuredExpr) ? configuredExpr : '0 6 * * *';
  const timezone = process.env.TZ?.trim() || 'Europe/Berlin';

  if (expression !== configuredExpr) {
    console.warn(
      `[cron] Invalid SYNC_CRON_SCHEDULE "${configuredExpr}", falling back to "${expression}".`
    );
  }

  cron.schedule(
    expression,
    async () => {
      console.log(
        `[cron] Starting scheduled sync (${expression}, tz=${timezone}) on node=${process.env.NODE_NAME ?? 'local-dev'}`
      );
      try {
        const result = await runFullSync({ trigger: 'cron' });
        console.log(
          `[cron] Sync finished (${result.status}) in ${result.durationMs}ms`
        );
      } catch (err) {
        console.error('[cron] Unhandled sync error:', err);
      }
    },
    { timezone }
  );

  globalForCron.cronInitialized = true;
  console.log(
    `[cron] Scheduled daily sync (${expression}, tz=${timezone}) on node=${process.env.NODE_NAME ?? 'local-dev'}`
  );

  // Trigger one-time initial seed sync if DB is completely empty on cold boot
  try {
    const db = getDb();
    const existing = db.select({ id: syncLogs.id }).from(syncLogs).limit(1).all();
    if (existing.length === 0) {
      void runFullSync({ trigger: 'startup' }).catch((err) => {
        console.error('[cron] Initial startup sync failed:', err);
      });
    }
  } catch (err) {
    console.error('[cron] Failed checking initial database state:', err);
  }
}
