import { notFound } from 'next/navigation';
import { getGscPropertyDetail } from '@/lib/queries';
import { TopBar } from '@/components/top-bar';
import { SeoDetailClient } from '@/components/seo-detail-client';

export const dynamic = 'force-dynamic';

interface SeoPropertyPageProps {
  params: Promise<{ id: string }>;
}

export default async function SeoPropertyPage({ params }: SeoPropertyPageProps) {
  const { id } = await params;
  const detail = await getGscPropertyDetail(id);

  if (!detail) {
    notFound();
  }

  return (
    <div className="min-h-screen bg-[#09090b]">
      <TopBar
        nodeName={detail.nodeName}
        lastSyncAt={detail.property.lastSyncedAt}
      />
      <SeoDetailClient detail={detail} />
    </div>
  );
}
