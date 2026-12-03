import { getDashboardSnapshot } from '@/lib/queries';
import { TopBar } from '@/components/top-bar';
import { DashboardClient } from '@/components/dashboard-client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const snapshot = await getDashboardSnapshot();

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        nodeName={snapshot.nodeName}
        lastSyncAt={snapshot.lastSyncAt}
        alertChannels={snapshot.alertChannels}
      />
      <DashboardClient snapshot={snapshot} />
    </div>
  );
}
