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

  const timezone = process.env.TZ?.trim() || 'Europe/Berlin';
  const nodeName = process.env.NODE_NAME ?? 'local-dev';

  // 1. Daily full sync (GSC + Coolify + UptimeRobot) at 06:00
  const configuredDaily = process.env.SYNC_CRON_SCHEDULE?.trim() || '0 6 * * *';
  const dailyExpr = cron.validate(configuredDaily) ? configuredDaily : '0 6 * * *';
  if (dailyExpr !== configuredDaily) {
    console.warn(
      `[cron] Invalid SYNC_CRON_SCHEDULE "${configuredDaily}", falling back to "${dailyExpr}".`
    );
  }

  cron.schedule(
    dailyExpr,
    async () => {
      console.log(`[cron] Starting daily full sync (${dailyExpr}) on node=${nodeName}`);
      try {
        const result = await runFullSync({ trigger: 'cron' });
        console.log(`[cron] Daily sync finished (${result.status}) in ${result.durationMs}ms`);
      } catch (err) {
        console.error('[cron] Unhandled daily sync error:', err);
      }
    },
    { timezone }
  );

  // 2. Lightweight 15-minute health check (Coolify + UptimeRobot) for timely incident alerts
  const configuredHealth = process.env.HEALTH_CRON_SCHEDULE?.trim() || '*/15 * * * *';
  if (configuredHealth.toLowerCase() !== 'off' && configuredHealth.toLowerCase() !== 'disabled') {
    const healthExpr = cron.validate(configuredHealth) ? configuredHealth : '*/15 * * * *';
    cron.schedule(
      healthExpr,
      async () => {
        try {
          const result = await runFullSync({
            trigger: 'health_cron',
            sources: ['coolify', 'uptimerobot'],
          });
          if (result.status !== 'success') {
            console.warn(
              `[cron] Health check (${result.status}) in ${result.durationMs}ms on node=${nodeName}`
            );
          }
        } catch (err) {
          console.error('[cron] Unhandled health check error:', err);
        }
      },
      { timezone }
    );
    console.log(
      `[cron] Scheduled 15m health check (${healthExpr}, tz=${timezone}) on node=${nodeName}`
    );
  }

  globalForCron.cronInitialized = true;
  console.log(
    `[cron] Scheduled daily sync (${dailyExpr}, tz=${timezone}) on node=${nodeName}`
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
