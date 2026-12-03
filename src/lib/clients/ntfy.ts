export interface AlertPayload {
  title: string;
  message: string;
  priority?: 'min' | 'low' | 'default' | 'high' | 'urgent';
  tags?: string[];
  severity?: 'info' | 'warning' | 'critical' | 'resolved';
}

export interface AlertChannelConfig {
  ntfy: boolean;
  discord: boolean;
}

export function getAlertChannelsConfig(): AlertChannelConfig {
  return {
    ntfy: Boolean(process.env.NTFY_URL?.trim()),
    discord: Boolean(process.env.DISCORD_WEBHOOK_URL?.trim()),
  };
}

function discordColorForSeverity(severity?: AlertPayload['severity']): number {
  switch (severity) {
    case 'critical':
      return 0xf43f5e; // rose-500
    case 'warning':
      return 0xf59e0b; // amber-500
    case 'resolved':
      return 0x10b981; // emerald-500
    default:
      return 0x38bdf8; // sky-400
  }
}

export async function sendNtfyAlert(payload: AlertPayload): Promise<boolean> {
  const ntfyUrl = process.env.NTFY_URL?.trim();
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (!ntfyUrl && !discordUrl) {
    return false;
  }

  const nodeName = process.env.NODE_NAME?.trim() || 'local-node';
  const results: boolean[] = [];

  if (ntfyUrl) {
    const token = process.env.NTFY_TOKEN?.trim();
    const headers: Record<string, string> = {
      Title: `[${nodeName}] ${payload.title}`,
      Priority: payload.priority ?? 'high',
      Tags: (payload.tags ?? ['warning', 'rotating_light']).join(','),
      'Content-Type': 'text/plain; charset=utf-8',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    try {
      const response = await fetch(ntfyUrl, {
        method: 'POST',
        headers,
        body: payload.message,
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        console.error(
          `[ntfy] Failed to send notification: HTTP ${response.status} ${response.statusText}`
        );
        results.push(false);
      } else {
        results.push(true);
      }
    } catch (error) {
      console.error(
        '[ntfy] Alert dispatch failed:',
        error instanceof Error ? error.message : error
      );
      results.push(false);
    }
  }

  if (discordUrl) {
    try {
      const response = await fetch(discordUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: `Pulse (${nodeName})`,
          embeds: [
            {
              title: payload.title,
              description: payload.message.slice(0, 3900),
              color: discordColorForSeverity(payload.severity),
              footer: { text: `Node: ${nodeName}` },
              timestamp: new Date().toISOString(),
            },
          ],
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        console.error(
          `[discord] Failed to send webhook: HTTP ${response.status} ${response.statusText}`
        );
        results.push(false);
      } else {
        results.push(true);
      }
    } catch (error) {
      console.error(
        '[discord] Webhook dispatch failed:',
        error instanceof Error ? error.message : error
      );
      results.push(false);
    }
  }

  return results.some(Boolean);
}
