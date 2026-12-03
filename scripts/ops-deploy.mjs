#!/usr/bin/env node
/**
 * Local dual-node helper for Pulse (reads credentials from .env.local — never hardcoded).
 * Usage:
 *   node scripts/ops-deploy.mjs status   # Check live Cloudflare failover diagnostics
 *   node scripts/ops-deploy.mjs deploy   # Force-pull latest GHCR image on VPS + Mac mini
 */
import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const map = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const idx = trimmed.indexOf('=');
    const key = trimmed.slice(0, idx).trim();
    const val = trimmed
      .slice(idx + 1)
      .trim()
      .replace(/^["']|["']$/g, '');
    map[key] = val;
  }
  return map;
}

const env = { ...loadEnvFile(path.join(process.cwd(), '.env.local')), ...process.env };
const mode = process.argv[2] || 'status';

async function checkStatus() {
  const url = env.FAILOVER_STATUS_URL || 'https://pulse.scheuber.dev/_failover/status';
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  const json = await res.json();
  console.log(JSON.stringify(json, null, 2));
  process.exit(res.ok ? 0 : 1);
}

async function deployTarget(name, deployUrl, token) {
  if (!deployUrl || !token) {
    console.log(`[${name}] skipped (set URL & token in .env.local to enable)`);
    return;
  }
  const res = await fetch(deployUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`[${name}] HTTP ${res.status}: ${body}`);
  }
  console.log(`[${name}] queued -> ${body}`);
}

async function main() {
  if (mode === 'status') {
    await checkStatus();
    return;
  }
  if (mode === 'deploy') {
    await Promise.all([
      deployTarget('Cloud VPS', env.OPS_VPS_DEPLOY_URL, env.OPS_VPS_DEPLOY_TOKEN),
      deployTarget('Mac mini', env.OPS_MAC_DEPLOY_URL, env.OPS_MAC_DEPLOY_TOKEN),
    ]);
    return;
  }
  console.error('Unknown command. Use "status" or "deploy".');
  process.exit(1);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
