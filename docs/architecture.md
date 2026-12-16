# Architecture & Infrastructure — `fractanomics-front`

> Canonical system, runtime, cloud infrastructure, and CI/CD delivery documentation for `fractanomics-front` (synchronized under Global Rule 4).

## Overview

`fractanomics-front` is a React 19 + TypeScript + Vite + Tailwind CSS trading terminal powered by TradingView `lightweight-charts` v5 across two URL-synced views: **Market Terminal (`/`)** and **Asset Comparator (`/comparator`)**. On `/`, it renders a live 5-asset watchlist (`US500` via `^GSPC` back to 1927, `US100` via `^NDX` back to 1985, `XAUUSD`, `XAGUSD`, `BTCUSD`) and an interactive multi-decade chart across `1D` (default), `1W`, `2W`, `1M`, `2M`, `3M`, `1Y`, `2Y`, and `3Y` calendar timeframes with **Candlestick**, **Heikin Ashi (`HA`)**, and **Line** series modes, one-click **`All`** inception-to-present fitting, **Linear / Logarithmic** scale switching, client-side **SMA 20 / EMA 50 / SMA 200 / SMA 1000** overlays (`Vol`, `SMA 20`, and `SMA 200` active by default), a synced linear **Index Normalization** sub-pane (`OHLC4 / SMA(OHLC4, N)` for `50` / `200` / `1000` with a dashed `1.000` baseline, rolling log-space `±kσ` bands defaulting to `1.5σ`, adaptive corridor + outside-band breach shading, and live z-score readouts), a synced linear **MA Speed** sub-pane below Index Normalization (`SMA(OHLC4, N)[t] - SMA(OHLC4, N)[t-1]` for `50` / `200` / `1000` with a dashed `0` baseline, solid Current Speed + dashed strict `K`-bar rolling Average Speed defaulting to Match MA `K = N` with inline custom `K` override in Row 3, and `decimals + 1` signed `OhlcLegend` readout), and a complete interactive **Strategy Backtester & Live Signal Overlay (`Norm200 ±1σ`)**: portalized configuration popover/mobile sheet (`StrategyToolbarControl`) with URL-persisted parameters (`?strategy=...`), custom `lightweight-charts` primitives (`StrategyPricePrimitive` markers/clustering/SL step-lines/`+7d/+14d` guides + `StrategyNormPrimitive` crossover rings + `CohortCrosshairCard`), shared `1D` candle cache (`useCandleCache`) driving Watchlist status badges, a collapsible KPI/Buy-and-Hold/4-leg Trade Ledger panel (`StrategyPanel` + `strategyCsv.ts`), and the **Strategy Rulebook** drawer tab. On `/comparator`, a full-width workspace renders three separate, tall, synchronized relative ratio charts (`Norm 50`, `Norm 200`, `Norm 1000`, computing `Norm_N(Asset) / Norm_N(Base)` on exact UTC date intersections) with a sticky Base selector, color-coded asset toggle chips, `1Y`/`3Y`/`5Y`/`10Y`/`All` zoom presets, `Off`/`1σ`/`1.5σ`/`2σ`/`2.5σ`/`3σ` rolling log-space band selector (default `1.5σ`), `Lin`/`Log` Y-scaling, per-chart Maximize fullscreen mode, and URL-persisted state (`?base=...&assets=...&interval=...&scale=...&sync=...&sd=...`). Both views share Dark/Light theme switching, an interactive **Trading Guide (`InfoGuideDrawer`)** slide-over drawer with a **Live Snapshot** of active z-scores, MA Speed readings, breaches, and strategy states, 60-second visibility-aware live watchlist auto-refresh, and an Nginx reverse proxy (`BACKEND_URL`) routing `/api/*` directly to `fractanomics-back`.

## View 1 — Runtime & Cloud Infrastructure

```mermaid
flowchart LR
  subgraph Browser["Client Browser (SPA Runtime)"]
    App["App & Route State (src/App.tsx, useAppRoute.ts, useMarketData.ts, useTheme.ts)"]
    Cache["Shared Candle Cache & Watchlist Strategy (useCandleCache.ts, useWatchlistStrategy.ts)"]
    Chart["MarketChart & Primitives (MarketChart.tsx, bandPrimitive.ts, strategyPrimitive.ts, CohortCrosshairCard.tsx)"]
    StrategyUI["Strategy Controls, Ledger & CSV (StrategyToolbarControl.tsx, StrategyPanel.tsx, strategyCsv.ts)"]
    Comparator["ComparatorView & 3 Synced Charts (ComparatorView.tsx, ComparatorChart.tsx, useComparatorData.ts)"]
    Guide["Info & Rulebook Drawer (InfoGuideDrawer.tsx, scrollLock.ts)"]
    Indicators["Indicators, Strategy & Band Engine (indicators.ts, comparator.ts, bands.ts, strategies/*)"]
    Formatter["UTC, Chart Options & URL State (format.ts, chartOptions.ts, urlState.ts)"]
    ApiClient["API Client (src/api/client.ts, AbortController)"]
    Storage["Browser localStorage (fractanomics.theme) & History URL"]
  end

  subgraph FrontCloudRun["Google Cloud Run: fractanomics-front-cert / prod (europe-west1)"]
    Entrypoint["15-fractanomics.envsh + 20-envsubst-on-templates.sh"]
    Nginx["Unprivileged Nginx (:8080, GZip + /health + SPA /dist)"]
    ApiProxy["Nginx /api/* Reverse Proxy (SNI + Host header)"]
  end

  subgraph BackService["Backend Service"]
    BackRun["Cloud Run: fractanomics-back-cert / prod (GCS 1D Store + Live Quotes)"]
  end

  App -->|"Reads/persists theme & URL state (/ vs /comparator + ?strategy=)"| Storage
  App -->|"Computes HA, MAs, Index Norm, MA Speed & ±kσ stats"| Indicators
  App -->|"Converts UTC epochs & formats 1D-3Y / σ / speed labels"| Formatter
  App -->|"Renders Terminal Price, Norm ±kσ, MA Speed & Strategy Overlays"| Chart
  App -->|"Renders Strategy Config Popover, KPI Strip, Ledger & CSV Export"| StrategyUI
  App -->|"Renders 3 Synced Ratio + ±kσ Charts (50 / 200 / 1000)"| Comparator
  App -->|"Opens Guide / Strategy Rulebook Drawer with Live Snapshot"| Guide
  App -->|"Reads/prefetches deduplicated 1D strategy status across 5 assets"| Cache
  Cache -->|"Simulates Norm200 ±1σ closed-bar rules per asset"| Indicators
  Cache -->|"Deduplicated /api/v1/markets/{symbol}/candles?interval=1D"| ApiClient
  Comparator -->|"Computes Norm(Asset)/Norm(Base) & rolling log ±kσ"| Indicators
  Comparator -->|"Parallel cached /candles per (symbol, interval)"| ApiClient
  App -->|"60s timer: /api/v1/markets; symbol/tf/refresh via shared cache"| ApiClient
  ApiClient -->|"Same-origin HTTPS GET /api/*"| ApiProxy
  App -->|"Initial SPA (/ or /comparator) & gzipped static assets"| Nginx
  Entrypoint -->|"Renders default.conf on boot using BACKEND_URL & PORT"| Nginx
  ApiProxy -->|"HTTPS proxy_pass (BACKEND_URL + proxy_ssl_server_name on)"| BackRun
```

### System & Infrastructure Inventory

| System | Hosting / Provider | Auth / Secret Names | Guardrails / Notes | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `fractanomics-front-cert` / `fractanomics-front-prod` | Google Cloud Run (`europe-west1`, `nginxinc/nginx-unprivileged:1.27-alpine`) | Public `--allow-unauthenticated`; runtime env vars `PORT`, `BACKEND_URL`, `NGINX_ENVSUBST_FILTER` | Build-once immutable container image; scales to zero (`--min-instances=0`); bounded max instances (`3` cert / `5` prod); `gzip on` for JSON/JS/CSS; SPA `try_files` serves `/` and `/comparator` | Serves compiled SPA static assets and `/health` |
| Nginx `/api/*` Reverse Proxy | Embedded inside `fractanomics-front` container | None (uses public backend Cloud Run URL via `BACKEND_URL`) | `15-fractanomics.envsh` derives `BACKEND_HOST` and enables TLS SNI (`proxy_ssl_server_name on`), 5s connect / 30s read / 20s send timeouts, `gzip_proxied any` | Eliminates browser CORS and proxies compressed multi-decade candle JSON |
| `fractanomics-back-cert` / `fractanomics-back-prod` | Google Cloud Run (`europe-west1`) | None (V1 public market proxy) | Resolved dynamically during deploy via `gcloud run services describe` (or optional `BACKEND_CERT_URL` / `BACKEND_PROD_URL` override) | Supplies live watchlist quotes and daily-synced `1D`–`3Y` OHLCV payloads |
| Browser `localStorage` | User browser storage | None | Key `fractanomics.theme` (`dark` default, wrapped in try/catch) | Persists Light/Dark terminal theme preference |
| Browser History & URL State | User browser History API (`window.location` / `URLSearchParams`) | None | Sanitized route (`/` or `/comparator`), Comparator params (`base`, `assets`, `interval`, `scale`, `sync`, `sd`), and Terminal strategy params (`strategy`, `alloc`, `fee`, `sl`, `tstop`, `rearm`, `start`, `ledger`); defaults keep `/` clean | Preserves active view, Comparator config, and Terminal strategy configuration across reloads, Back/Forward, and shared links |

### Functionality → System Call Matrix

| Functionality / User Flow | Entry Point | Target System | When Called / Trigger | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Container boot proxy config | `15-fractanomics.envsh` ([`nginx/15-fractanomics.envsh`](../nginx/15-fractanomics.envsh)) | Nginx config template | Container startup prior to Nginx master process | Renders `/etc/nginx/conf.d/default.conf` with `PORT`, `BACKEND_URL`, and `BACKEND_HOST` |
| Container readiness probe | `/health` ([`nginx/default.conf.template`](../nginx/default.conf.template)) | Nginx static response | Cloud Run health check & post-deploy smoke test | Returns `200 {"status":"ok","service":"fractanomics-front"}` without hitting backend |
| SPA navigation & URL persistence | `useAppRoute`, `parseLocationState` & `parseTerminalStrategyParams` ([`src/hooks/useAppRoute.ts`](../src/hooks/useAppRoute.ts)) | Browser History API & Nginx SPA fallback | Header tab click (`Terminal` / `Comparator`), deep-link load, strategy/control change, browser Back/Forward | Switches between `/` and `/comparator` and syncs Comparator and Terminal strategy URL parameters |
| Watchlist & shared candle loading | `useMarketData` + `useCandleCache` -> `fetchMarkets` / `fetchCandles` ([`src/hooks/useMarketData.ts`](../src/hooks/useMarketData.ts)) | Nginx `/api/*` -> `fractanomics-back` | Initial mount, symbol/interval (`1D`–`3Y`) switch on `/`, manual refresh; 60s timer refreshes `/markets` only | Loads live quotes every 60s and deduplicates/caches full-history OHLCV snapshots per `(symbol, interval, refreshTick)` |
| Per-asset 1D Strategy Engine & Watchlist Status | `useWatchlistStrategy` -> `simulateNorm200MeanReversion` -> `WatchlistRail` ([`src/strategies/norm200MeanReversion.ts`](../src/strategies/norm200MeanReversion.ts)) | `<App />`-scoped `useCandleCache` + Browser CPU | When Terminal is active and `?strategy=norm200_1s` is enabled (initial load, refresh, or param change) | Fetches/reuses `1D` closed bars across all 5 assets with isolated per-symbol error boundaries, executes deterministic overlapping cohort simulations (`Norm200 ±1σ` + `MA Speed(200) > 20-bar MA` gate with `< -1σ` / `+1σ → < +1σ` setup invalidations, re-arm, next-open fills, intrabar SL→BE, `+7d/+14d`, time stop, Buy & Hold), and renders Watchlist status badges (including `WAIT SPEED200` / `OPEN ×N • WAIT SPEED`) |
| Strategy Configuration Popover, Auto-Snap & Drift Guard | `StrategyToolbarControl` -> `ChartToolbar` ([`src/components/StrategyToolbarControl.tsx`](../src/components/StrategyToolbarControl.tsx)) | React Portal (`document.body` `z-30`) & `useAppRoute` | Clicking Row 2 `Strategies` / `Strat:` chip, editing debounced params, switching intervals away from `1D` | Auto-snaps to `1D • Norm200 • 1σ` on activation, edits all 6 validated params via portalized popover or mobile sheet, controls overlay visibility layers, and alerts/recovers drifted views |
| Chart Strategy Overlays & Cohort Focus | `StrategyPricePrimitive`, `StrategyNormPrimitive` & `CohortCrosshairCard` ([`src/utils/strategyPrimitive.ts`](../src/utils/strategyPrimitive.ts)) | Browser Canvas (`lightweight-charts` v5) | On `1D` when strategy is enabled; crosshair hover, chart click, ledger row click, or `Esc` | Renders markers, `×N` bar clusters, initial→BE SL step-lines, `+7d/+14d` projected guides, `Norm200` crossover rings & regime badge without skewing price autoscale, plus Cohort Focus dimming and logical-range panning |
| Strategy KPIs, Buy & Hold Bench & Trade Ledger CSV | `StrategyPanel` & `buildStrategyCsv` ([`src/components/StrategyPanel.tsx`](../src/components/StrategyPanel.tsx)) | Browser DOM & Blob download | Below chart on `/` whenever a strategy is active | Displays KPI strip with Buy & Hold benchmark, inline `Alloc` edit, RFC 4180 CSV download (`[SYMBOL]_norm200_1s_trades.csv`), and collapsible hierarchical Trade Ledger (filters, sorting, 4-leg expansion, bar-flag warnings, keyboard nav) |
| Comparator multi-symbol candle cache | `useComparatorData` ([`src/hooks/useComparatorData.ts`](../src/hooks/useComparatorData.ts)) | `fetchCandles` -> Nginx `/api/*` -> `fractanomics-back` | Only when `/comparator` active: mount, `interval` switch, manual refresh, or failed-symbol retry | Fetches uncached catalog symbols concurrently via `Promise.allSettled` + `AbortController` and caches `(symbol, interval)` snapshots for instant Base swaps |
| Multi-decade multi-pane chart & indicators | `MarketChart`, `OhlcLegend`, `computeIndicators`, `computeMaSpeedAverages` & `RollingBandPrimitive` ([`src/components/MarketChart.tsx`](../src/components/MarketChart.tsx)) | Browser Canvas (`lightweight-charts` v5) | Candle update, `All` fit, `Lin`/`Log` scale, `Candles`/`HA`/`Line`, `Vol`/`SMA 20`/`EMA 50`/`SMA 200`/`SMA 1000`, `Idx Norm` (`50`/`200`/`1000`), `σ` toggle (`Off`/`1σ`–`3σ`), `MA Speed` (`50`/`200`/`1000`, `Avg: MA` / custom `K`), crosshair move | Renders pre-1970-safe `BusinessDay` price & HA candles, keeps sub-panes `1..2` (Index Normalization + MA Speed below it) locked to Linear with `1.000` / `0` dashed baselines, rolling log-space `±kσ` bands (`attachPrimitive`), solid Current + dashed strict `K`-bar Average MA Speed updated in-place without resetting zoom, and live `decimals + 1` signed speed + z-score readouts in `OhlcLegend` |
| Synchronized 3-chart Relative Index Normalization | `ComparatorView`, `ComparatorChart`, `computeComparatorData` & `RollingBandPrimitive` ([`src/components/ComparatorView.tsx`](../src/components/ComparatorView.tsx)) | Browser Canvas (`lightweight-charts` v5) | Base/asset chip toggle, `1D`–`3Y` interval, `1Y`–`All` zoom presets, `Std Dev` (`Off`/`1σ`–`3σ`), `Lin`/`Log` scale, `Sync` zoom/pan/crosshair, or Maximize | Computes `Norm(Asset, N)/Norm(Base, N)` (`50`/`200`/`1000`) on exact UTC date intersections with `1.000` baseline, adaptive rolling log-space `±kσ` bands & breach pockets (`attachPrimitive`), in-place `σ` updates, live z-score legend pills, shared whitespace timeline sync, and fullscreen mode |
| Interactive Trading Guide, Rulebook & Live Snapshot | `InfoGuideDrawer` triggered from `Header`, `ChartToolbar` (Row 2 & Row 3 `?`), `ComparatorToolbar`, `StrategyToolbarControl`, or `StrategyPanel` ([`src/components/InfoGuideDrawer.tsx`](../src/components/InfoGuideDrawer.tsx)) | Browser UI (100% client-side state; zero backend calls) | Header `Guide` click, contextual `?` buttons, or `Rulebook` CTA | Opens right-side slide-over drawer (`Esc`/backdrop dismissible with ref-counted scroll lock) displaying active chart, MA Speed, & strategy Live Snapshot plus 5 reference tabs (`Normalized Index`, `MA Speed`, `Comparator & σ Bands`, `Trading Playbook`, `Strategy Rulebook`) |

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
