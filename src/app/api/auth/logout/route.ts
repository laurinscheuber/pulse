import { NextResponse } from 'next/server';
import { resolveCookieSecure, SESSION_COOKIE_NAME } from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: resolveCookieSecure(request),
    path: '/',
    maxAge: 0,
  });
  return response;
}
