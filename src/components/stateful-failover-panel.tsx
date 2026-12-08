'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  CloudDownload,
  Database,
  FlaskConical,
  HardDrive,
  Loader2,
  Lock,
  PowerOff,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  StatefulFailoverResponse,
  StatefulOperationLog,
  StatefulStackStatus,
} from '@/lib/stateful-failover';

interface StatefulFailoverPanelProps {
  initialStateful: StatefulFailoverResponse;
}

type PendingAction = {
  stackId: StatefulStackStatus['id'];
  action: 'promote' | 'failback' | 'park';
};

function formatAge(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return 'gerade eben';
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return 'gerade eben';
  if (mins < 60) return `vor ${mins} Min.`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `vor ${hrs} Std.`;
  return `vor ${Math.floor(hrs / 24)} Tagen`;
}

function formatTimeCH(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleTimeString('de-CH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Zurich',
  });
}

export function StatefulFailoverPanel({
  initialStateful,
}: StatefulFailoverPanelProps) {
  const [stateful, setStateful] =
    useState<StatefulFailoverResponse>(initialStateful);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingSnapshots, setSyncingSnapshots] = useState(false);
  const [busyStack, setBusyStack] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<{
    stackId?: string;
    tone: 'ok' | 'err';
    message: string;
  } | null>(null);

  async function refreshStatus(force = true) {
    setRefreshing(true);
    try {
      const res = await fetch(
        `/api/failover/stateful${force ? '?refresh=1' : ''}`,
        { cache: 'no-store' }
      );
      if (res.ok) {
        const next = (await res.json()) as StatefulFailoverResponse;
        setStateful(next);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSyncSnapshots() {
    if (syncingSnapshots) return;
    setSyncingSnapshots(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/failover/stateful', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync-snapshots' }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({
          tone: 'err',
          message: json.error || `Snapshot-Sync fehlgeschlagen (HTTP ${res.status})`,
        });
      } else {
        setFeedback({
          tone: 'ok',
          message: 'Swiss Backup S3 Snapshots auf Mac mini aktualisiert & verifiziert.',
        });
      }
      await refreshStatus(true);
    } finally {
      setSyncingSnapshots(false);
    }
  }

  async function handleDryRun(stackId: StatefulStackStatus['id']) {
    if (busyStack) return;
    setBusyStack(stackId);
    setFeedback(null);
    try {
      const res = await fetch('/api/failover/stateful', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dry-run', stackId }),
      });
      const op = (await res.json()) as StatefulOperationLog & { error?: string };
      if (!res.ok || op.status === 'failed') {
        setFeedback({
          stackId,
          tone: 'err',
          message: op.error || 'Dry-Run fehlgeschlagen — Details im Log.',
        });
      } else {
        setFeedback({
          stackId,
          tone: 'ok',
          message:
            'Dry-Run erfolgreich: Snapshot entschlüsselt, DB wiederhergestellt & lokal auf Mac mini verifiziert (Live-DNS unverändert).',
        });
      }
      await refreshStatus(true);
    } finally {
      setBusyStack(null);
    }
  }

  async function handleConfirmedAction(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingAction || busyStack) return;
    const { stackId, action } = pendingAction;
    setBusyStack(stackId);
    setFeedback(null);
    try {
      const res = await fetch('/api/failover/stateful', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, stackId, password }),
      });
      const data = (await res.json()) as StatefulOperationLog & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || data.status === 'failed') {
        setFeedback({
          stackId,
          tone: 'err',
          message: data.error || `Aktion "${action}" fehlgeschlagen (HTTP ${res.status}).`,
        });
      } else {
        const msg =
          action === 'promote'
            ? 'Failover aktiviert: Stack läuft auf Mac mini & Cloudflare DNS wurde umgeschaltet.'
            : action === 'failback'
              ? 'Failback abgeschlossen: Mac-mini-Daten nach Swiss Backup S3 gesichert, DNS wieder auf Cloud VPS & Standby geparkt.'
              : 'Mac-mini-Standby erfolgreich gestoppt (0 MB RAM).';
        setFeedback({ stackId, tone: 'ok', message: msg });
        setPendingAction(null);
        setPassword('');
      }
      await refreshStatus(true);
    } finally {
      setBusyStack(null);
    }
  }

  return (
    <section
      aria-label="Stateful Warm-Standby Failover"
      className="space-y-3"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-[var(--radius-control)] border border-accent-sky/30 bg-accent-sky/10 text-accent-sky"
            aria-hidden="true"
          >
            <Database className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">
                Stateful Warm-Standby Failover (Manual Switch)
              </h2>
              <span className="rounded-full border border-subtle bg-inset px-2 py-0.5 font-mono text-[10px] text-ink-muted">
                Swiss Backup S3 · 0% Split-Brain
              </span>
            </div>
            <p className="text-xs text-ink-muted">
              Datenbank-Apps mit kontrolliertem 1-Klick-Switch (Passwort-geschützt) — funktioniert auch bei komplettem VPS-Ausfall direkt über Mac mini.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSyncSnapshots()}
            disabled={syncingSnapshots || !stateful.reachable}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink disabled:opacity-50"
          >
            <CloudDownload
              className={`h-3.5 w-3.5 ${syncingSnapshots ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <span>{syncingSnapshots ? 'Syncing…' : 'Sync S3 Snapshots'}</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshStatus(true)}
            disabled={refreshing}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-inset px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink disabled:opacity-50"
            aria-label="Refresh stateful failover status"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Global Feedback Banner */}
      {feedback && !feedback.stackId && (
        <div
          className={`flex items-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs ${
            feedback.tone === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-accent-emerald'
              : 'border-rose-500/35 bg-rose-500/10 text-accent-rose'
          }`}
        >
          {feedback.tone === 'ok' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Agent Offline Notice */}
      {!stateful.reachable ? (
        <div className="pulse-card border border-amber-500/35 bg-amber-500/8 p-4 text-xs text-accent-amber">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Mac mini Failover Control Agent derzeit nicht erreichbar</span>
          </div>
          <p className="mt-1 font-mono text-[11px] opacity-90">
            {stateful.error || 'Prüfe Tailscale & ch.scheuber.pulse-failover-agent auf dem Mac mini.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {stateful.stacks.map((stack) => {
            const isMacActive = stack.activeTarget === 'mac-mini-failover';
            const isBusy = busyStack === stack.id || stack.operationInProgress;
            const showConfirm = pendingAction?.stackId === stack.id;
            const stackFeedback =
              feedback?.stackId === stack.id ? feedback : null;

            return (
              <article
                key={stack.id}
                className={`pulse-card flex flex-col gap-3.5 border bg-surface p-4 ${
                  isMacActive ? 'border-amber-500/50' : 'border-subtle'
                }`}
              >
                {/* Card Header */}
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-subtle/75 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">
                        {stack.label}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                          isMacActive
                            ? 'border-amber-500/40 bg-amber-500/15 text-accent-amber'
                            : stack.activeTarget === 'vps-primary'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                              : 'border-rose-500/35 bg-rose-500/10 text-accent-rose'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            isMacActive
                              ? 'bg-amber-500'
                              : stack.activeTarget === 'vps-primary'
                                ? 'bg-emerald-500'
                                : 'bg-rose-500'
                          }`}
                          aria-hidden="true"
                        />
                        {isMacActive
                          ? 'Active: Mac mini'
                          : stack.activeTarget === 'vps-primary'
                            ? 'Active: Cloud VPS'
                            : 'DNS Mixed / Check'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-muted">
                      {stack.description}
                    </p>
                  </div>

                  <span
                    className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
                      stack.macStandbyState === 'running'
                        ? 'border-accent-sky/35 bg-accent-sky/10 text-accent-sky'
                        : 'border-subtle bg-inset text-ink-muted'
                    }`}
                  >
                    Mac Standby:{' '}
                    {stack.macStandbyState === 'parked'
                      ? 'Parked (0 MB)'
                      : stack.macStandbyState === 'running'
                        ? 'Running'
                        : 'Partial'}
                  </span>
                </div>

                {/* 3-Column Telemetry Strip */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/60 p-2.5">
                    <span className="flex items-center gap-1 font-mono text-[10px] uppercase text-ink-muted">
                      <HardDrive className="h-3 w-3" aria-hidden="true" />
                      Swiss Backup S3
                    </span>
                    <div className="mt-1 font-mono text-xs font-semibold text-ink tabular-nums">
                      {formatAge(stack.snapshot.s3LatestAt)}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-ink-muted">
                      <span>
                        {stack.snapshot.s3LatestSizeKB !== null
                          ? `${stack.snapshot.s3LatestSizeKB} KB`
                          : '—'}
                        {' · '}
                        {stack.snapshot.s3Count} Backups
                      </span>
                      {stack.snapshot.localVerifiedKey && (
                        <span className="text-accent-emerald">✓ Lokal OK</span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/60 p-2.5">
                    <span className="font-mono text-[10px] uppercase text-ink-muted">
                      Tunnel Ingress
                    </span>
                    <div
                      className={`mt-1 flex items-center gap-1 font-mono text-xs font-semibold ${
                        stack.tunnelIngressReady
                          ? 'text-accent-emerald'
                          : 'text-accent-amber'
                      }`}
                    >
                      {stack.tunnelIngressReady ? (
                        <>
                          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Ready</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{stack.missingTunnelHostnames.length} offen</span>
                        </>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                      {stack.tunnelIngressReady
                        ? 'Alle Hostnamen im Tunnel'
                        : `Fehlt: ${stack.missingTunnelHostnames.join(', ')}`}
                    </p>
                  </div>

                  <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/60 p-2.5">
                    <span className="font-mono text-[10px] uppercase text-ink-muted">
                      Cloud VPS Primary
                    </span>
                    <div
                      className={`mt-1 font-mono text-xs font-semibold ${
                        stack.vpsReachable
                          ? 'text-accent-emerald'
                          : 'text-accent-rose'
                      }`}
                    >
                      {stack.vpsReachable ? 'Online' : 'Offline / Down'}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-[10px] text-ink-muted">
                      {stack.vpsComponents
                        .map((c) => `${c.name}: ${c.status.split(':')[0]}`)
                        .join(' · ')}
                    </p>
                  </div>
                </div>

                {/* Live DNS Mapping */}
                <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                  {stack.dnsRecords.map((rec) => (
                    <span
                      key={rec.name}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 ${
                        rec.target === 'mac-mini'
                          ? 'border-amber-500/35 bg-amber-500/10 text-accent-amber'
                          : 'border-subtle bg-inset/70 text-ink-muted'
                      }`}
                    >
                      <strong className="font-medium text-ink">{rec.name}</strong>
                      <span>→</span>
                      <span>
                        {rec.target === 'mac-mini'
                          ? 'Mac Tunnel'
                          : rec.target === 'vps-primary'
                            ? 'VPS'
                            : rec.type}
                      </span>
                    </span>
                  ))}
                </div>

                {/* Per-Stack Feedback */}
                {stackFeedback && (
                  <div
                    className={`flex items-start gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs ${
                      stackFeedback.tone === 'ok'
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-accent-emerald'
                        : 'border-rose-500/35 bg-rose-500/10 text-accent-rose'
                    }`}
                  >
                    {stackFeedback.tone === 'ok' ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span>{stackFeedback.message}</span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {!isMacActive ? (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setPendingAction({ stackId: stack.id, action: 'promote' });
                        setPassword('');
                        setFeedback(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-amber-500 px-3 text-xs font-semibold text-slate-950 transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Failover auf Mac mini</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || !stack.vpsReachable}
                      title={
                        stack.vpsReachable
                          ? 'Zurück auf Cloud VPS schalten'
                          : 'Cloud VPS muss erst wieder online sein'
                      }
                      onClick={() => {
                        setPendingAction({ stackId: stack.id, action: 'failback' });
                        setPassword('');
                        setFeedback(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-emerald-600 px-3 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        {stack.vpsReachable
                          ? 'Zurück auf Cloud VPS (Failback)'
                          : 'Warte auf Cloud VPS…'}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDryRun(stack.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-inset px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink disabled:opacity-50"
                  >
                    {isBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Dry-Run Test</span>
                  </button>

                  {!isMacActive && stack.macStandbyState !== 'parked' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setPendingAction({ stackId: stack.id, action: 'park' });
                        setPassword('');
                        setFeedback(null);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-surface px-2.5 text-xs font-medium text-ink-muted transition-colors hover:border-rose-500/40 hover:text-accent-rose disabled:opacity-50"
                    >
                      <PowerOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Standby parken</span>
                    </button>
                  )}
                </div>

                {/* Inline Password-Protected 2nd-Step Confirmation Drawer */}
                {showConfirm && pendingAction && (
                  <form
                    onSubmit={(e) => void handleConfirmedAction(e)}
                    className="rounded-[var(--radius-control)] border border-amber-500/45 bg-amber-500/8 p-3 space-y-2.5"
                  >
                    <div className="flex items-start gap-2">
                      <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent-amber" aria-hidden="true" />
                      <div className="text-xs">
                        <p className="font-semibold text-ink">
                          {pendingAction.action === 'promote'
                            ? `${stack.label} wirklich auf Mac mini umschalten?`
                            : pendingAction.action === 'failback'
                              ? `${stack.label} zurück auf Cloud VPS schalten?`
                              : `${stack.label} Mac-mini-Standby stoppen (0 MB RAM)?`}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          {pendingAction.action === 'promote'
                            ? 'Lädt den neuesten S3-Snapshot, startet den Mac-mini-Stack, stellt DB/Dateien wieder her und schaltet Cloudflare DNS live um.'
                            : pendingAction.action === 'failback'
                              ? 'Stoppt Schreibzugriffe auf dem Mac mini, sichert den aktuellen Stand verschlüsselt in Swiss Backup S3, schaltet DNS zurück auf den VPS und parkt den Standby.'
                              : 'Stoppt die Standby-Container auf dem Mac mini. Live-DNS auf dem VPS bleibt unberührt.'}
                        </p>
                        {pendingAction.action === 'promote' &&
                          !stack.tunnelIngressReady && (
                            <p className="mt-1 font-mono text-[10px] font-semibold text-accent-rose">
                              ⚠ Achtung: Tunnel-Ingress fehlt noch für:{' '}
                              {stack.missingTunnelHostnames.join(', ')} (bitte vorher im Cloudflare Tunnel anlegen!).
                            </p>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Pulse Dashboard-Passwort bestätigen"
                        className="h-8 min-w-[200px] flex-1 rounded-[var(--radius-control)] border border-subtle bg-surface px-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent-sky focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={isBusy || !password}
                        className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-amber-500 px-3 text-xs font-semibold text-slate-950 hover:opacity-90 disabled:opacity-50"
                      >
                        {isBusy && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        )}
                        <span>Bestätigen &amp; ausführen</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setPendingAction(null);
                          setPassword('');
                        }}
                        className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-subtle bg-surface px-2.5 text-xs text-ink-secondary hover:text-ink"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </form>
                )}

                {/* Operation Audit Log */}
                {stack.lastOperation && (
                  <details className="group rounded-[var(--radius-control)] border border-subtle/80 bg-inset/45">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-mono text-[11px] text-ink-secondary [&::-webkit-details-marker]:hidden">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            stack.lastOperation.status === 'succeeded'
                              ? 'bg-emerald-500'
                              : stack.lastOperation.status === 'failed'
                                ? 'bg-rose-500'
                                : 'bg-amber-500 animate-pulse'
                          }`}
                          aria-hidden="true"
                        />
                        <span>
                          Letzte Aktion: {stack.lastOperation.action} ({stack.lastOperation.status})
                        </span>
                      </span>
                      <span className="flex items-center gap-1.5 text-[10px] text-ink-muted">
                        <span>{formatTimeCH(stack.lastOperation.finishedAt || stack.lastOperation.startedAt)}</span>
                        <ChevronDown
                          className="h-3 w-3 transition-transform group-open:rotate-180"
                          aria-hidden="true"
                        />
                      </span>
                    </summary>
                    <ol className="space-y-1 border-t border-subtle/70 px-3 py-2 font-mono text-[10px]">
                      {stack.lastOperation.steps.map((s, idx) => (
                        <li key={idx} className="flex items-start justify-between gap-2">
                          <span className="text-ink-secondary">
                            <span
                              className={
                                s.status === 'done'
                                  ? 'text-accent-emerald'
                                  : s.status === 'failed'
                                    ? 'text-accent-rose'
                                    : 'text-accent-amber'
                              }
                            >
                              [{s.status}]
                            </span>{' '}
                            <strong>{s.step}:</strong> {s.detail}
                          </span>
                          <span className="shrink-0 text-ink-muted tabular-nums">
                            {formatTimeCH(s.ts)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
