## Deploy on Render (`uwais/naviG8r`)

This API is a **single Node HTTP process** (`apps/api/src/index.ts`). Render runs it well as a **Web Service** (Docker recommended).

### What you get

- Public HTTPS URL like `https://navig8r-api.onrender.com`
- `PORT` is injected by Render (the app reads `process.env.PORT`)
- Health check: `GET /health`

---

### Option A — Deploy via Render Dashboard (fastest)

1. **New → Web Service** → connect GitHub repo `uwais/naviG8r`.
2. Choose:

- **Runtime**: **Docker**
- **Root directory** (if the API lives under a subfolder): set to the folder that contains `Dockerfile`, **`packages/`**, and **`apps/api/`** (for this repo that is typically **`logistics-mvp`**).
- **Dockerfile path**: `Dockerfile` (same directory as root above).
- **Instance type**: anything that stays awake for pilots (free tier sleeps; often painful for mobile demos)

The **`Dockerfile`** installs npm dependencies **inside `apps/api`** and copies **`packages/`** (shared TypeScript imports). If you point Docker at the wrong root or omit `packages/`, the build or runtime will fail.

#### Native Node (no Docker)

If you use Render’s **Node** runtime instead of Docker:

- **Root directory**: **`apps/api`** (the only `package.json` for the API).
- **Build command**: `npm install && npx prisma generate`
- **Start command**: `node --experimental-strip-types src/index.ts`

You must still expose **`packages/core`** to the process: either deploy from a layout where `apps/api` can resolve `../../../packages/core` (same as local), or switch to Docker.

1. **Environment variables** (Service → Environment):

- `**AUTH_SECRET`**: required (min 16 chars). Generate locally:
  - `openssl rand -hex 32`
- `OTP_DEBUG=0` for real pilots (only `1` for local dev convenience)
- `OTP_RESEND_COOLDOWN_MS=30000` (default): minimum delay between newly issued codes for a phone.
- `OTP_PHONE_START_LIMIT=5` and `OTP_PHONE_START_WINDOW_MS=3600000` (defaults): max newly issued challenges per phone in the rolling window.
- `OTP_IP_START_LIMIT=30` and `OTP_IP_START_WINDOW_MS=600000` (defaults): max OTP start requests per client IP in the rolling window; verify requests are counted separately against the same numbers, only when `OTP_TRUST_PROXY=1`.
- `OTP_TRUST_PROXY=1` when deployed behind Render so API rate limits use the client IP from `X-Forwarded-For`. Forwarded headers are ignored unless this explicit setting is enabled.
- `OPS_ADMIN_PHONES` (optional, for the first platform admin): comma-separated, each number with its country code, e.g. `+91` then 10 digits or `+1` then 10 digits (`+91XXXXXXXXXX,+12025550143`). A bare 10-digit entry is ignored, and the API logs a warning at startup naming only its position in the list. The person must already have an account; their next successful phone sign-in makes them a platform admin, but only while no admin exists yet; after that, admins add staff on the admin page. Removing a number from the list later does not remove the admin: revoke on the admin page. A revoked admin stays revoked even while still listed. Someone who already uses the app for a shipper or carrier company is asked to choose a company on their next app load, as with any second membership.

These request counters live in the API process. The current Render API runs as a single instance; if it is scaled to multiple instances, move the IP counter to shared storage (for example Redis) before scaling so limits apply across instances.
- `**DATA_FILE**` (recommended for persistence):
  - If you attach a **Render Disk**, mount it (example) at `/data` and set:
    - `DATA_FILE=/data/store.json`

1. **Disk (recommended)**

- Add a **Disk**, mount path `/data`, size 1GB (plan-dependent)
- Without a disk, the JSON store is **ephemeral** on redeploys/restarts.

1. Deploy, then verify:

```bash
curl -i "https://<your-service>.onrender.com/health"
```

1. Point Flutter `ApiConfig.baseUrl` to your Render URL (**https**).

---

### Option B — Deploy via Blueprint (`render.yaml`)

1. In Render: **New → Blueprint** → select repo/branch.
2. Set `AUTH_SECRET` in the dashboard when prompted (it is `sync: false` in `render.yaml`).
3. Ensure Disk mount matches `DATA_FILE=/data/store.json` (configure in dashboard if not created by blueprint).

---

### Notes / limitations (pilot realism)

- **Cold starts / sleeping** on free/low tiers: mobile pilots will see timeouts unless you keep it warm or use a paid instance.
- **Background timer** (`setInterval` payout runner) runs inside the web process; if Render scales to multiple instances later, you’ll want a single scheduler—fine for MVP single instance.
- **Secrets**: never commit `AUTH_SECRET`; set only in Render env.

---

### Customer web (Flutter Static Site)

Render does **not** include Flutter. Use the repo build script (installs SDK, then `flutter build web`).

#### Dashboard settings

| Field | Value |
|--------|--------|
| **Service type** | Static Site |
| **Branch** | `main` |
| **Root directory** | *(repo root — folder with `scripts/` and `apps/driver_pilot/`)* |
| **Build command** | `bash scripts/render-build-customer-web.sh` |
| **Publish directory** | `apps/driver_pilot/build/web` |

**Environment variables** (Static Site → Environment):

- `API_BASE_URL` = `https://navig8r.onrender.com` (or your API URL)
- `FLUTTER_VERSION` = `3.22.3` (optional pin)
- `MAPS_API_KEY` = Google **Maps JavaScript API** key (HTTP referrer–restricted to this static site URL). Required for live tracking maps on web; build script injects it into `web/index.html`. Also passed as `--dart-define=MAPS_API_KEY` for Dart geocoding.

**Production URL:** `https://navig8r-customer.onrender.com` (Render service name may differ from the hostname; do not use `navig8r-customer-web.onrender.com` — that hostname is not assigned.)

**Google Cloud setup for web maps:** enable **Maps JavaScript API**, **Maps Static API**, and **Geocoding API** if using place search. Restrict the key to HTTP referrers such as `https://navig8r-customer.onrender.com/*` and `http://localhost:*`. Do not reuse the Android SDK key from `android/local.properties` (different restriction type).

**Local web dev with maps:**

```bash
# Key lives in apps/driver_pilot/.env.maps (gitignored) or android/local.properties
bash scripts/inject-maps-api-key.sh   # reads .env.maps automatically
cd apps/driver_pilot
flutter run -d chrome \
  --dart-define=API_BASE_URL=https://navig8r.onrender.com \
  --dart-define=MAPS_API_KEY="$MAPS_API_KEY"
```

Or export `MAPS_API_KEY` manually before `inject-maps-api-key.sh`.

First build may take **8–15 minutes** (Flutter SDK + web precache).

#### API CORS (required for hosted web)

After the static site deploys, set on the **API** service:

```
CORS_ALLOWED_ORIGINS=https://navig8r-customer.onrender.com
CUSTOMER_WEB_BASE_URL=https://navig8r-customer.onrender.com
```

Localhost origins are already allowed for dev. Redeploy the API after changing env.

#### Blueprint

`render.yaml` blueprint names the static service `navig8r-customer-web`; production is served at `https://navig8r-customer.onrender.com`.

---

### Testing a branch on alpha

1. GitHub, **Actions**, **NaviG8r Release**, **Run workflow**, pick your branch.
2. It runs the tests, builds, deploys alpha, and stops. Only a run on `main` goes on to beta and production.
3. Open `https://navig8r-customer-web-alpha.onrender.com` (driver app: add `/#/driver`). The run summary lists the test phones (from `scripts/alpha-test-accounts.json`). Alpha opens on Firebase phone sign-in, which sends a real text. To sign in as a test phone, first turn off **Use Firebase phone verification** on the sign-in screen; alpha then shows the login code on screen.

The next merge to `main` that changes code puts `main` back on alpha. Don't start a branch run while a `main` release is in its alpha step: whichever run is still checking alpha when the other deploys fails, and has to be re-run.

---

### Troubleshooting

- **Service crashes immediately**: missing/short `AUTH_SECRET` (the API exits on startup).
- **502 / connection reset**: app not listening on `PORT` / wrong host — this repo binds `0.0.0.0` and uses `PORT`.
- **`ERR_MODULE_NOT_FOUND` for `@prisma/client`** (`persistenceDb.ts`): **`npm install` did not run in `apps/api`**, or production omitted dependencies. Fix:
  - **Docker**: use this repo’s **`logistics-mvp/Dockerfile`** with root directory = folder containing `apps/api` and `packages`, **or** change your image so `RUN cd apps/api && npm install && npx prisma generate` runs before start.
  - **Heroku / Node buildpack**: set **project root** / **PROCFILE** so the build runs from **`apps/api`** (the only `package.json`), not the monorepo root with no install.
  - **`prisma` is a runtime dependency** in `apps/api/package.json` so `postinstall` → `prisma generate` works even when the host uses `npm install --omit=dev`.
- **Postgres**: set `PERSISTENCE=DB`, `DATABASE_URL`, and run migrations/schema (`npx prisma db push` once against that URL, or apply migrations in CI).
- **Static site `flutter: command not found`**: do not call `flutter` directly — use `bash scripts/render-build-customer-web.sh` as the build command.
- **Customer web tracking map grey/blank**: set `MAPS_API_KEY` on the static site (Maps JavaScript API, HTTP referrer restricted) and redeploy. For local Chrome, run `bash scripts/inject-maps-api-key.sh` after exporting the key. Check DevTools for `RefererNotAllowedMapError`.
