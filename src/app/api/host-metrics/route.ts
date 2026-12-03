import { NextResponse } from 'next/server';
import { collectLocalHostMetricsAsync } from '@/lib/host-metrics';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const metrics = await collectLocalHostMetricsAsync();
  return NextResponse.json(metrics, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
