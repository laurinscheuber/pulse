import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-ink-muted">
        404
      </p>
      <h1 className="mt-2 text-lg font-semibold text-ink">
        Resource not found
      </h1>
      <p className="mt-1 text-xs text-ink-secondary">
        The requested SEO property or route does not exist on this node.
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:border-accent-sky/50 hover:text-accent-sky"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Return to Dashboard
      </Link>
    </main>
  );
}
