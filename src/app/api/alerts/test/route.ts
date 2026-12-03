import { NextResponse } from 'next/server';
import { getAlertChannelsConfig, sendNtfyAlert } from '@/lib/clients/ntfy';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST() {
  const channels = getAlertChannelsConfig();
  if (!channels.ntfy && !channels.discord) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'No alert webhook configured. Set NTFY_URL or DISCORD_WEBHOOK_URL in your Coolify environment variables.',
      },
      { status: 400 }
    );
  }

  const delivered = await sendNtfyAlert({
    title: 'Pulse Test Alert',
    message:
      'Test notification from Pulse Ops Dashboard. Incident alerts (Up/Down transitions) are active on this node.',
    priority: 'default',
    tags: ['bell', 'white_check_mark'],
    severity: 'info',
  });

  if (!delivered) {
    return NextResponse.json(
      { ok: false, error: 'Failed to deliver alert. Check webhook URL and server logs.' },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, channels }, { status: 200 });
}
