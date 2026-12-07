import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from './schema';

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS gsc_properties (
  id TEXT PRIMARY KEY NOT NULL,
  site_url TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  permission_level TEXT NOT NULL DEFAULT 'siteOwner',
  is_mock INTEGER NOT NULL DEFAULT 0,
  last_synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS gsc_daily_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  property_id TEXT NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  ctr REAL NOT NULL DEFAULT 0,
  position REAL NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS gsc_daily_property_date_idx ON gsc_daily_metrics(property_id, date);
CREATE INDEX IF NOT EXISTS gsc_daily_date_idx ON gsc_daily_metrics(date);

CREATE TABLE IF NOT EXISTS gsc_top_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  property_id TEXT NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
  period_days INTEGER NOT NULL DEFAULT 28,
  query TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  ctr REAL NOT NULL DEFAULT 0,
  position REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gsc_keywords_property_period_idx ON gsc_top_keywords(property_id, period_days);

CREATE TABLE IF NOT EXISTS gsc_top_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  property_id TEXT NOT NULL REFERENCES gsc_properties(id) ON DELETE CASCADE,
  period_days INTEGER NOT NULL DEFAULT 28,
  page TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0,
  ctr REAL NOT NULL DEFAULT 0,
  position REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS gsc_pages_property_period_idx ON gsc_top_pages(property_id, period_days);

CREATE TABLE IF NOT EXISTS coolify_instances (
  name TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL DEFAULT 'primary',
  base_url TEXT NOT NULL,
  reachable INTEGER NOT NULL DEFAULT 1,
  error_message TEXT,
  resource_count INTEGER NOT NULL DEFAULT 0,
  is_mock INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS coolify_resources (
  id TEXT PRIMARY KEY NOT NULL,
  instance_name TEXT NOT NULL REFERENCES coolify_instances(name) ON DELETE CASCADE,
  instance_url TEXT NOT NULL,
  resource_uuid TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  name TEXT NOT NULL,
  fqdn TEXT,
  status TEXT NOT NULL,
  raw_status TEXT NOT NULL,
  last_deployed_at TEXT,
  repository TEXT,
  is_mock INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS coolify_resources_instance_idx ON coolify_resources(instance_name);

CREATE TABLE IF NOT EXISTS uptime_monitors (
  id TEXT PRIMARY KEY NOT NULL,
  friendly_name TEXT NOT NULL,
  url TEXT NOT NULL,
  status INTEGER NOT NULL,
  status_label TEXT NOT NULL,
  uptime_24h REAL NOT NULL DEFAULT 0,
  uptime_7d REAL NOT NULL DEFAULT 0,
  uptime_30d REAL NOT NULL DEFAULT 0,
  uptime_90d REAL NOT NULL DEFAULT 0,
  uptime_365d REAL NOT NULL DEFAULT 0,
  uptime_all_time REAL NOT NULL DEFAULT 0,
  avg_response_time_ms INTEGER,
  response_times_json TEXT,
  is_mock INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ssl_certificates (
  hostname TEXT PRIMARY KEY NOT NULL,
  valid INTEGER NOT NULL DEFAULT 1,
  issuer TEXT,
  valid_from TEXT,
  valid_to TEXT,
  days_remaining INTEGER,
  error TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS infomaniak_domains (
  id TEXT PRIMARY KEY NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  expired_at TEXT,
  days_remaining INTEGER,
  locked INTEGER NOT NULL DEFAULT 0,
  maintenance INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS infomaniak_infra (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT,
  expired_at TEXT,
  days_remaining INTEGER,
  storage_total_bytes INTEGER,
  storage_used_bytes INTEGER,
  locked INTEGER NOT NULL DEFAULT 0,
  maintenance INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloudflare_zones (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  plan TEXT,
  requests_7d INTEGER NOT NULL DEFAULT 0,
  cached_requests_7d INTEGER NOT NULL DEFAULT 0,
  threats_7d INTEGER NOT NULL DEFAULT 0,
  bytes_7d INTEGER NOT NULL DEFAULT 0,
  uniques_7d INTEGER NOT NULL DEFAULT 0,
  requests_24h INTEGER NOT NULL DEFAULT 0,
  threats_24h INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS cloudflare_tunnels (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  connections_count INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS domain_dns_info (
  domain TEXT PRIMARY KEY NOT NULL,
  registrar TEXT,
  registrar_raw TEXT,
  registrar_url TEXT,
  dns_provider TEXT,
  nameservers_json TEXT,
  rdap_expires_at TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_states (
  key TEXT PRIMARY KEY NOT NULL,
  source TEXT NOT NULL,
  label TEXT NOT NULL,
  state TEXT NOT NULL,
  detail TEXT NOT NULL,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  notified_alert INTEGER NOT NULL DEFAULT 0,
  cooldown_until TEXT,
  last_changed_at TEXT NOT NULL,
  last_notified_at TEXT
);

CREATE TABLE IF NOT EXISTS incident_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  incident_key TEXT NOT NULL,
  source TEXT NOT NULL,
  label TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'critical',
  detail TEXT NOT NULL,
  started_at TEXT NOT NULL,
  resolved_at TEXT,
  duration_sec INTEGER
);
CREATE INDEX IF NOT EXISTS incident_events_started_idx ON incident_events(started_at);
CREATE INDEX IF NOT EXISTS incident_events_key_open_idx ON incident_events(incident_key, resolved_at);

CREATE TABLE IF NOT EXISTS sync_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  source TEXT NOT NULL,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sync_logs_finished_idx ON sync_logs(finished_at);
`;

interface GlobalDbContainer {
  sqlite?: Database.Database;
  db?: BetterSQLite3Database<typeof schema>;
  dbPath?: string;
}

const globalForDb = globalThis as unknown as GlobalDbContainer;

export function resolveDatabasePath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(process.cwd(), 'data', 'dashboard.db');
}

function initializeSqlite(): Database.Database {
  const dbPath = resolveDatabasePath();
  if (globalForDb.sqlite && globalForDb.dbPath === dbPath) {
    return globalForDb.sqlite;
  }

  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('synchronous = NORMAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.exec(INIT_SQL);

  // Idempotent additive migrations for existing persistent SQLite databases
  const uptimeCols = new Set(
    (sqlite.prepare('PRAGMA table_info(uptime_monitors)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!uptimeCols.has('uptime_90d')) {
    sqlite.exec('ALTER TABLE uptime_monitors ADD COLUMN uptime_90d REAL NOT NULL DEFAULT 0;');
  }
  if (!uptimeCols.has('uptime_365d')) {
    sqlite.exec('ALTER TABLE uptime_monitors ADD COLUMN uptime_365d REAL NOT NULL DEFAULT 0;');
  }
  if (!uptimeCols.has('uptime_all_time')) {
    sqlite.exec('ALTER TABLE uptime_monitors ADD COLUMN uptime_all_time REAL NOT NULL DEFAULT 0;');
  }

  const alertCols = new Set(
    (sqlite.prepare('PRAGMA table_info(alert_states)').all() as Array<{ name: string }>).map(
      (c) => c.name
    )
  );
  if (!alertCols.has('consecutive_failures')) {
    sqlite.exec(
      "ALTER TABLE alert_states ADD COLUMN consecutive_failures INTEGER NOT NULL DEFAULT 0; UPDATE alert_states SET consecutive_failures = CASE WHEN state = 'alert' THEN 2 ELSE 0 END;"
    );
  }
  if (!alertCols.has('notified_alert')) {
    sqlite.exec(
      "ALTER TABLE alert_states ADD COLUMN notified_alert INTEGER NOT NULL DEFAULT 0; UPDATE alert_states SET notified_alert = CASE WHEN state = 'alert' THEN 1 ELSE 0 END;"
    );
  }
  if (!alertCols.has('cooldown_until')) {
    sqlite.exec('ALTER TABLE alert_states ADD COLUMN cooldown_until TEXT;');
  }

  globalForDb.sqlite = sqlite;
  globalForDb.db = drizzle(sqlite, { schema });
  globalForDb.dbPath = dbPath;

  return sqlite;
}

export function getSqlite(): Database.Database {
  return initializeSqlite();
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  initializeSqlite();
  return globalForDb.db!;
}

export function checkDatabaseHealth(): { ok: boolean; latencyMs: number; error?: string } {
  const start = performance.now();
  try {
    const sqlite = getSqlite();
    const row = sqlite.prepare('SELECT 1 AS alive').get() as { alive?: number } | undefined;
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    if (row?.alive !== 1) {
      return { ok: false, latencyMs, error: 'Unexpected probe result' };
    }
    return { ok: true, latencyMs };
  } catch (err) {
    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    return {
      ok: false,
      latencyMs,
      error: err instanceof Error ? err.message : 'Unknown database error',
    };
  }
}
