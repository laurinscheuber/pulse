import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';

// ---------------------------------------------------------------------------
// Module 1: Google Search Console
// ---------------------------------------------------------------------------

export const gscProperties = sqliteTable('gsc_properties', {
  id: text('id').primaryKey(),
  siteUrl: text('site_url').notNull().unique(),
  displayName: text('display_name').notNull(),
  permissionLevel: text('permission_level').notNull().default('siteOwner'),
  isMock: integer('is_mock', { mode: 'boolean' }).notNull().default(false),
  lastSyncedAt: text('last_synced_at').notNull(),
});

export const gscDailyMetrics = sqliteTable(
  'gsc_daily_metrics',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    propertyId: text('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    date: text('date').notNull(), // YYYY-MM-DD
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    ctr: real('ctr').notNull().default(0), // 0..1
    position: real('position').notNull().default(0),
  },
  (table) => [
    uniqueIndex('gsc_daily_property_date_idx').on(table.propertyId, table.date),
    index('gsc_daily_date_idx').on(table.date),
  ]
);

export const gscTopKeywords = sqliteTable(
  'gsc_top_keywords',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    propertyId: text('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    periodDays: integer('period_days').notNull().default(28),
    query: text('query').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    ctr: real('ctr').notNull().default(0),
    position: real('position').notNull().default(0),
  },
  (table) => [
    index('gsc_keywords_property_period_idx').on(
      table.propertyId,
      table.periodDays
    ),
  ]
);

export const gscTopPages = sqliteTable(
  'gsc_top_pages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    propertyId: text('property_id')
      .notNull()
      .references(() => gscProperties.id, { onDelete: 'cascade' }),
    periodDays: integer('period_days').notNull().default(28),
    page: text('page').notNull(),
    clicks: integer('clicks').notNull().default(0),
    impressions: integer('impressions').notNull().default(0),
    ctr: real('ctr').notNull().default(0),
    position: real('position').notNull().default(0),
  },
  (table) => [
    index('gsc_pages_property_period_idx').on(
      table.propertyId,
      table.periodDays
    ),
  ]
);

// ---------------------------------------------------------------------------
// Module 2: Multi-Coolify Server & Project Status
// ---------------------------------------------------------------------------

export const coolifyInstances = sqliteTable('coolify_instances', {
  name: text('name').primaryKey(),
  role: text('role').notNull().default('primary'), // 'primary' | 'failover' | 'secondary'
  baseUrl: text('base_url').notNull(),
  reachable: integer('reachable', { mode: 'boolean' }).notNull().default(true),
  errorMessage: text('error_message'),
  resourceCount: integer('resource_count').notNull().default(0),
  isMock: integer('is_mock', { mode: 'boolean' }).notNull().default(false),
  syncedAt: text('synced_at').notNull(),
});

export const coolifyResources = sqliteTable(
  'coolify_resources',
  {
    id: text('id').primaryKey(), // `${instanceName}:${resourceType}:${resourceUuid}`
    instanceName: text('instance_name')
      .notNull()
      .references(() => coolifyInstances.name, { onDelete: 'cascade' }),
    instanceUrl: text('instance_url').notNull(),
    resourceUuid: text('resource_uuid').notNull(),
    resourceType: text('resource_type').notNull(), // 'application' | 'service'
    name: text('name').notNull(),
    fqdn: text('fqdn'),
    status: text('status').notNull(), // 'running' | 'stopped' | 'restarting' | 'degraded' | 'unknown'
    rawStatus: text('raw_status').notNull(),
    lastDeployedAt: text('last_deployed_at'),
    repository: text('repository'),
    isMock: integer('is_mock', { mode: 'boolean' }).notNull().default(false),
    syncedAt: text('synced_at').notNull(),
  },
  (table) => [index('coolify_resources_instance_idx').on(table.instanceName)]
);

// ---------------------------------------------------------------------------
// Module 3: UptimeRobot Monitors
// ---------------------------------------------------------------------------

export const uptimeMonitors = sqliteTable('uptime_monitors', {
  id: text('id').primaryKey(),
  friendlyName: text('friendly_name').notNull(),
  url: text('url').notNull(),
  status: integer('status').notNull(), // UptimeRobot status code
  statusLabel: text('status_label').notNull(), // 'up' | 'down' | 'seems_down' | 'paused' | 'unknown'
  uptime24h: real('uptime_24h').notNull().default(0),
  uptime7d: real('uptime_7d').notNull().default(0),
  uptime30d: real('uptime_30d').notNull().default(0),
  uptime90d: real('uptime_90d').notNull().default(0),
  uptime365d: real('uptime_365d').notNull().default(0),
  uptimeAllTime: real('uptime_all_time').notNull().default(0),
  avgResponseTimeMs: integer('avg_response_time_ms'),
  responseTimesJson: text('response_times_json'), // JSON array of { datetime: number, value: number }
  isMock: integer('is_mock', { mode: 'boolean' }).notNull().default(false),
  syncedAt: text('synced_at').notNull(),
});

// ---------------------------------------------------------------------------
// Module 4: TLS / SSL Certificate Expiry Monitor
// ---------------------------------------------------------------------------

export const sslCertificates = sqliteTable('ssl_certificates', {
  hostname: text('hostname').primaryKey(),
  valid: integer('valid', { mode: 'boolean' }).notNull().default(true),
  issuer: text('issuer'),
  validFrom: text('valid_from'),
  validTo: text('valid_to'),
  daysRemaining: integer('days_remaining'),
  error: text('error'),
  checkedAt: text('checked_at').notNull(),
});

// ---------------------------------------------------------------------------
// Module 5: Infomaniak (Domains, Swiss Backup, VPS)
// ---------------------------------------------------------------------------

export const infomaniakDomains = sqliteTable('infomaniak_domains', {
  id: text('id').primaryKey(),
  domain: text('domain').notNull().unique(),
  expiredAt: text('expired_at'),
  daysRemaining: integer('days_remaining'),
  locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
  maintenance: integer('maintenance', { mode: 'boolean' }).notNull().default(false),
  syncedAt: text('synced_at').notNull(),
});

export const infomaniakInfra = sqliteTable('infomaniak_infra', {
  id: text('id').primaryKey(), // e.g. 'vps:47724', 'swiss_backup:40011'
  kind: text('kind').notNull(), // 'vps' | 'swiss_backup'
  name: text('name').notNull(),
  detail: text('detail'),
  expiredAt: text('expired_at'),
  daysRemaining: integer('days_remaining'),
  storageTotalBytes: integer('storage_total_bytes'),
  storageUsedBytes: integer('storage_used_bytes'),
  locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
  maintenance: integer('maintenance', { mode: 'boolean' }).notNull().default(false),
  syncedAt: text('synced_at').notNull(),
});

// ---------------------------------------------------------------------------
// Module 6: Cloudflare (Zones 7d Edge Analytics & Tunnels)
// ---------------------------------------------------------------------------

export const cloudflareZones = sqliteTable('cloudflare_zones', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  status: text('status').notNull().default('active'),
  plan: text('plan'),
  requests7d: integer('requests_7d').notNull().default(0),
  cachedRequests7d: integer('cached_requests_7d').notNull().default(0),
  threats7d: integer('threats_7d').notNull().default(0),
  bytes7d: integer('bytes_7d').notNull().default(0),
  uniques7d: integer('uniques_7d').notNull().default(0),
  requests24h: integer('requests_24h').notNull().default(0),
  threats24h: integer('threats_24h').notNull().default(0),
  syncedAt: text('synced_at').notNull(),
});

export const cloudflareTunnels = sqliteTable('cloudflare_tunnels', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  status: text('status').notNull(),
  connectionsCount: integer('connections_count').notNull().default(0),
  syncedAt: text('synced_at').notNull(),
});

// ---------------------------------------------------------------------------
// Module 7: Domain DNS / Nameserver & RDAP Registrar Intelligence
// ---------------------------------------------------------------------------

export const domainDnsInfo = sqliteTable('domain_dns_info', {
  domain: text('domain').primaryKey(),
  registrar: text('registrar'),
  registrarRaw: text('registrar_raw'),
  registrarUrl: text('registrar_url'),
  dnsProvider: text('dns_provider'),
  nameserversJson: text('nameservers_json'), // JSON string[]
  rdapExpiresAt: text('rdap_expires_at'),
  checkedAt: text('checked_at').notNull(),
});

// ---------------------------------------------------------------------------
// Incident Alert State Tracking & Historical Timeline (MTTR)
// ---------------------------------------------------------------------------

export const alertStates = sqliteTable('alert_states', {
  key: text('key').primaryKey(), // e.g. 'uptime:12345', 'coolify:instance:Cloud VPS', 'ssl:invoicy.ch'
  source: text('source').notNull(), // 'uptime' | 'coolify' | 'ssl' | 'host'
  label: text('label').notNull(),
  state: text('state').notNull(), // 'ok' | 'pending' | 'alert'
  detail: text('detail').notNull(),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  notifiedAlert: integer('notified_alert', { mode: 'boolean' })
    .notNull()
    .default(false),
  cooldownUntil: text('cooldown_until'),
  lastChangedAt: text('last_changed_at').notNull(),
  lastNotifiedAt: text('last_notified_at'),
});

export const incidentEvents = sqliteTable(
  'incident_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    incidentKey: text('incident_key').notNull(),
    source: text('source').notNull(), // 'uptime' | 'coolify' | 'ssl' | 'host'
    label: text('label').notNull(),
    severity: text('severity').notNull().default('critical'), // 'critical' | 'warning'
    detail: text('detail').notNull(),
    startedAt: text('started_at').notNull(),
    resolvedAt: text('resolved_at'),
    durationSec: integer('duration_sec'),
  },
  (table) => [
    index('incident_events_started_idx').on(table.startedAt),
    index('incident_events_key_open_idx').on(table.incidentKey, table.resolvedAt),
  ]
);

// ---------------------------------------------------------------------------
// Sync Logs
// ---------------------------------------------------------------------------

export const syncLogs = sqliteTable(
  'sync_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    source: text('source').notNull(), // 'all' | 'gsc' | 'coolify' | 'uptimerobot'
    trigger: text('trigger').notNull(), // 'cron' | 'manual' | 'startup'
    status: text('status').notNull(), // 'success' | 'partial' | 'error'
    message: text('message').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at').notNull(),
  },
  (table) => [index('sync_logs_finished_idx').on(table.finishedAt)]
);

export type GscPropertyRow = typeof gscProperties.$inferSelect;
export type GscDailyMetricRow = typeof gscDailyMetrics.$inferSelect;
export type GscTopKeywordRow = typeof gscTopKeywords.$inferSelect;
export type GscTopPageRow = typeof gscTopPages.$inferSelect;
export type CoolifyInstanceRow = typeof coolifyInstances.$inferSelect;
export type CoolifyResourceRow = typeof coolifyResources.$inferSelect;
export type UptimeMonitorRow = typeof uptimeMonitors.$inferSelect;
export type SslCertificateRow = typeof sslCertificates.$inferSelect;
export type InfomaniakDomainRow = typeof infomaniakDomains.$inferSelect;
export type InfomaniakInfraRow = typeof infomaniakInfra.$inferSelect;
export type CloudflareZoneRow = typeof cloudflareZones.$inferSelect;
export type CloudflareTunnelRow = typeof cloudflareTunnels.$inferSelect;
export type DomainDnsInfoRow = typeof domainDnsInfo.$inferSelect;
export type IncidentEventRow = typeof incidentEvents.$inferSelect;
export type SyncLogRow = typeof syncLogs.$inferSelect;
