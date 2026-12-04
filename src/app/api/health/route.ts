import { NextResponse } from 'next/server';
import { checkDatabaseHealth } from '@/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Cloudflare-CDN-Cache-Control': 'no-store',
  Pragma: 'no-cache',
} as const;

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
        headers: NO_STORE_HEADERS,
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
      headers: NO_STORE_HEADERS,
    }
  );
}
