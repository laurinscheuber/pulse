import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 text-center">
      <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">
        404
      </p>
      <h1 className="mt-2 text-lg font-semibold text-zinc-100">
        Resource not found
      </h1>
      <p className="mt-1 text-xs text-zinc-400">
        The requested SEO property or route does not exist on this node.
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:border-sky-500/50 hover:text-sky-300"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Return to Dashboard
      </Link>
    </main>
  );
}
