import { getDashboardSnapshot } from '@/lib/queries';
import { runFailoverDiagnostics } from '@/app/api/failover/diagnostics/route';
import { getStatefulFailoverStatus } from '@/lib/stateful-failover';
import { TopBar } from '@/components/top-bar';
import { FailoverDiagnosticsClient } from '@/components/failover-diagnostics-client';

export const dynamic = 'force-dynamic';

export default async function FailoverDiagnosticsPage() {
  const [snapshot, diagnostics, stateful] = await Promise.all([
    getDashboardSnapshot(),
    runFailoverDiagnostics(),
    getStatefulFailoverStatus(),
  ]);

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        nodeName={snapshot.nodeName}
        lastSyncAt={snapshot.lastSyncAt}
        alertChannels={snapshot.alertChannels}
        failover={snapshot.failover}
      />
      <FailoverDiagnosticsClient
        initialData={diagnostics}
        initialStateful={stateful}
      />
    </div>
  );
}
