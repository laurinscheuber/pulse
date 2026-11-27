export interface NtfyAlertPayload {
  title: string;
  message: string;
  priority?: 'min' | 'low' | 'default' | 'high' | 'urgent';
  tags?: string[];
}

export async function sendNtfyAlert(payload: NtfyAlertPayload): Promise<boolean> {
  const ntfyUrl = process.env.NTFY_URL?.trim();
  if (!ntfyUrl) {
    return false;
  }

  const nodeName = process.env.NODE_NAME?.trim() || 'local-node';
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
      return false;
    }
    return true;
  } catch (error) {
    console.error(
      '[ntfy] Alert dispatch failed:',
      error instanceof Error ? error.message : error
    );
    return false;
  }
}
