import tls from 'node:tls';

export interface SslProbeResult {
  hostname: string;
  valid: boolean;
  issuer: string | null;
  validFrom: string | null;
  validTo: string | null;
  daysRemaining: number | null;
  error: string | null;
  checkedAt: string;
}

const SKIP_HOST_REGEX =
  /^(localhost|127\.|10\.|192\.168\.|100\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$|\.example\.com$|\.sslip\.io$/i;

export function extractCheckableHostnames(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  for (const raw of urls) {
    if (!raw) continue;
    try {
      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') continue;
      // Skip explicit non-443 internal ports (e.g. :8000 or :3000)
      if (parsed.port && parsed.port !== '443' && parsed.port !== '80') continue;
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
      if (!host || !host.includes('.') || SKIP_HOST_REGEX.test(host)) continue;
      seen.add(host);
    } catch {
      // Ignore invalid URLs
    }
  }
  return [...seen].sort();
}

export function probeSslCertificate(
  hostname: string,
  timeoutMs = 4500
): Promise<SslProbeResult> {
  const checkedAt = new Date().toISOString();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: SslProbeResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const socket = tls.connect({
      host: hostname,
      port: 443,
      servername: hostname,
      rejectUnauthorized: false,
    });

    socket.setTimeout(timeoutMs);

    socket.once('secureConnect', () => {
      try {
        const cert = socket.getPeerCertificate();
        const authorized = socket.authorized;
        const authError = socket.authorizationError
          ? String(socket.authorizationError)
          : null;

        if (!cert || !cert.valid_to) {
          socket.end();
          finish({
            hostname,
            valid: false,
            issuer: null,
            validFrom: null,
            validTo: null,
            daysRemaining: null,
            error: 'No TLS certificate presented',
            checkedAt,
          });
          return;
        }

        const validToMs = Date.parse(cert.valid_to);
        const validFromMs = cert.valid_from ? Date.parse(cert.valid_from) : NaN;
        const daysRemaining = Number.isFinite(validToMs)
          ? Math.floor((validToMs - Date.now()) / (24 * 60 * 60 * 1000))
          : null;

        const issuerObj = cert.issuer as Record<string, string | string[]> | undefined;
        const rawIssuer = issuerObj?.O ?? issuerObj?.CN ?? null;
        const issuer = Array.isArray(rawIssuer) ? (rawIssuer[0] ?? null) : rawIssuer;

        const isValid =
          authorized && daysRemaining !== null && daysRemaining >= 0;

        socket.end();
        finish({
          hostname,
          valid: isValid,
          issuer,
          validFrom: Number.isFinite(validFromMs)
            ? new Date(validFromMs).toISOString()
            : null,
          validTo: Number.isFinite(validToMs)
            ? new Date(validToMs).toISOString()
            : null,
          daysRemaining,
          error: isValid ? null : (authError ?? (daysRemaining !== null && daysRemaining < 0 ? 'Certificate expired' : 'Untrusted certificate')),
          checkedAt,
        });
      } catch (err) {
        socket.destroy();
        finish({
          hostname,
          valid: false,
          issuer: null,
          validFrom: null,
          validTo: null,
          daysRemaining: null,
          error: err instanceof Error ? err.message : 'TLS inspection error',
          checkedAt,
        });
      }
    });

    socket.once('timeout', () => {
      socket.destroy();
      finish({
        hostname,
        valid: false,
        issuer: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        error: `TLS timeout (${timeoutMs}ms)`,
        checkedAt,
      });
    });

    socket.once('error', (err) => {
      socket.destroy();
      finish({
        hostname,
        valid: false,
        issuer: null,
        validFrom: null,
        validTo: null,
        daysRemaining: null,
        error: err.message || 'TLS connection failed',
        checkedAt,
      });
    });
  });
}

export async function probeSslCertificatesBatch(
  hostnames: string[],
  concurrency = 8
): Promise<SslProbeResult[]> {
  if (hostnames.length === 0) return [];
  const results: SslProbeResult[] = new Array(hostnames.length);
  let cursor = 0;

  async function worker() {
    while (cursor < hostnames.length) {
      const idx = cursor++;
      results[idx] = await probeSslCertificate(hostnames[idx]);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, hostnames.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}
