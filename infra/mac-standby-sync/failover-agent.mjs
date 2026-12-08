#!/usr/bin/env node
/**
 * Pulse Stateful Failover Control Agent (Mac mini Host Daemon)
 *
 * Manages Warm-Standby stateful stacks (assessment-scs, invoicy + supabase-invoicy):
 *  - Periodic (15-min) encrypted snapshot sync & verification from Infomaniak Swiss Backup S3
 *  - Authenticated HTTP control API (Bearer FAILOVER_AGENT_TOKEN) for Pulse Dashboard (/failover)
 *  - Promote to Mac mini: download/decrypt latest S3 snapshot -> start standby -> restore DB/files -> verify local -> flip Cloudflare DNS
 *  - Failback to Cloud VPS: verify VPS healthy -> freeze Mac mini writes -> dump & upload failback snapshot to S3 -> flip DNS back to VPS -> park Mac mini standby
 *  - Dry-run restore test: verifies full S3 decrypt + DB/file restore on Mac mini without touching live DNS
 *
 * Security:
 *  - All secrets are loaded exclusively from ~/.pulse-standby-sync/failover.env (chmod 600)
 *  - Passphrases passed via environment variables (never CLI argv)
 *  - Decrypted temp directories created mode 0700 and always wiped in finally blocks
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const BASE_DIR =
  process.env.SYNC_HOME || path.join(os.homedir(), '.pulse-standby-sync');
const CONFIG_FILE = path.join(BASE_DIR, 'failover.env');
const SNAPSHOTS_DIR = path.join(BASE_DIR, 'snapshots');
const OPS_STATE_FILE = path.join(BASE_DIR, 'failover-ops.json');
const PORT = Number(process.env.FAILOVER_AGENT_PORT || 9471);
const ORB_BIN = fs.existsSync('/usr/local/bin/orb')
  ? '/usr/local/bin/orb'
  : '/opt/homebrew/bin/orb';
const OPENSSL_BIN = fs.existsSync('/opt/homebrew/bin/openssl')
  ? '/opt/homebrew/bin/openssl'
  : '/usr/bin/openssl';
const VPS_IP = '128.65.199.31';
const CF_ACCOUNT_ID = 'bf22142d142f36d6140d6b9e92a6ecdb';
const CF_TUNNEL_ID = '79d79166-ca7a-4c4b-b2ee-2c422266e1d6';
const CF_TUNNEL_CNAME = `${CF_TUNNEL_ID}.cfargotunnel.com`;

const STACKS = {
  'assessment-scs': {
    id: 'assessment-scs',
    label: 'Assessment SCS',
    description: 'Suva Clinics Assessment (FastAPI + Next.js + PostgreSQL + Attachments)',
    s3Prefix: 'assessment-scs',
    encryptionEnvKey: 'ASSESSMENT_BACKUP_KEY',
    vpsResources: [
      { kind: 'application', uuid: 'm12jj5xf78vetur079kcryk1', name: 'assessment-scs' },
    ],
    macResources: [
      { kind: 'application', uuid: '6lpzxcdazkkjcs4k0uggazgb', name: 'assessment-scs-standby' },
    ],
    dnsZoneId: 'fcbb1381d9293d58d55399442f1b1751', // scheuber.dev
    dnsRecords: [
      { name: 'assessment-scs.scheuber.dev', vpsProxied: false },
    ],
    localHealthCheck: { host: 'assessment-scs.scheuber.dev', path: '/api/v1/health' },
    publicHealthUrl: 'https://assessment-scs.scheuber.dev/api/v1/health',
  },
  invoicy: {
    id: 'invoicy',
    label: 'Invoicy + Supabase',
    description: 'Invoicy App + Self-hosted Supabase Stack (PostgreSQL + Auth + Storage)',
    s3Prefix: 'invoicy-db',
    encryptionEnvKey: 'INVOICY_BACKUP_KEY',
    vpsResources: [
      { kind: 'service', uuid: 'd6dacf76c2uct121p8r93oyj', name: 'Supabase Invoicy' },
      { kind: 'application', uuid: 'tudaoz4y7ok7esvcz1cb9rmf', name: 'Invoicy' },
    ],
    macResources: [
      { kind: 'service', uuid: '3z8vpa08qqedee2vawldbdan', name: 'supabase-invoicy-standby' },
      { kind: 'application', uuid: '5oeecfqyhswzgjeqf1m8vkzf', name: 'invoicy-standby' },
    ],
    dnsZoneId: 'bcec61f3bf451e43e5f0512afa62ec4f', // invoicy.ch
    dnsRecords: [
      { name: 'invoicy.ch', vpsProxied: false },
      { name: 'www.invoicy.ch', vpsProxied: false },
      { name: 'api.invoicy.ch', vpsProxied: false },
      { name: 'studio.invoicy.ch', vpsProxied: false },
    ],
    localHealthCheck: { host: 'invoicy.ch', path: '/' },
    publicHealthUrl: 'https://invoicy.ch/',
  },
};

const activeLocks = new Set();
let opsState = { lastOperations: {}, snapshotCache: {} };
let cachedStatus = { at: 0, data: null };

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

function loadConfig() {
  const cfg = { ...loadEnvFile(CONFIG_FILE), ...process.env };
  // Allow dynamic UUID override from failover.env
  if (cfg.MAC_INVOICY_APP_UUID) {
    STACKS.invoicy.macResources[1].uuid = cfg.MAC_INVOICY_APP_UUID;
  }
  if (cfg.MAC_SUPA_INVOICY_UUID) {
    STACKS.invoicy.macResources[0].uuid = cfg.MAC_SUPA_INVOICY_UUID;
  }
  if (cfg.MAC_ASSESSMENT_APP_UUID) {
    STACKS['assessment-scs'].macResources[0].uuid = cfg.MAC_ASSESSMENT_APP_UUID;
  }
  if (cfg.CF_INVOICY_ZONE_ID) {
    STACKS.invoicy.dnsZoneId = cfg.CF_INVOICY_ZONE_ID;
  }
  return cfg;
}

function loadOpsState() {
  try {
    if (fs.existsSync(OPS_STATE_FILE)) {
      opsState = JSON.parse(fs.readFileSync(OPS_STATE_FILE, 'utf8'));
    }
  } catch {
    opsState = { lastOperations: {}, snapshotCache: {} };
  }
}

function saveOpsState() {
  fs.mkdirSync(BASE_DIR, { recursive: true });
  fs.writeFileSync(OPS_STATE_FILE, JSON.stringify(opsState, null, 2) + '\n', {
    mode: 0o600,
  });
}

function safeEqual(a, b) {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

// ============================================================================
// Zero-dependency AWS SigV4 S3 Client (Path-style for Infomaniak Swiss Backup)
// ============================================================================
function hmac(key, msg) {
  return crypto.createHmac('sha256', key).update(msg).digest();
}
function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function signS3Request({
  method,
  endpoint,
  bucket,
  key = '',
  query = '',
  region = 'us-east-1',
  accessKey,
  secretKey,
  body = Buffer.alloc(0),
}) {
  const u = new URL(endpoint);
  const host = u.host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const encodedKey = key
    ? '/' +
      key
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/')
    : '';
  const canonicalUri = `/${bucket}${encodedKey}`;
  const payloadHash = sha256Hex(body);
  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalReq = `${method}\n${canonicalUri}\n${query}\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const strToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalReq)}`;
  const kDate = hmac('AWS4' + secretKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const sig = crypto
    .createHmac('sha256', kSigning)
    .update(strToSign)
    .digest('hex');

  const url = `${endpoint.replace(/\/+$/, '')}${canonicalUri}${query ? '?' + query : ''}`;
  const headers = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
  };
  return { url, headers };
}

async function s3ListPrefix(cfg, prefix) {
  const { url, headers } = signS3Request({
    method: 'GET',
    endpoint: cfg.BACKUP_S3_ENDPOINT,
    bucket: cfg.BACKUP_S3_BUCKET || 'default',
    query: `list-type=2&prefix=${encodeURIComponent(prefix)}`,
    region: cfg.BACKUP_S3_REGION || 'us-east-1',
    accessKey: cfg.BACKUP_S3_ACCESS_KEY_ID,
    secretKey: cfg.BACKUP_S3_SECRET_ACCESS_KEY,
  });
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  const xml = await res.text();
  if (!res.ok) throw new Error(`S3 list HTTP ${res.status}`);
  const items = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = m[1].match(/<Key>(.*?)<\/Key>/)?.[1];
    const lastModified = m[1].match(/<LastModified>(.*?)<\/LastModified>/)?.[1];
    const sizeBytes = Number(m[1].match(/<Size>(.*?)<\/Size>/)?.[1] || 0);
    if (key && key.endsWith('.tar.enc')) {
      items.push({ key, lastModified, sizeBytes });
    }
  }
  items.sort((a, b) => (b.lastModified || '').localeCompare(a.lastModified || ''));
  return items;
}

async function s3DownloadFile(cfg, key, destPath) {
  const { url, headers } = signS3Request({
    method: 'GET',
    endpoint: cfg.BACKUP_S3_ENDPOINT,
    bucket: cfg.BACKUP_S3_BUCKET || 'default',
    key,
    region: cfg.BACKUP_S3_REGION || 'us-east-1',
    accessKey: cfg.BACKUP_S3_ACCESS_KEY_ID,
    secretKey: cfg.BACKUP_S3_SECRET_ACCESS_KEY,
  });
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`S3 download ${key} HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf, { mode: 0o600 });
  return buf.length;
}

async function s3UploadFile(cfg, key, srcPath) {
  const body = fs.readFileSync(srcPath);
  const { url, headers } = signS3Request({
    method: 'PUT',
    endpoint: cfg.BACKUP_S3_ENDPOINT,
    bucket: cfg.BACKUP_S3_BUCKET || 'default',
    key,
    region: cfg.BACKUP_S3_REGION || 'us-east-1',
    accessKey: cfg.BACKUP_S3_ACCESS_KEY_ID,
    secretKey: cfg.BACKUP_S3_SECRET_ACCESS_KEY,
    body,
  });
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/octet-stream' },
    body,
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`S3 upload ${key} HTTP ${res.status}: ${txt.slice(0, 160)}`);
  }
  return body.length;
}

// ============================================================================
// Coolify & Cloudflare API Helpers
// ============================================================================
async function apiJson(url, token, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(options.timeoutMs || 15000),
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

function runOrbDocker(shellCmd, options = {}) {
  const res = spawnSync(
    ORB_BIN,
    ['-m', 'coolify-server', '-u', 'root', 'sh', '-ec', shellCmd],
    {
      encoding: 'utf8',
      timeout: options.timeoutMs || 120000,
      input: options.input,
      env: { ...process.env, ...(options.env || {}) },
    }
  );
  if (res.status !== 0) {
    throw new Error(
      `orb docker failed (exit ${res.status}): ${(res.stderr || res.stdout || '').trim().slice(0, 400)}`
    );
  }
  return (res.stdout || '').trim();
}

function runOrbDockerWithFileStdin(shellCmd, filePath, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      ORB_BIN,
      ['-m', 'coolify-server', '-u', 'root', 'sh', '-ec', shellCmd],
      { stdio: ['pipe', 'pipe', 'pipe'] }
    );
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`orb docker timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout.trim());
      else
        reject(
          new Error(
            `orb docker exit ${code}: ${(stderr || stdout).trim().slice(0, 400)}`
          )
        );
    });
    const stream = fs.createReadStream(filePath);
    stream.on('error', (err) => {
      child.kill('SIGTERM');
      reject(err);
    });
    stream.pipe(child.stdin);
  });
}

function decryptTarBundle(encPath, destDir, passphrase) {
  fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });
  const decTar = path.join(destDir, '_bundle.tar');
  const dec = spawnSync(
    OPENSSL_BIN,
    [
      'enc',
      '-d',
      '-aes-256-cbc',
      '-pbkdf2',
      '-iter',
      '200000',
      '-in',
      encPath,
      '-out',
      decTar,
      '-pass',
      'env:ENC_PASS',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, ENC_PASS: passphrase },
      timeout: 60000,
    }
  );
  if (dec.status !== 0) {
    throw new Error(`OpenSSL decrypt failed: ${(dec.stderr || '').trim()}`);
  }
  const untar = spawnSync('tar', ['-xf', decTar, '-C', destDir], {
    encoding: 'utf8',
    timeout: 60000,
  });
  fs.rmSync(decTar, { force: true });
  if (untar.status !== 0) {
    throw new Error(`tar extract failed: ${(untar.stderr || '').trim()}`);
  }
  return fs.readdirSync(destDir);
}

function encryptTarBundle(srcDir, outEncPath, passphrase) {
  const tmpTar = `${outEncPath}.tmp.tar`;
  try {
    const t = spawnSync('tar', ['-cf', tmpTar, '-C', srcDir, '.'], {
      encoding: 'utf8',
      timeout: 60000,
    });
    if (t.status !== 0) throw new Error(`tar create failed: ${t.stderr}`);
    const enc = spawnSync(
      OPENSSL_BIN,
      [
        'enc',
        '-aes-256-cbc',
        '-salt',
        '-pbkdf2',
        '-iter',
        '200000',
        '-in',
        tmpTar,
        '-out',
        outEncPath,
        '-pass',
        'env:ENC_PASS',
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, ENC_PASS: passphrase },
        timeout: 60000,
      }
    );
    if (enc.status !== 0) throw new Error(`OpenSSL encrypt failed: ${enc.stderr}`);
  } finally {
    fs.rmSync(tmpTar, { force: true });
  }
}

async function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// ============================================================================
// Snapshot Mirror Sync (runs every 15 minutes + on demand)
// ============================================================================
async function syncSnapshots(cfg) {
  const results = {};
  for (const stack of Object.values(STACKS)) {
    try {
      const items = await s3ListPrefix(cfg, `${stack.s3Prefix}/`);
      const latest = items[0] || null;
      const stackDir = path.join(SNAPSHOTS_DIR, stack.id);
      fs.mkdirSync(stackDir, { recursive: true, mode: 0o700 });
      const metaPath = path.join(stackDir, 'latest.json');
      const encPath = path.join(stackDir, 'latest.tar.enc');

      let prevMeta = null;
      try {
        if (fs.existsSync(metaPath)) {
          prevMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        }
      } catch {
        prevMeta = null;
      }

      if (latest && prevMeta?.key !== latest.key) {
        const tmpPath = `${encPath}.downloading`;
        const bytes = await s3DownloadFile(cfg, latest.key, tmpPath);
        // Verify decryption & archive integrity into a temp dir, then wipe immediately
        const verifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-verify-'));
        try {
          const pass = cfg[stack.encryptionEnvKey];
          if (!pass) throw new Error(`Missing ${stack.encryptionEnvKey}`);
          const files = decryptTarBundle(tmpPath, verifyDir, pass);
          if (!files.some((f) => f.endsWith('.sql.gz'))) {
            throw new Error('Decrypted snapshot missing .sql.gz');
          }
        } finally {
          fs.rmSync(verifyDir, { recursive: true, force: true });
        }
        fs.renameSync(tmpPath, encPath);
        const meta = {
          key: latest.key,
          lastModified: latest.lastModified,
          sizeBytes: bytes,
          verifiedAt: new Date().toISOString(),
          totalInS3: items.length,
        };
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', {
          mode: 0o600,
        });
        opsState.snapshotCache[stack.id] = meta;
        saveOpsState();
        log(`[snapshot-sync] ${stack.id}: downloaded & verified ${latest.key} (${Math.round(bytes / 1024)} KB)`);
        results[stack.id] = { synced: true, ...meta };
      } else if (latest) {
        const meta = {
          ...(prevMeta || {}),
          totalInS3: items.length,
          lastCheckedAt: new Date().toISOString(),
        };
        opsState.snapshotCache[stack.id] = meta;
        saveOpsState();
        results[stack.id] = { synced: false, ...meta };
      } else {
        results[stack.id] = { synced: false, error: 'No snapshots found in S3' };
      }
    } catch (err) {
      log(`[snapshot-sync] ${stack.id} error: ${err.message}`);
      results[stack.id] = { synced: false, error: err.message };
    }
  }
  cachedStatus.at = 0;
  return results;
}

// ============================================================================
// Live Status Aggregator
// ============================================================================
async function getFullStatus(cfg, forceRefresh = false) {
  if (!forceRefresh && cachedStatus.data && Date.now() - cachedStatus.at < 20000) {
    return cachedStatus.data;
  }

  const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const vpsUrl = (cfg.VPS_COOLIFY_URL || 'https://coolify.scheuber.dev').replace(/\/+$/, '');

  // Fetch tunnel ingress rules (read-only token)
  let tunnelHostnames = new Set();
  try {
    const tc = await apiJson(
      `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/cfd_tunnel/${CF_TUNNEL_ID}/configurations`,
      cfg.CLOUDFLARE_READ_TOKEN || cfg.CLOUDFLARE_DNS_TOKEN,
      { timeoutMs: 6000 }
    );
    const ingress = tc.json?.result?.config?.ingress || [];
    tunnelHostnames = new Set(
      ingress.map((r) => String(r.hostname || '').toLowerCase()).filter(Boolean)
    );
  } catch {
    // ignore
  }

  // Check VPS reachability once
  let vpsReachable = false;
  try {
    const vh = await apiJson(`${vpsUrl}/api/v1/health`, cfg.VPS_COOLIFY_TOKEN, {
      timeoutMs: 4000,
    });
    vpsReachable = vh.ok;
  } catch {
    vpsReachable = false;
  }

  const stacksOut = [];
  for (const stack of Object.values(STACKS)) {
    // 1. Live S3 latest snapshot + local verified cache
    let s3Latest = null;
    let s3Count = 0;
    let s3Error = null;
    try {
      const items = await s3ListPrefix(cfg, `${stack.s3Prefix}/`);
      s3Count = items.length;
      s3Latest = items[0] || null;
    } catch (err) {
      s3Error = err.message;
    }

    const metaPath = path.join(SNAPSHOTS_DIR, stack.id, 'latest.json');
    let localCache = null;
    try {
      if (fs.existsSync(metaPath)) {
        localCache = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      }
    } catch {
      localCache = null;
    }

    // 2. Live Cloudflare DNS records
    const dnsRecords = [];
    let vpsCount = 0;
    let macCount = 0;
    try {
      const dr = await apiJson(
        `https://api.cloudflare.com/client/v4/zones/${stack.dnsZoneId}/dns_records?per_page=100`,
        cfg.CLOUDFLARE_DNS_TOKEN,
        { timeoutMs: 8000 }
      );
      const allRecs = dr.json?.result || [];
      for (const spec of stack.dnsRecords) {
        const match = allRecs.find(
          (r) => r.name === spec.name && (r.type === 'A' || r.type === 'CNAME')
        );
        if (match) {
          const isMac =
            match.type === 'CNAME' &&
            String(match.content).toLowerCase().includes(CF_TUNNEL_ID);
          const isVps = match.type === 'A' && match.content === VPS_IP;
          if (isMac) macCount++;
          if (isVps) vpsCount++;
          dnsRecords.push({
            name: match.name,
            type: match.type,
            content: match.content,
            proxied: Boolean(match.proxied),
            target: isMac ? 'mac-mini' : isVps ? 'vps-primary' : 'other',
          });
        } else {
          dnsRecords.push({
            name: spec.name,
            type: 'MISSING',
            content: '',
            proxied: false,
            target: 'missing',
          });
        }
      }
    } catch {
      // ignore
    }

    const activeTarget =
      macCount === stack.dnsRecords.length
        ? 'mac-mini-failover'
        : vpsCount === stack.dnsRecords.length
          ? 'vps-primary'
          : macCount > 0 || vpsCount > 0
            ? 'mixed'
            : 'unknown';

    // 3. Tunnel ingress readiness
    const missingTunnelHostnames = stack.dnsRecords
      .map((r) => r.name.toLowerCase())
      .filter((h) => !tunnelHostnames.has(h));

    // 4. Mac mini standby status
    const macComponents = [];
    for (const res of stack.macResources) {
      if (!res.uuid || res.uuid.startsWith('__')) {
        macComponents.push({ ...res, status: 'not_configured' });
        continue;
      }
      const ep = res.kind === 'service' ? 'services' : 'applications';
      const r = await apiJson(`${macUrl}/api/v1/${ep}/${res.uuid}`, cfg.MAC_COOLIFY_TOKEN, {
        timeoutMs: 6000,
      }).catch(() => ({ ok: false, json: null }));
      macComponents.push({
        ...res,
        status: r.json?.status || 'unknown',
      });
    }
    const allMacRunning =
      macComponents.length > 0 &&
      macComponents.every((c) => String(c.status).startsWith('running'));
    const allMacStopped =
      macComponents.length > 0 &&
      macComponents.every((c) => /exited|stopped/i.test(String(c.status)));

    // 5. VPS primary status
    const vpsComponents = [];
    if (vpsReachable) {
      for (const res of stack.vpsResources) {
        const ep = res.kind === 'service' ? 'services' : 'applications';
        const r = await apiJson(`${vpsUrl}/api/v1/${ep}/${res.uuid}`, cfg.VPS_COOLIFY_TOKEN, {
          timeoutMs: 4500,
        }).catch(() => ({ ok: false, json: null }));
        vpsComponents.push({
          ...res,
          status: r.json?.status || 'unreachable',
        });
      }
    } else {
      for (const res of stack.vpsResources) {
        vpsComponents.push({ ...res, status: 'unreachable' });
      }
    }

    stacksOut.push({
      id: stack.id,
      label: stack.label,
      description: stack.description,
      activeTarget,
      vpsReachable,
      vpsComponents,
      macComponents,
      macStandbyState: allMacRunning
        ? 'running'
        : allMacStopped
          ? 'parked'
          : 'partial',
      dnsRecords,
      tunnelIngressReady: missingTunnelHostnames.length === 0,
      missingTunnelHostnames,
      snapshot: {
        s3LatestKey: s3Latest?.key || null,
        s3LatestAt: s3Latest?.lastModified || null,
        s3LatestSizeKB: s3Latest ? Math.round(s3Latest.sizeBytes / 1024) : null,
        s3Count,
        s3Error,
        localVerifiedKey: localCache?.key || null,
        localVerifiedAt: localCache?.verifiedAt || null,
      },
      operationInProgress: activeLocks.has(stack.id),
      lastOperation: opsState.lastOperations[stack.id] || null,
    });
  }

  const data = {
    checkedAt: new Date().toISOString(),
    vpsReachable,
    stacks: stacksOut,
  };
  cachedStatus = { at: Date.now(), data };
  return data;
}

// ============================================================================
// Cloudflare DNS Switcher
// ============================================================================
async function switchStackDns(cfg, stack, targetMode, addStep) {
  const token = cfg.CLOUDFLARE_DNS_TOKEN;
  const zoneId = stack.dnsZoneId;
  const listRes = await apiJson(
    `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records?per_page=100`,
    token
  );
  if (!listRes.ok) throw new Error(`Cloudflare DNS list failed (${listRes.status})`);
  const existing = listRes.json?.result || [];

  for (const spec of stack.dnsRecords) {
    const desiredType = targetMode === 'mac-mini' ? 'CNAME' : 'A';
    const desiredContent = targetMode === 'mac-mini' ? CF_TUNNEL_CNAME : VPS_IP;
    const desiredProxied = targetMode === 'mac-mini' ? true : spec.vpsProxied;

    const current = existing.filter(
      (r) => r.name === spec.name && (r.type === 'A' || r.type === 'AAAA' || r.type === 'CNAME')
    );

    // If exact record already exists with same type, PATCH in place
    if (current.length === 1 && current[0].type === desiredType) {
      if (
        current[0].content === desiredContent &&
        Boolean(current[0].proxied) === desiredProxied
      ) {
        addStep(`DNS ${spec.name}`, 'done', `Already ${desiredType} -> ${desiredContent}`);
        continue;
      }
      const pr = await apiJson(
        `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${current[0].id}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            type: desiredType,
            name: spec.name,
            content: desiredContent,
            ttl: 1,
            proxied: desiredProxied,
          }),
        }
      );
      if (!pr.ok || !pr.json?.success) {
        throw new Error(`DNS PATCH ${spec.name} failed: ${pr.text.slice(0, 200)}`);
      }
      addStep(`DNS ${spec.name}`, 'done', `Updated ${desiredType} -> ${desiredContent}`);
      continue;
    }

    // Switching A <-> CNAME: delete conflicting records then create desired record
    for (const rec of current) {
      const del = await apiJson(
        `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records/${rec.id}`,
        token,
        { method: 'DELETE' }
      );
      if (!del.ok) {
        throw new Error(`DNS DELETE ${spec.name} (${rec.type}) failed: ${del.text.slice(0, 200)}`);
      }
    }
    const cr = await apiJson(
      `https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`,
      token,
      {
        method: 'POST',
        body: JSON.stringify({
          type: desiredType,
          name: spec.name,
          content: desiredContent,
          ttl: 1,
          proxied: desiredProxied,
          comment: `Pulse Failover (${targetMode})`,
        }),
      }
    );
    if (!cr.ok || !cr.json?.success) {
      throw new Error(`DNS POST ${spec.name} failed: ${cr.text.slice(0, 200)}`);
    }
    addStep(
      `DNS ${spec.name}`,
      'done',
      `Switched to ${desiredType} -> ${desiredContent} (proxied: ${desiredProxied})`
    );
  }
}

// ============================================================================
// Stack-specific Restore & Dump Operations inside OrbStack coolify-server VM
// ============================================================================
async function waitForCoolifyContainer(prefix, timeoutSec = 90) {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    try {
      const out = runOrbDocker(
        `docker ps --filter "name=${prefix}" --format "{{.Names}}|{{.Status}}"`
      );
      const line = out.split('\n').find((l) => l.includes('|') && l.includes('Up'));
      if (line) return line.split('|')[0];
    } catch {
      // retry
    }
    await waitMs(3000);
  }
  throw new Error(`Timed out waiting for container matching ${prefix}`);
}

async function waitForPostgresReady(containerName, pgUser, pgDb, timeoutSec = 90) {
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    try {
      runOrbDocker(
        `docker exec ${containerName} pg_isready -U ${pgUser} -d ${pgDb}`
      );
      return;
    } catch {
      await waitMs(2500);
    }
  }
  throw new Error(`Postgres in ${containerName} did not become ready`);
}

async function ensureCoolifyAppStarted(macUrl, token, appUuid, addStep, label) {
  const cur = await apiJson(`${macUrl}/api/v1/applications/${appUuid}`, token, {
    timeoutMs: 8000,
  });
  const curStatus = String(cur.json?.status || '');
  if (curStatus.startsWith('running')) {
    addStep(label, 'done', `Already running (${curStatus})`);
    return;
  }
  const st = await apiJson(`${macUrl}/api/v1/applications/${appUuid}/start`, token, {
    method: 'POST',
    timeoutMs: 30000,
  });
  const depUuid = st.json?.deployment_uuid || null;
  addStep(label, 'done', `Coolify start queued${depUuid ? ` (${depUuid})` : ''}`);
  if (depUuid) {
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      await waitMs(3500);
      const d = await apiJson(`${macUrl}/api/v1/deployments/${depUuid}`, token, {
        timeoutMs: 8000,
      }).catch(() => ({ ok: false, json: null }));
      const ds = String(d.json?.status || '');
      if (ds === 'finished') return;
      if (ds === 'failed' || ds === 'cancelled-by-user') {
        throw new Error(`Coolify deployment ${depUuid} ended with status: ${ds}`);
      }
    }
    throw new Error(`Timed out waiting for Coolify deployment ${depUuid}`);
  }
}

async function ensureCoolifyServiceStarted(macUrl, token, svcUuid, addStep, label) {
  const cur = await apiJson(`${macUrl}/api/v1/services/${svcUuid}`, token, {
    timeoutMs: 8000,
  });
  const curStatus = String(cur.json?.status || '');
  if (curStatus.startsWith('running')) {
    addStep(label, 'done', `Already running (${curStatus})`);
    return;
  }
  const st = await apiJson(`${macUrl}/api/v1/services/${svcUuid}/start`, token, {
    method: 'POST',
    timeoutMs: 30000,
  });
  addStep(label, 'done', `Coolify service start queued (HTTP ${st.status})`);
  // Wait for supabase-db AND supabase-kong containers to be created and running
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await waitMs(4000);
    try {
      const out = runOrbDocker(
        `docker ps --filter "name=${svcUuid}" --format "{{.Names}}|{{.Status}}"`
      );
      const hasDb = out.split('\n').some((l) => l.startsWith(`supabase-db-${svcUuid}`) && l.includes('healthy'));
      const hasKong = out.split('\n').some((l) => l.startsWith(`supabase-kong-${svcUuid}`) && l.includes('Up'));
      if (hasDb && hasKong) return;
    } catch {
      // retry
    }
  }
  throw new Error(`Timed out waiting for Supabase service ${svcUuid} containers`);
}

async function promoteAssessment(cfg, stack, extractDir, addStep) {
  const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const appUuid = stack.macResources[0].uuid;

  // 1. Ensure standby stack is started and its Coolify deployment has finished
  await ensureCoolifyAppStarted(
    macUrl,
    cfg.MAC_COOLIFY_TOKEN,
    appUuid,
    addStep,
    'Start Mac mini stack'
  );

  // 2. Wait for Postgres container
  const dbContainer = await waitForCoolifyContainer(`db-${appUuid}`, 90);
  const pgUser = cfg.ASSESSMENT_PG_USER || 'assessment';
  const pgDb = cfg.ASSESSMENT_PG_DB || 'assessment';
  await waitForPostgresReady(dbContainer, pgUser, pgDb, 90);
  addStep('Postgres ready', 'done', `Container ${dbContainer} accepting connections`);

  // 3. Find api/web/gateway containers & temporarily stop them during restore
  const allContainers = runOrbDocker(
    `docker ps -a --filter "name=${appUuid}" --format "{{.Names}}"`
  )
    .split('\n')
    .filter(Boolean);
  const apiContainer = allContainers.find((c) => c.startsWith(`api-${appUuid}`));
  const webContainer = allContainers.find((c) => c.startsWith(`web-${appUuid}`));
  const gwContainer = allContainers.find((c) => c.startsWith(`gateway-${appUuid}`));
  const appContainers = [apiContainer, webContainer, gwContainer].filter(Boolean);
  if (appContainers.length > 0) {
    runOrbDocker(`docker stop ${appContainers.join(' ')} || true`);
  }

  // 4. Restore PostgreSQL dump
  const files = fs.readdirSync(extractDir);
  const sqlGz = files.find((f) => f.endsWith('.sql.gz'));
  if (!sqlGz) throw new Error('No .sql.gz dump found in assessment snapshot');
  const sqlPath = path.join(extractDir, sqlGz);

  runOrbDocker(
    `docker exec ${dbContainer} psql -U ${pgUser} -d ${pgDb} -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='${pgDb}' AND pid <> pg_backend_pid(); DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;"`
  );
  await runOrbDockerWithFileStdin(
    `gunzip -c | docker exec -i ${dbContainer} psql -U ${pgUser} -d ${pgDb} -v ON_ERROR_STOP=1 >/dev/null`,
    sqlPath,
    180000
  );
  addStep('Restore PostgreSQL', 'done', `Restored ${sqlGz} into ${dbContainer}`);

  // 5. Restore attachments archive if present
  const attGz = files.find((f) => f.startsWith('attachments-') && f.endsWith('.tar.gz'));
  if (attGz && apiContainer) {
    const attPath = path.join(extractDir, attGz);
    const volName = runOrbDocker(
      `docker inspect ${apiContainer} --format '{{range .Mounts}}{{if eq .Destination "/app/attachments"}}{{.Name}}{{end}}{{end}}'`
    );
    if (volName) {
      await runOrbDockerWithFileStdin(
        `docker run --rm -i -v ${volName}:/target alpine:3.20 sh -ec "rm -rf /target/* /target/.[!.]* 2>/dev/null || true; tar -xzf - -C /target"`,
        attPath,
        120000
      );
      addStep('Restore Attachments', 'done', `Restored ${attGz} into volume ${volName}`);
    }
  }

  // 6. Start api first, then web, then gateway so nginx resolves fresh upstream IPs
  if (apiContainer) {
    runOrbDocker(`docker start ${apiContainer}`);
    await waitMs(4000);
  }
  if (webContainer) {
    runOrbDocker(`docker start ${webContainer}`);
    await waitMs(2000);
  }
  if (gwContainer) {
    runOrbDocker(`docker start ${gwContainer}`);
  }

  // 7. Verify local HTTP health via Mac mini Coolify Traefik
  let healthy = false;
  let lastCode = '000';
  for (let i = 0; i < 25; i++) {
    await waitMs(3000);
    try {
      lastCode = runOrbDocker(
        `curl -s -o /dev/null -w "%{http_code}" -H "Host: ${stack.localHealthCheck.host}" "http://127.0.0.1:80${stack.localHealthCheck.path}"`
      );
      if (lastCode === '200') {
        healthy = true;
        break;
      }
    } catch {
      // retry
    }
  }
  if (!healthy) {
    throw new Error(
      `Assessment standby did not pass local /api/v1/health check (last HTTP ${lastCode})`
    );
  }
  addStep('Local health check', 'done', 'HTTP 200 on Mac mini Traefik (/api/v1/health)');
}

async function promoteInvoicy(cfg, stack, extractDir, addStep) {
  const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  const supaUuid = stack.macResources[0].uuid;
  const invUuid = stack.macResources[1].uuid;

  // 1. Ensure Supabase standby service is up & initialized
  await ensureCoolifyServiceStarted(
    macUrl,
    cfg.MAC_COOLIFY_TOKEN,
    supaUuid,
    addStep,
    'Start Supabase standby'
  );

  const dbContainer = await waitForCoolifyContainer(`supabase-db-${supaUuid}`, 90);
  await waitForPostgresReady(dbContainer, 'supabase_admin', 'postgres', 90);
  addStep('Supabase Postgres ready', 'done', `Container ${dbContainer} accepting connections`);

  // 2. Stop Supabase client services briefly so DB restore runs cleanly
  const allSupa = runOrbDocker(
    `docker ps -a --filter "name=${supaUuid}" --format "{{.Names}}"`
  )
    .split('\n')
    .filter(Boolean);
  const pauseList = allSupa.filter(
    (c) =>
      !c.startsWith(`supabase-db-${supaUuid}`) &&
      !c.startsWith(`supabase-minio-${supaUuid}`) &&
      !c.startsWith(`minio-createbucket-${supaUuid}`)
  );
  if (pauseList.length > 0) {
    runOrbDocker(`docker stop ${pauseList.join(' ')} || true`);
  }

  // 3. Restore Invoicy Postgres dump using Supabase superuser (supabase_admin)
  const files = fs.readdirSync(extractDir);
  const sqlGz = files.find((f) => f.endsWith('.sql.gz'));
  if (!sqlGz) throw new Error('No .sql.gz dump found in invoicy snapshot');
  const sqlPath = path.join(extractDir, sqlGz);

  runOrbDocker(
    `docker exec ${dbContainer} psql -U supabase_admin -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='postgres' AND pid <> pg_backend_pid(); DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO postgres, anon, authenticated, service_role;"`
  );
  runOrbDocker(
    `docker exec ${dbContainer} psql -U supabase_admin -d postgres -c "TRUNCATE auth.users, auth.identities, auth.sessions, auth.refresh_tokens, storage.objects, storage.buckets CASCADE;" 2>/dev/null || true`
  );
  await runOrbDockerWithFileStdin(
    `gunzip -c | docker exec -i ${dbContainer} psql -U supabase_admin -d postgres >/dev/null 2>&1 || true`,
    sqlPath,
    180000
  );
  const tableCount = runOrbDocker(
    `docker exec ${dbContainer} psql -U supabase_admin -d postgres -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public';"`
  );
  if (Number(tableCount) <= 0) {
    throw new Error('Invoicy DB restore resulted in 0 public tables');
  }
  addStep(
    'Restore Supabase DB',
    'done',
    `Restored ${sqlGz} (${tableCount} public tables verified)`
  );

  // 4. Restart Supabase services + ensure Invoicy app is started
  if (pauseList.length > 0) {
    runOrbDocker(`docker start ${pauseList.join(' ')}`);
  }
  await ensureCoolifyAppStarted(
    macUrl,
    cfg.MAC_COOLIFY_TOKEN,
    invUuid,
    addStep,
    'Start Invoicy app'
  );

  // 5. Verify both Invoicy & Supabase Kong locally via Mac mini Traefik
  let invOk = false;
  let apiOk = false;
  for (let i = 0; i < 25; i++) {
    await waitMs(3000);
    try {
      const c1 = runOrbDocker(
        `curl -s -o /dev/null -w "%{http_code}" -H "Host: invoicy.ch" "http://127.0.0.1:80/"`
      );
      const c2 = runOrbDocker(
        `curl -s -o /dev/null -w "%{http_code}" -H "Host: api.invoicy.ch" "http://127.0.0.1:80/auth/v1/health"`
      );
      if (['200', '302', '307'].includes(c1)) invOk = true;
      if (['200', '401'].includes(c2)) apiOk = true;
      if (invOk && apiOk) break;
    } catch {
      // retry
    }
  }
  if (!invOk || !apiOk) {
    throw new Error(`Local health check failed (invoicy=${invOk}, api=${apiOk})`);
  }
  addStep('Local health check', 'done', 'invoicy.ch + api.invoicy.ch healthy on Mac mini Traefik');
}

async function runPromote(cfg, stackId, dryRun = false) {
  const stack = STACKS[stackId];
  if (!stack) throw new Error(`Unknown stack: ${stackId}`);
  if (activeLocks.has(stackId)) throw new Error(`Operation already running for ${stackId}`);

  activeLocks.add(stackId);
  const op = {
    id: crypto.randomUUID().slice(0, 8),
    stackId,
    action: dryRun ? 'dry-run-restore' : 'promote-to-mac-mini',
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    steps: [],
  };
  const addStep = (step, status, detail) => {
    op.steps.push({ ts: new Date().toISOString(), step, status, detail });
    opsState.lastOperations[stackId] = op;
    saveOpsState();
    log(`[${stackId}:${op.action}] ${step}: ${status} — ${detail}`);
  };

  let extractDir = null;
  try {
    // 1. Pull latest S3 snapshot (fallback to local verified cache)
    const stackDir = path.join(SNAPSHOTS_DIR, stackId);
    const encPath = path.join(stackDir, 'latest.tar.enc');
    let snapshotKey = null;
    try {
      const items = await s3ListPrefix(cfg, `${stack.s3Prefix}/`);
      if (items[0]) {
        snapshotKey = items[0].key;
        const tmp = `${encPath}.dl`;
        const bytes = await s3DownloadFile(cfg, snapshotKey, tmp);
        fs.renameSync(tmp, encPath);
        addStep(
          'Download S3 snapshot',
          'done',
          `${snapshotKey} (${Math.round(bytes / 1024)} KB)`
        );
      }
    } catch (s3Err) {
      if (fs.existsSync(encPath)) {
        addStep(
          'Download S3 snapshot',
          'warn',
          `S3 unreachable (${s3Err.message}) — using locally cached snapshot`
        );
      } else {
        throw new Error(`S3 failed and no local cache available: ${s3Err.message}`);
      }
    }

    if (!fs.existsSync(encPath)) {
      throw new Error('No snapshot archive available for restore');
    }

    // 2. Decrypt bundle into isolated 0700 temp dir
    const pass = cfg[stack.encryptionEnvKey];
    if (!pass) throw new Error(`Missing ${stack.encryptionEnvKey} in failover.env`);
    extractDir = fs.mkdtempSync(path.join(os.tmpdir(), `pulse-restore-${stackId}-`));
    fs.chmodSync(extractDir, 0o700);
    const files = decryptTarBundle(encPath, extractDir, pass);
    addStep('Decrypt snapshot', 'done', `Verified ${files.length} file(s) from archive`);

    // 3. Start standby stack & restore DB (+ files)
    if (stackId === 'assessment-scs') {
      await promoteAssessment(cfg, stack, extractDir, addStep);
    } else if (stackId === 'invoicy') {
      await promoteInvoicy(cfg, stack, extractDir, addStep);
    }

    // 4. Switch Cloudflare DNS (unless dryRun)
    if (!dryRun) {
      await switchStackDns(cfg, stack, 'mac-mini', addStep);
    } else {
      addStep('Cloudflare DNS switch', 'skipped', 'Dry-run mode — live DNS untouched');
    }

    op.status = 'succeeded';
    op.finishedAt = new Date().toISOString();
    opsState.lastOperations[stackId] = op;
    saveOpsState();
    cachedStatus.at = 0;
    return op;
  } catch (err) {
    op.status = 'failed';
    op.error = err.message;
    op.finishedAt = new Date().toISOString();
    addStep('Error', 'failed', err.message);
    return op;
  } finally {
    if (extractDir) {
      fs.rmSync(extractDir, { recursive: true, force: true });
    }
    activeLocks.delete(stackId);
  }
}

async function runFailback(cfg, stackId) {
  const stack = STACKS[stackId];
  if (!stack) throw new Error(`Unknown stack: ${stackId}`);
  if (activeLocks.has(stackId)) throw new Error(`Operation already running for ${stackId}`);

  activeLocks.add(stackId);
  const op = {
    id: crypto.randomUUID().slice(0, 8),
    stackId,
    action: 'failback-to-vps',
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    failbackSnapshotKey: null,
    steps: [],
  };
  const addStep = (step, status, detail) => {
    op.steps.push({ ts: new Date().toISOString(), step, status, detail });
    opsState.lastOperations[stackId] = op;
    saveOpsState();
    log(`[${stackId}:failback] ${step}: ${status} — ${detail}`);
  };

  let workDir = null;
  try {
    // 1. Verify Cloud VPS Coolify & primary stack are healthy before switching back!
    const vpsUrl = (cfg.VPS_COOLIFY_URL || 'https://coolify.scheuber.dev').replace(/\/+$/, '');
    const vh = await apiJson(`${vpsUrl}/api/v1/health`, cfg.VPS_COOLIFY_TOKEN, {
      timeoutMs: 5000,
    });
    if (!vh.ok) {
      throw new Error('Cloud VPS Coolify is still unreachable — aborting failback');
    }
    for (const res of stack.vpsResources) {
      const ep = res.kind === 'service' ? 'services' : 'applications';
      const r = await apiJson(`${vpsUrl}/api/v1/${ep}/${res.uuid}`, cfg.VPS_COOLIFY_TOKEN, {
        timeoutMs: 5000,
      });
      if (!String(r.json?.status || '').startsWith('running')) {
        throw new Error(`VPS primary ${res.name} is not running (${r.json?.status || 'unknown'})`);
      }
    }
    addStep('Verify Cloud VPS', 'done', 'VPS Coolify and primary containers are running');

    // 2. Freeze writes on Mac mini app containers & capture fresh failback snapshot to S3
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), `pulse-failback-${stackId}-`));
    fs.chmodSync(workDir, 0o700);
    const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');

    if (stackId === 'assessment-scs') {
      const appUuid = stack.macResources[0].uuid;
      const allC = runOrbDocker(
        `docker ps --filter "name=${appUuid}" --format "{{.Names}}"`
      )
        .split('\n')
        .filter(Boolean);
      const dbC = allC.find((c) => c.startsWith(`db-${appUuid}`));
      const freezeC = allC.filter((c) => !c.startsWith(`db-${appUuid}`));
      if (freezeC.length > 0) runOrbDocker(`docker stop ${freezeC.join(' ')} || true`);
      if (dbC) {
        const pgUser = cfg.ASSESSMENT_PG_USER || 'assessment';
        const pgDb = cfg.ASSESSMENT_PG_DB || 'assessment';
        const dumpOut = path.join(workDir, `postgres-${pgDb}-${stamp}.sql.gz`);
        const rawDump = spawnSync(
          ORB_BIN,
          [
            '-m',
            'coolify-server',
            '-u',
            'root',
            'sh',
            '-ec',
            `docker exec ${dbC} pg_dump -U ${pgUser} -d ${pgDb} --no-owner --no-privileges | gzip -9`,
          ],
          { maxBuffer: 200 * 1024 * 1024, timeout: 120000 }
        );
        if (rawDump.status !== 0) throw new Error('Mac mini assessment pg_dump failed');
        fs.writeFileSync(dumpOut, rawDump.stdout, { mode: 0o600 });
        addStep('Capture Mac mini DB', 'done', `Dumped ${Math.round(rawDump.stdout.length / 1024)} KB`);
      }
      // Also archive /app/attachments volume if present
      const allContainers = runOrbDocker(
        `docker ps -a --filter "name=${appUuid}" --format "{{.Names}}"`
      )
        .split('\n')
        .filter(Boolean);
      const apiC = allContainers.find((c) => c.startsWith(`api-${appUuid}`));
      if (apiC) {
        const volName = runOrbDocker(
          `docker inspect ${apiC} --format '{{range .Mounts}}{{if eq .Destination "/app/attachments"}}{{.Name}}{{end}}{{end}}'`
        );
        if (volName) {
          const attOut = path.join(workDir, `attachments-${stamp}.tar.gz`);
          const rawAtt = spawnSync(
            ORB_BIN,
            [
              '-m',
              'coolify-server',
              '-u',
              'root',
              'sh',
              '-ec',
              `docker run --rm -v ${volName}:/src:ro alpine:3.20 tar -czf - -C /src .`,
            ],
            { maxBuffer: 200 * 1024 * 1024, timeout: 120000 }
          );
          if (rawAtt.status === 0 && rawAtt.stdout?.length) {
            fs.writeFileSync(attOut, rawAtt.stdout, { mode: 0o600 });
            addStep('Capture Mac mini Attachments', 'done', `Archived ${Math.round(rawAtt.stdout.length / 1024)} KB`);
          }
        }
      }
    } else if (stackId === 'invoicy') {
      const supaUuid = stack.macResources[0].uuid;
      const invUuid = stack.macResources[1].uuid;
      await apiJson(`${macUrl}/api/v1/applications/${invUuid}/stop`, cfg.MAC_COOLIFY_TOKEN, {
        method: 'POST',
      }).catch(() => {});
      const dbC = runOrbDocker(
        `docker ps --filter "name=supabase-db-${supaUuid}" --format "{{.Names}}"`
      )
        .split('\n')
        .find(Boolean);
      if (dbC) {
        const dumpOut = path.join(workDir, `invoicy-postgres-${stamp}.sql.gz`);
        const rawDump = spawnSync(
          ORB_BIN,
          [
            '-m',
            'coolify-server',
            '-u',
            'root',
            'sh',
            '-ec',
            `docker exec ${dbC} pg_dump -U supabase_admin -d postgres --no-owner --no-privileges | gzip -9`,
          ],
          { maxBuffer: 200 * 1024 * 1024, timeout: 120000 }
        );
        if (rawDump.status !== 0) throw new Error('Mac mini invoicy pg_dump failed');
        fs.writeFileSync(dumpOut, rawDump.stdout, { mode: 0o600 });
        addStep('Capture Mac mini DB', 'done', `Dumped ${Math.round(rawDump.stdout.length / 1024)} KB`);
      }
      // Also archive /app/attachments volume if present
      const allContainers = runOrbDocker(
        `docker ps -a --filter "name=${appUuid}" --format "{{.Names}}"`
      )
        .split('\n')
        .filter(Boolean);
      const apiC = allContainers.find((c) => c.startsWith(`api-${appUuid}`));
      if (apiC) {
        const volName = runOrbDocker(
          `docker inspect ${apiC} --format '{{range .Mounts}}{{if eq .Destination "/app/attachments"}}{{.Name}}{{end}}{{end}}'`
        );
        if (volName) {
          const attOut = path.join(workDir, `attachments-${stamp}.tar.gz`);
          const rawAtt = spawnSync(
            ORB_BIN,
            [
              '-m',
              'coolify-server',
              '-u',
              'root',
              'sh',
              '-ec',
              `docker run --rm -v ${volName}:/src:ro alpine:3.20 tar -czf - -C /src .`,
            ],
            { maxBuffer: 200 * 1024 * 1024, timeout: 120000 }
          );
          if (rawAtt.status === 0 && rawAtt.stdout?.length) {
            fs.writeFileSync(attOut, rawAtt.stdout, { mode: 0o600 });
            addStep('Capture Mac mini Attachments', 'done', `Archived ${Math.round(rawAtt.stdout.length / 1024)} KB`);
          }
        }
      }
    }

    // Encrypt & upload failback snapshot to S3 if we captured a dump
    if (fs.readdirSync(workDir).length > 0) {
      const encFile = path.join(workDir, `failback-${stackId}-${stamp}.tar.enc`);
      const pass = cfg[stack.encryptionEnvKey];
      encryptTarBundle(workDir, encFile, pass);
      const s3Key = `${stack.s3Prefix}/failback-${stackId}-${stamp}.tar.enc`;
      const bytes = await s3UploadFile(cfg, s3Key, encFile);
      op.failbackSnapshotKey = s3Key;
      addStep(
        'Upload failback snapshot',
        'done',
        `Saved encrypted to s3://${cfg.BACKUP_S3_BUCKET || 'default'}/${s3Key} (${Math.round(bytes / 1024)} KB)`
      );
    }

    // 3. Switch Cloudflare DNS back to Cloud VPS
    await switchStackDns(cfg, stack, 'vps', addStep);

    // 4. Park Mac mini standby stack (free RAM)
    for (const res of stack.macResources) {
      const ep = res.kind === 'service' ? 'services' : 'applications';
      await apiJson(`${macUrl}/api/v1/${ep}/${res.uuid}/stop`, cfg.MAC_COOLIFY_TOKEN, {
        method: 'POST',
        timeoutMs: 25000,
      }).catch(() => {});
    }
    addStep('Park Mac mini standby', 'done', 'Stopped standby containers to reclaim RAM');

    op.status = 'succeeded';
    op.finishedAt = new Date().toISOString();
    opsState.lastOperations[stackId] = op;
    saveOpsState();
    cachedStatus.at = 0;
    return op;
  } catch (err) {
    op.status = 'failed';
    op.error = err.message;
    op.finishedAt = new Date().toISOString();
    addStep('Error', 'failed', err.message);
    return op;
  } finally {
    if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
    activeLocks.delete(stackId);
  }
}

async function runPark(cfg, stackId) {
  const stack = STACKS[stackId];
  if (!stack) throw new Error(`Unknown stack: ${stackId}`);
  const status = await getFullStatus(cfg, true);
  const st = status.stacks.find((s) => s.id === stackId);
  if (st?.activeTarget === 'mac-mini-failover') {
    throw new Error('Cannot park Mac mini standby while live DNS is pointing to Mac mini! Use Failback first.');
  }
  const macUrl = (cfg.MAC_COOLIFY_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
  for (const res of stack.macResources) {
    const ep = res.kind === 'service' ? 'services' : 'applications';
    await apiJson(`${macUrl}/api/v1/${ep}/${res.uuid}/stop`, cfg.MAC_COOLIFY_TOKEN, {
      method: 'POST',
      timeoutMs: 25000,
    });
  }
  cachedStatus.at = 0;
  return { ok: true, stackId, parkedAt: new Date().toISOString() };
}

// ============================================================================
// HTTP Server
// ============================================================================
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1024 * 64) {
        req.destroy();
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

loadOpsState();
const initialCfg = loadConfig();

const server = http.createServer(async (req, res) => {
  const cfg = loadConfig();
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, {
      status: 'ok',
      agent: 'pulse-failover-agent',
      version: '1.0',
    });
  }

  // Require Bearer token for all other routes
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!cfg.FAILOVER_AGENT_TOKEN || !safeEqual(token, cfg.FAILOVER_AGENT_TOKEN)) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  try {
    if (req.method === 'GET' && url.pathname === '/status') {
      const refresh = url.searchParams.get('refresh') === '1';
      const data = await getFullStatus(cfg, refresh);
      return sendJson(res, 200, data);
    }

    if (req.method === 'POST' && url.pathname === '/sync-snapshots') {
      const data = await syncSnapshots(cfg);
      return sendJson(res, 200, { ok: true, results: data });
    }

    if (req.method === 'POST' && url.pathname === '/promote') {
      const body = await readBody(req);
      const op = await runPromote(cfg, body.stackId, Boolean(body.dryRun));
      return sendJson(res, op.status === 'succeeded' ? 200 : 500, op);
    }

    if (req.method === 'POST' && url.pathname === '/failback') {
      const body = await readBody(req);
      const op = await runFailback(cfg, body.stackId);
      return sendJson(res, op.status === 'succeeded' ? 200 : 500, op);
    }

    if (req.method === 'POST' && url.pathname === '/park') {
      const body = await readBody(req);
      const out = await runPark(cfg, body.stackId);
      return sendJson(res, 200, out);
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    return sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  log(`Pulse Failover Control Agent listening on :${PORT}`);
  // Initial snapshot sync 5s after boot, then every 15 minutes
  setTimeout(() => {
    syncSnapshots(loadConfig()).catch((e) => log(`Initial sync error: ${e.message}`));
  }, 5000);
  setInterval(() => {
    syncSnapshots(loadConfig()).catch((e) => log(`Periodic sync error: ${e.message}`));
  }, 15 * 60 * 1000);
});

if (!initialCfg.FAILOVER_AGENT_TOKEN) {
  log('WARNING: FAILOVER_AGENT_TOKEN not set in failover.env!');
}
