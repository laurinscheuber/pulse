import { NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { getDb } from '@/db';
import { syncLogs } from '@/db/schema';
import {
  isSyncInProgress,
  runFullSync,
  type SyncSource,
} from '@/lib/sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const VALID_SOURCES = new Set<SyncSource>(['gsc', 'coolify', 'uptimerobot']);

export async function GET() {
  const db = getDb();
  const logs = db
    .select()
    .from(syncLogs)
    .orderBy(desc(syncLogs.id))
    .limit(15)
    .all();

  return NextResponse.json(
    {
      inProgress: isSyncInProgress(),
      node: process.env.NODE_NAME?.trim() || 'local-dev',
      logs,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: Request) {
  let sources: SyncSource[] | undefined;

  try {
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      const body = (await request.json().catch(() => null)) as {
        sources?: unknown;
      } | null;
      if (body && Array.isArray(body.sources)) {
        const filtered = body.sources.filter(
          (s): s is SyncSource =>
            typeof s === 'string' && VALID_SOURCES.has(s as SyncSource)
        );
        if (filtered.length > 0) {
          sources = filtered;
        }
      }
    }
  } catch {
    // Ignore empty body
  }

  const result = await runFullSync({ trigger: 'manual', sources });
  const httpStatus = result.status === 'error' ? 502 : 200;

  return NextResponse.json(result, {
    status: httpStatus,
    headers: { 'Cache-Control': 'no-store' },
  });
}
