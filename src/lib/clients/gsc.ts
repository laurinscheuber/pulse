import { auth as gscAuth, searchconsole as createSearchConsole } from '@googleapis/searchconsole';
import crypto from 'node:crypto';

export interface GscDailyMetricInput {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscKeywordInput {
  periodDays: number;
  query: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscPageInput {
  periodDays: number;
  page: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscPropertySyncData {
  id: string;
  siteUrl: string;
  displayName: string;
  permissionLevel: string;
  isMock: boolean;
  dailyMetrics: GscDailyMetricInput[];
  topKeywords: GscKeywordInput[];
  topPages: GscPageInput[];
}

export interface GscFetchResult {
  properties: GscPropertySyncData[];
  isMock: boolean;
  warnings: string[];
}

interface ServiceAccountJson {
  client_email?: string;
  private_key?: string;
}

const PERIOD_WINDOWS = [7, 28, 90] as const;

export function buildPropertyId(siteUrl: string): string {
  const clean = siteUrl
    .replace(/^sc-domain:/i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const shortHash = crypto
    .createHash('sha1')
    .update(siteUrl)
    .digest('hex')
    .slice(0, 6);
  return `${clean || 'site'}-${shortHash}`;
}

export function formatDisplayName(siteUrl: string): string {
  return siteUrl
    .replace(/^sc-domain:/i, '')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

function formatDateIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function daysAgo(days: number): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return formatDateIso(d);
}

function decodeServiceAccount(base64Value: string): {
  client_email: string;
  private_key: string;
} {
  let decoded: string;
  try {
    decoded = Buffer.from(base64Value.trim(), 'base64').toString('utf8');
  } catch {
    throw new Error('GSC_SERVICE_ACCOUNT_BASE64 is not valid Base64.');
  }

  let parsed: ServiceAccountJson;
  try {
    parsed = JSON.parse(decoded) as ServiceAccountJson;
  } catch {
    throw new Error('Decoded GSC_SERVICE_ACCOUNT_BASE64 is not valid JSON.');
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      'GSC service account JSON must contain both "client_email" and "private_key".'
    );
  }

  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key,
  };
}

// Deterministic seeded PRNG for consistent local mock datasets
function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function generateMockGscData(): GscFetchResult {
  const mockSites = [
    {
      siteUrl: 'sc-domain:pulse-ops.dev',
      baseClicks: 410,
      baseImpressions: 12800,
      basePosition: 8.4,
      growthSlope: 0.24,
      seed: 101,
      keywords: [
        'coolify docker failover setup',
        'self hosted seo dashboard',
        'nextjs standalone sqlite docker',
        'cloudflare worker dns failover',
        'google search console api nodejs',
        'uptimerobot api v2 monitoring',
        'mac mini home server coolify',
        'better-sqlite3 wal mode production',
        'coolify rest api token',
        'ntfy self hosted alerting',
        'drizzle orm sqlite nextjs',
        'vps to mac mini backup failover',
        'nextjs 16 proxy authentication',
        'minimalist devops status dashboard',
        'recharts dark mode area chart',
        'gsc service account base64 env',
        'multi coolify server monitoring',
        'docker multi stage nextjs alpine',
        'uptime percentage calculation api',
        'personal ops dashboard template',
      ],
      pages: [
        'https://pulse-ops.dev/',
        'https://pulse-ops.dev/guides/coolify-failover-mac-mini',
        'https://pulse-ops.dev/guides/nextjs-sqlite-docker',
        'https://pulse-ops.dev/guides/cloudflare-worker-healthcheck',
        'https://pulse-ops.dev/guides/gsc-service-account-api',
        'https://pulse-ops.dev/blog/zero-sync-stateless-redundancy',
        'https://pulse-ops.dev/tools/uptime-sla-calculator',
        'https://pulse-ops.dev/docs/environment-variables',
        'https://pulse-ops.dev/blog/drizzle-vs-prisma-sqlite',
        'https://pulse-ops.dev/changelog',
      ],
    },
    {
      siteUrl: 'https://indie-saas.io/',
      baseClicks: 245,
      baseImpressions: 9400,
      basePosition: 12.1,
      growthSlope: 0.08,
      seed: 202,
      keywords: [
        'micro saas metrics tracker',
        'bootstrap founder analytics',
        'lightweight stripe mrr dashboard',
        'self hosted saas boilerplate',
        'privacy friendly web analytics',
        'indie hacker tech stack 2026',
        'hetzner cloud coolify pricing',
        'stripe webhook sqlite logger',
        'saas churn cohort analysis',
        'minimalist landing page seo',
        'programmatic seo nextjs app router',
        'technical seo checklist developers',
        'core web vitals lcp optimization',
        'automated sitemap generation nextjs',
        'open graph image generator edge',
        'b2b micro saas pricing tiers',
        'transactional email resend vs postmark',
        'indie saas status page self hosted',
        'docker compose production secrets',
        'developer marketing organic traffic',
      ],
      pages: [
        'https://indie-saas.io/',
        'https://indie-saas.io/pricing',
        'https://indie-saas.io/blog/hetzner-coolify-stack',
        'https://indie-saas.io/blog/programmatic-seo-nextjs',
        'https://indie-saas.io/templates/saas-metrics',
        'https://indie-saas.io/docs/getting-started',
        'https://indie-saas.io/blog/core-web-vitals-checklist',
        'https://indie-saas.io/comparisons/self-hosted-analytics',
        'https://indie-saas.io/docs/webhooks',
        'https://indie-saas.io/about',
      ],
    },
    {
      siteUrl: 'https://docs.devtools-kit.org/',
      baseClicks: 138,
      baseImpressions: 6750,
      basePosition: 14.9,
      growthSlope: -0.09,
      seed: 303,
      keywords: [
        'typescript strict tsconfig guide',
        'tailwind v4 css variables dark mode',
        'eslint flat config nextjs',
        'node 22 native fetch timeout',
        'sqlite pragma wal busy timeout',
        'httpOnly cookie hmac session',
        'web crypto timingSafeEqual nodejs',
        'container queries responsive table',
        'aria-sort accessible data table',
        'node-cron instrumentation nextjs',
        'docker healthcheck alpine wget',
        'non-root node docker user permissions',
        'zod vs manual json validation',
        'typescript discriminated unions api',
        'intl collator numeric sort js',
        'css color-scheme prevent fouc',
        'scrollbar-color webkit fallback',
        'autofill current-password best practices',
        'recharts custom dark tooltip',
        'linux base64 single line command',
      ],
      pages: [
        'https://docs.devtools-kit.org/',
        'https://docs.devtools-kit.org/recipes/sqlite-production',
        'https://docs.devtools-kit.org/recipes/tailwind-v4-theming',
        'https://docs.devtools-kit.org/recipes/nextjs-docker-standalone',
        'https://docs.devtools-kit.org/recipes/accessible-tables',
        'https://docs.devtools-kit.org/recipes/cookie-auth-hmac',
        'https://docs.devtools-kit.org/recipes/eslint-flat-config',
        'https://docs.devtools-kit.org/recipes/node-cron-jobs',
        'https://docs.devtools-kit.org/reference/cli',
        'https://docs.devtools-kit.org/changelog',
      ],
    },
  ];

  const properties: GscPropertySyncData[] = mockSites.map((site) => {
    const rand = createSeededRandom(site.seed);
    const dailyMetrics: GscDailyMetricInput[] = [];

    // 180 daily points ending 2 days ago (enables full 90d vs previous 90d comparisons)
    for (let i = 181; i >= 2; i--) {
      const dateStr = daysAgo(i);
      const dayOfWeek = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
      const progress = (181 - i) / 179; // 0 -> 1
      const weekendFactor = dayOfWeek === 0 || dayOfWeek === 6 ? 0.74 : 1.06;
      const trendFactor = 1 + site.growthSlope * (progress - 0.5);
      const noise = 0.88 + rand() * 0.24;

      const impressions = Math.max(
        50,
        Math.round(site.baseImpressions * weekendFactor * trendFactor * noise)
      );
      const clicks = Math.max(
        5,
        Math.round(
          site.baseClicks *
            weekendFactor *
            trendFactor *
            (0.86 + rand() * 0.28)
        )
      );
      const ctr = Math.min(0.45, Math.round((clicks / impressions) * 10000) / 10000);
      const position = Math.max(
        1.2,
        Math.round(
          (site.basePosition - site.growthSlope * 3 * (progress - 0.5) + (rand() - 0.5) * 1.4) *
            10
        ) / 10
      );

      dailyMetrics.push({
        date: dateStr,
        clicks,
        impressions,
        ctr,
        position,
      });
    }

    const topKeywords: GscKeywordInput[] = [];
    const topPages: GscPageInput[] = [];

    for (const periodDays of PERIOD_WINDOWS) {
      const periodScale = periodDays / 28;
      site.keywords.forEach((query, idx) => {
        const weight = Math.pow(0.86, idx);
        const clicks = Math.max(
          2,
          Math.round(site.baseClicks * 2.2 * weight * periodScale * (0.9 + rand() * 0.2))
        );
        const impressions = Math.max(
          clicks * 5,
          Math.round(clicks * (16 + idx * 1.7 + rand() * 6))
        );
        const ctr = Math.round((clicks / impressions) * 10000) / 10000;
        const position = Math.round((2.4 + idx * 0.95 + rand() * 1.6) * 10) / 10;

        topKeywords.push({
          periodDays,
          query,
          clicks,
          impressions,
          ctr,
          position,
        });
      });

      site.pages.forEach((page, idx) => {
        const weight = Math.pow(0.79, idx);
        const clicks = Math.max(
          4,
          Math.round(site.baseClicks * 4.4 * weight * periodScale * (0.9 + rand() * 0.2))
        );
        const impressions = Math.max(
          clicks * 6,
          Math.round(clicks * (20 + idx * 2.1 + rand() * 5))
        );
        const ctr = Math.round((clicks / impressions) * 10000) / 10000;
        const position = Math.round((4.1 + idx * 1.1 + rand() * 1.5) * 10) / 10;

        topPages.push({
          periodDays,
          page,
          clicks,
          impressions,
          ctr,
          position,
        });
      });
    }

    return {
      id: buildPropertyId(site.siteUrl),
      siteUrl: site.siteUrl,
      displayName: formatDisplayName(site.siteUrl),
      permissionLevel: 'siteOwner',
      isMock: true,
      dailyMetrics,
      topKeywords,
      topPages,
    };
  });

  return {
    properties,
    isMock: true,
    warnings: ['GSC_SERVICE_ACCOUNT_BASE64 is not configured — using local mock data.'],
  };
}

export async function fetchGscData(): Promise<GscFetchResult> {
  const encodedKey = process.env.GSC_SERVICE_ACCOUNT_BASE64?.trim();
  if (!encodedKey) {
    return generateMockGscData();
  }

  const credentials = decodeServiceAccount(encodedKey);
  const auth = new gscAuth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/webmasters.readonly'],
  });

  const searchconsole = createSearchConsole({ version: 'v1', auth });

  const sitesRes = await searchconsole.sites.list();
  const entries = (sitesRes.data.siteEntry ?? []).filter(
    (entry): entry is { siteUrl: string; permissionLevel?: string | null } =>
      Boolean(entry.siteUrl) && entry.permissionLevel !== 'siteUnverifiedUser'
  );

  const warnings: string[] = [];
  if (entries.length === 0) {
    warnings.push(
      `No verified Search Console properties found for ${credentials.client_email}.`
    );
    return { properties: [], isMock: false, warnings };
  }

  const endDate = daysAgo(1);
  const startDate180 = daysAgo(182);
  const properties: GscPropertySyncData[] = [];

  for (const entry of entries) {
    const siteUrl = entry.siteUrl;
    try {
      const dailyRes = await searchconsole.searchanalytics.query({
        siteUrl,
        requestBody: {
          startDate: startDate180,
          endDate,
          dimensions: ['date'],
          rowLimit: 200,
        },
      });

      const dailyMetrics: GscDailyMetricInput[] = (dailyRes.data.rows ?? [])
        .map((row) => ({
          date: row.keys?.[0] ?? '',
          clicks: Math.round(row.clicks ?? 0),
          impressions: Math.round(row.impressions ?? 0),
          ctr: row.ctr ?? 0,
          position: Math.round((row.position ?? 0) * 10) / 10,
        }))
        .filter((m) => Boolean(m.date))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-180);

      const topKeywords: GscKeywordInput[] = [];
      const topPages: GscPageInput[] = [];

      for (const periodDays of PERIOD_WINDOWS) {
        const periodStart = daysAgo(periodDays + 1);
        const [kwRes, pageRes] = await Promise.all([
          searchconsole.searchanalytics.query({
            siteUrl,
            requestBody: {
              startDate: periodStart,
              endDate,
              dimensions: ['query'],
              rowLimit: 20,
            },
          }),
          searchconsole.searchanalytics.query({
            siteUrl,
            requestBody: {
              startDate: periodStart,
              endDate,
              dimensions: ['page'],
              rowLimit: 10,
            },
          }),
        ]);

        for (const row of kwRes.data.rows ?? []) {
          const query = row.keys?.[0];
          if (!query) continue;
          topKeywords.push({
            periodDays,
            query,
            clicks: Math.round(row.clicks ?? 0),
            impressions: Math.round(row.impressions ?? 0),
            ctr: row.ctr ?? 0,
            position: Math.round((row.position ?? 0) * 10) / 10,
          });
        }

        for (const row of pageRes.data.rows ?? []) {
          const page = row.keys?.[0];
          if (!page) continue;
          topPages.push({
            periodDays,
            page,
            clicks: Math.round(row.clicks ?? 0),
            impressions: Math.round(row.impressions ?? 0),
            ctr: row.ctr ?? 0,
            position: Math.round((row.position ?? 0) * 10) / 10,
          });
        }
      }

      properties.push({
        id: buildPropertyId(siteUrl),
        siteUrl,
        displayName: formatDisplayName(siteUrl),
        permissionLevel: entry.permissionLevel ?? 'siteRestrictedUser',
        isMock: false,
        dailyMetrics,
        topKeywords,
        topPages,
      });
    } catch (err) {
      warnings.push(
        `Failed to fetch GSC metrics for ${siteUrl}: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  return { properties, isMock: false, warnings };
}
