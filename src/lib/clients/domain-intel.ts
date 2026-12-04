import dns from 'node:dns/promises';

export interface DomainIntelInput {
  domain: string;
  registrar: string | null;
  registrarRaw: string | null;
  registrarUrl: string | null;
  dnsProvider: string | null;
  nameservers: string[];
  rdapExpiresAt: string | null;
}

const MULTI_PART_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'me.uk',
  'com.au',
  'net.au',
  'org.au',
  'co.nz',
  'co.jp',
  'com.br',
  'com.cn',
  'co.za',
  'com.mx',
  'com.tr',
  'co.in',
  'com.sg',
  'com.hk',
]);

const IGNORED_SUFFIXES = [
  '.local',
  '.localhost',
  '.internal',
  '.lan',
  '.home',
  '.sslip.io',
  '.nip.io',
  '.traefik.me',
  '.xip.io',
];

/**
 * Extract the registrable apex domain from a URL, FQDN, or GSC sc-domain string.
 * Returns null for IP addresses, localhost, or internal/wildcard dev hostnames.
 */
export function extractApexDomain(raw?: string | null): string | null {
  if (!raw) return null;
  let host = raw.trim().toLowerCase();
  if (!host) return null;

  if (host.startsWith('sc-domain:')) {
    host = host.slice('sc-domain:'.length);
  } else if (/^https?:\/\//i.test(host)) {
    try {
      host = new URL(host).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    host = host.split(/[/?#,]/)[0].split(':')[0];
  }

  host = host.replace(/^\.+|\.+$/g, '').replace(/^www\./, '');
  if (!host || host === 'localhost' || !host.includes('.')) return null;
  // Skip IPv4 / IPv6 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return null;
  if (IGNORED_SUFFIXES.some((sfx) => host.endsWith(sfx))) return null;

  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return null;

  const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
  if (MULTI_PART_SUFFIXES.has(lastTwo) && parts.length >= 3) {
    return `${parts[parts.length - 3]}.${lastTwo}`;
  }
  return lastTwo;
}

const DNS_PROVIDER_RULES: ReadonlyArray<{ pattern: RegExp; name: string }> = [
  { pattern: /\.ns\.cloudflare\.com$/i, name: 'Cloudflare' },
  { pattern: /(?:^|\.)cloudflare\.com$/i, name: 'Cloudflare' },
  { pattern: /(?:^|\.)infomaniak\.(?:ch|com)$/i, name: 'Infomaniak' },
  { pattern: /(?:^|\.)hostpoint\.ch$/i, name: 'Hostpoint' },
  { pattern: /(?:^|\.)cyon\.ch$/i, name: 'Cyon' },
  { pattern: /(?:^|\.)(?:metanet\.ch|dnh\.net|pro\.io)$/i, name: 'Metanet' },
  { pattern: /(?:^|\.)hoststar\.(?:ch|at|de)$/i, name: 'Hoststar' },
  { pattern: /(?:^|\.)(?:swizzonic|switchplus)\.ch$/i, name: 'Swizzonic' },
  { pattern: /(?:^|\.)(?:nsone\.net|netlify\.com)$/i, name: 'Netlify / NS1' },
  { pattern: /(?:^|\.)vercel-dns\.com$/i, name: 'Vercel' },
  { pattern: /(?:^|\.)(?:hetzner\.(?:com|de)|first-ns\.de|second-ns\.(?:com|de))$/i, name: 'Hetzner' },
  { pattern: /(?:^|\.)awsdns-\d+\./i, name: 'AWS Route 53' },
  { pattern: /(?:^|\.)digitalocean\.com$/i, name: 'DigitalOcean' },
  { pattern: /(?:^|\.)(?:googledomains\.com|google\.com)$/i, name: 'Google DNS' },
  { pattern: /(?:^|\.)registrar-servers\.com$/i, name: 'Namecheap' },
  { pattern: /(?:^|\.)domaincontrol\.com$/i, name: 'GoDaddy' },
  { pattern: /(?:^|\.)squarespacedns\.com$/i, name: 'Squarespace' },
  { pattern: /(?:^|\.)wixdns\.net$/i, name: 'Wix' },
  { pattern: /(?:^|\.)gandi\.net$/i, name: 'Gandi' },
  { pattern: /(?:^|\.)dns-parking\.com$/i, name: 'Hostinger' },
  { pattern: /(?:^|\.)(?:ovh\.net|anycast\.me)$/i, name: 'OVHcloud' },
  { pattern: /(?:^|\.)(?:ui-dns\.|ionos\.)/i, name: 'IONOS' },
  { pattern: /(?:^|\.)rzone\.de$/i, name: 'Strato' },
  { pattern: /(?:^|\.)azure-dns\./i, name: 'Azure DNS' },
  { pattern: /(?:^|\.)dnsimple\.com$/i, name: 'DNSimple' },
  { pattern: /(?:^|\.)porkbun\.com$/i, name: 'Porkbun' },
  { pattern: /(?:^|\.)green\.ch$/i, name: 'Green.ch' },
  { pattern: /(?:^|\.)novatrend\.ch$/i, name: 'NovaTrend' },
  { pattern: /(?:^|\.)kreativmedia\.ch$/i, name: 'KreativMedia' },
];

export function detectDnsProvider(nameservers: string[]): string | null {
  if (nameservers.length === 0) return null;
  for (const ns of nameservers) {
    const clean = ns.trim().replace(/\.$/, '').toLowerCase();
    for (const rule of DNS_PROVIDER_RULES) {
      if (rule.pattern.test(clean)) {
        return rule.name;
      }
    }
  }
  // Fallback to the apex domain of the first nameserver
  return extractApexDomain(nameservers[0]) ?? nameservers[0];
}

const REGISTRAR_RULES: ReadonlyArray<{ pattern: RegExp; name: string }> = [
  { pattern: /infomaniak/i, name: 'Infomaniak' },
  { pattern: /hostpoint/i, name: 'Hostpoint' },
  { pattern: /metanet/i, name: 'Metanet' },
  { pattern: /cyon/i, name: 'Cyon' },
  { pattern: /hoststar/i, name: 'Hoststar' },
  { pattern: /swizzonic|switchplus/i, name: 'Swizzonic' },
  { pattern: /green\.ch|green datacenters/i, name: 'Green.ch' },
  { pattern: /novatrend/i, name: 'NovaTrend' },
  { pattern: /kreativmedia/i, name: 'KreativMedia' },
  { pattern: /cloudflare/i, name: 'Cloudflare' },
  { pattern: /hetzner/i, name: 'Hetzner' },
  { pattern: /namecheap/i, name: 'Namecheap' },
  { pattern: /godaddy/i, name: 'GoDaddy' },
  { pattern: /porkbun/i, name: 'Porkbun' },
  { pattern: /gandi/i, name: 'Gandi' },
  { pattern: /squarespace/i, name: 'Squarespace' },
  { pattern: /google\s*(?:llc|domains)/i, name: 'Google' },
  { pattern: /ovh/i, name: 'OVHcloud' },
  { pattern: /ionos|1&1/i, name: 'IONOS' },
  { pattern: /strato/i, name: 'Strato' },
  { pattern: /united[- ]domains/i, name: 'united-domains' },
  { pattern: /ascio/i, name: 'Ascio' },
  { pattern: /key-systems|rrpproxy/i, name: 'Key-Systems' },
  { pattern: /tucows/i, name: 'Tucows' },
  { pattern: /gname/i, name: 'Gname' },
  { pattern: /dynadot/i, name: 'Dynadot' },
  { pattern: /spaceship/i, name: 'Spaceship' },
  { pattern: /aws|amazon registrar/i, name: 'AWS' },
];

export function normalizeRegistrarName(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  for (const rule of REGISTRAR_RULES) {
    if (rule.pattern.test(trimmed)) {
      return rule.name;
    }
  }
  const shortened = trimmed
    .replace(/\s*,?\s*\b(?:AG|GmbH|SA|Sàrl|SARL|Inc\.?|LLC|Ltd\.?|Limited|B\.?V\.?|Corp\.?)\b\.?$/i, '')
    .trim();
  return shortened.length > 24 ? `${shortened.slice(0, 22)}…` : shortened || trimmed;
}

const RDAP_BASE_BY_TLD: Record<string, string> = {
  ch: 'https://rdap.nic.ch/domain/',
  li: 'https://rdap.nic.ch/domain/',
  swiss: 'https://rdap.nic.swiss/domain/',
  com: 'https://rdap.verisign.com/com/v1/domain/',
  net: 'https://rdap.verisign.com/net/v1/domain/',
  org: 'https://rdap.publicinterestregistry.org/rdap/domain/',
  dev: 'https://pubapi.registry.google/rdap/domain/',
  app: 'https://pubapi.registry.google/rdap/domain/',
  page: 'https://pubapi.registry.google/rdap/domain/',
  io: 'https://rdap.identitydigital.services/rdap/domain/',
  co: 'https://rdap.registry.co/domain/',
  ai: 'https://rdap.identitydigital.services/rdap/domain/',
  xyz: 'https://rdap.centralnic.com/xyz/domain/',
  cloud: 'https://rdap.registry.cloud/domain/',
  tech: 'https://rdap.centralnic.com/tech/domain/',
  me: 'https://rdap.identitydigital.services/rdap/domain/',
  fr: 'https://rdap.nic.fr/domain/',
  nl: 'https://rdap.sidn.nl/domain/',
  uk: 'https://rdap.nominet.uk/uk/domain/',
  de: 'https://rdap.denic.de/domain/',
};

interface RdapEntity {
  roles?: string[];
  handle?: string;
  url?: string;
  vcardArray?: [string, Array<[string, Record<string, unknown>, string, unknown]>];
}

interface RdapEvent {
  eventAction?: string;
  eventDate?: string;
}

interface RdapDomainResponse {
  entities?: RdapEntity[];
  events?: RdapEvent[];
}

async function resolveNsWithTimeout(domain: string): Promise<string[]> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const records = await Promise.race([
      dns.resolveNs(domain),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('NS timeout')), 4000);
      }),
    ]);
    return [...new Set(records.map((r) => r.trim().replace(/\.$/, '').toLowerCase()))].sort();
  } catch {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchRdapInfo(domain: string): Promise<{
  registrarRaw: string | null;
  registrarUrl: string | null;
  rdapExpiresAt: string | null;
}> {
  const tld = domain.split('.').pop()?.toLowerCase() ?? '';
  const base = RDAP_BASE_BY_TLD[tld] ?? 'https://rdap.org/domain/';
  const url = `${base}${encodeURIComponent(domain)}`;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/rdap+json, application/json',
        'User-Agent': 'Pulse-Ops-Dashboard/1.0',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return { registrarRaw: null, registrarUrl: null, rdapExpiresAt: null };
    }
    const json = (await res.json()) as RdapDomainResponse;
    const regEntity = (json.entities ?? []).find(
      (e) => Array.isArray(e.roles) && e.roles.includes('registrar')
    );

    const vcardRows = Array.isArray(regEntity?.vcardArray?.[1])
      ? regEntity.vcardArray[1]
      : [];
    const pickVcard = (key: string): string | null => {
      const row = vcardRows.find((r) => r[0] === key);
      const val = row?.[3];
      if (typeof val === 'string' && val.trim()) return val.trim();
      if (Array.isArray(val) && typeof val[0] === 'string' && val[0].trim()) {
        return val[0].trim();
      }
      return null;
    };

    const registrarRaw =
      pickVcard('fn') ?? pickVcard('org') ?? regEntity?.handle?.trim() ?? null;
    const registrarUrl =
      typeof regEntity?.url === 'string' && /^https?:\/\//i.test(regEntity.url)
        ? regEntity.url
        : null;

    const expEvent = (json.events ?? []).find(
      (e) => e.eventAction === 'expiration' && typeof e.eventDate === 'string'
    );
    const rdapExpiresAt =
      expEvent?.eventDate && Number.isFinite(Date.parse(expEvent.eventDate))
        ? new Date(expEvent.eventDate).toISOString()
        : null;

    return { registrarRaw, registrarUrl, rdapExpiresAt };
  } catch {
    return { registrarRaw: null, registrarUrl: null, rdapExpiresAt: null };
  }
}

export async function inspectDomainIntel(
  domains: string[],
  concurrency = 6
): Promise<DomainIntelInput[]> {
  const unique = [...new Set(domains.map((d) => d.trim().toLowerCase()).filter(Boolean))];
  const results: DomainIntelInput[] = [];
  let cursor = 0;

  async function worker() {
    while (cursor < unique.length) {
      const idx = cursor++;
      const domain = unique[idx];
      const [nameservers, rdap] = await Promise.all([
        resolveNsWithTimeout(domain),
        fetchRdapInfo(domain),
      ]);
      results.push({
        domain,
        registrar: normalizeRegistrarName(rdap.registrarRaw),
        registrarRaw: rdap.registrarRaw,
        registrarUrl: rdap.registrarUrl,
        dnsProvider: detectDnsProvider(nameservers),
        nameservers,
        rdapExpiresAt: rdap.rdapExpiresAt,
      });
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, unique.length)) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}
