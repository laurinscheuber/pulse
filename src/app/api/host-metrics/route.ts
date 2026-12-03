import { NextResponse } from 'next/server';
import { collectLocalHostMetrics } from '@/lib/host-metrics';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const metrics = collectLocalHostMetrics();
  return NextResponse.json(metrics, {
    headers: { 'Cache-Control': 'no-store' },
  });
}
