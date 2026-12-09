# AETHER — Urban Air Quality Intelligence Platform

> **Urban Air Quality Intelligence · Citizen Exposure & Civic Enforcement**
> *"From measurement to intervention — intelligence that cleans the air."*

---

## Quick Start (Local)

### Backend
```bash
cd aether/backend
pip install -r requirements.txt
cp .env.example .env   # Optional: WAQI_TOKEN, OPENAI_API_KEY, AETHER_JWT_SECRET, REDIS_URL
python -m alembic upgrade head
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
# -> http://127.0.0.1:8000   Docs: http://127.0.0.1:8000/docs
```

### Frontend
```bash
cd aether/frontend
npm install
npm run build
npm run start
# (Or `npm run dev` for hot-reload development)
# -> http://localhost:3000
```

### Docker Compose
```bash
docker compose up --build
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16 · React 19 · TypeScript · Tailwind CSS v4 · Framer Motion · Recharts · Leaflet · PWA (`sw.js`) |
| **Backend** | FastAPI · SQLAlchemy · Alembic · PyJWT (`HS256`) · SQLite (dev) / PostgreSQL (prod) · Redis (optional dev / required prod) · APScheduler |
| **AI / ML** | XGBoost · NumPy · Pandas · SciPy · scikit-learn · NetworkX · Google OR-Tools |
| **LLM** | OpenAI SDK (`gpt-4o-mini`) — falls back to deterministic template/evidence engine when key is unset |
| **CI / Security** | GitHub Actions (`ruff`, `mypy`, `pytest`, Trivy, `tsc`, `eslint`, `next build`, Playwright smoke/a11y) |

---

## Project Structure

```
ETHACK/
├── README.md                              ← Project overview & setup
├── docs/PRIVACY.md                        ← DPDP Act data handling & retention policy
├── docker-compose.yml                     ← Full-stack PostgreSQL + Redis + API + Web compose setup
├── render.yaml                            ← Render deployment blueprint
├── .github/workflows/ci.yml               ← Backend, security, frontend, and Playwright CI
├── k8s/                                   ← Kubernetes manifests & Kustomize overlays
└── aether/
    ├── backend/
    │   ├── alembic/                       # Database schema migrations
    │   ├── app/
    │   │   ├── main.py                    # FastAPI app, GZip, CORS, security headers, rate limits
    │   │   ├── config.py                  # Settings validator (enforces prod secrets)
    │   │   ├── database.py                # SQLAlchemy session & engine setup
    │   │   ├── schemas.py                 # Pydantic request/response models
    │   │   ├── i18n/                      # Advisory localization JSONs (en, bn, hi)
    │   │   ├── models/                    # SQLAlchemy ORM models (incl. AuditEvent)
    │   │   ├── api/                       # Route handlers (auth, aqi, forecast, attribution, audit, observability, ws, ...)
    │   │   ├── services/                  # Forecaster (XGBoost), attributor, agent_committee, audit, storage, ...
    │   │   └── scripts/                   # CLI bootstrap, user management & data refresh scripts
    │   ├── tests/                         # 142 pytest tests
    │   ├── requirements.txt
    │   └── Dockerfile
    └── frontend/
        ├── app/                           # Next.js App Router pages (16 built routes; legacy redirects in next.config.ts)
        │   ├── page.tsx                   # Landing page with live city AQI & ward search
        │   ├── dashboard/                 # Live GIS map, Spatial Copilot (Cmd+K), Policy Simulator & Horizon Switcher
        │   ├── citizen/                   # Citizen reports, Personal Exposure Twin, Departure Optimizer, Alerts & Advisory AI
        │   ├── analytics/                 # 72h Forecast, Ward Accountability Scorecard, Multi-City, Causal Impact & Sensor Health
        │   ├── operations/                # Enforcement Queue, SLA Escalation, OR-Tools Dispatch, AI Committee & Broadcast
        │   ├── admin/                     # Admin observability, metrics & audit log console
        │   ├── account/                   # Profile, MFA & active session management
        │   └── offline/                   # PWA offline fallback route
        ├── components/                    # AppShell, AetherMap, SpatialCopilotBar, ExposureTwinPanel, WardScorecardPanel, ...
        ├── lib/                           # Domain API modules (lib/api/), AetherContext, AuthContext, aqi-colors
        ├── tests/                         # Playwright smoke/a11y & authenticated E2E workflow scripts
        └── package.json
```

---

## Key Capabilities

| Feature | Status | Notes |
|---|---|---|
| Live GIS Choropleth Map | ✅ Live | Voronoi ward polygons, continuous India CPCB NAQI breakpoints, Haversine IDW, WAQI/CPCB station markers |
| Spatial Copilot (`⌘K`) & Horizon Switcher | ✅ Live | Natural-language map/layer commands, smooth camera fly-to, `LIVE` / `+6h..+72h` horizon pills, Cleanest 24h window |
| Live Policy Simulator | ✅ Live | Traffic, construction & industrial intervention sliders updating ward colors + avoided hospitalizations into AI Committee |
| Personal Exposure Twin (`/citizen`) | ✅ Live | Persisted home/work profile, daily inhaled PM2.5 dose, 24h best outdoor window, Departure Optimizer, OSRM clean-route comparison |
| Ward Scorecard & Proof of Clean-Up (`/analytics`) | ✅ Live | Ward SLA grades (`A–D`), clickable map deep-links, before/after AQI deltas on resolved enforcement actions |
| Operations & SLA Escalation (`/operations`) | ✅ Live | Priority queue, `>4h` SLA breach detection, escalation/reassignment, OR-Tools VRP dispatch, SHA-256 photo evidence validation |
| 72h Indicative Forecast | ✅ Live | Regularized XGBoost + weather pipeline with momentum/dispersion features & rolling validation |
| Causal Impact & Knowledge Graph | ✅ Live | Synthetic control + NetworkX graph with search, type filters, pinch-zoom & live map links |
| Auth, Security & Audit Trail | ✅ Live | `httpOnly` JWT cookies (`HS256`), CSRF, MFA, per-account/IP lockout, SHA-256 hash-chained `AuditEvent` log |
| Sentinel-5P Satellite Layer | ⚠️ Proxy | `/api/aqi/satellite` calibrated from Open-Meteo PM2.5/NO₂ with residual drift chart |
| Emergency Alert Broadcast | ⚠️ Dry-run / Twilio | `/api/enforcement/{id}/broadcast` (Twilio SMS when configured, else `NotificationLog` dry-run) |
| Backend Tests & Frontend Build | ✅ Passing | `pytest` (`142` tests passing), `tsc --noEmit`, `eslint`, `next build` (`16/16` routes) |

---

## Environment Variables (Optional in Dev, Enforced in Production)

### Backend (`aether/backend/.env`)

| Variable | Purpose |
|---|---|
| `APP_ENV` | `development`, `testing`, or `production` (production enforces `AETHER_JWT_SECRET`, `AETHER_COOKIE_SECURE=true`, explicit `ALLOWED_ORIGINS`) |
| `AETHER_JWT_SECRET` | Signing key (>= 32 chars) for `HS256` JWTs (required in production) |
| `AETHER_COOKIE_SECURE` | Must be `true` in production |
| `ALLOWED_ORIGINS` | Explicit comma-separated origins, no `*` (required in production) |
| `AETHER_TRUSTED_PROXIES` | Comma-separated proxy IPs or CIDRs allowed to set `X-Forwarded-For` |
| `AETHER_AUTH_REQUIRED` | Defaults to `true` in `.env.example`; set `false` only for local unauthenticated dev/testing |
| `DATABASE_URL` | SQLite for local dev, PostgreSQL (`postgresql+psycopg2://...`) in production |
| `REDIS_URL` | Redis connection string for multi-worker rate limiting, lockouts & JWT `jti` revocation (in-memory fallback in dev) |
| `WAQI_TOKEN` | Real-time WAQI/CPCB station feeds |
| `OPENAI_API_KEY` | Optional GPT-4o-mini executive briefings, committee synthesis & advisory chat |

### Frontend (`aether/frontend`)

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Yes (Prod)** | FastAPI backend origin (e.g. `https://aether-api.example.com`) |
| `AETHER_BACKEND_URL` | **Yes (Prod)** | Server-side Next.js rewrite destination for `/api/*` and `/uploads/*` |
| `NEXT_PUBLIC_DEFAULT_CITY` | Optional | Initial city (`Kolkata`, `Delhi`, or `Mumbai`; defaults to `Kolkata`) |
| `NEXT_PUBLIC_CARTO_API_KEY` | Optional | Carto dark basemap key; defaults to OpenStreetMap when unset |

---

## Database & Admin CLI (`aether/backend`)

```bash
cd aether/backend
alembic upgrade head
python -m app.scripts.bootstrap
python -m app.scripts.create_user --email comm@city.gov --name "Commissioner" --role commissioner
```

## Verification Commands

```bash
# Backend
cd aether/backend
python -m pytest tests/ -q

# Frontend
cd aether/frontend
npx tsc --noEmit
npm run lint
npm run build
# Optional Playwright suites (requires `npx playwright install chromium`):
npm run test:smoke
npm run test:e2e
```
