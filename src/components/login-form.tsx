'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, AlertCircle, Loader2 } from 'lucide-react';

interface LoginFormProps {
  redirectTo: string;
  passwordConfigured: boolean;
}

export function LoginForm({ redirectTo, passwordConfigured }: LoginFormProps) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!passwordConfigured || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, from: redirectTo }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        redirectTo?: string;
      };

      if (!response.ok) {
        setError(payload.error ?? 'Authentication failed. Check your password.');
        setSubmitting(false);
        return;
      }

      router.replace(payload.redirectTo ?? '/');
      router.refresh();
    } catch {
      setError('Network error while connecting to this node.');
      setSubmitting(false);
    }
  }

  return (
    <form
      method="POST"
      action="/api/auth/login"
      onSubmit={handleSubmit}
      className="space-y-4"
    >
      <input type="hidden" name="from" value={redirectTo} />

      {!passwordConfigured && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <div>
            <p className="font-medium text-amber-100">
              DASHBOARD_PASSWORD is not set
            </p>
            <p className="mt-0.5 text-amber-200/80">
              Configure <code className="rounded bg-black/40 px-1 py-0.5 font-mono">DASHBOARD_PASSWORD</code> in{' '}
              <code className="rounded bg-black/40 px-1 py-0.5 font-mono">.env.local</code> or Coolify environment variables, then restart the app.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <label
          htmlFor="dashboard-password"
          className="block text-xs font-medium text-zinc-300"
        >
          Dashboard Password
        </label>
        <div className="relative">
          <Lock
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
            aria-hidden="true"
          />
          <input
            id="dashboard-password"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            required
            autoFocus
            enterKeyHint="done"
            disabled={!passwordConfigured || submitting}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter access password"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2.5 pl-9 pr-11 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/25 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
            aria-pressed={showPassword}
            className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-sky-500"
          >
            {showPassword ? (
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Eye className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={!passwordConfigured || submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-sky-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
        <span>{submitting ? 'Signing In…' : 'Sign In'}</span>
      </button>
    </form>
  );
}
