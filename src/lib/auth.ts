export const SESSION_COOKIE_NAME = 'pulse_session';
const SESSION_VERSION = 'v1';
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array | null {
  try {
    const padded = str.replace(/-/g, '+').replace(/_/g, '/');
    const padLength = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLength));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function getConfiguredPassword(): string | null {
  const pw = process.env.DASHBOARD_PASSWORD;
  if (!pw || pw.trim().length === 0) return null;
  return pw;
}

function getSigningSecret(): string | null {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  const password = getConfiguredPassword();
  if (!password) return null;
  return `pulse-session-derived::${password}`;
}

async function sha256(value: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return new Uint8Array(digest);
}

async function hmacSha256(payload: string, secret: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payload));
  return new Uint8Array(sig);
}

export async function verifyPassword(submitted: string): Promise<boolean> {
  const configured = getConfiguredPassword();
  if (!configured) return false;
  const [submittedHash, configuredHash] = await Promise.all([
    sha256(submitted),
    sha256(configured),
  ]);
  return constantTimeEqual(submittedHash, configuredHash);
}

export async function createSessionToken(): Promise<{
  token: string;
  maxAge: number;
} | null> {
  const secret = getSigningSecret();
  if (!secret) return null;

  const expiresAt = Date.now() + SESSION_TTL_SECONDS * 1000;
  const payload = `${SESSION_VERSION}.${expiresAt}`;
  const signature = await hmacSha256(payload, secret);
  return {
    token: `${payload}.${toBase64Url(signature)}`,
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function verifySessionToken(
  token: string | undefined | null
): Promise<boolean> {
  if (!token) return false;
  const secret = getSigningSecret();
  if (!secret) return false;

  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [version, expRaw, sigRaw] = parts;
  if (version !== SESSION_VERSION) return false;

  const exp = Number.parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || exp <= Date.now()) return false;

  const providedSig = fromBase64Url(sigRaw);
  if (!providedSig) return false;

  const expectedSig = await hmacSha256(`${version}.${expRaw}`, secret);
  return constantTimeEqual(providedSig, expectedSig);
}

const PEER_METRICS_PAYLOAD = 'pulse-peer-metrics:v1';

export async function createPeerMetricsToken(): Promise<string | null> {
  const secret = getSigningSecret();
  if (!secret) return null;
  const sig = await hmacSha256(PEER_METRICS_PAYLOAD, secret);
  return toBase64Url(sig);
}

export async function verifyPeerMetricsToken(
  token: string | undefined | null
): Promise<boolean> {
  if (!token) return false;
  const secret = getSigningSecret();
  if (!secret) return false;
  const providedSig = fromBase64Url(token);
  if (!providedSig) return false;
  const expectedSig = await hmacSha256(PEER_METRICS_PAYLOAD, secret);
  return constantTimeEqual(providedSig, expectedSig);
}

export function resolveCookieSecure(request: Request): boolean {
  const explicit = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;

  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return process.env.NODE_ENV === 'production';
  }
}

export function sanitizeRedirectPath(input: string | null | undefined): string {
  if (!input) return '/';
  const trimmed = input.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  if (trimmed.startsWith('/login') || trimmed.startsWith('/api/')) {
    return '/';
  }
  return trimmed;
}
