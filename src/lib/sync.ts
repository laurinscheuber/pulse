import { and, desc, eq, isNull, notInArray } from 'drizzle-orm';
import { getDb, getSqlite } from '@/db';
import {
  alertStates,
  cloudflareTunnels,
  cloudflareZones,
  coolifyInstances,
  coolifyResources,
  domainDnsInfo,
  gscDailyMetrics,
  gscProperties,
  gscTopKeywords,
  gscTopPages,
  incidentEvents,
  infomaniakDomains,
  infomaniakInfra,
  sslCertificates,
  syncLogs,
  uptimeMonitors,
} from '@/db/schema';
import { fetchCloudflareData } from '@/lib/clients/cloudflare';
import { fetchCoolifyData, type CoolifyFetchResult } from '@/lib/clients/coolify';
import {
  extractApexDomain,
  inspectDomainIntel,
} from '@/lib/clients/domain-intel';
import { fetchGscData, type GscFetchResult } from '@/lib/clients/gsc';
import { fetchInfomaniakData } from '@/lib/clients/infomaniak';
import { sendNtfyAlert } from '@/lib/clients/ntfy';
import {
  extractCheckableHostnames,
  probeSslCertificatesBatch,
} from '@/lib/clients/ssl';
import {
  fetchUptimeRobotData,
  type UptimeFetchResult,
} from '@/lib/clients/uptimerobot';
import { extractHostname, isDefaultCriticalName, isParkedWarmStandby } from '@/lib/fleet';
import { collectLocalHostMetrics } from '@/lib/host-metrics';

export type SyncSource = 'gsc' | 'coolify' | 'uptimerobot';
export type SyncTrigger = 'cron' | 'health_cron' | 'manual' | 'startup';

export interface SourceSyncOutcome {
  source: SyncSource;
  ok: boolean;
  isMock: boolean;
  count: number;
  warnings: string[];
  error?: string;
}

export interface FullSyncResult {
  status: 'success' | 'partial' | 'error';
  trigger: SyncTrigger;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  outcomes: SourceSyncOutcome[];
  alreadyRunning?: boolean;
}

interface GlobalSyncState {
  activeSync: Promise<FullSyncResult> | null;
}

const globalForSync = globalThis as unknown as GlobalSyncState;

export function isSyncInProgress(): boolean {
  return Boolean(globalForSync.activeSync);
}

function persistGscResult(result: GscFetchResult, syncedAt: string): number {
  const sqlite = getSqlite();
  const db = getDb();

  const tx = sqlite.transaction(() => {
    const propertyIds = result.properties.map((p) => p.id);

    if (propertyIds.length === 0) {
      db.delete(gscProperties).run();
      return;
    }

    db.delete(gscProperties)
      .where(notInArray(gscProperties.id, propertyIds))
      .run();

    for (const prop of result.properties) {
      db.insert(gscProperties)
        .values({
          id: prop.id,
          siteUrl: prop.siteUrl,
          displayName: prop.displayName,
          permissionLevel: prop.permissionLevel,
          isMock: prop.isMock,
          lastSyncedAt: syncedAt,
        })
        .onConflictDoUpdate({
          target: gscProperties.id,
          set: {
            siteUrl: prop.siteUrl,
            displayName: prop.displayName,
            permissionLevel: prop.permissionLevel,
            isMock: prop.isMock,
            lastSyncedAt: syncedAt,
          },
        })
        .run();

      db.delete(gscDailyMetrics)
        .where(eq(gscDailyMetrics.propertyId, prop.id))
        .run();
      if (prop.dailyMetrics.length > 0) {
        db.insert(gscDailyMetrics)
          .values(
            prop.dailyMetrics.map((m) => ({
              propertyId: prop.id,
              date: m.date,
              clicks: m.clicks,
              impressions: m.impressions,
              ctr: m.ctr,
              position: m.position,
            }))
          )
          .run();
      }

      db.delete(gscTopKeywords)
        .where(eq(gscTopKeywords.propertyId, prop.id))
        .run();
      if (prop.topKeywords.length > 0) {
        db.insert(gscTopKeywords)
          .values(
            prop.topKeywords.map((kw) => ({
              propertyId: prop.id,
              periodDays: kw.periodDays,
              query: kw.query,
              clicks: kw.clicks,
              impressions: kw.impressions,
              ctr: kw.ctr,
              position: kw.position,
            }))
          )
          .run();
      }

      db.delete(gscTopPages)
        .where(eq(gscTopPages.propertyId, prop.id))
        .run();
      if (prop.topPages.length > 0) {
        db.insert(gscTopPages)
          .values(
            prop.topPages.map((pg) => ({
              propertyId: prop.id,
              periodDays: pg.periodDays,
              page: pg.page,
              clicks: pg.clicks,
              impressions: pg.impressions,
              ctr: pg.ctr,
              position: pg.position,
            }))
          )
          .run();
      }
    }
  });

  tx();
  return result.properties.length;
}

function persistCoolifyResult(
  result: CoolifyFetchResult,
  syncedAt: string
): number {
  const sqlite = getSqlite();
  const db = getDb();

  const tx = sqlite.transaction(() => {
    const names = result.instances.map((i) => i.name);

    if (names.length === 0) {
      db.delete(coolifyInstances).run();
      return;
    }

    db.delete(coolifyInstances)
      .where(notInArray(coolifyInstances.name, names))
      .run();

    for (const inst of result.instances) {
      db.insert(coolifyInstances)
        .values({
          name: inst.name,
          role: inst.role,
          baseUrl: inst.baseUrl,
          reachable: inst.reachable,
          errorMessage: inst.errorMessage,
          resourceCount: inst.resourceCount,
          isMock: inst.isMock,
          syncedAt,
        })
        .onConflictDoUpdate({
          target: coolifyInstances.name,
          set: {
            role: inst.role,
            baseUrl: inst.baseUrl,
            reachable: inst.reachable,
            errorMessage: inst.errorMessage,
            resourceCount: inst.reachable ? inst.resourceCount : undefined,
            isMock: inst.isMock,
            syncedAt,
          },
        })
        .run();

      if (inst.reachable) {
        db.delete(coolifyResources)
          .where(eq(coolifyResources.instanceName, inst.name))
          .run();
      }
    }

    if (result.resources.length > 0) {
      db.insert(coolifyResources)
        .values(
          result.resources.map((r) => ({
            id: r.id,
            instanceName: r.instanceName,
            instanceUrl: r.instanceUrl,
            resourceUuid: r.resourceUuid,
            resourceType: r.resourceType,
            name: r.name,
            fqdn: r.fqdn,
            status: r.status,
            rawStatus: r.rawStatus,
            lastDeployedAt: r.lastDeployedAt,
            repository: r.repository,
            isMock: r.isMock,
            syncedAt,
          }))
        )
        .run();
    }
  });

  tx();
  return result.resources.length;
}

function persistUptimeResult(
  result: UptimeFetchResult,
  syncedAt: string
): number {
  const sqlite = getSqlite();
  const db = getDb();

  const tx = sqlite.transaction(() => {
    db.delete(uptimeMonitors).run();
    if (result.monitors.length > 0) {
      db.insert(uptimeMonitors)
        .values(
          result.monitors.map((m) => ({
            id: m.id,
            friendlyName: m.friendlyName,
            url: m.url,
            status: m.status,
            statusLabel: m.statusLabel,
            uptime24h: m.uptime24h,
            uptime7d: m.uptime7d,
            uptime30d: m.uptime30d,
            uptime90d: m.uptime90d,
            uptime365d: m.uptime365d,
            uptimeAllTime: m.uptimeAllTime,
            avgResponseTimeMs: m.avgResponseTimeMs,
            responseTimesJson: JSON.stringify(m.responseTimes),
            isMock: m.isMock,
            syncedAt,
          }))
        )
        .run();
    }
  });

  tx();
  return result.monitors.length;
}

interface ObservedCheck {
  key: string;
  source: 'uptime' | 'coolify' | 'ssl' | 'host' | 'infomaniak' | 'cloudflare';
  severity: 'critical' | 'warning';
  label: string;
  state: 'ok' | 'alert';
  detail: string;
  /** Consecutive failing checks required before opening an incident & sending alerts. */
  confirmChecks: number;
  /** Cooldown (minutes) after an alert notification to suppress flapping spam. */
  cooldownMinutes: number;
}

async function syncInfomaniak(force: boolean): Promise<void> {
  if (!process.env.INFOMANIAK_API_TOKEN?.trim()) return;
  const db = getDb();

  if (!force) {
    const existing = db.select().from(infomaniakDomains).all();
    if (existing.length > 0) {
      const newestMs = Math.max(
        ...existing.map((r) => Date.parse(r.syncedAt) || 0)
      );
      if (Date.now() - newestMs < 6 * 60 * 60 * 1000) return;
    }
  }

  const res = await fetchInfomaniakData();
  if (!res.configured) return;
  const syncedAt = new Date().toISOString();
  const sqlite = getSqlite();

  const tx = sqlite.transaction(() => {
    if (res.domains.length > 0) {
      db.delete(infomaniakDomains).run();
      for (const d of res.domains) {
        db.insert(infomaniakDomains)
          .values({
            id: d.id,
            domain: d.domain,
            expiredAt: d.expiredAt,
            daysRemaining: d.daysRemaining,
            locked: d.locked,
            maintenance: d.maintenance,
            syncedAt,
          })
          .run();
      }
    }

    if (res.infra.length > 0) {
      db.delete(infomaniakInfra).run();
      for (const item of res.infra) {
        db.insert(infomaniakInfra)
          .values({
            id: item.id,
            kind: item.kind,
            name: item.name,
            detail: item.detail,
            expiredAt: item.expiredAt,
            daysRemaining: item.daysRemaining,
            storageTotalBytes: item.storageTotalBytes,
            storageUsedBytes: item.storageUsedBytes,
            locked: item.locked,
            maintenance: item.maintenance,
            syncedAt,
          })
          .run();
      }
    }
  });
  tx();
}

async function syncCloudflare(): Promise<void> {
  if (!process.env.CLOUDFLARE_API_TOKEN?.trim()) return;
  const res = await fetchCloudflareData();
  if (!res.configured) return;

  const db = getDb();
  const syncedAt = new Date().toISOString();
  const sqlite = getSqlite();

  const tx = sqlite.transaction(() => {
    if (res.zones.length > 0) {
      db.delete(cloudflareZones).run();
      for (const z of res.zones) {
        db.insert(cloudflareZones)
          .values({
            id: z.id,
            name: z.name,
            status: z.status,
            plan: z.plan,
            requests7d: z.requests7d,
            cachedRequests7d: z.cachedRequests7d,
            threats7d: z.threats7d,
            bytes7d: z.bytes7d,
            uniques7d: z.uniques7d,
            requests24h: z.requests24h,
            threats24h: z.threats24h,
            syncedAt,
          })
          .run();
      }
    }

    if (res.tunnels.length > 0) {
      db.delete(cloudflareTunnels).run();
      for (const t of res.tunnels) {
        db.insert(cloudflareTunnels)
          .values({
            id: t.id,
            name: t.name,
            status: t.status,
            connectionsCount: t.connectionsCount,
            syncedAt,
          })
          .run();
      }
    }
  });
  tx();
}

async function syncSslCertificates(force: boolean): Promise<number> {
  const db = getDb();
  const existingCerts = db.select().from(sslCertificates).all();

  if (!force && existingCerts.length > 0) {
    const newestMs = Math.max(
      ...existingCerts.map((c) => Date.parse(c.checkedAt) || 0)
    );
    const sixHoursMs = 6 * 60 * 60 * 1000;
    if (Date.now() - newestMs < sixHoursMs) {
      return existingCerts.length;
    }
  }

  const resources = db.select().from(coolifyResources).all();
  const monitors = db.select().from(uptimeMonitors).all();
  const cfZones = db.select().from(cloudflareZones).all();
  const urls: Array<string | null | undefined> = [
    'https://pulse.scheuber.dev',
    ...resources
      .filter((r) => !r.isMock && !isParkedWarmStandby(r.name, r.status, r.rawStatus))
      .map((r) => r.fqdn),
    ...monitors.filter((m) => !m.isMock).map((m) => m.url),
    ...cfZones.map((z) => `https://${z.name}`),
  ];

  const hostnames = extractCheckableHostnames(urls);
  if (hostnames.length === 0) return 0;

  const probes = await probeSslCertificatesBatch(hostnames, 8);
  const sqlite = getSqlite();

  const tx = sqlite.transaction(() => {
    db.delete(sslCertificates).run();
    for (const p of probes) {
      db.insert(sslCertificates)
        .values({
          hostname: p.hostname,
          valid: p.valid,
          issuer: p.issuer,
          validFrom: p.validFrom,
          validTo: p.validTo,
          daysRemaining: p.daysRemaining,
          error: p.error,
          checkedAt: p.checkedAt,
        })
        .run();
    }
  });
  tx();

  return probes.length;
}

export async function syncDomainIntel(force: boolean): Promise<number> {
  const db = getDb();
  const existing = db.select().from(domainDnsInfo).all();
  const existingMap = new Map(existing.map((row) => [row.domain.toLowerCase(), row]));

  const ikDomains = db.select().from(infomaniakDomains).all();
  const cfZones = db.select().from(cloudflareZones).all();
  const resources = db.select().from(coolifyResources).all();
  const monitors = db.select().from(uptimeMonitors).all();
  const props = db.select().from(gscProperties).all();

  const allDomains = new Set<string>();
  for (const d of ikDomains) {
    const apex = extractApexDomain(d.domain);
    if (apex) allDomains.add(apex);
  }
  for (const z of cfZones) {
    const apex = extractApexDomain(z.name);
    if (apex) allDomains.add(apex);
  }
  for (const r of resources) {
    if (r.isMock || !r.fqdn) continue;
    for (const part of r.fqdn.split(',')) {
      const apex = extractApexDomain(part);
      if (apex) allDomains.add(apex);
    }
  }
  for (const m of monitors) {
    if (m.isMock) continue;
    const apex = extractApexDomain(m.url);
    if (apex) allDomains.add(apex);
  }
  for (const p of props) {
    if (p.isMock) continue;
    const apex = extractApexDomain(p.siteUrl);
    if (apex) allDomains.add(apex);
  }

  if (allDomains.size === 0) return 0;

  const twelveHoursMs = 12 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const toInspect = force
    ? [...allDomains]
    : [...allDomains].filter((dom) => {
        const row = existingMap.get(dom);
        if (!row) return true;
        return nowMs - (Date.parse(row.checkedAt) || 0) >= twelveHoursMs;
      });

  if (toInspect.length === 0) return existing.length;

  const intel = await inspectDomainIntel(toInspect, 6);
  const checkedAt = new Date().toISOString();
  const sqlite = getSqlite();

  const tx = sqlite.transaction(() => {
    for (const item of intel) {
      const prev = existingMap.get(item.domain);
      db.insert(domainDnsInfo)
        .values({
          domain: item.domain,
          registrar: item.registrar ?? prev?.registrar ?? null,
          registrarRaw: item.registrarRaw ?? prev?.registrarRaw ?? null,
          registrarUrl: item.registrarUrl ?? prev?.registrarUrl ?? null,
          dnsProvider: item.dnsProvider ?? prev?.dnsProvider ?? null,
          nameserversJson:
            item.nameservers.length > 0
              ? JSON.stringify(item.nameservers)
              : prev?.nameserversJson ?? null,
          rdapExpiresAt: item.rdapExpiresAt ?? prev?.rdapExpiresAt ?? null,
          checkedAt,
        })
        .onConflictDoUpdate({
          target: domainDnsInfo.domain,
          set: {
            registrar: item.registrar ?? prev?.registrar ?? null,
            registrarRaw: item.registrarRaw ?? prev?.registrarRaw ?? null,
            registrarUrl: item.registrarUrl ?? prev?.registrarUrl ?? null,
            dnsProvider: item.dnsProvider ?? prev?.dnsProvider ?? null,
            nameserversJson:
              item.nameservers.length > 0
                ? JSON.stringify(item.nameservers)
                : prev?.nameserversJson ?? null,
            rdapExpiresAt: item.rdapExpiresAt ?? prev?.rdapExpiresAt ?? null,
            checkedAt,
          },
        })
        .run();
    }
  });
  tx();

  return intel.length;
}

/**
 * Compares live Coolify, UptimeRobot, SSL, and Host metrics against `alert_states`.
 * Fires a single push/email notification on state transitions (ok -> alert or alert -> ok),
 * and records every outage + recovery duration into `incident_events` for MTTR tracking.
 */
async function evaluateIncidentTransitions(
  checkedSources: SyncSource[]
): Promise<void> {
  const checkUptime = checkedSources.includes('uptimerobot');
  const checkCoolify = checkedSources.includes('coolify');
  if (!checkUptime && !checkCoolify) return;

  const db = getDb();
  const observed: ObservedCheck[] = [];

  // Track actively monitored public hostnames so production Coolify apps get tighter thresholds
  const monitoredHosts = new Set<string>();
  const allMonitors = db.select().from(uptimeMonitors).all();
  for (const m of allMonitors) {
    if (m.isMock || m.statusLabel === 'paused') continue;
    const h = extractHostname(m.url);
    if (h) monitoredHosts.add(h);
  }

  if (checkUptime) {
    for (const m of allMonitors) {
      if (m.isMock || m.statusLabel === 'paused') continue;
      const isAlert = m.statusLabel === 'down' || m.statusLabel === 'seems_down';
      const isHardDown = m.statusLabel === 'down';
      observed.push({
        key: `uptime:${m.id}`,
        source: 'uptime',
        severity: isHardDown ? 'critical' : 'warning',
        label: m.friendlyName,
        state: isAlert ? 'alert' : 'ok',
        detail: isAlert
          ? `${m.friendlyName} (${m.url}) is ${m.statusLabel.replace('_', ' ').toUpperCase()}`
          : `${m.friendlyName} (${m.url}) recovered (UP)`,
        // UptimeRobot confirms DOWN internally; debounce transient seems_down across 2 checks
        confirmChecks: isHardDown ? 1 : 2,
        cooldownMinutes: 30,
      });
    }
  }

  if (checkCoolify) {
    const instances = db.select().from(coolifyInstances).all();
    for (const inst of instances) {
      if (inst.isMock) continue;
      observed.push({
        key: `coolify:instance:${inst.name}`,
        source: 'coolify',
        severity: 'critical',
        label: `Coolify ${inst.name}`,
        state: inst.reachable ? 'ok' : 'alert',
        detail: inst.reachable
          ? `Coolify server "${inst.name}" is reachable again`
          : `Coolify server "${inst.name}" unreachable: ${inst.errorMessage ?? 'connection error'}`,
        confirmChecks: 1,
        cooldownMinutes: 30,
      });
    }

    const resources = db.select().from(coolifyResources).all();
    for (const res of resources) {
      if (res.isMock) continue;
      const parkedWarmStandby = isParkedWarmStandby(
        res.name,
        res.status,
        res.rawStatus
      );
      const isAlert =
        !parkedWarmStandby &&
        (res.status === 'degraded' ||
          res.status === 'restarting' ||
          res.status === 'stopped');
      const rawLower = res.rawStatus.toLowerCase();
      const isStarting = rawLower.includes('starting');
      const resHost = extractHostname(res.fqdn?.split(',')[0]);
      const isCriticalApp =
        isDefaultCriticalName(res.name) ||
        (resHost !== null && monitoredHosts.has(resHost));

      observed.push({
        key: `coolify:resource:${res.id}`,
        source: 'coolify',
        severity:
          res.status === 'degraded' && !isStarting ? 'critical' : 'warning',
        label: `${res.name} (${res.instanceName})`,
        state: isAlert ? 'alert' : 'ok',
        detail: isAlert
          ? `${res.name} on ${res.instanceName} stayed ${res.status.toUpperCase()} (${res.rawStatus})`
          : `${res.name} on ${res.instanceName} is RUNNING again`,
        // Ignore brief deploy swaps / single-tick restarts:
        // 2 consecutive checks (~5-10m) for critical/monitored apps, 3 checks (~10-15m) for side projects
        confirmChecks: isCriticalApp ? 2 : 3,
        cooldownMinutes: isCriticalApp ? 30 : 60,
      });
    }
  }

  // Evaluate SSL certificate expiry ONLY for actively hosted apps / UptimeRobot monitors
  const activeHosts = new Set<string>(['pulse.scheuber.dev']);
  const toHost = (raw?: string | null): string | null => {
    if (!raw) return null;
    try {
      const u = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      return new URL(u).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      return null;
    }
  };
  for (const r of db.select().from(coolifyResources).all()) {
    if (r.isMock) continue;
    const h = toHost(r.fqdn);
    if (h) activeHosts.add(h);
  }
  for (const m of allMonitors) {
    if (m.isMock) continue;
    const h = toHost(m.url);
    if (h) activeHosts.add(h);
  }

  const certs = db.select().from(sslCertificates).all();
  for (const cert of certs) {
    const cleanHost = cert.hostname.replace(/^www\./i, '').toLowerCase();
    if (!activeHosts.has(cleanHost)) continue;
    const expiringSoon =
      cert.daysRemaining !== null && cert.daysRemaining <= 14;
    const isAlert = !cert.valid || expiringSoon;
    const isCritical =
      !cert.valid || (cert.daysRemaining !== null && cert.daysRemaining <= 3);
    observed.push({
      key: `ssl:${cert.hostname}`,
      source: 'ssl',
      severity: isCritical ? 'critical' : 'warning',
      label: `SSL ${cert.hostname}`,
      state: isAlert ? 'alert' : 'ok',
      detail: isAlert
        ? cert.valid && cert.daysRemaining !== null
          ? `TLS certificate for ${cert.hostname} expires in ${cert.daysRemaining}d (${cert.issuer ?? 'unknown issuer'})`
          : `TLS certificate error for ${cert.hostname}: ${cert.error ?? 'invalid'}`
        : `TLS certificate for ${cert.hostname} is valid (${cert.daysRemaining ?? '?'}d left)`,
      confirmChecks: 1,
      cooldownMinutes: 720,
    });
  }

  // Evaluate local host resource pressure (RAM >= 90% or Disk >= 90% sustained across 2 checks)
  const host = collectLocalHostMetrics();
  observed.push({
    key: `host:mem:${host.nodeName}`,
    source: 'host',
    severity: host.memUsedPct >= 95 ? 'critical' : 'warning',
    label: `RAM ${host.nodeName}`,
    state: host.memUsedPct >= 90 ? 'alert' : 'ok',
    detail:
      host.memUsedPct >= 90
        ? `Sustained high memory usage on ${host.nodeName}: ${host.memUsedPct}% used`
        : `Memory usage on ${host.nodeName} normalized (${host.memUsedPct}%)`,
    confirmChecks: 2,
    cooldownMinutes: 60,
  });
  if (host.diskUsedPct !== null) {
    observed.push({
      key: `host:disk:${host.nodeName}`,
      source: 'host',
      severity: host.diskUsedPct >= 95 ? 'critical' : 'warning',
      label: `Disk ${host.nodeName}`,
      state: host.diskUsedPct >= 90 ? 'alert' : 'ok',
      detail:
        host.diskUsedPct >= 90
          ? `Sustained high disk usage on ${host.nodeName}: ${host.diskUsedPct}% used`
          : `Disk usage on ${host.nodeName} normalized (${host.diskUsedPct}%)`,
      confirmChecks: 2,
      cooldownMinutes: 60,
    });
  }

  // Evaluate Infomaniak domain renewals (alert <= 30d warning, <= 7d critical) & infra locks/maintenance
  const ikDomains = db.select().from(infomaniakDomains).all();
  for (const dom of ikDomains) {
    const expiring = dom.daysRemaining !== null && dom.daysRemaining <= 30;
    const isCritical = dom.daysRemaining !== null && dom.daysRemaining <= 7;
    observed.push({
      key: `infomaniak:domain:${dom.domain}`,
      source: 'infomaniak',
      severity: isCritical ? 'critical' : 'warning',
      label: `Domain ${dom.domain}`,
      state: expiring ? 'alert' : 'ok',
      detail: expiring
        ? `Infomaniak domain ${dom.domain} expires in ${dom.daysRemaining}d`
        : `Infomaniak domain ${dom.domain} renewed (${dom.daysRemaining ?? '?'}d left)`,
      confirmChecks: 1,
      cooldownMinutes: 720,
    });
  }

  const ikInfra = db.select().from(infomaniakInfra).all();
  for (const item of ikInfra) {
    const isIssue = item.maintenance || item.locked;
    observed.push({
      key: `infomaniak:infra:${item.id}`,
      source: 'infomaniak',
      severity: item.locked ? 'critical' : 'warning',
      label: `Infomaniak ${item.name}`,
      state: isIssue ? 'alert' : 'ok',
      detail: isIssue
        ? `Infomaniak ${item.name} flagged (${item.locked ? 'LOCKED' : 'MAINTENANCE'})`
        : `Infomaniak ${item.name} normal again`,
      confirmChecks: 1,
      cooldownMinutes: 360,
    });
  }

  // Evaluate Cloudflare Tunnel health (Mac-Mini-Coolify)
  const cfTunnels = db.select().from(cloudflareTunnels).all();
  for (const tun of cfTunnels) {
    const isAlert = tun.status.toLowerCase() !== 'healthy';
    observed.push({
      key: `cloudflare:tunnel:${tun.id}`,
      source: 'cloudflare',
      severity: 'critical',
      label: `Tunnel ${tun.name}`,
      state: isAlert ? 'alert' : 'ok',
      detail: isAlert
        ? `Cloudflare Tunnel "${tun.name}" is ${tun.status.toUpperCase()} (${tun.connectionsCount} connections)`
        : `Cloudflare Tunnel "${tun.name}" is HEALTHY again (${tun.connectionsCount} connections)`,
      confirmChecks: 1,
      cooldownMinutes: 30,
    });
  }

  // On standby/failover nodes, actively watch Primary Pulse health for instant VPS outage alerting
  const currentNodeName = process.env.NODE_NAME?.trim() || '';
  const isStandbyNode = /failover|mac|secondary/i.test(currentNodeName);
  const primaryHealthUrl = process.env.PRIMARY_HEALTH_URL?.trim() || '';
  let primaryPulseReachable = true;

  if (isStandbyNode && primaryHealthUrl) {
    let primaryErr: string | null = null;
    try {
      const probeUrl = new URL(primaryHealthUrl);
      probeUrl.searchParams.set('_cb', String(Date.now()));
      const res = await fetch(probeUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });
      const json = (await res.json().catch(() => null)) as { status?: string } | null;
      primaryPulseReachable = res.ok && json?.status === 'ok';
      if (!primaryPulseReachable) {
        primaryErr = `HTTP ${res.status}`;
      }
    } catch (err) {
      primaryPulseReachable = false;
      primaryErr = err instanceof Error ? err.message : 'unreachable';
    }

    observed.push({
      key: 'peer:primary-pulse',
      source: 'coolify',
      severity: 'critical',
      label: 'Primary Cloud VPS (Pulse)',
      state: primaryPulseReachable ? 'ok' : 'alert',
      detail: primaryPulseReachable
        ? `Primary Cloud VPS (${primaryHealthUrl}) is reachable again`
        : `Primary Cloud VPS (${primaryHealthUrl}) unreachable (${primaryErr ?? 'timeout'}) — Mac mini failover active`,
      confirmChecks: 1,
      cooldownMinutes: 30,
    });
  }

  if (observed.length === 0) return;

  const existing = db.select().from(alertStates).all();
  const existingMap = new Map(existing.map((row) => [row.key, row]));
  const isInitialSeed = existing.length === 0;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  const newAlerts: ObservedCheck[] = [];
  const recoveries: ObservedCheck[] = [];

  for (const item of observed) {
    const prev = existingMap.get(item.key);
    const prevState = prev?.state ?? 'ok';
    const prevFailures = prev?.consecutiveFailures ?? 0;
    const prevNotified = Boolean(prev?.notifiedAlert);
    const prevCooldownMs = prev?.cooldownUntil
      ? Date.parse(prev.cooldownUntil) || 0
      : 0;
    const inCooldown = prevCooldownMs > nowMs;

    let nextState: 'ok' | 'pending' | 'alert' = 'ok';
    let nextFailures = 0;
    let nextNotified = prevNotified;
    let nextCooldownUntil = prev?.cooldownUntil ?? null;
    let nextLastChangedAt = prev?.lastChangedAt ?? now;
    let nextLastNotifiedAt = prev?.lastNotifiedAt ?? null;

    if (item.state === 'alert') {
      nextFailures = prevFailures + 1;
      const firstFailMs =
        prevState === 'pending' && prev?.lastChangedAt
          ? Date.parse(prev.lastChangedAt) || nowMs
          : nowMs;
      const minConfirmDurationMs =
        item.confirmChecks > 1 ? (item.confirmChecks - 1) * 3 * 60 * 1000 : 0;
      const elapsedFailMs = Math.max(0, nowMs - firstFailMs);
      const confirmed =
        nextFailures >= item.confirmChecks &&
        elapsedFailMs >= minConfirmDurationMs;

      if (isInitialSeed) {
        // Seed initial state cleanly without blasting notifications on first boot
        nextState = confirmed ? 'alert' : 'pending';
        nextNotified = false;
        nextLastChangedAt = now;
      } else if (!prev && item.confirmChecks === 1) {
        // Newly discovered resource already failing on its very first scan: record quietly
        nextState = 'alert';
        nextNotified = false;
        nextLastChangedAt = now;
      } else if (!confirmed) {
        // Below confirmation threshold (e.g., 1st check during brief deploy/restart):
        // stay silent in 'pending' state and remember onset time
        nextState = 'pending';
        nextNotified = false;
        if (prevState === 'ok' || !prev) {
          nextLastChangedAt = now;
        }
      } else if (prevState !== 'alert') {
        // Confirmed transition into active 'alert' (from 'ok' or 'pending')
        nextState = 'alert';
        const incidentStartedAt =
          prevState === 'pending' && prev?.lastChangedAt
            ? prev.lastChangedAt
            : now;
        nextLastChangedAt = incidentStartedAt;

        db.insert(incidentEvents)
          .values({
            incidentKey: item.key,
            source: item.source,
            label: item.label,
            severity: item.severity,
            detail: item.detail,
            startedAt: incidentStartedAt,
            resolvedAt: null,
            durationSec: null,
          })
          .run();

        if (!inCooldown) {
          newAlerts.push(item);
          nextNotified = true;
          nextLastNotifiedAt = now;
          nextCooldownUntil = new Date(
            nowMs + item.cooldownMinutes * 60 * 1000
          ).toISOString();
        } else {
          // Recorded in Incident History, but email suppressed during anti-flap cooldown
          nextNotified = false;
        }
      } else {
        // Still in confirmed 'alert' state — no repeat email
        nextState = 'alert';
      }
    } else {
      // Observed healthy ('ok')
      nextState = 'ok';
      nextFailures = 0;

      if (!isInitialSeed && prevState === 'alert') {
        nextLastChangedAt = now;
        // Close open incident event(s) and compute accurate MTTR
        const openRows = db
          .select()
          .from(incidentEvents)
          .where(
            and(
              eq(incidentEvents.incidentKey, item.key),
              isNull(incidentEvents.resolvedAt)
            )
          )
          .all();
        for (const openRow of openRows) {
          const startedMs = Date.parse(openRow.startedAt) || nowMs;
          const durationSec = Math.max(0, Math.round((nowMs - startedMs) / 1000));
          db.update(incidentEvents)
            .set({ resolvedAt: now, durationSec })
            .where(eq(incidentEvents.id, openRow.id))
            .run();
        }

        // Only send a Recovery notification if we actually alerted on this incident!
        if (prevNotified) {
          recoveries.push(item);
          nextLastNotifiedAt = now;
        }
      } else if (prevState === 'pending') {
        // Recovered before reaching confirmation threshold: clear silently (zero emails!)
        nextLastChangedAt = now;
      }
      nextNotified = false;
    }

    db.insert(alertStates)
      .values({
        key: item.key,
        source: item.source,
        label: item.label,
        state: nextState,
        detail: item.detail,
        consecutiveFailures: nextFailures,
        notifiedAlert: nextNotified,
        cooldownUntil: nextCooldownUntil,
        lastChangedAt: nextLastChangedAt,
        lastNotifiedAt: nextLastNotifiedAt,
      })
      .onConflictDoUpdate({
        target: alertStates.key,
        set: {
          label: item.label,
          state: nextState,
          detail: item.detail,
          consecutiveFailures: nextFailures,
          notifiedAlert: nextNotified,
          cooldownUntil: nextCooldownUntil,
          lastChangedAt: nextLastChangedAt,
          lastNotifiedAt: nextLastNotifiedAt,
        },
      })
      .run();
  }

  // Keep latest 100 incident history rows
  const keepIncidents = db
    .select({ id: incidentEvents.id })
    .from(incidentEvents)
    .orderBy(desc(incidentEvents.id))
    .limit(100)
    .all();
  if (keepIncidents.length === 100) {
    db.delete(incidentEvents)
      .where(notInArray(incidentEvents.id, keepIncidents.map((r) => r.id)))
      .run();
  }

  // Active-passive alert ownership: standby node suppresses duplicate alerts while Primary VPS
  // is healthy, but immediately takes over dispatching if Primary VPS is unreachable or recovering.
  const hasPrimaryTransition = (items: ObservedCheck[]) =>
    items.some(
      (i) =>
        i.key === 'peer:primary-pulse' || i.key === 'coolify:instance:Cloud VPS'
    );
  const canDispatchOnThisNode =
    !isStandbyNode ||
    !primaryPulseReachable ||
    process.env.FORCE_STANDBY_ALERTS === 'true';

  if (
    newAlerts.length > 0 &&
    (canDispatchOnThisNode || hasPrimaryTransition(newAlerts))
  ) {
    const hasCritical = newAlerts.some((a) => a.severity === 'critical');
    await sendNtfyAlert({
      title:
        newAlerts.length === 1
          ? `Incident: ${newAlerts[0].label}`
          : `${newAlerts.length} Incidents Detected`,
      message: newAlerts.map((a) => `• ${a.detail}`).join('\n'),
      priority: hasCritical ? 'urgent' : 'high',
      tags: ['rotating_light', 'warning'],
      severity: hasCritical ? 'critical' : 'warning',
    });
  }

  if (
    recoveries.length > 0 &&
    (canDispatchOnThisNode || hasPrimaryTransition(recoveries))
  ) {
    await sendNtfyAlert({
      title:
        recoveries.length === 1
          ? `Recovered: ${recoveries[0].label}`
          : `${recoveries.length} Services Recovered`,
      message: recoveries.map((r) => `• ${r.detail}`).join('\n'),
      priority: 'default',
      tags: ['white_check_mark'],
      severity: 'resolved',
    });
  }
}

function recordSyncLog(
  source: string,
  trigger: SyncTrigger,
  status: 'success' | 'partial' | 'error',
  message: string,
  durationMs: number,
  startedAt: string,
  finishedAt: string
): void {
  const db = getDb();
  db.insert(syncLogs)
    .values({
      source,
      trigger,
      status,
      message,
      durationMs,
      startedAt,
      finishedAt,
    })
    .run();

  const keepRows = db
    .select({ id: syncLogs.id })
    .from(syncLogs)
    .orderBy(desc(syncLogs.id))
    .limit(50)
    .all();

  if (keepRows.length === 50) {
    db.delete(syncLogs)
      .where(
        notInArray(
          syncLogs.id,
          keepRows.map((r) => r.id)
        )
      )
      .run();
  }
}

async function executeSync(
  trigger: SyncTrigger,
  sources: SyncSource[]
): Promise<FullSyncResult> {
  const startedMs = Date.now();
  const startedAt = new Date(startedMs).toISOString();

  const tasks = sources.map(async (source): Promise<SourceSyncOutcome> => {
    try {
      if (source === 'gsc') {
        const res = await fetchGscData();
        const count = persistGscResult(res, new Date().toISOString());
        return {
          source,
          ok: true,
          isMock: res.isMock,
          count,
          warnings: res.warnings,
        };
      }
      if (source === 'coolify') {
        const res = await fetchCoolifyData();
        const count = persistCoolifyResult(res, new Date().toISOString());
        const unreachable = res.instances.filter((i) => !i.reachable);
        const allFailed =
          !res.isMock &&
          res.instances.length > 0 &&
          unreachable.length === res.instances.length;
        return {
          source,
          ok: !allFailed,
          isMock: res.isMock,
          count,
          warnings: res.warnings,
          error: allFailed
            ? unreachable.map((u) => `${u.name}: ${u.errorMessage}`).join('; ')
            : undefined,
        };
      }
      const res = await fetchUptimeRobotData();
      const count = persistUptimeResult(res, new Date().toISOString());
      return {
        source,
        ok: true,
        isMock: res.isMock,
        count,
        warnings: res.warnings,
      };
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`[sync:${source}] Failed:`, errorMsg);
      return {
        source,
        ok: false,
        isMock: false,
        count: 0,
        warnings: [],
        error: errorMsg,
      };
    }
  });

  const outcomes = await Promise.all(tasks);
  const finishedMs = Date.now();
  const finishedAt = new Date(finishedMs).toISOString();
  const durationMs = finishedMs - startedMs;

  const failedOutcomes = outcomes.filter((o) => !o.ok);
  const nonMockWarnings = outcomes.flatMap((o) =>
    o.isMock ? [] : o.warnings
  );

  let status: 'success' | 'partial' | 'error' = 'success';
  if (failedOutcomes.length === outcomes.length) {
    status = 'error';
  } else if (failedOutcomes.length > 0 || nonMockWarnings.length > 0) {
    status = 'partial';
  }

  const summaryParts = outcomes.map((o) => {
    if (!o.ok) return `${o.source}: ERROR (${o.error ?? 'failed'})`;
    return `${o.source}: ${o.count}${o.isMock ? ' [mock]' : ''}`;
  });
  const message = summaryParts.join(' | ');

  recordSyncLog(
    sources.length === 3 ? 'all' : sources.join(','),
    trigger,
    status,
    message,
    durationMs,
    startedAt,
    finishedAt
  );

  // Refresh Infomaniak & Cloudflare first, then SSL certs (so new CF zones are included in TLS scan)
  if (sources.includes('coolify') || sources.includes('uptimerobot')) {
    const isFull = trigger !== 'health_cron';
    await Promise.allSettled([
      syncInfomaniak(isFull).catch((err) => {
        console.error('[sync:infomaniak] Sync failed:', err);
      }),
      syncCloudflare().catch((err) => {
        console.error('[sync:cloudflare] Sync failed:', err);
      }),
    ]);
    await Promise.allSettled([
      syncSslCertificates(isFull).catch((err) => {
        console.error('[sync:ssl] Certificate check failed:', err);
      }),
      syncDomainIntel(isFull).catch((err) => {
        console.error('[sync:domain-intel] DNS/RDAP lookup failed:', err);
      }),
    ]);
  }

  // Evaluate state transitions for live Coolify, UptimeRobot, SSL & Host incidents
  try {
    await evaluateIncidentTransitions(sources);
  } catch (err) {
    console.error('[alerts] Incident transition evaluation failed:', err);
  }

  if (failedOutcomes.length > 0) {
    const alertLines = [
      `Sync (${trigger}) finished with status: ${status.toUpperCase()}`,
      ...failedOutcomes.map((f) => `• ${f.source}: ${f.error}`),
    ];
    await sendNtfyAlert({
      title: `Pulse Sync ${status.toUpperCase()}`,
      message: alertLines.join('\n'),
      priority: status === 'error' ? 'high' : 'default',
      tags: status === 'error' ? ['rotating_light', 'x'] : ['warning'],
      severity: status === 'error' ? 'critical' : 'warning',
    });
  }

  return {
    status,
    trigger,
    durationMs,
    startedAt,
    finishedAt,
    outcomes,
  };
}

export async function runFullSync(options?: {
  trigger?: SyncTrigger;
  sources?: SyncSource[];
}): Promise<FullSyncResult> {
  const trigger = options?.trigger ?? 'manual';
  const sources: SyncSource[] =
    options?.sources && options.sources.length > 0
      ? options.sources
      : ['gsc', 'coolify', 'uptimerobot'];

  if (globalForSync.activeSync) {
    const result = await globalForSync.activeSync;
    return { ...result, alreadyRunning: true };
  }

  const promise = executeSync(trigger, sources).finally(() => {
    globalForSync.activeSync = null;
  });

  globalForSync.activeSync = promise;
  return promise;
}
