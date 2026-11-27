import { NextResponse } from 'next/server';
import {
  createSessionToken,
  getConfiguredPassword,
  resolveCookieSecure,
  sanitizeRedirectPath,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from '@/lib/auth';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  if (!getConfiguredPassword()) {
    return NextResponse.json(
      {
        error:
          'DASHBOARD_PASSWORD is not configured on this instance. Set it in your environment variables.',
      },
      { status: 503 }
    );
  }

  let password = '';
  let redirectTo = '/';
  const contentType = request.headers.get('content-type') ?? '';

  try {
    if (contentType.includes('application/json')) {
      const body = (await request.json()) as {
        password?: unknown;
        from?: unknown;
      };
      password = typeof body.password === 'string' ? body.password : '';
      redirectTo = sanitizeRedirectPath(
        typeof body.from === 'string' ? body.from : '/'
      );
    } else {
      const formData = await request.formData();
      const rawPw = formData.get('password');
      const rawFrom = formData.get('from');
      password = typeof rawPw === 'string' ? rawPw : '';
      redirectTo = sanitizeRedirectPath(
        typeof rawFrom === 'string' ? rawFrom : '/'
      );
    }
  } catch {
    return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 });
  }

  const valid = await verifyPassword(password);
  if (!valid) {
    return NextResponse.json(
      { error: 'Invalid password. Please try again.' },
      { status: 401 }
    );
  }

  const session = await createSessionToken();
  if (!session) {
    return NextResponse.json(
      { error: 'Failed to create session token.' },
      { status: 500 }
    );
  }

  const isJson = contentType.includes('application/json');
  const response = isJson
    ? NextResponse.json({ ok: true, redirectTo }, { status: 200 })
    : NextResponse.redirect(new URL(redirectTo, request.url), 303);

  response.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: session.token,
    httpOnly: true,
    sameSite: 'lax',
    secure: resolveCookieSecure(request),
    path: '/',
    maxAge: session.maxAge,
  });

  return response;
}
