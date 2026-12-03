import { notFound } from 'next/navigation';
import { getGscPropertyDetail } from '@/lib/queries';
import { TopBar } from '@/components/top-bar';
import { SeoDetailClient } from '@/components/seo-detail-client';
import type { PaletteSearchItem } from '@/components/command-palette';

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

  const searchItems: PaletteSearchItem[] = detail.allProperties.map((prop) => ({
    id: `seo:${prop.id}`,
    group: 'SEO',
    title: prop.displayName,
    badge: 'GSC',
    badgeTone: 'sky',
    href: `/seo/${prop.id}`,
    external: false,
  }));

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        nodeName={detail.nodeName}
        lastSyncAt={detail.property.lastSyncedAt}
        alertChannels={detail.alertChannels}
        searchItems={searchItems}
      />
      <SeoDetailClient detail={detail} />
    </div>
  );
}
