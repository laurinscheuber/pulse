import { Activity, Server } from 'lucide-react';
import { getConfiguredPassword, sanitizeRedirectPath } from '@/lib/auth';
import { LoginForm } from '@/components/login-form';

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
    <main className="flex min-h-screen flex-col items-center justify-start px-4 pt-12 sm:pt-24">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-sky-400">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-100">
                Pulse
              </h1>
              <p className="text-xs text-zinc-400">Personal Ops &amp; SEO</p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-2.5 py-1 font-mono text-[11px] text-zinc-300">
            <Server className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            {nodeName}
          </span>
        </div>

        <section
          aria-label="Sign in"
          className="rounded-xl border border-zinc-800/90 bg-[#111114] p-5 shadow-2xl shadow-black/50"
        >
          <LoginForm
            redirectTo={redirectTo}
            passwordConfigured={passwordConfigured}
          />
        </section>

        <p className="mt-4 text-center text-[11px] text-zinc-500">
          Protected via signed HttpOnly session cookie &middot;{' '}
          <a
            href="/api/health"
            className="text-zinc-400 underline decoration-zinc-700 underline-offset-2 hover:text-zinc-200"
          >
            /api/health
          </a>
        </p>
      </div>
    </main>
  );
}
