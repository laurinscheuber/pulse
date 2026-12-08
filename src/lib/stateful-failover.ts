import crypto from 'node:crypto';

export interface StatefulDnsRecord {
  name: string;
  type: string;
  content: string;
  proxied: boolean;
  target: 'vps-primary' | 'mac-mini' | 'other' | 'missing';
}

export interface StatefulComponentInfo {
  kind: 'application' | 'service';
  uuid: string;
  name: string;
  status: string;
}

export interface StatefulOperationStep {
  ts: string;
  step: string;
  status: 'done' | 'warn' | 'failed' | 'skipped';
  detail: string;
}

export interface StatefulOperationLog {
  id: string;
  stackId: string;
  action: 'promote-to-mac-mini' | 'dry-run-restore' | 'failback-to-vps';
  status: 'running' | 'succeeded' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  error: string | null;
  failbackSnapshotKey?: string | null;
  steps: StatefulOperationStep[];
}

export interface StatefulStackStatus {
  id: 'assessment-scs' | 'invoicy';
  label: string;
  description: string;
  activeTarget: 'vps-primary' | 'mac-mini-failover' | 'mixed' | 'unknown';
  vpsReachable: boolean;
  vpsComponents: StatefulComponentInfo[];
  macComponents: StatefulComponentInfo[];
  macStandbyState: 'running' | 'parked' | 'partial';
  dnsRecords: StatefulDnsRecord[];
  tunnelIngressReady: boolean;
  missingTunnelHostnames: string[];
  snapshot: {
    s3LatestKey: string | null;
    s3LatestAt: string | null;
    s3LatestSizeKB: number | null;
    s3Count: number;
    s3Error: string | null;
    localVerifiedKey: string | null;
    localVerifiedAt: string | null;
  };
  operationInProgress: boolean;
  lastOperation: StatefulOperationLog | null;
}

export interface StatefulFailoverResponse {
  configured: boolean;
  reachable: boolean;
  checkedAt: string;
  vpsReachable: boolean;
  error: string | null;
  stacks: StatefulStackStatus[];
}

export function getFailoverAgentConfig(): {
  url: string;
  token: string;
} | null {
  const url = (process.env.FAILOVER_AGENT_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.FAILOVER_AGENT_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function verifyDashboardPassword(input: string): boolean {
  const expected = process.env.DASHBOARD_PASSWORD?.trim();
  if (!expected || !input) return false;
  const a = Buffer.from(input);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function getStatefulFailoverStatus(
  refresh = false
): Promise<StatefulFailoverResponse> {
  const cfg = getFailoverAgentConfig();
  const checkedAt = new Date().toISOString();
  if (!cfg) {
    return {
      configured: false,
      reachable: false,
      checkedAt,
      vpsReachable: false,
      error: 'FAILOVER_AGENT_URL / FAILOVER_AGENT_TOKEN not configured',
      stacks: [],
    };
  }

  try {
    const res = await fetch(
      `${cfg.url}/status${refresh ? '?refresh=1' : ''}`,
      {
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) {
      return {
        configured: true,
        reachable: false,
        checkedAt,
        vpsReachable: false,
        error: `Failover agent HTTP ${res.status}`,
        stacks: [],
      };
    }
    const json = (await res.json()) as {
      checkedAt?: string;
      vpsReachable?: boolean;
      stacks?: StatefulStackStatus[];
    };
    return {
      configured: true,
      reachable: true,
      checkedAt: json.checkedAt ?? checkedAt,
      vpsReachable: Boolean(json.vpsReachable),
      error: null,
      stacks: Array.isArray(json.stacks) ? json.stacks : [],
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      checkedAt,
      vpsReachable: false,
      error: err instanceof Error ? err.message : 'Failover agent unreachable',
      stacks: [],
    };
  }
}
