# Pulse — Personal Ops & SEO Dashboard

Leichtgewichtiges, self-hosted Operations- & SEO-Dashboard auf Basis von **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Recharts** und lokalem **SQLite (`better-sqlite3` + `drizzle-orm`)**.

Entwickelt für redundantes, zustandsloses Dual-Hosting auf zwei unabhängigen **Coolify**-Instanzen (Primary: Cloud-VPS, Failover: Mac mini) aus demselben privaten GitHub-Repository.

---

## Architektur & Features

- **Stateless-Sync-Redundanz:** Beide Server (VPS & Mac mini) laufen völlig unabhängig voneinander. Jede Instanz betreibt ihren eigenen internen Cronjob (`node-cron` via `instrumentation.ts`, täglich um `06:00` Uhr) und speichert die abgerufenen Metriken in einer lokalen SQLite-Datenbank (`/app/data/dashboard.db`). Keine DB-Replikation nötig.
- **Modul 1 — Google Search Console:** Automatischer Abruf der letzten 90 Tage (Clicks, Impressions, CTR, Avg. Position) sowie Top-20-Keywords und Top-10-Seiten (7d / 28d / 90d) für alle freigegebenen Properties. Kompaktübersicht mit 28-Tage-Trendpfeilen + Detailseite mit interaktivem Recharts-Verlauf.
- **Modul 2 — Multi-Coolify Status:** Abfrage mehrerer Coolify-Instanzen (`COOLIFY_INSTANCES_JSON`), gruppiert nach Server (z. B. Cloud VPS vs. Mac mini) mit Status (`Running`, `Stopped`, `Restarting`, `Degraded`), letztem Deployment-Zeitpunkt und direktem App-Link.
- **Modul 3 — UptimeRobot & Alerting:** Anzeige aller Monitore mit 24h / 7d / 30d Uptime-Werten, Antwortzeiten und Sparklines. Optionaler Webhook-Alert an `NTFY_URL` bei fehlgeschlagenen Sync-Jobs.
- **Modul 4 — Failover Health-Endpoint:** Ungeschützter Endpoint `GET /api/health`, der App- und SQLite-Verfügbarkeit prüft und `HTTP 200` mit `{ "status": "ok", "node": "<NODE_NAME>" }` zurückgibt (ideal für Cloudflare Worker DNS-Failover).
- **Single-User Auth:** Passwortschutz über `DASHBOARD_PASSWORD` und HMAC-SHA256-signiertes `HttpOnly`-Session-Cookie (`src/proxy.ts`). Alle Routen ausser `/login` und `/api/health` sind geschützt.
- **Mock-Fallback:** Fehlen einzelne API-Keys lokal, liefert das jeweilige Modul automatisch realistische Demo-Daten (deutlich als `MOCK` markiert).

---

## 1. Lokale Entwicklung & Testen

### Voraussetzungen
- Node.js 22+
- Optional: Docker & Docker Compose

### Schnellstart ohne Docker

```bash
cp .env.example .env.local
# Mindestens DASHBOARD_PASSWORD in .env.local setzen!
npm install
npm run dev
```

Die App startet unter `http://localhost:3000`. Ohne konfigurierte API-Keys werden direkt realistische Mock-Daten in `./data/dashboard.db` geladen.

### Lokaler Test mit Docker Compose

```bash
cp .env.example .env.local
docker compose up --build
```

Danach prüfen:
- Health-Endpoint (ohne Login): `curl http://localhost:3000/api/health`
- Dashboard-Login: `http://localhost:3000/login`

---

## 2. Google Search Console Service Account einrichten

Damit Pulse deine Search-Console-Properties automatisch auslesen kann, benötigst du einen Google Cloud Service Account:

1. **Google Cloud Console öffnen:** Gehe zu [console.cloud.google.com](https://console.cloud.google.com/) und erstelle ein neues Projekt (z. B. `pulse-seo-dashboard`).
2. **API aktivieren:** Öffne **APIs & Services → Library**, suche nach **Google Search Console API** und klicke auf **Enable**.
3. **Service Account anlegen:**
   - Gehe zu **IAM & Admin → Service Accounts → Create Service Account**.
   - Vergib einen Namen (z. B. `pulse-gsc-reader`) und schliesse die Erstellung ab (keine Projekt-Rolle nötig).
   - Öffne den erstellten Service Account → Tab **Keys → Add Key → Create new key → JSON**.
   - Speichere die heruntergeladene JSON-Datei lokal (z. B. `service-account.json`) — **niemals in Git committen!**
4. **Zugriff in der Google Search Console erteilen:**
   - Kopiere die `client_email` aus der JSON-Datei (z. B. `pulse-gsc-reader@pulse-seo-dashboard.iam.gserviceaccount.com`).
   - Öffne [search.google.com/search-console](https://search.google.com/search-console) für **jede** gewünschte Property.
   - Gehe zu **Einstellungen → Nutzer und Berechtigungen → Nutzer hinzufügen**.
   - Füge die Service-Account-E-Mail mit Berechtigung **Eingeschränkt (Restricted)** hinzu.
5. **JSON-Key als einzeiligen Base64-String codieren:**

   **macOS:**
   ```bash
   base64 -i service-account.json | tr -d '\n' | pbcopy
   # (Kopiert den String direkt in die Zwischenablage — oder ohne `| pbcopy` ausgeben)
   ```

   **Linux:**
   ```bash
   base64 -w 0 service-account.json
   ```

6. Den erzeugten Base64-String als Umgebungsvariable `GSC_SERVICE_ACCOUNT_BASE64` in `.env.local` bzw. in beiden Coolify-Instanzen hinterlegen und die lokale `service-account.json` anschliessend sicher löschen.

---

## 3. Coolify API Tokens & UptimeRobot einrichten

### Coolify API Tokens (für VPS & Mac mini)
1. Öffne jeweils deine Primary-Coolify-Instanz (VPS) und Secondary-Instanz (Mac mini).
2. Gehe zu **Keys & Tokens → API Tokens**.
3. Erstelle ein neues Token mit **Read-Only**-Berechtigung (z. B. Name `pulse-dashboard`).
4. Trage beide Instanzen als einzeiliges JSON-Array in `COOLIFY_INSTANCES_JSON` ein:

```json
[
  {
    "name": "Cloud VPS",
    "role": "primary",
    "baseUrl": "https://coolify-vps.deinedomain.tld",
    "token": "DEIN_VPS_TOKEN"
  },
  {
    "name": "Mac mini",
    "role": "failover",
    "baseUrl": "https://coolify-mac.deinedomain.tld",
    "token": "DEIN_MAC_MINI_TOKEN"
  }
]
```

### UptimeRobot Read-Only API Key
1. Melde dich bei UptimeRobot an → **My Settings → API Settings**.
2. Kopiere den **Read-Only API Key** und setze ihn als `UPTIMEROBOT_API_KEY`.

### Optional: ntfy-Alerts bei Sync-Fehlern
Setze `NTFY_URL=https://ntfy.sh/dein-geheimes-topic` (und optional `NTFY_TOKEN` bei geschützten Topics). Schlägt ein Cron- oder manueller Sync fehl (oder ist eine Coolify-Instanz nicht erreichbar), versendet Pulse sofort eine Push-Benachrichtigung inklusive `NODE_NAME`.

---

## 4. Dual-Deployment auf Coolify (VPS + Mac mini)

### Empfohlen: Prebuilt Multi-Arch Docker Image via GHCR (0% Build-Last auf dem VPS)

Bei jedem Push auf `main` baut die GitHub Action [docker-publish.yml](.github/workflows/docker-publish.yml) automatisch ein fertiges Multi-Arch-Image (`linux/amd64` für Cloud-VPS **und** `linux/arm64` für Mac mini) unter `ghcr.io/<owner>/pulse:latest`.

1. **Neues Projekt / Ressource in Coolify anlegen:**
   - Source: **Docker Image** → `ghcr.io/<owner>/pulse` · Tag: `latest` *(alternativ `Build Pack: Dockerfile` direkt aus dem GitHub-Repo)*
   - Port: `3000`.
   - *(Hinweis bei privatem GitHub-Repo: Entweder in GitHub unter **Packages → pulse → Package settings → Change visibility** das Container-Image auf **Public** stellen — im Image sind keinerlei Secrets enthalten — oder auf dem Server einmalig `docker login ghcr.io` mit einem `read:packages`-PAT ausführen.)*
2. **Persistentes Volume konfigurieren (WICHTIG!):**
   - Unter **Storages → Persistent Storage** einen neuen Volume-Mount anlegen:
     - **Destination Path:** `/app/data`
   - Dadurch bleibt `/app/data/dashboard.db` bei Container-Rebuilds und Deployments erhalten.
3. **Environment Variables setzen:**
   - Identisch auf beiden Servern:
     - `DASHBOARD_PASSWORD` (starkes Passwort)
     - `SESSION_SECRET` (`openssl rand -hex 32`)
     - `DATABASE_PATH=/app/data/dashboard.db`
     - `TZ=Europe/Berlin`
     - `GSC_SERVICE_ACCOUNT_BASE64`
     - `COOLIFY_INSTANCES_JSON`
     - `UPTIMEROBOT_API_KEY`
     - `NTFY_URL` (optional)
   - **Unterschiedlich pro Server:**
     - Auf dem Cloud-VPS: `NODE_NAME=vps-primary`
     - Auf dem Mac mini: `NODE_NAME=mac-mini-failover`
4. **Healthcheck in Coolify aktivieren:**
   - Method: `GET`, Path: `/api/health`, Port: `3000`, Expected Return Code: `200`.

### Beispiel: Cloudflare Worker Failover-Check

Der externe Cloudflare Worker kann `GET /api/health` ohne Authentifizierung prüfen:

```javascript
const PRIMARY = 'https://ops-vps.deinedomain.tld';
const FAILOVER = 'https://ops-mac.deinedomain.tld';

async function isHealthy(origin) {
  try {
    const res = await fetch(`${origin}/api/health`, {
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const data = await res.json();
    return data.status === 'ok';
  } catch {
    return false;
  }
}
```

Antwort von `GET /api/health`:

```json
{
  "status": "ok",
  "node": "vps-primary",
  "database": "connected",
  "latencyMs": 0.14,
  "timestamp": "2026-11-27T14:00:00.000Z"
}
```

---

## Sicherheitshinweise

- `.gitignore` blockiert strikt `.env*` (ausser `.env.example`), `*.db*`, `*.sqlite*`, `/data/` sowie Service-Account-JSON-Dateien.
- Session-Cookies werden mit `HttpOnly`, `SameSite=Lax`, automatischem `Secure`-Flag bei HTTPS und HMAC-SHA256-Signatur geschützt.
- Der Docker-Container läuft als unprivilegierter Benutzer (`nextjs`, UID `1001`) mit minimalem `standalone`-Output.
