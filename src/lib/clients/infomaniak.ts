export interface InfomaniakDomainInput {
  id: string;
  domain: string;
  expiredAt: string | null;
  daysRemaining: number | null;
  locked: boolean;
  maintenance: boolean;
}

export interface InfomaniakInfraInput {
  id: string;
  kind: 'vps' | 'swiss_backup';
  name: string;
  detail: string | null;
  expiredAt: string | null;
  daysRemaining: number | null;
  storageTotalBytes: number | null;
  storageUsedBytes: number | null;
  locked: boolean;
  maintenance: boolean;
}

export interface InfomaniakFetchResult {
  configured: boolean;
  domains: InfomaniakDomainInput[];
  infra: InfomaniakInfraInput[];
  warnings: string[];
}

function unixToExpiry(ts: unknown): {
  expiredAt: string | null;
  daysRemaining: number | null;
} {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) {
    return { expiredAt: null, daysRemaining: null };
  }
  const ms = ts * 1000;
  const daysRemaining = Math.floor((ms - Date.now()) / (24 * 60 * 60 * 1000));
  return { expiredAt: new Date(ms).toISOString(), daysRemaining };
}

function stripHtmlTags(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = raw.replace(/<[^>]*>/g, '').trim();
  return clean.length > 0 ? clean : null;
}

async function ikGet<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${txt ? ` — ${txt.slice(0, 120)}` : ''}`);
  }
  return (await res.json()) as T;
}

interface IkAccount {
  id: number;
  name?: string;
}

interface IkProduct {
  id: number;
  service_name?: string;
  customer_name?: string;
  expired_at?: number | null;
  locked?: boolean;
  is_locked?: boolean;
  maintenance?: boolean;
  has_maintenance?: boolean;
}

interface IkSwissBackup {
  id: number;
  customer_name?: string;
  expired_at?: number | null;
  size?: number | null;
  is_locked?: boolean;
  has_maintenance?: boolean;
}

interface IkSwissBackupSlot {
  id: number;
  customer_name?: string;
  size?: number | null;
  storage_used?: number | null;
  locked?: boolean;
}

interface IkVps {
  id: number;
  customer_name?: string;
  location?: string | null;
  expired_at?: number | null;
  locked?: boolean;
  maintenance?: boolean;
}

export async function fetchInfomaniakData(): Promise<InfomaniakFetchResult> {
  const token = process.env.INFOMANIAK_API_TOKEN?.trim();
  if (!token) {
    return { configured: false, domains: [], infra: [], warnings: [] };
  }

  const warnings: string[] = [];
  const domains: InfomaniakDomainInput[] = [];
  const infra: InfomaniakInfraInput[] = [];

  const accJson = await ikGet<{ data?: IkAccount[] }>(
    'https://api.infomaniak.com/1/accounts',
    token
  );
  const accountId = accJson.data?.[0]?.id;

  const [productsRes, sbRes, vpsRes] = await Promise.allSettled([
    ikGet<{ data?: IkProduct[] }>(
      'https://api.infomaniak.com/1/product?per_page=100',
      token
    ),
    accountId
      ? ikGet<{ data?: IkSwissBackup[] }>(
          `https://api.infomaniak.com/1/swiss_backups?account_id=${accountId}`,
          token
        )
      : Promise.resolve({ data: [] as IkSwissBackup[] }),
    accountId
      ? ikGet<{ data?: IkVps[] }>(
          `https://api.infomaniak.com/1/vps?account_id=${accountId}`,
          token
        )
      : Promise.resolve({ data: [] as IkVps[] }),
  ]);

  if (productsRes.status === 'fulfilled') {
    for (const p of productsRes.value.data ?? []) {
      if (p.service_name !== 'domain' || !p.customer_name) continue;
      const exp = unixToExpiry(p.expired_at);
      domains.push({
        id: String(p.id),
        domain: p.customer_name.trim().toLowerCase(),
        expiredAt: exp.expiredAt,
        daysRemaining: exp.daysRemaining,
        locked: Boolean(p.locked ?? p.is_locked),
        maintenance: Boolean(p.maintenance ?? p.has_maintenance),
      });
    }
  } else {
    warnings.push(`Infomaniak products: ${productsRes.reason}`);
  }

  if (sbRes.status === 'fulfilled') {
    for (const sb of sbRes.value.data ?? []) {
      let usedBytes: number | null = null;
      let totalBytes: number | null = typeof sb.size === 'number' ? sb.size : null;
      let slotLabel: string | null = null;

      try {
        const slotsJson = await ikGet<{ data?: IkSwissBackupSlot[] }>(
          `https://api.infomaniak.com/1/swiss_backups/${sb.id}/slots`,
          token
        );
        const slots = slotsJson.data ?? [];
        if (slots.length > 0) {
          usedBytes = slots.reduce(
            (acc, s) => acc + (typeof s.storage_used === 'number' ? s.storage_used : 0),
            0
          );
          const slotTotal = slots.reduce(
            (acc, s) => acc + (typeof s.size === 'number' ? s.size : 0),
            0
          );
          if (slotTotal > 0) totalBytes = slotTotal;
          slotLabel = slots[0].customer_name?.trim() || `${slots.length} slot(s)`;
        }
      } catch (err) {
        warnings.push(
          `Infomaniak Swiss Backup slots: ${err instanceof Error ? err.message : String(err)}`
        );
      }

      const exp = unixToExpiry(sb.expired_at);
      infra.push({
        id: `swiss_backup:${sb.id}`,
        kind: 'swiss_backup',
        name: sb.customer_name?.trim() || `Swiss Backup ${sb.id}`,
        detail: slotLabel,
        expiredAt: exp.expiredAt,
        daysRemaining: exp.daysRemaining,
        storageTotalBytes: totalBytes,
        storageUsedBytes: usedBytes,
        locked: Boolean(sb.is_locked),
        maintenance: Boolean(sb.has_maintenance),
      });
    }
  } else {
    warnings.push(`Infomaniak Swiss Backup: ${sbRes.reason}`);
  }

  if (vpsRes.status === 'fulfilled') {
    for (const v of vpsRes.value.data ?? []) {
      const exp = unixToExpiry(v.expired_at);
      const loc = stripHtmlTags(v.location);
      infra.push({
        id: `vps:${v.id}`,
        kind: 'vps',
        name: v.customer_name?.trim() || `VPS ${v.id}`,
        detail: loc ? `${loc}, CH` : 'Switzerland',
        expiredAt: exp.expiredAt,
        daysRemaining: exp.daysRemaining,
        storageTotalBytes: null,
        storageUsedBytes: null,
        locked: Boolean(v.locked),
        maintenance: Boolean(v.maintenance),
      });
    }
  } else {
    warnings.push(`Infomaniak VPS: ${vpsRes.reason}`);
  }

  return { configured: true, domains, infra, warnings };
}
