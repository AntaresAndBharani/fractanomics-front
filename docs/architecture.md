# Architecture & Infrastructure — `fractanomics-front`

> Canonical system, runtime, cloud infrastructure, and CI/CD delivery documentation for `fractanomics-front` (synchronized under Global Rule 4).

## Overview

`fractanomics-front` is a React 19 + TypeScript + Vite + Tailwind CSS trading terminal powered by TradingView `lightweight-charts` v5 across URL-synced views: **Market Terminal (`/`)**, **Portfolio Workspace (`/?view=portfolio`)**, and **Asset Comparator (`/comparator`)**. On `/`, it renders a live 5-asset watchlist (`US500` via `^GSPC` back to 1927, `US100` via `^NDX` back to 1985, `XAUUSD`, `XAGUSD`, `BTCUSD`) with pinned Portfolio summary & membership controls (`PortfolioSummaryCard`, `All/Portfolio` filter, sibling `+`/Manage toggles), an interactive multi-decade chart across `1D` (default) to `3Y` calendar timeframes (**Candlestick**, **Heikin Ashi (`HA`)**, **Line**), synced **Index Normalization (`50`/`200`/`1000`)** and **MA Speed** sub-panes with rolling log-space `±kσ` bands, and an interactive **Strategy Backtester & Live Signal Overlay (`Norm200 ±1σ`)**. In **Portfolio Workspace (`/?view=portfolio`)**, users manage per-asset strategy membership intervals (`[addedAt, removedAt]` persisted keylessly via `GET/PUT /api/v1/portfolio` with SHA-256 hashed `X-Portfolio-Key` & `If-Match`/`ETag` optimistic concurrency, auto-provisioned in `localStorage` on first mutation, plus one-time `?pair=` device pairing and JSON backup/restore), inspect **Committed-Capital Cash-Flow-Adjusted TWR %**, **Underwater Drawdown %**, and **Hybrid Live Valuation** (`1D` closed bars for signals + `/api/v1/markets` live quotes for open MTM P&L and frozen same-day exits) on a 2-pane `lightweight-charts` canvas (`PortfolioPerformanceChart`), and drill into **Active Membership**, **Closed History**, and **Execution Lots** tabs with RFC-4180 CSV export. On `/comparator`, three synchronized relative ratio charts compare normalized ratios across the Core 5 universe. All views share Dark/Light theme switching, an interactive **Trading Guide (`InfoGuideDrawer`)**, 60-second visibility-aware live quote polling, and Nginx reverse proxying (`BACKEND_URL`) over `/api/*`.

## View 1 — Runtime & Cloud Infrastructure

```mermaid
flowchart LR
  subgraph Browser["Client Browser (SPA Runtime)"]
    App["App & Route State (src/App.tsx, useAppRoute.ts, useMarketData.ts, useTheme.ts)"]
    Cache["Shared Candle Cache & Strategy/Portfolio Hooks (useCandleCache.ts, useWatchlistStrategy.ts, usePortfolioSimulation.ts)"]
    PortfolioSync["Keyless Portfolio Sync (usePortfolioSync.ts, portfolioCsv.ts)"]
    Chart["MarketChart & Primitives (MarketChart.tsx, bandPrimitive.ts, strategyPrimitive.ts, CohortCrosshairCard.tsx)"]
    PortfolioUI["Portfolio Workspace & Modals (PortfolioWorkspaceView.tsx, PortfolioPerformanceChart.tsx, PortfolioMembershipDialog.tsx, PortfolioPairModal.tsx)"]
    StrategyUI["Strategy Controls, Ledger & CSV (StrategyToolbarControl.tsx, StrategyPanel.tsx, strategyCsv.ts)"]
    Comparator["ComparatorView & 3 Synced Charts (ComparatorView.tsx, ComparatorChart.tsx, useComparatorData.ts)"]
    Guide["Info & Rulebook Drawer (InfoGuideDrawer.tsx, scrollLock.ts)"]
    Indicators["Indicators, Strategy & Portfolio Engine (indicators.ts, comparator.ts, bands.ts, strategies/*, portfolioEngine.ts)"]
    Formatter["UTC, Chart Options & URL State (format.ts, chartOptions.ts, urlState.ts)"]
    ApiClient["API Client (src/api/client.ts, AbortController)"]
    Storage["Browser localStorage (fractanomics.theme, fractanomics.portfolio.key) & History URL"]
  end

  subgraph FrontCloudRun["Google Cloud Run: fractanomics-front-cert / prod (europe-west1)"]
    Entrypoint["15-fractanomics.envsh + 20-envsubst-on-templates.sh"]
    Nginx["Unprivileged Nginx (:8080, GZip + /health + SPA /dist)"]
    ApiProxy["Nginx /api/* Reverse Proxy (SNI + Host header, forwards X-Portfolio-Key & If-Match)"]
  end

  subgraph BackService["Backend Service"]
    BackRun["Cloud Run: fractanomics-back-cert / prod (GCS 1D Store + Portfolio CAS JSON + Live Quotes)"]
  end

  App -->|"Reads/persists theme & URL state (/ vs /?view=portfolio vs /comparator)"| Storage
  App -->|"Computes HA, MAs, Index Norm, MA Speed & ±kσ stats"| Indicators
  App -->|"Converts UTC epochs & formats 1D-3Y / σ / speed / P&L labels"| Formatter
  App -->|"Renders Terminal Price, Norm ±kσ, MA Speed & Strategy Overlays"| Chart
  App -->|"Renders Portfolio KPIs, 2-Pane TWR/DD Chart, Tabs & Modals"| PortfolioUI
  App -->|"Reads/mutates CAS Portfolio intervals & device key"| PortfolioSync
  PortfolioSync -->|"Reads/stores fractanomics.portfolio.key & strips ?pair="| Storage
  PortfolioSync -->|"GET/PUT /api/v1/portfolio (X-Portfolio-Key + If-Match)"| ApiClient
  App -->|"Renders Strategy Config Popover, KPI Strip, Ledger & CSV Export"| StrategyUI
  App -->|"Renders 3 Synced Ratio + ±kσ Charts (50 / 200 / 1000)"| Comparator
  App -->|"Opens Guide / Strategy Rulebook Drawer with Live Snapshot"| Guide
  App -->|"Deduplicates 1D history across Watchlist Strategy & Portfolio"| Cache
  Cache -->|"Simulates Norm200 ±1σ closed-bar & windowed intervals"| Indicators
  Cache -->|"Deduplicated /api/v1/markets/{symbol}/candles?interval=1D"| ApiClient
  Comparator -->|"Computes Norm(Asset)/Norm(Base) & rolling log ±kσ"| Indicators
  Comparator -->|"Parallel cached /candles per (symbol, interval)"| ApiClient
  App -->|"60s timer: /api/v1/markets; symbol/tf/refresh via shared cache"| ApiClient
  ApiClient -->|"Same-origin HTTPS GET/PUT /api/*"| ApiProxy
  App -->|"Initial SPA (/ or /comparator) & gzipped static assets"| Nginx
  Entrypoint -->|"Renders default.conf on boot using BACKEND_URL & PORT"| Nginx
  ApiProxy -->|"HTTPS proxy_pass (BACKEND_URL + proxy_ssl_server_name on)"| BackRun
```

### System & Infrastructure Inventory

| System | Hosting / Provider | Auth / Secret Names | Guardrails / Notes | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `fractanomics-front-cert` / `fractanomics-front-prod` | Google Cloud Run (`europe-west1`, `nginxinc/nginx-unprivileged:1.27-alpine`) | Public `--allow-unauthenticated`; runtime env vars `PORT`, `BACKEND_URL`, `NGINX_ENVSUBST_FILTER` | Build-once immutable container image; scales to zero (`--min-instances=0`); bounded max instances (`3` cert / `5` prod); `gzip on` for JSON/JS/CSS; SPA `try_files` serves `/`, `/?view=portfolio`, and `/comparator` | Serves compiled SPA static assets and `/health` |
| Nginx `/api/*` Reverse Proxy | Embedded inside `fractanomics-front` container | Forwards client headers (`X-Portfolio-Key`, `If-Match`) and exposes `ETag` to same-origin SPA | `15-fractanomics.envsh` derives `BACKEND_HOST` and enables TLS SNI (`proxy_ssl_server_name on`), 5s connect / 30s read / 20s send timeouts, `gzip_proxied any` | Eliminates browser CORS and proxies compressed market candles and portfolio CAS JSON |
| `fractanomics-back-cert` / `fractanomics-back-prod` | Google Cloud Run (`europe-west1`) | Client-held `X-Portfolio-Key` workspace secret (256-bit base64url, hashed server-side); public market routes | Resolved dynamically during deploy via `gcloud run services describe` (or optional `BACKEND_CERT_URL` / `BACKEND_PROD_URL` override) | Supplies live watchlist quotes, daily-synced `1D`–`3Y` OHLCV snapshots, and CAS portfolio persistence |
| Browser `localStorage` | User browser storage | Client-only keys `fractanomics.theme`, `fractanomics.portfolio.key` | Wrapped in `try/catch`; portfolio key is lazily provisioned on first interval mutation (zero remote calls before user edits) | Persists Light/Dark terminal theme and workspace sync key |
| Browser History & URL State | User browser History API (`window.location` / `URLSearchParams`) | Strips transient `?pair=<key>` immediately after `localStorage` import | Sanitized route (`/` or `/comparator`), Terminal pane (`view=portfolio`), Comparator params (`base`, `assets`, `interval`, `scale`, `sync`, `sd`), and Terminal strategy params (`strategy`, `alloc`, `fee`, `sl`, `tstop`, `rearm`, `start`, `ledger`); defaults keep `/` clean | Preserves active view, Comparator config, Portfolio view, and Terminal strategy config across reloads and navigation |

### Functionality → System Call Matrix

| Functionality / User Flow | Entry Point | Target System | When Called / Trigger | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Container boot proxy config | `15-fractanomics.envsh` ([`nginx/15-fractanomics.envsh`](../nginx/15-fractanomics.envsh)) | Nginx config template | Container startup prior to Nginx master process | Renders `/etc/nginx/conf.d/default.conf` with `PORT`, `BACKEND_URL`, and `BACKEND_HOST` |
| Container readiness probe | `/health` ([`nginx/default.conf.template`](../nginx/default.conf.template)) | Nginx static response | Cloud Run health check & post-deploy smoke test | Returns `200 {"status":"ok","service":"fractanomics-front"}` without hitting backend |
| SPA navigation, Portfolio toggle & URL pairing | `useAppRoute`, `parseTerminalPaneMode` & `extractAndStripPairFromUrl` ([`src/hooks/useAppRoute.ts`](../src/hooks/useAppRoute.ts)) | Browser History API & Nginx SPA fallback | Header tab click, Watchlist `PortfolioSummaryCard`, `Alt+P`, `?view=portfolio`, or one-time `?pair=` load | Switches between Chart, `/?view=portfolio`, and `/comparator`, and strips `?pair=` cleanly after importing key |
| Keyless Portfolio Sync & Conflict Recovery | `usePortfolioSync` -> `fetchPortfolio` / `savePortfolio` ([`src/hooks/usePortfolioSync.ts`](../src/hooks/usePortfolioSync.ts)) | `localStorage` + Nginx `/api/v1/portfolio` -> `fractanomics-back` | Initial mount (only if key saved), Add/Manage/Liquidate/Delete mutations, JSON Restore, or `409` conflict recovery | Provisions 256-bit workspace key lazily on first mutation and serializes CAS `If-Match`/`ETag` saves with conflict Reload/Overwrite recovery |
| Multi-Asset Portfolio Accounting & 2-Pane TWR Chart | `usePortfolioSimulation` -> `computePortfolioAnalytics` -> `PortfolioWorkspaceView` / `PortfolioPerformanceChart` ([`src/utils/portfolioEngine.ts`](../src/utils/portfolioEngine.ts)) | Shared `useCandleCache` (`1D`), `instruments` quotes, Browser Canvas (`lightweight-charts` v5) | Portfolio view mount, interval mutation, manual refresh, or 60s market poll | Deduplicates `1D` warmup indicators per symbol, runs windowed `[addedAt, removedAt]` simulations with frozen same-day `exitPriceOverride` / historical close liquidation, applies hybrid live quote valuation & weekend forward-fill, and plots 2-pane TWR %/Net P&L + Underwater DD %/Deployed `$` |
| Portfolio Membership Dialog, Pairing Modal & CSV/JSON | `PortfolioMembershipDialog`, `PortfolioPairModal`, `portfolioCsv.ts` ([`src/components/PortfolioMembershipDialog.tsx`](../src/components/PortfolioMembershipDialog.tsx)) | React Portals (`document.body` `z-30`) & Browser Blob downloads | Clicking Watchlist `+`/Manage buttons, quick-add chips, Export CSV, or Sync/Pair chip | Validates non-overlapping backdated start dates and per-asset `norm200_1s` params, previews same-day live liquidation vs 1D closes, exports tab CSVs / JSON backups, and pairs keys |
| Watchlist & shared candle loading | `useMarketData` + `useCandleCache` -> `fetchMarkets` / `fetchCandles` ([`src/hooks/useMarketData.ts`](../src/hooks/useMarketData.ts)) | Nginx `/api/*` -> `fractanomics-back` | Initial mount, symbol/interval (`1D`–`3Y`) switch on `/`, manual refresh; 60s timer refreshes `/markets` only | Loads live quotes every 60s and deduplicates/caches full-history OHLCV snapshots per `(symbol, interval, refreshTick)` |
| Per-asset 1D Strategy Engine & Watchlist Status | `useWatchlistStrategy` -> `simulateNorm200MeanReversion` -> `WatchlistRail` ([`src/strategies/norm200MeanReversion.ts`](../src/strategies/norm200MeanReversion.ts)) | `<App />`-scoped `useCandleCache` + Browser CPU | When Terminal is active and `?strategy=norm200_1s` is enabled (initial load, refresh, or param change) | Fetches/reuses `1D` closed bars across all 5 assets with isolated per-symbol error boundaries, executes deterministic overlapping cohort simulations (`Norm200 ±1σ` + `MA Speed(200) > 20-bar MA` gate with `< -1σ` / `+1σ → < +1σ` setup invalidations, re-arm, next-open fills, intrabar SL→BE, `+7d/+14d`, time stop, Buy & Hold), and renders Watchlist status badges |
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
