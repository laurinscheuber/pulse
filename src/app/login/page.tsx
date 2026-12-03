import { Server } from 'lucide-react';
import { getConfiguredPassword, sanitizeRedirectPath } from '@/lib/auth';
import { LoginForm } from '@/components/login-form';
import { PulseLogo } from '@/components/pulse-logo';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{ from?: string }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectTo = sanitizeRedirectPath(params.from);
  const nodeName = process.env.NODE_NAME?.trim() || 'local-dev';
  const passwordConfigured = Boolean(getConfiguredPassword());

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))] sm:justify-start sm:pt-24">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <PulseLogo className="h-8 w-8 shrink-0" />
            <div>
              <h1 className="text-base font-semibold tracking-tight text-ink">
                Pulse
              </h1>
              <p className="text-xs text-ink-secondary">Personal Ops &amp; SEO</p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-surface px-2.5 py-1 font-mono text-[11px] text-ink-secondary">
            <Server className="h-3 w-3 text-accent-emerald" aria-hidden="true" />
            {nodeName}
          </span>
        </div>

        <section
          aria-label="Sign in"
          className="rounded-xl border border-subtle bg-surface p-5 shadow-lg shadow-black/10"
        >
          <LoginForm
            redirectTo={redirectTo}
            passwordConfigured={passwordConfigured}
          />
        </section>

        <p className="mt-4 text-center text-[11px] text-ink-muted">
          Protected via signed HttpOnly session cookie &middot;{' '}
          <a
            href="/api/health"
            className="text-ink-secondary underline decoration-strong underline-offset-2 hover:text-ink"
          >
            /api/health
          </a>
        </p>
      </div>
    </main>
  );
}
