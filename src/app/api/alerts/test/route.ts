import { NextResponse } from 'next/server';
import { getAlertChannelsConfig, sendAlertDetailed } from '@/lib/clients/ntfy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST() {
  const channels = getAlertChannelsConfig();
  if (!channels.email && !channels.ntfy && !channels.discord) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'No alert channel configured. Set SMTP_* + ALERT_EMAIL_*, NTFY_URL, or DISCORD_WEBHOOK_URL in your Coolify environment variables.',
      },
      { status: 400 }
    );
  }

  const report = await sendAlertDetailed({
    title: 'Pulse Test Alert',
    message:
      'Test notification from Pulse Ops Dashboard. Incident & recovery alerts (Up/Down transitions) are active on this node.',
    priority: 'default',
    tags: ['bell', 'white_check_mark'],
    severity: 'info',
  });

  if (!report.delivered) {
    const firstError =
      report.channels.email?.error ??
      report.channels.ntfy?.error ??
      report.channels.discord?.error ??
      'Failed to deliver alert. Check alert configuration and server logs.';
    return NextResponse.json(
      { ok: false, error: firstError, channels, results: report.channels },
      { status: 422 }
    );
  }

  return NextResponse.json(
    { ok: true, channels, results: report.channels },
    { status: 200 }
  );
}
