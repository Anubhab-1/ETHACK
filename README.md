# 🌫️ AETHER — Urban Air Quality Intelligence Platform

> **Urban Air Quality Intelligence Platform · GovTech & Smart City Command**
> *"From measurement to intervention — intelligence that cleans the air."*

---

## 🚀 Quick Start (Local)

### Backend
```bash
cd aether/backend
pip install -r requirements.txt
cp .env.example .env   # Optional: WAQI_TOKEN, OPENAI_API_KEY, AETHER_JWT_SECRET, REDIS_URL
python -m alembic upgrade head
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
# → http://127.0.0.1:8000   Docs: http://127.0.0.1:8000/docs
```

### Frontend
```bash
cd aether/frontend
npm install

# Recommended for 60fps / instant page transitions:
npm run build
npm run start
# (Or `npm run dev` for hot-reload development)
# → http://localhost:3000
```

### Docker (Single Compose Root)
```bash
docker compose up --build
```

---

## 🏗️ Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 16 · React 19 · TypeScript · Tailwind CSS v4 · Framer Motion · Recharts · Leaflet |
| **Backend** | FastAPI · SQLAlchemy · Alembic · PyJWT (`HS256`) · SQLite (dev) / PostgreSQL (prod) · Redis (optional dev / required prod) · APScheduler |
| **AI / ML** | XGBoost · NumPy · Pandas · SciPy · scikit-learn · NetworkX · Google OR-Tools |
| **LLM** | OpenAI SDK (`gpt-4o-mini`) — falls back to deterministic template/evidence engine without key |
| **CI / Security** | GitHub Actions (`ruff`, `mypy`, `pytest`, `Trivy v0.36.0`, `tsc`, `eslint`, `next build`) |

---

## 🗺️ Project Structure

```
ETHACK/
├── README.md                              ← Single source of truth
├── ARCHITECTURE.md                        ← System context & Mermaid data flow diagrams
├── PRIVACY.md                             ← DPDP Act data handling & retention policy
├── docker-compose.yml                     ← Single source of truth for local/staging stack
├── .github/workflows/ci.yml               ← Backend, Trivy container scan, and Frontend CI
├── k8s/                                   ← Kubernetes manifests (experimental/neo4j.yaml separated)
└── aether/
    ├── backend/
    │   ├── alembic/                       # Single Alembic schema migration path
    │   ├── app/
    │   │   ├── main.py                    # FastAPI app, GZip, CORS, security headers, rate limits
    │   │   ├── config.py                  # Fail-fast production Settings validator
    │   │   ├── database.py                # SQLAlchemy session & engine setup
    │   │   ├── schemas.py                 # Pydantic request/response models
    │   │   ├── i18n/                      # Advisory localization JSONs (en, bn, hi)
    │   │   ├── models/                    # SQLAlchemy ORM models (incl. AuditEvent) & ST-GCN stub
    │   │   ├── api/                       # Route handlers (auth, aqi, forecast, attribution, audit, ws, ...)
    │   │   ├── services/                  # Business logic (forecaster, attributor, agent_committee, audit, ...)
    │   │   └── scripts/                   # CLI bootstrap & data refresh scripts
    │   ├── tests/                         # 77 pytest tests
    │   ├── requirements.txt
    │   └── Dockerfile
    └── frontend/
        ├── app/                           # Next.js App Router pages (17 built routes)
        │   ├── page.tsx                   # 3D WebGL mission-control landing page
        │   ├── dashboard/                 # Live GIS Air Map & Ward Inspector
        │   ├── operations/                # Enforcement Queue, Visual Field Dispatch, AI Committee & Audit Trail
        │   ├── analytics/                 # 72h Forecast, Multi-City, Causal Impact & Sensor Health
        │   └── citizen/                   # Citizen Reports, Alert Signup & Multilingual Advisory AI
        ├── components/                    # AppShell, AetherMap, HeroOrb3D, DispatchRouteMap, ProvenanceBadge, ...
        ├── lib/                           # Domain API modules (lib/api/), SWR cache, wardPolygons, AetherContext
        └── package.json
```

---

## ✅ Current Build Status (as of 2026-12-07)

### Implemented Capabilities

| Feature | Status | Notes |
|---|---|---|
| Live AQI GIS Choropleth Map | ✅ Live | Clipped Voronoi ward polygons + WAQI/CPCB station markers |
| Data Provenance & Freshness | ✅ Live | `Measured Live`, `Modelled`, and `Stale` (>180m) badges across UI & API |
| 3D Mission-Control Landing | ✅ Live | `@react-three/fiber` WebGL orb + `<canvas>` PM2.5 field + `prefers-reduced-motion` |
| Responsive Mobile & Desktop Nav | ✅ Live | Persistent desktop context bar, mobile top/bottom nav, Light/Dark operational theme |
| Source Attribution (NMF/PMF) | ✅ Live | Heuristic + PMF source breakdown across 6 pollutants |
| 72h Indicative Forecast | ✅ Live | Per-city XGBoost + weather-adjusted persistence with rolling-origin backtest |
| GRAP Stage & Digital Twin | ✅ Live | Stage I–IV auto-calculation + Gaussian plume / PINN dispersion overlay |
| Causal Impact Engine | ✅ Live | Synthetic control + permutation test (returns `insufficient_data` when readings are sparse) |
| Advisory Committee | ✅ Live | Rule-based 5-perspective committee with optional OpenAI LLM decree synthesis |
| Visual Field Dispatch & Routing | ✅ Live | OR-Tools VRP with unit/shift controls, `DispatchRouteMap` polylines, Google Maps links |
| Field Inspector Evidence Capture | ✅ Live | GPS check-in, severity, photo upload (`/api/reports/upload-photo`), `evidence_collected` flow |
| Tamper-Evident Audit Trail | ✅ Live | SHA-256 hash-chained `AuditEvent` log (`GET /api/audit`, full `prev_hash` check) + draft Section 31A notice |
| Security Hardening | ✅ Live | `httpOnly` JWT cookies (`HS256`), double-submit CSRF, `bcrypt_sha256` (no 72-byte truncation), per-account + IP lockout, CIDR proxy trust |
| Multilingual Advisory (EN/HI/BN) | ✅ Live | `app/i18n/advisory.{en,bn,hi}.json` templates + OpenAI LLM when key configured |
| Knowledge Graph (NetworkX) | ✅ Live | In-memory Ward → Industry → Violation graph & PageRank polluters |
| Sentinel-5P Satellite Layer | ⚠️ Proxy | `/api/aqi/satellite` calibrated from Open-Meteo PM2.5/NO₂ |
| Emergency Alert Broadcast | ⚠️ Dry-run / Twilio | `/api/enforcement/{id}/broadcast` (Twilio SMS when configured, else `NotificationLog` dry-run) |
| Backend Quality & Tests | ✅ Passing | `pytest` (`102+` tests), PostgreSQL 18.2 blank-DB Alembic migrations |
| Frontend Build & Lint | ✅ Passing | `tsc --noEmit`, `eslint`, `npm run build` (`20/20` routes) |

---

## 🔑 Environment Variables (Optional in Dev, Enforced in Production)

| Variable | Purpose |
|---|---|
| `APP_ENV` | `development`, `testing`, or `production` (production enforces `AETHER_JWT_SECRET`, `AETHER_COOKIE_SECURE=true`, and explicit `ALLOWED_ORIGINS`) |
| `AETHER_JWT_SECRET` | Signing key (>= 32 chars) for `HS256` JWTs (required in production) |
| `AETHER_COOKIE_SECURE` | Must be `true` (not `false`) in production |
| `ALLOWED_ORIGINS` | Explicit comma-separated origins, no `*` (required in production) |
| `AETHER_TRUSTED_PROXIES` | Comma-separated proxy IPs or CIDRs (e.g. `10.0.0.0/8,172.16.0.0/12`) allowed to set `X-Forwarded-For` |
| `ADMIN_KEY` | Optional admin header key for elevated endpoints (`X-Admin-Key`) |
| `AETHER_AUTH_REQUIRED` | Defaults to `true`; set `false` only for local unauthenticated dev/testing |
| `REDIS_URL` | Optional Redis connection string for multi-worker rate limiting, lockouts, and JWT `jti` revocation (in-memory fallback when omitted) |
| `WAQI_TOKEN` | Optional real-time WAQI/CPCB station feeds |
| `OPENAI_API_KEY` | Optional GPT-4o-mini executive briefings, 5-agent decree synthesis, and advisory chat (deterministic fallback when omitted) |

Configure in `aether/backend/.env` for local development (`.env` loading is skipped when `APP_ENV=production`).

### Frontend (`aether/frontend` / Vercel)

| Variable | Required | Default / Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Yes (Prod)** | FastAPI backend origin (e.g. `https://aether-api.example.com`); also emits `<link rel="preconnect">` |
| `NEXT_PUBLIC_DEFAULT_CITY` | Optional | Initial city (`Kolkata`, `Delhi`, or `Mumbai`; defaults to `Kolkata`) |
| `NEXT_PUBLIC_CARTO_API_KEY` | Optional | Carto dark basemap key; when unset, `AetherMap` & `DispatchRouteMap` use OpenStreetMap |
| `NEXT_PUBLIC_MAP_TILE_ORIGINS` | Optional | Comma-separated tile origins for `<link rel="preconnect">`; defaults to `a/b/c.tile.openstreetmap.org` (or Carto if key set) |
| `AETHER_BACKEND_URL` | **Yes (Prod)** | Server-side Next.js rewrite destination for `/api/*` and `/uploads/*` |

### Fresh Production Database Setup (`aether/backend`)

```bash
cd aether/backend
alembic upgrade head
python -m app.scripts.bootstrap
```

`alembic upgrade head` creates the full schema on an empty PostgreSQL database, and `python -m app.scripts.bootstrap` idempotently seeds wards, stations, and regulatory documents without creating any demo accounts.

### Admin & User Management CLI (`aether/backend`)

```bash
cd aether/backend
python -m app.scripts.create_user --email comm@city.gov --name "Commissioner" --role commissioner
python -m app.scripts.set_role --email user@city.gov --role field_officer
python -m app.scripts.reset_password --email comm@city.gov
python -m app.scripts.deactivate_demo_accounts --confirm
```

---

## ☸️ Production Deployment & Observability

### 1. Docker Compose
```bash
docker compose up --build -d
docker compose ps
```

### 2. Kubernetes Manifests (`k8s/`)
- **Stateful Database**: [postgres-timescale.yaml](file:///c:/Users/anubhab%20samanta/OneDrive/Documents/Desktop/New%20folder/ETHACK/k8s/postgres-timescale.yaml)
- **Caching & Vector Store**: [redis.yaml](file:///c:/Users/anubhab%20samanta/OneDrive/Documents/Desktop/New%20folder/ETHACK/k8s/redis.yaml), [qdrant.yaml](file:///c:/Users/anubhab%20samanta/OneDrive/Documents/Desktop/New%20folder/ETHACK/k8s/qdrant.yaml) (experimental Neo4j manifest in `k8s/experimental/neo4j.yaml`)
- **Application Services**: [backend.yaml](file:///c:/Users/anubhab%20samanta/OneDrive/Documents/Desktop/New%20folder/ETHACK/k8s/backend.yaml), [frontend.yaml](file:///c:/Users/anubhab%20samanta/OneDrive/Documents/Desktop/New%20folder/ETHACK/k8s/frontend.yaml)

### 3. Observability & Request Tracing
- Every response includes `X-Request-ID` and `X-Process-Time-Ms` headers plus security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Content-Security-Policy`).
- Prometheus metrics are exposed at `GET /api/metrics`.

---

## 👥 Team

Built for the **ET AI Hackathon 2026** — Problem Statement 5: Urban Air Quality Management.

*AETHER — Because clean air is a right, not a privilege.*
