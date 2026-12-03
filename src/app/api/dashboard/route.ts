import { NextRequest, NextResponse } from 'next/server';
import { getDashboardSnapshot } from '@/lib/queries';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const workerFailoverActive = request.headers.get('x-pulse-failover-active') === 'true';
  const snapshot = await getDashboardSnapshot({ workerFailoverActive });
  return NextResponse.json(snapshot, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
