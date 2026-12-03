import { NextRequest, NextResponse } from 'next/server';
import { getFailoverStatus } from '@/lib/failover';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const workerFailoverActive = request.headers.get('x-pulse-failover-active') === 'true';
  const status = await getFailoverStatus({ workerFailoverActive });
  return NextResponse.json(status, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
