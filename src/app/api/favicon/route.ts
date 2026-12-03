import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface CachedIcon {
  body: Uint8Array | null;
  contentType: string;
  expiresAt: number;
}

const CACHE_TTL_HIT_MS = 24 * 60 * 60 * 1000;
const CACHE_TTL_MISS_MS = 6 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 300;
const MAX_ICON_BYTES = 256 * 1024;

const iconCache = new Map<string, CachedIcon>();

const HOSTNAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|100\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$|\.internal$/i;

function putCache(host: string, entry: CachedIcon) {
  if (iconCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = iconCache.keys().next().value;
    if (oldest) iconCache.delete(oldest);
  }
  iconCache.set(host, entry);
}

async function fetchImageUrl(
  url: string,
  timeoutMs = 2800
): Promise<{ body: Uint8Array; contentType: string } | null> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/x-icon,image/*;q=0.8',
        'User-Agent': 'PulseFaviconFetcher/1.0',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status !== 200) return null;
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!ct.startsWith('image/')) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_ICON_BYTES) return null;
    return { body: buf, contentType: ct };
  } catch {
    return null;
  }
}

async function fetchHtmlIconHref(host: string): Promise<string | null> {
  try {
    const res = await fetch(`https://${host}/`, {
      method: 'GET',
      headers: { Accept: 'text/html', 'User-Agent': 'PulseFaviconFetcher/1.0' },
      redirect: 'follow',
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('text/html')) return null;
    const html = (await res.text()).slice(0, 20000);
    const linkMatch =
      html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i) ??
      html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'][^"']*icon[^"']*["']/i);
    if (!linkMatch?.[1]) return null;
    const resolved = new URL(linkMatch[1], res.url);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

async function resolveFavicon(
  host: string
): Promise<{ body: Uint8Array; contentType: string } | null> {
  // 1. Google S2 high-res favicon service (returns 404 when no real favicon exists -> zero grey globes!)
  const google = await fetchImageUrl(
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`,
    2500
  );
  if (google) return google;

  // 2. Direct /icon.svg or /favicon.ico (handles noindex / private sites like assessment-scs)
  const directSvg = await fetchImageUrl(`https://${host}/icon.svg`, 2200);
  if (directSvg) return directSvg;

  const directIco = await fetchImageUrl(`https://${host}/favicon.ico`, 2200);
  if (directIco) return directIco;

  // 3. Parse <link rel="icon"> from site HTML head
  const htmlHref = await fetchHtmlIconHref(host);
  if (htmlHref) {
    const fromHtml = await fetchImageUrl(htmlHref, 2200);
    if (fromHtml) return fromHtml;
  }

  return null;
}

export async function GET(request: NextRequest) {
  const rawHost = request.nextUrl.searchParams.get('host')?.trim().toLowerCase() ?? '';
  const host = rawHost.replace(/^www\./, '');

  if (!host || host.length > 253 || !HOSTNAME_RE.test(host) || PRIVATE_HOST_RE.test(host)) {
    return new NextResponse(null, { status: 400 });
  }

  const now = Date.now();
  const cached = iconCache.get(host);
  if (cached && cached.expiresAt > now) {
    if (!cached.body) {
      return new NextResponse(null, {
        status: 404,
        headers: { 'Cache-Control': 'private, max-age=3600' },
      });
    }
    return new NextResponse(Buffer.from(cached.body), {
      status: 200,
      headers: {
        'Content-Type': cached.contentType,
        'Cache-Control': 'private, max-age=86400, stale-while-revalidate=604800',
      },
    });
  }

  const found = await resolveFavicon(host);
  if (!found) {
    putCache(host, {
      body: null,
      contentType: '',
      expiresAt: now + CACHE_TTL_MISS_MS,
    });
    return new NextResponse(null, {
      status: 404,
      headers: { 'Cache-Control': 'private, max-age=3600' },
    });
  }

  putCache(host, {
    body: found.body,
    contentType: found.contentType,
    expiresAt: now + CACHE_TTL_HIT_MS,
  });

  return new NextResponse(Buffer.from(found.body), {
    status: 200,
    headers: {
      'Content-Type': found.contentType,
      'Cache-Control': 'private, max-age=86400, stale-while-revalidate=604800',
    },
  });
}
