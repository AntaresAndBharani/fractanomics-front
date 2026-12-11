# Architecture & Infrastructure — `fractanomics-front`

> Canonical system, runtime, cloud infrastructure, and CI/CD delivery documentation for `fractanomics-front` (synchronized under Global Rule 4).

## Overview

`fractanomics-front` is a React 19 + TypeScript + Vite + Tailwind CSS trading terminal powered by TradingView `lightweight-charts` v5. It renders a live 5-asset watchlist (`US500` via `^GSPC` back to 1927, `US100` via `^NDX` back to 1985, `XAUUSD`, `XAGUSD`, `BTCUSD`) and an interactive multi-decade chart across `1D` (default), `1W`, `2W`, `1M`, `2M`, `3M`, `1Y`, `2Y`, and `3Y` calendar timeframes. The chart supports **Candlestick**, **Heikin Ashi (`HA`)**, and **Line** series modes, one-click **`All`** inception-to-present fitting, **Linear / Logarithmic** scale switching on the price pane, client-side **SMA 20 / EMA 50 / SMA 200 / SMA 1000** overlays (`Vol`, `SMA 20`, and `SMA 200` active by default), a synced linear **Index Normalization** sub-pane (`OHLC4 / SMA(OHLC4, N)` for `50` / `200` / `1000` with a dashed `1.000` baseline), Dark/Light theme switching, and 60-second visibility-aware live watchlist auto-refresh. The container builds once and uses Nginx with gzip compression and runtime template substitution (`BACKEND_URL`) to proxy `/api/*` requests directly to `fractanomics-back`.

## View 1 — Runtime & Cloud Infrastructure

```mermaid
flowchart LR
  subgraph Browser["Client Browser (SPA Runtime)"]
    App["App & State Hooks (src/App.tsx, useMarketData.ts, useTheme.ts)"]
    Chart["MarketChart (src/components/MarketChart.tsx, lightweight-charts v5 Multi-Pane)"]
    Indicators["Single-Pass Indicators (src/utils/indicators.ts: HA, SMA 20/200/1000, EMA 50, Index Norm 50/200/1000)"]
    Formatter["UTC & BusinessDay Date Formatter (src/utils/format.ts, pre-1970 safe)"]
    ApiClient["API Client (src/api/client.ts, AbortController)"]
    Storage["Browser localStorage (fractanomics.theme)"]
  end

  subgraph FrontCloudRun["Google Cloud Run: fractanomics-front-cert / prod (europe-west1)"]
    Entrypoint["15-fractanomics.envsh + 20-envsubst-on-templates.sh"]
    Nginx["Unprivileged Nginx (:8080, GZip + /health + SPA /dist)"]
    ApiProxy["Nginx /api/* Reverse Proxy (SNI + Host header)"]
  end

  subgraph BackService["Backend Service"]
    BackRun["Cloud Run: fractanomics-back-cert / prod (GCS 1D Store + Live Quotes)"]
  end

  App -->|"Reads/persists theme"| Storage
  App -->|"Computes HA, MAs & Index Norm once per dataset"| Indicators
  App -->|"Converts UTC epochs to BusinessDay & formats 1D-3Y labels"| Formatter
  App -->|"Renders Price Pane (Log/Lin, Candles/HA/Line) & synced Linear Index Norm Sub-Pane"| Chart
  App -->|"60s timer: /api/v1/markets; symbol/tf/refresh: /candles"| ApiClient
  ApiClient -->|"Same-origin HTTPS GET /api/*"| ApiProxy
  App -->|"Initial SPA & gzipped static assets"| Nginx
  Entrypoint -->|"Renders default.conf on boot using BACKEND_URL & PORT"| Nginx
  ApiProxy -->|"HTTPS proxy_pass (BACKEND_URL + proxy_ssl_server_name on)"| BackRun
```

### System & Infrastructure Inventory

| System | Hosting / Provider | Auth / Secret Names | Guardrails / Notes | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `fractanomics-front-cert` / `fractanomics-front-prod` | Google Cloud Run (`europe-west1`, `nginxinc/nginx-unprivileged:1.27-alpine`) | Public `--allow-unauthenticated`; runtime env vars `PORT`, `BACKEND_URL`, `NGINX_ENVSUBST_FILTER` | Build-once immutable container image; scales to zero (`--min-instances=0`); bounded max instances (`3` cert / `5` prod); `gzip on` for JSON/JS/CSS | Serves compiled SPA static assets and `/health` |
| Nginx `/api/*` Reverse Proxy | Embedded inside `fractanomics-front` container | None (uses public backend Cloud Run URL via `BACKEND_URL`) | `15-fractanomics.envsh` derives `BACKEND_HOST` and enables TLS SNI (`proxy_ssl_server_name on`), 5s connect / 30s read / 20s send timeouts, `gzip_proxied any` | Eliminates browser CORS and proxies compressed multi-decade candle JSON |
| `fractanomics-back-cert` / `fractanomics-back-prod` | Google Cloud Run (`europe-west1`) | None (V1 public market proxy) | Resolved dynamically during deploy via `gcloud run services describe` (or optional `BACKEND_CERT_URL` / `BACKEND_PROD_URL` override) | Supplies live watchlist quotes and daily-synced `1D`–`3Y` OHLCV payloads |
| Browser `localStorage` | User browser storage | None | Key `fractanomics.theme` (`dark` default, wrapped in try/catch) | Persists Light/Dark terminal theme preference |

### Functionality → System Call Matrix

| Functionality / User Flow | Entry Point | Target System | When Called / Trigger | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Container boot proxy config | `15-fractanomics.envsh` ([`nginx/15-fractanomics.envsh`](../nginx/15-fractanomics.envsh)) | Nginx config template | Container startup prior to Nginx master process | Renders `/etc/nginx/conf.d/default.conf` with `PORT`, `BACKEND_URL`, and `BACKEND_HOST` |
| Container readiness probe | `/health` ([`nginx/default.conf.template`](../nginx/default.conf.template)) | Nginx static response | Cloud Run health check & post-deploy smoke test | Returns `200 {"status":"ok","service":"fractanomics-front"}` without hitting backend |
| Watchlist & full-history candle loading | `useMarketData` -> `fetchMarkets` / `fetchCandles` ([`src/hooks/useMarketData.ts`](../src/hooks/useMarketData.ts)) | Nginx `/api/*` -> `fractanomics-back` | Initial mount, symbol/interval (`1D`–`3Y`) switch, manual refresh; 60s timer refreshes `/markets` only | Loads live quotes every 60s and full-history daily-to-3Y OHLCV snapshots cleanly with `AbortController` |
| Multi-decade multi-pane chart & indicators | `MarketChart`, `OhlcLegend` & `computeIndicators` ([`src/components/MarketChart.tsx`](../src/components/MarketChart.tsx)) | Browser Canvas (`lightweight-charts` v5) | Candle update, `All` fit, `Lin`/`Log` scale, `Candles`/`HA`/`Line`, `Vol`/`SMA 20`/`EMA 50`/`SMA 200`/`SMA 1000`, `Idx Norm` (`50`/`200`/`1000`), crosshair move | Renders pre-1970-safe `BusinessDay` price & HA candles, keeps Pane 1 Index Normalization locked to Linear with `1.000` dashed baseline, preserves zoom/pan across toggles, and updates OHLCV/HA/indicator legend |

## View 2 — Delivery & Dev/AI Automation Infrastructure

```mermaid
flowchart LR
  subgraph Repo["GitHub Repository (SHA-256 Git + Trunk Protection)"]
    PR["Pull Request -> main"]
    Merge["Squash Merge to main"]
    ManualProd["Manual workflow_dispatch (prod gate)"]
  end

  subgraph Workflows["GitHub Actions (actions/checkout@v7)"]
    CI["ci.yml (eslint, tsc, vitest, vite build, docker build)"]
    Preview["pr-preview.yml (--no-traffic --tag pr-N)"]
    Cleanup["pr-preview-cleanup.yml (--remove-tags pr-N)"]
    DeployCert["deploy-cert.yml (env: cert)"]
    PromoteProd["promote-prod.yml (env: prod)"]
  end

  subgraph GCP["Google Cloud Platform (europe-west1)"]
    WIF["Workload Identity Federation (github-actions / github-oidc)"]
    AR["Artifact Registry (fractanomics/fractanomics-front)"]
    BackLookup["Cloud Run Describe (fractanomics-back-cert / prod URL)"]
    RunCert["Cloud Run: fractanomics-front-cert"]
    RunProd["Cloud Run: fractanomics-front-prod"]
  end

  PR -->|"Required status check: CI"| CI
  PR -->|"Same-repo PRs only"| Preview
  PR -->|"On PR close"| Cleanup
  Merge -->|"Immutable @sha256 digest"| DeployCert
  ManualProd -->|"Zero-rebuild digest promotion"| PromoteProd
  Preview -->|"OIDC token exchange"| WIF
  DeployCert -->|"OIDC token exchange"| WIF
  PromoteProd -->|"OIDC token exchange"| WIF
  WIF -->|"Push/verify image"| AR
  Preview -->|"Resolve BACKEND_URL"| BackLookup
  DeployCert -->|"Resolve BACKEND_URL"| BackLookup
  PromoteProd -->|"Resolve BACKEND_URL"| BackLookup
  Preview -->|"Deploy tagged revision + JSON health"| RunCert
  DeployCert -->|"Deploy + update-traffic rev=100 + JSON health"| RunCert
  PromoteProd -->|"Resolve active cert rev digest + update-traffic rev=100"| RunProd
```

### Automation & Pipeline Matrix

| Workflow / Script | Trigger / Schedule | External Systems Called | Purpose |
| :--- | :--- | :--- | :--- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (`CI`) | `pull_request` (`main`), `push` (`main`), `workflow_dispatch` | GitHub Actions, npm registry (cached), local Docker build | Enforces `eslint`, `tsc --noEmit`, `vitest`, `vite build`, and multi-stage Docker build |
| [`.github/workflows/pr-preview.yml`](../.github/workflows/pr-preview.yml) | `pull_request` (`opened`, `synchronize`, `reopened`, same-repo only) | GCP WIF (`WIF_PROVIDER`, `WIF_SERVICE_ACCOUNT`), Artifact Registry (`ARTIFACT_REGISTRY_REPO`), Cloud Run (`GCP_PROJECT_ID`, `GCP_REGION`), GitHub PR Comments API | Deploys zero-traffic `--tag pr-N` preview on `fractanomics-front-cert` wired to `fractanomics-back-cert` and verifies JSON `/health` + `/api/v1/health` |
| [`.github/workflows/pr-preview-cleanup.yml`](../.github/workflows/pr-preview-cleanup.yml) | `pull_request` (`closed`, same-repo only) | GCP WIF, Cloud Run, GitHub PR Comments API | Removes `pr-N` Cloud Run traffic tag when the PR closes |
| [`.github/workflows/deploy-cert.yml`](../.github/workflows/deploy-cert.yml) | `push` (`main`), `workflow_dispatch` (env: `cert`) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-cert` & `fractanomics-front-cert` | Builds immutable `@sha256` digest, injects backend URL, deploys `cert`, routes 100% traffic (`--to-revisions`), and validates JSON `/health` + `/api/v1/health` |
| [`.github/workflows/promote-prod.yml`](../.github/workflows/promote-prod.yml) | `workflow_dispatch` (env: `prod` manual approval) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-prod`, `fractanomics-front-cert` & `fractanomics-front-prod` | Resolves the active serving (`percent > 0`) `cert` revision digest, promotes it to `prod` with zero rebuild, routes 100% traffic (`--to-revisions`), and verifies JSON health end-to-end |
