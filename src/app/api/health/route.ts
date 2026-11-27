import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const node = process.env.NODE_NAME?.trim() || 'unknown';
  const dbCheck = checkDatabaseHealth();

  if (!dbCheck.ok) {
    return NextResponse.json(
      {
        status: 'error',
        node,
        database: 'unreachable',
        error: dbCheck.error,
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store, max-age=0' },
      }
    );
  }

  return NextResponse.json(
    {
      status: 'ok',
      node,
      database: 'connected',
      latencyMs: dbCheck.latencyMs,
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }
  );
}
