export interface CoolifyInstanceConfig {
  name: string;
  baseUrl: string;
  token: string;
  role?: 'primary' | 'failover' | 'secondary';
}

export type NormalizedResourceStatus =
  | 'running'
  | 'stopped'
  | 'restarting'
  | 'degraded'
  | 'unknown';

export interface CoolifyResourceSyncInput {
  id: string;
  instanceName: string;
  instanceUrl: string;
  resourceUuid: string;
  resourceType: 'application' | 'service';
  name: string;
  fqdn: string | null;
  status: NormalizedResourceStatus;
  rawStatus: string;
  lastDeployedAt: string | null;
  repository: string | null;
  isMock: boolean;
}

export interface CoolifyInstanceSyncInput {
  name: string;
  role: string;
  baseUrl: string;
  reachable: boolean;
  errorMessage: string | null;
  resourceCount: number;
  isMock: boolean;
}

export interface CoolifyFetchResult {
  instances: CoolifyInstanceSyncInput[];
  resources: CoolifyResourceSyncInput[];
  isMock: boolean;
  warnings: string[];
}

interface RawCoolifyApplication {
  uuid?: string;
  id?: number | string;
  name?: string;
  fqdn?: string | null;
  docker_compose_domains?: string | null;
  status?: string | null;
  updated_at?: string | null;
  last_online_at?: string | null;
  git_repository?: string | null;
}

interface RawCoolifyService {
  uuid?: string;
  id?: number | string;
  name?: string;
  status?: string | null;
  updated_at?: string | null;
  applications?: Array<{
    fqdn?: string | null;
    status?: string | null;
  }>;
}

export function normalizeCoolifyStatus(raw?: string | null): NormalizedResourceStatus {
  const s = (raw ?? '').toLowerCase().trim();
  if (!s) return 'unknown';
  if (s.includes('restarting') || s.includes('starting') || s.includes('building')) {
    return 'restarting';
  }
  if (s.includes('degraded') || s.includes('unhealthy')) {
    return 'degraded';
  }
  if (s.startsWith('running')) {
    return 'running';
  }
  if (
    s.includes('stopped') ||
    s.includes('exited') ||
    s.includes('dead') ||
    s.includes('paused')
  ) {
    return 'stopped';
  }
  return 'unknown';
}

function extractPrimaryFqdn(fqdn?: string | null): string | null {
  if (!fqdn) return null;
  const first = fqdn
    .split(',')
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (!first) return null;
  if (/^https?:\/\//i.test(first)) return first;
  return `https://${first}`;
}

function extractComposeFqdn(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, { domain?: string }>;
    for (const entry of Object.values(parsed)) {
      if (entry?.domain) {
        const fqdn = extractPrimaryFqdn(entry.domain);
        if (fqdn) return fqdn;
      }
    }
  } catch {
    // Ignore malformed compose domain JSON
  }
  return null;
}

function parseInstancesEnv(raw: string): CoolifyInstanceConfig[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('COOLIFY_INSTANCES_JSON is not valid JSON.');
  }

  if (!Array.isArray(parsed)) {
    throw new Error('COOLIFY_INSTANCES_JSON must be a JSON array.');
  }

  const configs: CoolifyInstanceConfig[] = [];
  for (const item of parsed) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof (item as Record<string, unknown>).name !== 'string' ||
      typeof (item as Record<string, unknown>).baseUrl !== 'string' ||
      typeof (item as Record<string, unknown>).token !== 'string'
    ) {
      throw new Error(
        'Each COOLIFY_INSTANCES_JSON entry must include string fields "name", "baseUrl", and "token".'
      );
    }
    const entry = item as CoolifyInstanceConfig;
    configs.push({
      name: entry.name.trim(),
      baseUrl: entry.baseUrl.trim().replace(/\/+$/, ''),
      token: entry.token.trim(),
      role: entry.role ?? 'primary',
    });
  }

  return configs;
}

function hoursAgoIso(hours: number): string {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

function generateMockCoolifyData(): CoolifyFetchResult {
  const vpsUrl = 'https://coolify-vps.example.com';
  const macUrl = 'https://coolify-mac.example.com';

  const resources: CoolifyResourceSyncInput[] = [
    // Primary Cloud VPS
    {
      id: 'Cloud VPS:application:vps-pulse-01',
      instanceName: 'Cloud VPS',
      instanceUrl: vpsUrl,
      resourceUuid: 'vps-pulse-01',
      resourceType: 'application',
      name: 'pulse-ops-dashboard',
      fqdn: 'https://ops.pulse-ops.dev',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(3.5),
      repository: 'github.com/laurin/pulse',
      isMock: true,
    },
    {
      id: 'Cloud VPS:application:vps-web-02',
      instanceName: 'Cloud VPS',
      instanceUrl: vpsUrl,
      resourceUuid: 'vps-web-02',
      resourceType: 'application',
      name: 'indie-saas-web',
      fqdn: 'https://indie-saas.io',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(18),
      repository: 'github.com/laurin/indie-saas',
      isMock: true,
    },
    {
      id: 'Cloud VPS:application:vps-docs-03',
      instanceName: 'Cloud VPS',
      instanceUrl: vpsUrl,
      resourceUuid: 'vps-docs-03',
      resourceType: 'application',
      name: 'devtools-kit-docs',
      fqdn: 'https://docs.devtools-kit.org',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(52),
      repository: 'github.com/laurin/devtools-kit',
      isMock: true,
    },
    {
      id: 'Cloud VPS:service:vps-umami-04',
      instanceName: 'Cloud VPS',
      instanceUrl: vpsUrl,
      resourceUuid: 'vps-umami-04',
      resourceType: 'service',
      name: 'umami-analytics',
      fqdn: 'https://analytics.pulse-ops.dev',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(144),
      repository: null,
      isMock: true,
    },
    {
      id: 'Cloud VPS:service:vps-worker-05',
      instanceName: 'Cloud VPS',
      instanceUrl: vpsUrl,
      resourceUuid: 'vps-worker-05',
      resourceType: 'service',
      name: 'n8n-automations',
      fqdn: 'https://n8n.pulse-ops.dev',
      status: 'restarting',
      rawStatus: 'restarting',
      lastDeployedAt: hoursAgoIso(0.4),
      repository: null,
      isMock: true,
    },
    // Failover Mac mini
    {
      id: 'Mac mini:application:mac-pulse-01',
      instanceName: 'Mac mini',
      instanceUrl: macUrl,
      resourceUuid: 'mac-pulse-01',
      resourceType: 'application',
      name: 'pulse-ops-dashboard',
      fqdn: 'https://ops-failover.pulse-ops.dev',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(3.6),
      repository: 'github.com/laurin/pulse',
      isMock: true,
    },
    {
      id: 'Mac mini:application:mac-web-02',
      instanceName: 'Mac mini',
      instanceUrl: macUrl,
      resourceUuid: 'mac-web-02',
      resourceType: 'application',
      name: 'indie-saas-web-standby',
      fqdn: 'https://standby.indie-saas.io',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(18.2),
      repository: 'github.com/laurin/indie-saas',
      isMock: true,
    },
    {
      id: 'Mac mini:service:mac-ntfy-03',
      instanceName: 'Mac mini',
      instanceUrl: macUrl,
      resourceUuid: 'mac-ntfy-03',
      resourceType: 'service',
      name: 'ntfy-relay',
      fqdn: 'https://ntfy.pulse-ops.dev',
      status: 'running',
      rawStatus: 'running:healthy',
      lastDeployedAt: hoursAgoIso(310),
      repository: null,
      isMock: true,
    },
    {
      id: 'Mac mini:service:mac-staging-04',
      instanceName: 'Mac mini',
      instanceUrl: macUrl,
      resourceUuid: 'mac-staging-04',
      resourceType: 'service',
      name: 'staging-preview-db',
      fqdn: null,
      status: 'stopped',
      rawStatus: 'exited:unhealthy',
      lastDeployedAt: hoursAgoIso(96),
      repository: null,
      isMock: true,
    },
  ];

  const instances: CoolifyInstanceSyncInput[] = [
    {
      name: 'Cloud VPS',
      role: 'primary',
      baseUrl: vpsUrl,
      reachable: true,
      errorMessage: null,
      resourceCount: resources.filter((r) => r.instanceName === 'Cloud VPS').length,
      isMock: true,
    },
    {
      name: 'Mac mini',
      role: 'failover',
      baseUrl: macUrl,
      reachable: true,
      errorMessage: null,
      resourceCount: resources.filter((r) => r.instanceName === 'Mac mini').length,
      isMock: true,
    },
  ];

  return {
    instances,
    resources,
    isMock: true,
    warnings: ['COOLIFY_INSTANCES_JSON is not configured — using local mock data.'],
  };
}

async function fetchCoolifyEndpoint<T>(url: string, token: string): Promise<T> {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(
      `HTTP ${response.status} ${response.statusText}${bodyText ? ` — ${bodyText.slice(0, 140)}` : ''}`
    );
  }

  return (await response.json()) as T;
}

export async function fetchCoolifyData(): Promise<CoolifyFetchResult> {
  const rawEnv = process.env.COOLIFY_INSTANCES_JSON?.trim();
  if (!rawEnv) {
    return generateMockCoolifyData();
  }

  const configs = parseInstancesEnv(rawEnv);
  if (configs.length === 0) {
    return {
      instances: [],
      resources: [],
      isMock: false,
      warnings: ['COOLIFY_INSTANCES_JSON is an empty array.'],
    };
  }

  const instances: CoolifyInstanceSyncInput[] = [];
  const resources: CoolifyResourceSyncInput[] = [];
  const warnings: string[] = [];

  await Promise.all(
    configs.map(async (cfg) => {
      try {
        const [apps, services] = await Promise.all([
          fetchCoolifyEndpoint<RawCoolifyApplication[]>(
            `${cfg.baseUrl}/api/v1/applications`,
            cfg.token
          ),
          fetchCoolifyEndpoint<RawCoolifyService[]>(
            `${cfg.baseUrl}/api/v1/services`,
            cfg.token
          ),
        ]);

        const instanceResources: CoolifyResourceSyncInput[] = [];

        for (const app of Array.isArray(apps) ? apps : []) {
          const uuid = String(app.uuid ?? app.id ?? app.name ?? Math.random());
          const rawStatus = app.status ?? 'unknown';
          instanceResources.push({
            id: `${cfg.name}:application:${uuid}`,
            instanceName: cfg.name,
            instanceUrl: cfg.baseUrl,
            resourceUuid: uuid,
            resourceType: 'application',
            name: app.name?.trim() || uuid,
            fqdn:
              extractPrimaryFqdn(app.fqdn) ??
              extractComposeFqdn(app.docker_compose_domains),
            status: normalizeCoolifyStatus(rawStatus),
            rawStatus,
            lastDeployedAt: app.updated_at ?? app.last_online_at ?? null,
            repository: app.git_repository ?? null,
            isMock: false,
          });
        }

        for (const svc of Array.isArray(services) ? services : []) {
          const uuid = String(svc.uuid ?? svc.id ?? svc.name ?? Math.random());
          const nestedFqdn = svc.applications?.find((a) => a.fqdn)?.fqdn ?? null;
          const nestedStatus = svc.status ?? svc.applications?.[0]?.status ?? 'unknown';
          instanceResources.push({
            id: `${cfg.name}:service:${uuid}`,
            instanceName: cfg.name,
            instanceUrl: cfg.baseUrl,
            resourceUuid: uuid,
            resourceType: 'service',
            name: svc.name?.trim() || uuid,
            fqdn: extractPrimaryFqdn(nestedFqdn),
            status: normalizeCoolifyStatus(nestedStatus),
            rawStatus: nestedStatus,
            lastDeployedAt: svc.updated_at ?? null,
            repository: null,
            isMock: false,
          });
        }

        resources.push(...instanceResources);
        instances.push({
          name: cfg.name,
          role: cfg.role ?? 'primary',
          baseUrl: cfg.baseUrl,
          reachable: true,
          errorMessage: null,
          resourceCount: instanceResources.length,
          isMock: false,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        warnings.push(`Coolify instance "${cfg.name}" unreachable: ${message}`);
        instances.push({
          name: cfg.name,
          role: cfg.role ?? 'primary',
          baseUrl: cfg.baseUrl,
          reachable: false,
          errorMessage: message,
          resourceCount: 0,
          isMock: false,
        });
      }
    })
  );

  // Preserve configured instance ordering
  const orderMap = new Map(configs.map((c, i) => [c.name, i]));
  instances.sort((a, b) => (orderMap.get(a.name) ?? 99) - (orderMap.get(b.name) ?? 99));

  return { instances, resources, isMock: false, warnings };
}
