#!/usr/bin/env node
/**
 * Mac mini Standby Auto-Sync Daemon
 *
 * Keeps failover standby apps and Pulse on Mac mini Coolify automatically in
 * sync with Cloud VPS Coolify (code commits, GHCR image digests, and env vars).
 *
 * Safe during VPS outages: if VPS Coolify is unreachable, running standby
 * containers are left completely untouched.
 *
 * Credentials are loaded exclusively from CONFIG_FILE (~/.pulse-standby-sync/config.env, chmod 600).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_DIR =
  process.env.SYNC_HOME || path.join(os.homedir(), '.pulse-standby-sync');
const CONFIG_FILE = path.join(BASE_DIR, 'config.env');
const STATE_FILE = path.join(BASE_DIR, 'state.json');

const APP_PAIRS = [
  {
    name: 'pulse-dashboard',
    kind: 'ghcr',
    ghcrRepo: 'laurinscheuber/pulse',
    ghcrTag: 'latest',
    vpsUuid: '5gvazcbmm1m8agjwh6kjues5',
    macUuid: 'cxvqd3oohxscsgfcem9ved25',
    // Never overwrite Mac mini node identity
    excludeEnvKeys: new Set(['NODE_NAME']),
  },
  {
    name: 'scheuberit-standby',
    kind: 'git',
    vpsUuid: 'qb6e1ntxmfmgzq6f8p6d8py7',
    macUuid: 'hbr5nbeh3jgcuyeyhkfo3uqp',
    excludeEnvKeys: new Set(),
  },
  {
    name: 'alkevanleeuwen-standby',
    kind: 'git',
    vpsUuid: 'fjfofh39ghqkf52apyh9e4n6',
    macUuid: 'pki4i6nlr2q5gzw2tx0fxapa',
    excludeEnvKeys: new Set(),
  },
  {
    name: 'volleymutschellen-standby',
    kind: 'git',
    vpsUuid: 'hrdyfb6h2r6ajfvez2lfwqwq',
    macUuid: 'ieqrggicdksd7zs5eklgxiak',
    excludeEnvKeys: new Set(),
  },
  {
    name: 'bridgy-standby',
    kind: 'git',
    vpsUuid: 'i4dbyb3sjryz9hnd3q3a1deu',
    macUuid: 'sizi1qfotbv3qzxy32otiqba',
    excludeEnvKeys: new Set(),
  },
  {
    name: 'privattools-standby',
    kind: 'git',
    vpsUuid: 'dy3rlfm0ccwa5gny42tnoy9x',
    macUuid: 'sdyzto9kww1j06fnn2rycfit',
    excludeEnvKeys: new Set(),
  },
  {
    name: 'feuerwerkszauber-standby',
    kind: 'git',
    vpsUuid: 'wo86rsxyslawtm2yr38dv5yk',
    macUuid: 'dwzkppe4i1evzynnypuxx5yt',
    excludeEnvKeys: new Set(),
  },
];

function log(msg) {
  console.log(`[${new Date().toISOString()}] ${msg}`);
}

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed
      .slice(idx + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    out[key] = val;
  }
  return out;
}

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    }
  } catch {
    // Ignore corrupt state and rebuild cleanly
  }
  return { apps: {} };
}

function saveState(state) {
  fs.mkdirSync(BASE_DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n', {
    mode: 0o600,
  });
}

async function fetchJson(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 10000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json, text };
}

async function getLatestDeployments(baseUrl, token, appUuid) {
  const r = await fetchJson(
    `${baseUrl}/api/v1/deployments/applications/${appUuid}?take=5`,
    token
  );
  if (!r.ok) {
    throw new Error(`deployments HTTP ${r.status}`);
  }
  const list = Array.isArray(r.json)
    ? r.json
    : r.json?.deployments || r.json?.data || [];
  const inFlight = list.some(
    (d) => d.status === 'queued' || d.status === 'in_progress'
  );
  const latestFinished = list.find((d) => d.status === 'finished') || null;
  return { inFlight, latestCommit: latestFinished?.commit || null };
}

async function getGhcrDigest(repo, tag) {
  const tokRes = await fetchJson(
    `https://ghcr.io/token?service=ghcr.io&scope=repository:${repo}:pull`,
    null
  );
  if (!tokRes.ok || !tokRes.json?.token) {
    throw new Error(`GHCR token HTTP ${tokRes.status}`);
  }
  const head = await fetch(`https://ghcr.io/v2/${repo}/manifests/${tag}`, {
    method: 'HEAD',
    headers: {
      Authorization: `Bearer ${tokRes.json.token}`,
      Accept:
        'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!head.ok) {
    throw new Error(`GHCR manifest HTTP ${head.status}`);
  }
  return head.headers.get('docker-content-digest');
}

function normalizeEnvs(rawEnvs, excludeSet) {
  const map = new Map();
  for (const e of Array.isArray(rawEnvs) ? rawEnvs : []) {
    if (e.is_preview || !e.key || excludeSet.has(e.key)) continue;
    map.set(e.key, {
      key: e.key,
      value: e.value ?? '',
      is_buildtime: Boolean(e.is_buildtime || e.is_build_time),
    });
  }
  return map;
}

function hashEnvMap(envMap) {
  const keys = [...envMap.keys()].sort();
  const payload = keys
    .map((k) => {
      const e = envMap.get(k);
      return `${k}=${e.value}`;
    })
    .join('\n');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

async function syncChangedEnvs(macUrl, macToken, macUuid, vpsMap, macMap) {
  let changed = 0;
  for (const [key, src] of vpsMap.entries()) {
    const dst = macMap.get(key);
    if (dst && dst.value === src.value) {
      continue;
    }
    const body = { key, value: src.value, is_preview: false };
    if (src.is_buildtime) body.is_buildtime = true;

    let res = await fetchJson(
      `${macUrl}/api/v1/applications/${macUuid}/envs`,
      macToken,
      {
        method: dst ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      }
    );
    if (!res.ok && body.is_buildtime) {
      delete body.is_buildtime;
      res = await fetchJson(
        `${macUrl}/api/v1/applications/${macUuid}/envs`,
        macToken,
        {
          method: dst ? 'PATCH' : 'POST',
          body: JSON.stringify(body),
        }
      );
    }
    if (res.ok) {
      changed++;
    } else {
      log(`  [warn] env ${key} sync failed (HTTP ${res.status})`);
    }
  }
  return changed;
}

async function main() {
  const cfg = { ...loadEnvFile(CONFIG_FILE), ...process.env };
  const vpsUrl = (cfg.VPS_COOLIFY_URL || 'https://coolify.scheuber.dev').replace(
    /\/+$/,
    ''
  );
  const vpsToken = cfg.VPS_COOLIFY_TOKEN;
  const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(
    /\/+$/,
    ''
  );
  const macToken = cfg.MAC_COOLIFY_TOKEN;

  if (!vpsToken || !macToken) {
    throw new Error(
      `Missing VPS_COOLIFY_TOKEN or MAC_COOLIFY_TOKEN in ${CONFIG_FILE}`
    );
  }

  // Verify local Mac mini Coolify is reachable first
  const macHealth = await fetchJson(`${macUrl}/api/v1/health`, macToken);
  if (!macHealth.ok) {
    log(`Mac mini Coolify unreachable (HTTP ${macHealth.status}) — skipping.`);
    return;
  }

  // Check if VPS Coolify is reachable (during an outage, never disrupt Mac standby!)
  let vpsReachable = false;
  try {
    const vpsHealth = await fetchJson(`${vpsUrl}/api/v1/health`, vpsToken, {
      timeoutMs: 6000,
    });
    vpsReachable = vpsHealth.ok;
  } catch {
    vpsReachable = false;
  }

  if (!vpsReachable) {
    log(
      'Primary Cloud VPS Coolify unreachable (failover likely active) — leaving Mac mini standbys untouched.'
    );
    return;
  }

  const state = loadState();
  const isInitialBootstrap = Object.keys(state.apps || {}).length === 0;
  let deployedAny = false;

  for (const pair of APP_PAIRS) {
    try {
      const macDeps = await getLatestDeployments(macUrl, macToken, pair.macUuid);
      if (macDeps.inFlight) {
        log(`[${pair.name}] deployment already in progress on Mac mini — skipping.`);
        continue;
      }

      const prev = state.apps[pair.name] || {};
      let targetRev = null;
      let currentMacRev = null;

      if (pair.kind === 'ghcr') {
        targetRev = await getGhcrDigest(pair.ghcrRepo, pair.ghcrTag);
        currentMacRev = prev.revision || (isInitialBootstrap ? targetRev : null);
      } else {
        const vpsDeps = await getLatestDeployments(vpsUrl, vpsToken, pair.vpsUuid);
        targetRev = vpsDeps.latestCommit;
        currentMacRev = macDeps.latestCommit || prev.revision || null;
      }

      // Compare env vars between VPS and Mac mini
      const [vpsEnvsRes, macEnvsRes] = await Promise.all([
        fetchJson(`${vpsUrl}/api/v1/applications/${pair.vpsUuid}/envs`, vpsToken),
        fetchJson(`${macUrl}/api/v1/applications/${pair.macUuid}/envs`, macToken),
      ]);

      let envChangedCount = 0;
      let envHash = prev.envHash || null;
      if (vpsEnvsRes.ok && macEnvsRes.ok) {
        const vpsMap = normalizeEnvs(vpsEnvsRes.json, pair.excludeEnvKeys);
        const macMap = normalizeEnvs(macEnvsRes.json, pair.excludeEnvKeys);
        envHash = hashEnvMap(vpsMap);
        envChangedCount = await syncChangedEnvs(
          macUrl,
          macToken,
          pair.macUuid,
          vpsMap,
          macMap
        );
      }

      const revChanged = Boolean(targetRev && targetRev !== currentMacRev);
      const needsDeploy = revChanged || envChangedCount > 0;

      if (needsDeploy) {
        const reason = [
          revChanged
            ? `rev ${String(currentMacRev || 'none').slice(0, 12)} -> ${String(targetRev).slice(0, 12)}`
            : null,
          envChangedCount > 0 ? `${envChangedCount} env var(s) updated` : null,
        ]
          .filter(Boolean)
          .join(', ');

        const dep = await fetchJson(
          `${macUrl}/api/v1/deploy?uuid=${pair.macUuid}&force=true`,
          macToken,
          { method: 'POST', timeoutMs: 15000 }
        );
        if (dep.ok) {
          const depUuid = dep.json?.deployments?.[0]?.deployment_uuid || 'queued';
          log(`[${pair.name}] Sync triggered (${reason}) -> ${depUuid}`);
          deployedAny = true;
        } else {
          log(`[${pair.name}] Deploy trigger FAILED (HTTP ${dep.status})`);
          continue;
        }
      }

      state.apps[pair.name] = {
        revision: targetRev || currentMacRev,
        envHash,
        lastCheckedAt: new Date().toISOString(),
        lastSyncedAt: needsDeploy
          ? new Date().toISOString()
          : prev.lastSyncedAt || new Date().toISOString(),
      };
    } catch (err) {
      log(
        `[${pair.name}] Error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  state.lastRunAt = new Date().toISOString();
  saveState(state);

  if (!deployedAny) {
    log(`All ${APP_PAIRS.length} Mac mini standby apps are already in sync.`);
  }
}

main().catch((err) => {
  log(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
