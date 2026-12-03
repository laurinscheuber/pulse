import { NextResponse, type NextRequest } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  verifyPeerMetricsToken,
  verifySessionToken,
} from '@/lib/auth';

const PUBLIC_EXACT_PATHS = new Set([
  '/login',
  '/api/health',
  '/api/auth/login',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/robots.txt',
]);

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Always bypass Next.js static assets & PWA icon/manifest resources (must be reachable without redirects/credentials)
  if (
    pathname.startsWith('/_next/static') ||
    pathname.startsWith('/_next/image') ||
    pathname.startsWith('/icons/')
  ) {
    return NextResponse.next();
  }

  // Always allow public health endpoint without any auth check
  if (pathname === '/api/health') {
    return NextResponse.next();
  }

  // Allow peer-to-peer signed metrics polling between Primary VPS & Failover Mac mini
  if (pathname === '/api/host-metrics') {
    const peerHeader = request.headers.get('x-pulse-peer-token');
    if (await verifyPeerMetricsToken(peerHeader)) {
      return NextResponse.next();
    }
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const isAuthenticated = await verifySessionToken(token);

  // If already logged in and opening /login, bounce straight to dashboard
  if (pathname === '/login') {
    if (isAuthenticated) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  if (PUBLIC_EXACT_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  if (!isAuthenticated) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'Unauthorized', loginUrl: '/login' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const loginUrl = new URL('/login', request.url);
    const target = `${pathname}${search}`;
    if (target && target !== '/') {
      loginUrl.searchParams.set('from', target);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|icons/|favicon\\.ico|apple-touch-icon\\.png|icon\\.svg|manifest\\.webmanifest|robots\\.txt).*)',
  ],
};
