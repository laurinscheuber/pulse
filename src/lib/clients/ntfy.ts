import nodemailer from 'nodemailer';

export interface AlertPayload {
  title: string;
  message: string;
  priority?: 'min' | 'low' | 'default' | 'high' | 'urgent';
  tags?: string[];
  severity?: 'info' | 'warning' | 'critical' | 'resolved';
}

export interface AlertChannelConfig {
  email: boolean;
  ntfy: boolean;
  discord: boolean;
}

export interface AlertDispatchReport {
  delivered: boolean;
  channels: {
    email?: { ok: boolean; error?: string };
    ntfy?: { ok: boolean; error?: string };
    discord?: { ok: boolean; error?: string };
  };
}

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
  to: string;
}

function getSmtpConfig(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.ALERT_EMAIL_FROM?.trim();
  const to = process.env.ALERT_EMAIL_TO?.trim();
  if (!host || !from || !to) {
    return null;
  }

  const parsedPort = Number.parseInt(process.env.SMTP_PORT?.trim() || '587', 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secureEnv = process.env.SMTP_SECURE?.trim().toLowerCase();
  const secure =
    secureEnv === 'true'
      ? true
      : secureEnv === 'false'
        ? false
        : port === 465;

  const user = process.env.SMTP_USER?.trim() || null;
  const pass = process.env.SMTP_PASS?.trim() || null;

  return { host, port, secure, user, pass, from, to };
}

export function getAlertChannelsConfig(): AlertChannelConfig {
  return {
    email: Boolean(getSmtpConfig()),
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

function severityMeta(severity?: AlertPayload['severity']): {
  label: string;
  accent: string;
  bg: string;
  text: string;
} {
  switch (severity) {
    case 'critical':
      return {
        label: 'CRITICAL',
        accent: '#f43f5e',
        bg: '#fff1f2',
        text: '#be123c',
      };
    case 'warning':
      return {
        label: 'WARNING',
        accent: '#f59e0b',
        bg: '#fffbeb',
        text: '#b45309',
      };
    case 'resolved':
      return {
        label: 'RESOLVED',
        accent: '#10b981',
        bg: '#ecfdf5',
        text: '#047857',
      };
    default:
      return {
        label: 'INFO',
        accent: '#0284c7',
        bg: '#f0f9ff',
        text: '#0369a1',
      };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildAlertEmailHtml(
  payload: AlertPayload,
  nodeName: string,
  timestamp: string
): string {
  const meta = severityMeta(payload.severity);
  const safeTitle = escapeHtml(payload.title);
  const safeMessage = escapeHtml(payload.message).replace(/\n/g, '<br />');
  const safeNode = escapeHtml(nodeName);
  const safeTime = escapeHtml(timestamp);

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="height:4px;background-color:${meta.accent};font-size:0;line-height:0;">&nbsp;</td>
      </tr>
      <tr>
        <td style="padding:20px 24px 12px 24px;">
          <span style="display:inline-block;padding:3px 10px;border-radius:999px;background-color:${meta.bg};color:${meta.text};font-size:11px;font-weight:700;letter-spacing:0.06em;">
            ${meta.label}
          </span>
          <span style="display:inline-block;margin-left:8px;padding:3px 9px;border-radius:999px;background-color:#f4f4f5;color:#52525b;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:11px;">
            ${safeNode}
          </span>
          <h1 style="margin:14px 0 0 0;font-size:18px;line-height:1.35;color:#09090b;">
            ${safeTitle}
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:4px 24px 20px 24px;font-size:14px;line-height:1.6;color:#3f3f46;">
          ${safeMessage}
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;background-color:#fafafa;border-top:1px solid #e4e4e7;font-size:12px;color:#71717a;">
          <a href="https://pulse.scheuber.dev" style="color:#0284c7;text-decoration:none;font-weight:600;">Open Pulse Dashboard &rarr;</a>
          <span style="float:right;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;">${safeTime}</span>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendAlertDetailed(
  payload: AlertPayload
): Promise<AlertDispatchReport> {
  const smtp = getSmtpConfig();
  const ntfyUrl = process.env.NTFY_URL?.trim();
  const discordUrl = process.env.DISCORD_WEBHOOK_URL?.trim();

  if (!smtp && !ntfyUrl && !discordUrl) {
    return { delivered: false, channels: {} };
  }

  const nodeName = process.env.NODE_NAME?.trim() || 'local-node';
  const report: AlertDispatchReport = { delivered: false, channels: {} };
  const results: boolean[] = [];

  if (smtp) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? '' } : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });

      const fromAddress = smtp.from.includes('<')
        ? smtp.from
        : `Pulse Ops <${smtp.from}>`;
      const timestamp = new Date().toLocaleString('de-CH', {
        timeZone: process.env.TZ?.trim() || 'Europe/Berlin',
        dateStyle: 'short',
        timeStyle: 'medium',
      });
      const meta = severityMeta(payload.severity);
      const subjectPrefix =
        payload.severity === 'critical' || payload.severity === 'warning'
          ? `[${meta.label}] `
          : payload.severity === 'resolved'
            ? '[RESOLVED] '
            : '';

      await transporter.sendMail({
        from: fromAddress,
        to: smtp.to,
        subject: `[Pulse · ${nodeName}] ${subjectPrefix}${payload.title}`,
        text: `${payload.title}\n\n${payload.message}\n\nNode: ${nodeName}\nTime: ${timestamp}\nDashboard: https://pulse.scheuber.dev`,
        html: buildAlertEmailHtml(payload, nodeName, timestamp),
      });

      report.channels.email = { ok: true };
      results.push(true);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[smtp] Alert email dispatch failed:', msg);
      report.channels.email = { ok: false, error: msg };
      results.push(false);
    }
  }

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
        const errText = `HTTP ${response.status} ${response.statusText}`;
        console.error(`[ntfy] Failed to send notification: ${errText}`);
        report.channels.ntfy = { ok: false, error: errText };
        results.push(false);
      } else {
        report.channels.ntfy = { ok: true };
        results.push(true);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[ntfy] Alert dispatch failed:', msg);
      report.channels.ntfy = { ok: false, error: msg };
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
        const errText = `HTTP ${response.status} ${response.statusText}`;
        console.error(`[discord] Failed to send webhook: ${errText}`);
        report.channels.discord = { ok: false, error: errText };
        results.push(false);
      } else {
        report.channels.discord = { ok: true };
        results.push(true);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[discord] Webhook dispatch failed:', msg);
      report.channels.discord = { ok: false, error: msg };
      results.push(false);
    }
  }

  report.delivered = results.some(Boolean);
  return report;
}

export async function sendNtfyAlert(payload: AlertPayload): Promise<boolean> {
  const report = await sendAlertDetailed(payload);
  return report.delivered;
}
