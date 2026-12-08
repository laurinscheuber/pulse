import type { SslCertificateRow } from '@/db/schema';
import type { FailoverStatusSummary } from '@/lib/failover';
import type {
  CoolifyInstanceGroup,
  GscPropertyOverview,
  UptimeMonitorView,
} from '@/lib/queries';

export interface FleetHostInstance {
  instanceName: string;
  instanceRole: string;
  resourceId: string;
  resourceType: string;
  status: string;
  rawStatus: string;
  fqdn: string | null;
  lastDeployedAt: string | null;
}

export interface FleetProject {
  key: string;
  displayName: string;
  rawNames: string[];
  resourceType: 'application' | 'service';
  primaryUrl: string | null;
  hostname: string | null;
  hosts: FleetHostInstance[];
  isDualNode: boolean;
  /** Which server is currently serving live traffic for this project */
  activeOrigin: {
    label: string;
    role: 'primary' | 'failover' | 'standalone';
    isFailoverActive: boolean;
  };
  /** Worst container status across all hosts hosting this project */
  overallStatus: 'running' | 'restarting' | 'degraded' | 'stopped' | 'unknown';
  hasNoHealthcheck: boolean;
  uptime: UptimeMonitorView | null;
  ssl: SslCertificateRow | null;
  seoProperty: GscPropertyOverview | null;
  isDefaultCritical: boolean;
}

const DEFAULT_CRITICAL_PATTERNS: RegExp[] = [
  /^pulse(?:-dashboard|-ops-dashboard)?$/i,
  /^alkevanleeuwen$/i,
  /^feuerwerkszauber$/i,
  /^invoicy$/i,
  /^supabase invoicy$/i,
  /^privattools$/i,
  /^scheuberit$/i,
  /^assessment-scs$/i,
  /^volleymutschellen$/i,
];

const WARM_STANDBY_PATTERNS: RegExp[] = [
  /^assessment-scs-standby$/i,
  /^invoicy-standby$/i,
  /^supabase-invoicy-standby$/i,
];

export function isWarmStandbyName(rawName: string): boolean {
  const cleaned = cleanResourceName(rawName);
  return WARM_STANDBY_PATTERNS.some((rx) => rx.test(cleaned));
}

export function isParkedWarmStandby(
  rawName: string,
  status: string,
  rawStatus?: string | null
): boolean {
  if (!isWarmStandbyName(rawName)) return false;
  if (status === 'stopped') return true;
  const raw = (rawStatus ?? '').toLowerCase();
  return raw.startsWith('exited') || raw.startsWith('stopped');
}

export function isDefaultCriticalName(rawName: string): boolean {
  const cleaned = cleanResourceName(rawName);
  return DEFAULT_CRITICAL_PATTERNS.some((rx) => rx.test(cleaned));
}

/**
 * Cleans auto-generated Coolify git names like
 * "laurinscheuber/allsortedout:main-yw0c44ggs0840oskks848kkk" -> "allsortedout"
 */
export function cleanResourceName(raw: string): string {
  const trimmed = raw.trim();
  const repoMatch = trimmed.match(/^[^/]+\/([^:]+):[^-]+-[a-z0-9]{16,}$/i);
  if (repoMatch?.[1]) {
    return repoMatch[1];
  }
  const hashSuffix = trimmed.match(/^([a-z0-9._-]+)-[a-z0-9]{20,}$/i);
  if (hashSuffix?.[1]) {
    return hashSuffix[1];
  }
  return trimmed;
}

export function extractHostname(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const cleaned = url.startsWith('sc-domain:')
      ? `https://${url.slice('sc-domain:'.length)}`
      : /^https?:\/\//i.test(url)
        ? url
        : `https://${url}`;
    return new URL(cleaned).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function canonicalProjectKey(cleanName: string, resourceType: string): string {
  let slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug === 'pulse-dashboard' || slug === 'pulse-ops-dashboard') {
    return 'application:pulse-dashboard';
  }
  // Merge Mac mini "*-standby" failover mirrors into their Primary VPS project row
  slug = slug.replace(/-standby$/, '');
  if (slug === 'bridgy') {
    slug = 'bridgy-landingpage';
  }
  return `${resourceType}:${slug}`;
}

function statusSeverityRank(status: string): number {
  switch (status) {
    case 'stopped':
      return 4;
    case 'degraded':
      return 3;
    case 'restarting':
      return 2;
    case 'unknown':
      return 1;
    default:
      return 0; // running
  }
}

export function buildUnifiedFleet(params: {
  groups: CoolifyInstanceGroup[];
  monitors: UptimeMonitorView[];
  seoProperties: GscPropertyOverview[];
  sslCertificates?: SslCertificateRow[];
  failover: FailoverStatusSummary;
}): FleetProject[] {
  const { groups, monitors, seoProperties, sslCertificates = [], failover } = params;

  const sslByHost = new Map<string, SslCertificateRow>();
  for (const cert of sslCertificates) {
    const normalized = cert.hostname.replace(/^www\./i, '').toLowerCase();
    if (!sslByHost.has(normalized)) {
      sslByHost.set(normalized, cert);
    }
  }

  const uptimeByHost = new Map<string, UptimeMonitorView>();
  for (const mon of monitors) {
    const host = extractHostname(mon.url);
    if (host && !uptimeByHost.has(host)) {
      uptimeByHost.set(host, mon);
    }
  }

  const seoByHost = new Map<string, GscPropertyOverview>();
  for (const prop of seoProperties) {
    const host = extractHostname(prop.siteUrl) ?? extractHostname(prop.displayName);
    if (host && !seoByHost.has(host)) {
      seoByHost.set(host, prop);
    }
  }

  const grouped = new Map<
    string,
    {
      displayName: string;
      rawNames: Set<string>;
      resourceType: 'application' | 'service';
      hosts: FleetHostInstance[];
    }
  >();

  for (const group of groups) {
    for (const res of group.resources) {
      const cleanName = cleanResourceName(res.name);
      const resourceType = res.resourceType === 'service' ? 'service' : 'application';
      const key = canonicalProjectKey(cleanName, resourceType);

      let entry = grouped.get(key);
      if (!entry) {
        entry = {
          displayName: cleanName.replace(/-standby$/i, ''),
          rawNames: new Set<string>(),
          resourceType,
          hosts: [],
        };
        grouped.set(key, entry);
      } else if (
        group.instance.role === 'primary' &&
        !/-standby$/i.test(cleanName)
      ) {
        entry.displayName = cleanName;
      }

      entry.rawNames.add(res.name);
      entry.hosts.push({
        instanceName: group.instance.name,
        instanceRole: group.instance.role,
        resourceId: res.id,
        resourceType,
        status: res.status,
        rawStatus: res.rawStatus,
        fqdn: res.fqdn,
        lastDeployedAt: res.lastDeployedAt,
      });
    }
  }

  const items: FleetProject[] = [];

  for (const [key, entry] of grouped.entries()) {
    // Sort hosts: primary first, then failover/secondary
    entry.hosts.sort((a, b) => {
      const aRank = a.instanceRole === 'primary' ? 0 : 1;
      const bRank = b.instanceRole === 'primary' ? 0 : 1;
      return aRank - bRank;
    });

    const uniqueInstances = new Set(entry.hosts.map((h) => h.instanceName));
    const isDualNode = uniqueInstances.size > 1;
    const isPulse = key === 'application:pulse-dashboard';

    const primaryUrl = isPulse
      ? 'https://pulse.scheuber.dev'
      : entry.hosts.find((h) => h.fqdn)?.fqdn ?? null;
    const hostname = extractHostname(primaryUrl);

    // Determine where traffic is actively served from right now
    let activeOrigin: FleetProject['activeOrigin'];
    if (isDualNode) {
      const failoverLive = isPulse && failover.mode === 'failover_active';
      const failoverDirect = isPulse && failover.mode === 'failover_standby_direct';
      if (failoverLive) {
        activeOrigin = {
          label: 'Mac mini',
          role: 'failover',
          isFailoverActive: true,
        };
      } else if (failoverDirect) {
        activeOrigin = {
          label: 'Mac mini',
          role: 'failover',
          isFailoverActive: false,
        };
      } else {
        const primaryHost = entry.hosts.find((h) => h.instanceRole === 'primary') ?? entry.hosts[0];
        activeOrigin = {
          label: primaryHost.instanceName,
          role: 'primary',
          isFailoverActive: false,
        };
      }
    } else {
      const onlyHost = entry.hosts[0];
      activeOrigin = {
        label: onlyHost.instanceName,
        role: onlyHost.instanceRole === 'primary' ? 'primary' : 'standalone',
        isFailoverActive: false,
      };
    }

    // Worst status across hosts (ignore intentionally parked Warm-Standby mirrors when Primary is healthy)
    const primaryRunning = entry.hosts.some(
      (h) => h.instanceRole === 'primary' && h.status === 'running'
    );
    const hasWarmStandby = [...entry.rawNames].some((n) => isWarmStandbyName(n));
    let worstStatus: FleetProject['overallStatus'] = 'running';
    let worstRank = -1;
    for (const h of entry.hosts) {
      if (
        primaryRunning &&
        hasWarmStandby &&
        h.instanceRole === 'failover' &&
        (h.status === 'stopped' ||
          h.rawStatus.toLowerCase().startsWith('exited') ||
          h.rawStatus.toLowerCase().startsWith('stopped'))
      ) {
        continue;
      }
      const r = statusSeverityRank(h.status);
      if (r > worstRank) {
        worstRank = r;
        worstStatus =
          h.status === 'running' ||
          h.status === 'restarting' ||
          h.status === 'degraded' ||
          h.status === 'stopped'
            ? h.status
            : 'unknown';
      }
    }

    const hasNoHealthcheck = entry.hosts.some(
      (h) => h.status === 'running' && h.rawStatus.toLowerCase().includes('unknown')
    );

    const matchedUptime = hostname ? (uptimeByHost.get(hostname) ?? null) : null;
    const matchedSsl = hostname ? (sslByHost.get(hostname) ?? null) : null;
    const matchedSeo = hostname ? (seoByHost.get(hostname) ?? null) : null;
    const isDefaultCritical = DEFAULT_CRITICAL_PATTERNS.some((rx) =>
      rx.test(entry.displayName)
    );

    items.push({
      key,
      displayName: entry.displayName,
      rawNames: [...entry.rawNames],
      resourceType: entry.resourceType,
      primaryUrl,
      hostname,
      hosts: entry.hosts,
      isDualNode,
      activeOrigin,
      overallStatus: worstStatus,
      hasNoHealthcheck,
      uptime: matchedUptime,
      ssl: matchedSsl,
      seoProperty: matchedSeo,
      isDefaultCritical,
    });
  }

  // Sort: Issues first, then Dual-Node, then Default Critical, then Applications before Services, then A-Z
  items.sort((a, b) => {
    const aIssue = a.overallStatus !== 'running' || a.uptime?.statusLabel === 'down' ? 0 : 1;
    const bIssue = b.overallStatus !== 'running' || b.uptime?.statusLabel === 'down' ? 0 : 1;
    if (aIssue !== bIssue) return aIssue - bIssue;
    if (a.isDualNode !== b.isDualNode) return a.isDualNode ? -1 : 1;
    if (a.isDefaultCritical !== b.isDefaultCritical) return a.isDefaultCritical ? -1 : 1;
    if (a.resourceType !== b.resourceType) {
      return a.resourceType === 'application' ? -1 : 1;
    }
    return a.displayName.localeCompare(b.displayName);
  });

  return items;
}
