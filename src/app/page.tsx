import { headers } from 'next/headers';
import { getDashboardSnapshot } from '@/lib/queries';
import { TopBar } from '@/components/top-bar';
import { DashboardClient } from '@/components/dashboard-client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const reqHeaders = await headers();
  const workerFailoverActive =
    reqHeaders.get('x-pulse-failover-active') === 'true';
  const snapshot = await getDashboardSnapshot({ workerFailoverActive });

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        nodeName={snapshot.nodeName}
        lastSyncAt={snapshot.lastSyncAt}
        alertChannels={snapshot.alertChannels}
        failoverMode={snapshot.failover.mode}
      />
      <DashboardClient snapshot={snapshot} />
    </div>
  );
}
