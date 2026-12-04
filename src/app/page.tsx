import { headers } from 'next/headers';
import { getDashboardSnapshot } from '@/lib/queries';
import { buildUnifiedFleet } from '@/lib/fleet';
import { TopBar } from '@/components/top-bar';
import { DashboardClient } from '@/components/dashboard-client';
import type { PaletteSearchItem } from '@/components/command-palette';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const reqHeaders = await headers();
  const workerFailoverActive =
    reqHeaders.get('x-pulse-failover-active') === 'true';
  const snapshot = await getDashboardSnapshot({ workerFailoverActive });

  const fleet = buildUnifiedFleet({
    groups: snapshot.coolify.groups,
    monitors: snapshot.uptime.monitors,
    seoProperties: snapshot.seo.properties,
    sslCertificates: snapshot.ssl.certificates,
    failover: snapshot.failover,
  });

  const searchItems: PaletteSearchItem[] = [
    ...fleet.map<PaletteSearchItem>((item) => ({
      id: `project:${item.key}`,
      group: 'Projects',
      title: item.displayName,
      subtitle: item.hostname ?? item.hosts.map((h) => h.instanceName).join(' + '),
      badge: item.isDualNode
        ? `HA · ${item.activeOrigin.label}`
        : item.activeOrigin.label,
      badgeTone:
        item.overallStatus !== 'running'
          ? 'rose'
          : item.activeOrigin.isFailoverActive
            ? 'amber'
            : item.isDualNode
              ? 'emerald'
              : 'neutral',
      keywords: `${item.rawNames.join(' ')} ${item.hosts.map((h) => h.instanceName).join(' ')} ${item.overallStatus}`,
      href: item.primaryUrl ?? '/#fleet',
      external: Boolean(item.primaryUrl),
    })),
    ...snapshot.seo.properties.map<PaletteSearchItem>((prop) => ({
      id: `seo:${prop.id}`,
      group: 'SEO',
      title: prop.displayName,
      subtitle: `${prop.summaries[28].clicks} clicks (28d) · Pos ${prop.summaries[28].avgPosition.toFixed(1)}`,
      badge: 'GSC',
      badgeTone: 'sky',
      keywords: prop.siteUrl,
      href: `/seo/${prop.id}`,
      external: false,
    })),
    ...snapshot.uptime.monitors.map<PaletteSearchItem>((mon) => ({
      id: `uptime:${mon.id}`,
      group: 'Uptime',
      title: mon.friendlyName,
      subtitle: `${mon.uptime30d.toFixed(2)}% (30d)${mon.avgResponseTimeMs ? ` · ${mon.avgResponseTimeMs}ms` : ''}`,
      badge: mon.statusLabel.toUpperCase(),
      badgeTone: mon.statusLabel === 'up' ? 'emerald' : 'rose',
      keywords: mon.url,
      href: mon.url || '/#uptime',
      external: Boolean(mon.url),
    })),
    ...snapshot.cloud.portfolio.map<PaletteSearchItem>((dom) => ({
      id: `domain:${dom.domain}`,
      group: 'Projects',
      title: dom.domain,
      subtitle: [
        dom.registrar ? `Registrar: ${dom.registrar}` : null,
        dom.dnsProvider ? `DNS: ${dom.dnsProvider}` : null,
        dom.daysRemaining !== null ? `Renews in ${dom.daysRemaining}d` : null,
      ]
        .filter(Boolean)
        .join(' · '),
      badge: dom.dnsProvider ?? dom.registrar ?? 'Domain',
      badgeTone:
        dom.daysRemaining !== null && dom.daysRemaining <= 30
          ? 'amber'
          : 'sky',
      keywords: [
        'domain',
        'renewal',
        'registrar',
        'dns',
        'nameserver',
        dom.domain,
        dom.registrar,
        dom.registrarRaw,
        dom.dnsProvider,
        ...dom.nameservers,
      ]
        .filter(Boolean)
        .join(' '),
      href: `https://${dom.domain}`,
      external: true,
    })),
  ];

  return (
    <div className="min-h-screen bg-canvas">
      <TopBar
        nodeName={snapshot.nodeName}
        lastSyncAt={snapshot.lastSyncAt}
        alertChannels={snapshot.alertChannels}
        failover={snapshot.failover}
        searchItems={searchItems}
      />
      <DashboardClient snapshot={snapshot} />
    </div>
  );
}
