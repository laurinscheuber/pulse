import { NextRequest, NextResponse } from 'next/server';
import {
  getFailoverAgentConfig,
  getStatefulFailoverStatus,
  verifyDashboardPassword,
} from '@/lib/stateful-failover';

export const dynamic = 'force-dynamic';

const VALID_STACKS = new Set(['assessment-scs', 'invoicy']);
const VALID_ACTIONS = new Set([
  'sync-snapshots',
  'dry-run',
  'promote',
  'failback',
  'park',
]);
const PASSWORD_REQUIRED_ACTIONS = new Set(['promote', 'failback', 'park']);

export async function GET(request: NextRequest) {
  const refresh = request.nextUrl.searchParams.get('refresh') === '1';
  const data = await getStatefulFailoverStatus(refresh);
  return NextResponse.json(data, {
    headers: {
      'Cache-Control': 'no-store, no-cache, max-age=0',
      'CDN-Cache-Control': 'no-store',
    },
  });
}

export async function POST(request: NextRequest) {
  const cfg = getFailoverAgentConfig();
  if (!cfg) {
    return NextResponse.json(
      { error: 'Failover Control Agent is not configured on this Pulse node.' },
      { status: 503 }
    );
  }

  let body: { action?: string; stackId?: string; password?: string };
  try {
    body = (await request.json()) as {
      action?: string;
      stackId?: string;
      password?: string;
    };
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const action = String(body.action || '');
  const stackId = body.stackId ? String(body.stackId) : '';

  if (!VALID_ACTIONS.has(action)) {
    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  }
  if (action !== 'sync-snapshots' && !VALID_STACKS.has(stackId)) {
    return NextResponse.json({ error: `Invalid stackId: ${stackId}` }, { status: 400 });
  }

  if (PASSWORD_REQUIRED_ACTIONS.has(action)) {
    if (!verifyDashboardPassword(String(body.password || ''))) {
      return NextResponse.json(
        { error: 'Dashboard-Passwort ist ungültig. Umschaltung abgebrochen.' },
        { status: 403 }
      );
    }
  }

  let agentPath = '/sync-snapshots';
  let agentBody: Record<string, unknown> = {};
  if (action === 'dry-run') {
    agentPath = '/promote';
    agentBody = { stackId, dryRun: true };
  } else if (action === 'promote') {
    agentPath = '/promote';
    agentBody = { stackId, dryRun: false };
  } else if (action === 'failback') {
    agentPath = '/failback';
    agentBody = { stackId };
  } else if (action === 'park') {
    agentPath = '/park';
    agentBody = { stackId };
  }

  try {
    const res = await fetch(`${cfg.url}${agentPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(agentBody),
      cache: 'no-store',
      signal: AbortSignal.timeout(240_000),
    });

    const payload = await res.json().catch(() => ({ error: `Agent HTTP ${res.status}` }));
    return NextResponse.json(payload, {
      status: res.ok ? 200 : res.status,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Failover Control Agent request failed',
      },
      { status: 502 }
    );
  }
}
