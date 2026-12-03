'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CheckCircle2, Download } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface NavigatorWithInstall extends Navigator {
  install?: () => Promise<void>;
}

const subscribeNoop = () => () => {};
const getSupportsWebInstall = () =>
  typeof navigator !== 'undefined' &&
  typeof (navigator as NavigatorWithInstall).install === 'function';
const getServerFalse = () => false;

const getIsStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

interface InstallAppButtonProps {
  variant?: 'toolbar' | 'menu';
}

export function InstallAppButton({ variant = 'toolbar' }: InstallAppButtonProps) {
  const supportsWebInstall = useSyncExternalStore(
    subscribeNoop,
    getSupportsWebInstall,
    getServerFalse
  );
  const isStandalone = useSyncExternalStore(
    subscribeNoop,
    getIsStandalone,
    getServerFalse
  );

  const deferredPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [hasDeferredPrompt, setHasDeferredPrompt] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      deferredPromptRef.current = event as BeforeInstallPromptEvent;
      if (!supportsWebInstall) {
        setHasDeferredPrompt(true);
      }
    };

    const onAppInstalled = () => {
      deferredPromptRef.current = null;
      setHasDeferredPrompt(false);
      setInstalled(true);
      setStatusMessage('Pulse was installed.');
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [supportsWebInstall]);

  const isAvailable =
    !isStandalone && !installed && (supportsWebInstall || hasDeferredPrompt);

  async function handleInstall() {
    if (installing) return;
    setInstalling(true);

    try {
      if (supportsWebInstall) {
        await (navigator as NavigatorWithInstall).install!();
        setInstalled(true);
        setStatusMessage('Pulse was installed or opened.');
      } else if (deferredPromptRef.current) {
        const promptEvent = deferredPromptRef.current;
        deferredPromptRef.current = null;
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          setInstalled(true);
          setStatusMessage('Pulse was installed.');
        } else {
          setStatusMessage('Installation canceled.');
        }
        if (!deferredPromptRef.current) {
          setHasDeferredPrompt(false);
        }
      }
    } catch (err) {
      const error = err as { name?: string };
      if (error?.name === 'AbortError') {
        setStatusMessage('Installation was canceled.');
      } else {
        setStatusMessage('Installation could not start.');
        console.error('[pwa:install]', err);
      }
    } finally {
      setInstalling(false);
    }
  }

  if (variant === 'menu') {
    if (isStandalone || installed) {
      return (
        <div className="flex items-center justify-between border-t border-subtle pt-3 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5 text-accent-emerald" aria-hidden="true" />
            App installed
          </span>
          <span className="font-mono text-[10px]">PWA</span>
        </div>
      );
    }

    if (!isAvailable) {
      return (
        <div className="border-t border-subtle pt-3 text-[11px] text-ink-muted">
          Add to Dock / Home Screen via browser menu to use Pulse as a standalone app.
        </div>
      );
    }

    return (
      <div className="border-t border-subtle pt-3">
        <button
          type="button"
          aria-disabled={installing ? 'true' : undefined}
          onClick={handleInstall}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent-sky/60 focus-visible:outline-2 focus-visible:outline-accent-sky aria-disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
          <span>{installing ? 'Installing…' : 'Install Pulse App'}</span>
        </button>
        <span role="status" className="sr-status">
          {statusMessage}
        </span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        hidden={!isAvailable}
        aria-disabled={installing ? 'true' : undefined}
        onClick={handleInstall}
        title="Install Pulse as desktop or mobile app"
        className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-inset px-2 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-accent-sky focus-visible:outline-2 focus-visible:outline-accent-sky aria-disabled:opacity-60"
      >
        <Download className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
        <span className="hidden md:inline">Install</span>
      </button>
      <span role="status" className="sr-status">
        {statusMessage}
      </span>
    </>
  );
}
