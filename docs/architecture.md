# Architecture & Infrastructure — `fractanomics-front`

> Canonical system, runtime, cloud infrastructure, and CI/CD delivery documentation for `fractanomics-front` (synchronized under Global Rule 4).

## Overview

`fractanomics-front` is a React 19 + TypeScript + Vite + Tailwind CSS trading terminal powered by TradingView `lightweight-charts` v5 across **session-gated** URL-synced views: **Market Terminal (`/`)**, **Recent Entries (`/entries`)**, **Portfolio Workspace (`/?view=portfolio`)**, **Strategy Stats (`/?view=watchlist-stats` and `/?view=watchlist-stats&scope=...`)**, **Asset Comparator (`/comparator`)**, and **IBKR Account (`/ibkr`)**, plus the unauthenticated **Sign In (`/login`)** screen. On boot, `useAuth` calls `GET /api/v1/auth/me` before mounting any market or portfolio hooks; unauthenticated requests redirect to `/login?returnTo=<safe-relative-path>`, and mid-session `401` responses trigger re-authentication. Signed-in users get a Header `AccountMenu` (desktop username pill, mobile `44×44` icon button) with **IBKR Account**, **Change password** (`ChangePasswordModal`), **Sign out**, and **Sign out of all devices** (clearing user-scoped `localStorage` keys — including IBKR display preferences — and `IndexedDB` `fractanomics-cache-v1`). Portfolio Workspace & watchlists sync automatically to the signed-in account via HttpOnly session cookies (`GET/PUT /api/v1/portfolio` with `If-Match`/`ETag` CAS) with one-time automatic migration (`POST /api/v1/portfolio/import-legacy`) if a legacy `fractanomics.portfolio.key` exists in `localStorage`. On `/ibkr`, users connect read-only IBKR Flex Web Service v3 credentials (or upload Activity Flex XML directly) to inspect real positions, cash/FX, trades, dividends/flows, and a `lightweight-charts` v5 NAV equity curve with optional live intraday quote overlay, while auto-populating a read-only virtual **`IBKR Holdings`** watchlist and subtle `IBKR` held badges across the Watchlist Rail, Terminal Chart header, and Recent Entries. On `/`, it renders **110 core instruments** plus **1,538 deduplicated curated constituent stocks** across 12 headline indices alongside keyless live search, modular `WatchlistRail`, two-tier **`strategyCache`**, **Recent Entries (`/entries`)**, **Watchlist & Market Strategy Stats**, and **Asset Comparator (`/comparator`)**.

## View 1 — Runtime & Cloud Infrastructure

```mermaid
flowchart LR
  subgraph Browser["Client Browser (SPA Runtime)"]
    AuthGate["Auth Gate & Screens (App.tsx, useAuth.ts, AuthLayout.tsx, LoginView.tsx, AccountMenu.tsx, ChangePasswordModal.tsx)"]
    App["AuthenticatedApp & Route State (src/App.tsx, useAppRoute.ts, useMarketData.ts, useTheme.ts)"]
    Pins["Multi-Watchlists & Custom Symbols (usePinnedWatchlist.ts, WatchlistStarPopover.tsx, WatchlistManagerModal.tsx)"]
    Cache["Shared Candle & Strategy Cache (useCandleCache.ts, strategyCache.ts, useWatchlistStrategy.ts, useWatchlistStatsSimulation.ts, usePortfolioSimulation.ts)"]
    PortfolioSync["Account-Owned Workspace & Portfolio Sync (usePortfolioSync.ts, portfolioCsv.ts)"]
    IbkrUI["IBKR Account & Flex Setup (useIbkrAccount.ts, IbkrAccountView.tsx, IbkrNavChart.tsx, IbkrConnectionModal.tsx, ibkrCsv.ts)"]
    Chart["MarketChart & Primitives (MarketChart.tsx, bandPrimitive.ts, strategyPrimitive.ts, CohortCrosshairCard.tsx)"]
    PortfolioUI["Portfolio Workspace & Modals (PortfolioWorkspaceView.tsx, PortfolioPerformanceChart.tsx, PortfolioMembershipDialog.tsx)"]
    WatchlistStatsUI["Watchlist & Market Strategy Stats (WatchlistStrategyStatsView.tsx, BuyHoldHorizonsSection.tsx, BuyHoldHorizonsChartView.tsx, BuyHoldHorizonSheet.tsx, useBuyHoldHorizons.ts, watchlistStatsCsv.ts, buyHoldHorizonsCsv.ts)"]
    RecentEntriesUI["Recent Strategy Entries (RecentEntriesView.tsx, RecentEntriesColumnFilters.tsx, recentEntriesFilters.ts, useRecentEntries.ts, recentEntriesCsv.ts, marketCap.ts)"]
    StrategyUI["Strategy Controls, KPI Modal, Ledger & CSV (StrategyToolbarControl.tsx, StrategyPanel.tsx, StrategyKpiDetailModal.tsx, BuyHoldProfitDetailModal.tsx, BuyHoldProfitChart.tsx, buyHoldProfitAnalytics.ts, strategyCsv.ts)"]
    Comparator["ComparatorView, Picker & 3 Synced Charts (ComparatorView.tsx, ComparatorToolbar.tsx, AssetPickerPopover.tsx, ComparatorChart.tsx, useComparatorData.ts)"]
    Guide["Info & Rulebook Drawer (InfoGuideDrawer.tsx, scrollLock.ts)"]
    MobileShell["Mobile Shell below 768px (useIsMobile.ts, Header.tsx compact mode, MobileBottomNav.tsx, MobileWatchlistSheet.tsx, ChartControlsSheet.tsx)"]
    Indicators["Indicators, Strategy & Portfolio Engine (indicators.ts, comparator.ts, bands.ts, strategies/*, portfolioEngine.ts, watchlistStatsEngine.ts)"]
    Formatter["UTC, Multi-Currency & URL State (format.ts, chartOptions.ts, urlState.ts)"]
    ApiClient["API Client (src/api/client.ts, Cookie Auth + 401 Handler, AbortController, NDJSON & Bundle Codec)"]
    Storage["Browser localStorage (theme, legacy portfolio.key, watchlists, watchlist.*, sidebar.state, horizons.viewMode, ibkr.*), IndexedDB (fractanomics-cache-v1) & History URL"]
  end

  subgraph FrontCloudRun["Google Cloud Run: fractanomics-front-cert / prod (europe-west1)"]
    Entrypoint["15-fractanomics.envsh + 20-envsubst-on-templates.sh"]
    Nginx["Unprivileged Nginx (:8080, GZip + /health + SPA /dist + CSP/security headers)"]
    ApiProxy["Nginx /api/* Reverse Proxy (Cookie pass-through, unbuffered /stream 180s, /ibkr/connection & /ibkr/sync 90s, /ibkr/import-xml 10m + SNI + Host)"]
  end

  subgraph BackService["Backend Service"]
    BackRun["Cloud Run: fractanomics-back-cert / prod (Session Auth APIs, Gated Catalog/Quotes/Candles/Bundles/Streams, Account Portfolio CAS JSON, IBKR Flex v3 & XML Import)"]
  end

  AuthGate -->|"GET /api/v1/auth/me, POST login/logout/logout-all/change-password"| ApiClient
  AuthGate -->|"Mounts AuthenticatedApp strictly when authenticated"| App
  AuthGate -->|"Clears user caches & IndexedDB on sign out"| Storage
  App -->|"Reads/persists theme & URL state"| Storage
  App -->|"Renders /ibkr dashboard, NAV chart, 4 tabs, Flex setup & XML upload"| IbkrUI
  IbkrUI -->|"GET/PUT/DELETE /api/v1/ibkr/* & POST sync/import-xml"| ApiClient
  IbkrUI -->|"Persists liveOverlay & maskIds prefs"| Storage
  IbkrUI -.->|"Provides virtual read-only IBKR Holdings watchlist & held badges"| App
  App -->|"Renders pooled 8-KPI stats, Multi-Horizon B&H Profit, cache pill, sortable table & CSV exports"| WatchlistStatsUI
  WatchlistStatsUI -->|"POST /api/v1/strategies/buy-hold-horizons/stream (NDJSON)"| ApiClient
  App -->|"Renders 4 KPI window cards, freshness pill, Market Cap/Top % index filters, unified table with Index column & Level-2 multichoice column filters, pagination & CSV export"| RecentEntriesUI
  RecentEntriesUI -->|"GET /api/v1/strategies/recent-entries (fallback: POST .../stream)"| ApiClient
  App -->|"Manages watchlists (max 20x1000 + live rules), 1-click toggle & [⋯] picker"| Pins
  Pins -->|"Persists watchlists, activeId, mirrored pinned & custom"| Storage
  App -->|"Computes HA, MAs, Index Norm, MA Speed & ±kσ stats"| Indicators
  App -->|"Converts UTC epochs & formats native currencies / 1D-3Y / P&L labels"| Formatter
  App -->|"Renders Terminal Price, Currency Badge, Norm ±kσ, MA Speed & Strategy Overlays"| Chart
  App -->|"Renders Nominal FX-Hedged Portfolio KPIs, 2-Pane TWR/DD Chart & Modals"| PortfolioUI
  App -->|"Reads/mutates account-owned CAS Portfolio intervals & workspace prefs"| PortfolioSync
  PortfolioSync -->|"One-time legacy key read/clear & ?pair= strip"| Storage
  PortfolioSync -->|"GET/PUT /api/v1/portfolio & POST /api/v1/portfolio/import-legacy"| ApiClient
  App -->|"Renders Strategy Config Popover, KPI Strip, Buy & Hold Modal/Chart, Ledger & CSV Export"| StrategyUI
  App -->|"Renders 3 Synced Ratio Charts (max 8 lines), Watchlist/Category Presets & AssetPickerPopover"| Comparator
  Comparator -->|"Debounced search & live asset lookup (/api/v1/markets/search)"| ApiClient
  App -->|"Opens Guide / Strategy Rulebook Drawer with Live Snapshot"| Guide
  App -->|"Below 768px swaps inline sidebar for compact header trigger, bottom nav & watchlist sheet"| MobileShell
  MobileShell -->|"Navigates existing URL routes"| Storage
  App -->|"Deduplicates 1D history & stat summaries across Stats, Sidebar & Portfolio"| Cache
  Cache -->|"Persists/reads stat_summaries & compact candles_1d"| Storage
  Cache -->|"Simulates Norm200 ±1σ closed-bar & windowed intervals"| Indicators
  Cache -->|"GET /api/v1/markets/candles/bundle?scope=..."| ApiClient
  Comparator -->|"Computes Norm(Asset)/Norm(Base) & rolling log ±kσ"| Indicators
  Comparator -->|"Lazy cached /candles for [base, ...selected]"| ApiClient
  App -->|"Boot catalog (/markets/catalog) & scoped 60s quotes (/markets?symbols=...)"| ApiClient
  ApiClient -->|"Same-origin HTTPS GET/POST/PUT/DELETE /api/* (HttpOnly cookies)"| ApiProxy
  App -->|"Initial SPA (/, /login, /entries, /comparator, /ibkr)"| Nginx
  Entrypoint -->|"Renders default.conf on boot using BACKEND_URL & PORT"| Nginx
  ApiProxy -->|"HTTPS proxy_pass (BACKEND_URL + proxy_ssl_server_name on)"| BackRun
```

### System & Infrastructure Inventory

| System | Hosting / Provider | Auth / Secret Names | Guardrails / Notes | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `fractanomics-front-cert` / `fractanomics-front-prod` | Google Cloud Run (`europe-west1`, `nginxinc/nginx-unprivileged:1.27-alpine`) | Public `--allow-unauthenticated` (SPA gates workspace behind backend session auth); runtime env vars `PORT`, `BACKEND_URL`, `NGINX_ENVSUBST_FILTER` | Build-once immutable container image; scales to zero (`--min-instances=0`); bounded max instances (`3` cert / `5` prod); `gzip on` for JSON/JS/CSS; SPA `try_files` serves `/`, `/login`, `/entries`, `/?view=portfolio`, `/?view=watchlist-stats`, `/comparator`, and `/ibkr` | Serves compiled SPA static assets and `/health` |
| Nginx `/api/*` Reverse Proxy | Embedded inside `fractanomics-front` container | Same-origin `Cookie`/`Set-Cookie` pass-through (HttpOnly `__Host-fractanomics_session`), `If-Match`, and legacy `X-Portfolio-Key` on one-time import; exposes `ETag` | `15-fractanomics.envsh` derives `BACKEND_HOST` and enables TLS SNI; unbuffered `= /api/v1/strategies/*/stream` (`180s` read timeout); `= /api/v1/ibkr/connection` & `= /api/v1/ibkr/sync` (`90s` read timeout); `= /api/v1/ibkr/import-xml` (`client_max_body_size 10m`, `60s` read timeout); default `/api/` keeps `5s/30s/20s` timeouts; `X-Forwarded-Proto` preserves upstream `https`; `Referrer-Policy: no-referrer` | Eliminates browser CORS and proxies auth, market, bundle, stream, portfolio, and IBKR requests |
| `fractanomics-back-cert` / `fractanomics-back-prod` | Google Cloud Run (`europe-west1`) | Backend-enforced HttpOnly session cookie (`__Host-fractanomics_session` in cert/prod) on all market/strategy/portfolio/IBKR routes | Resolved dynamically during deploy via `gcloud run services describe` | Supplies auth APIs, gated catalog/search/quotes/candles/bundles/streams, account-owned CAS portfolio persistence, and IBKR Flex v3 / XML import |
| Browser `localStorage` | User browser storage | Client-only keys `fractanomics.theme`, legacy `fractanomics.portfolio.key` (cleared after one-time import or sign out), `fractanomics.watchlists`, `fractanomics.watchlist.*`, `fractanomics.sidebar.state`, `fractanomics.horizons.viewMode`, `fractanomics.ibkr.liveOverlay`, `fractanomics.ibkr.maskIds` | Zero auth or IBKR Flex tokens stored in `localStorage` or `sessionStorage`; `clearUserLocalCaches()` clears user-scoped keys on sign out | Persists UI preferences and supports one-time legacy portfolio migration |
| Browser `IndexedDB` (`fractanomics-cache-v1`, schema v2) | User browser storage | None (client-only cache; deleted on Sign Out / Sign Out All) | Stores `stat_summaries` (cap `6,000`), compact `candles_1d` (cap `2,000`), and `recent_entries` (cap `8`); invalidates at `02:00 UTC` cutoff with stale-while-revalidate for Recent Entries | Persists strategy stats summaries, compact `1D` candles, and precomputed Recent Entries snapshots for signed-in session |
| Browser History & URL State | User browser History API (`window.location` / `URLSearchParams`) | Strips `?pair=` on legacy migration; sanitizes `returnTo` to relative paths only (rejects `/login` and legacy `/forgot-password`, `/reset-password`) | Prevents open redirects | Preserves active view, deep-link `returnTo`, and strategy/comparator params |

### Functionality → System Call Matrix

| Functionality / User Flow | Entry Point | Target System | When Called / Trigger | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Container boot proxy config | `15-fractanomics.envsh` ([`nginx/15-fractanomics.envsh`](../nginx/15-fractanomics.envsh)) | Nginx config template | Container startup prior to Nginx master process | Renders `/etc/nginx/conf.d/default.conf` with `PORT`, `BACKEND_URL`, and `BACKEND_HOST` |
| Container readiness probe | `/health` ([`nginx/default.conf.template`](../nginx/default.conf.template)) | Nginx static response | Cloud Run health check & post-deploy smoke test | Returns `200 {"status":"ok","service":"fractanomics-front"}` without hitting backend |
| HTTP security response headers | [`nginx/security-headers.conf`](../nginx/security-headers.conf) | Every Nginx response | Included at `server` level and re-included in locations with `add_header`; guarded by `src/test/nginxSecurityHeaders.test.ts` | Strict same-origin CSP, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `COOP: same-origin` |
| Portal session gate & login screen | `App` + `useAuth` + `LoginView` ([`src/App.tsx`](../src/App.tsx), [`src/hooks/useAuth.ts`](../src/hooks/useAuth.ts)) | Nginx `/api/v1/auth/*` -> `fractanomics-back`, History API | Initial load (`/api/v1/auth/me`), `/login`, or mid-session `401` | Gates all market/portfolio/IBKR hooks behind valid session and returns to sanitized `returnTo` |
| Header account menu & change password | `AccountMenu` + `ChangePasswordModal` ([`src/components/AccountMenu.tsx`](../src/components/AccountMenu.tsx), [`src/components/ChangePasswordModal.tsx`](../src/components/ChangePasswordModal.tsx)) | Nginx `/api/v1/auth/{change-password,logout,logout-all}` -> `fractanomics-back` & `clearUserLocalCaches` | Desktop username pill or mobile `44×44` account button in `Header` | Opens `/ibkr`, updates password (revoking other devices), signs out, or signs out of all devices and wipes user-scoped caches |
| SPA navigation & deep-link routing | `useAppRoute`, `parseAuthRoute`, `sanitizeReturnTo` ([`src/hooks/useAppRoute.ts`](../src/hooks/useAppRoute.ts), [`src/utils/urlState.ts`](../src/utils/urlState.ts)) | Browser History API & Nginx SPA fallback | Tab clicks, bottom nav, `Alt+P`, auth redirects | Switches between `/`, `/entries`, `/?view=portfolio`, `/?view=watchlist-stats`, `/comparator`, `/ibkr`, and `/login` |
| IBKR Account Dashboard & Flex Setup (`/ibkr`) | `IbkrAccountView`, `IbkrNavChart`, `IbkrConnectionModal`, `useIbkrAccount`, `ibkrCsv` ([`src/components/IbkrAccountView.tsx`](../src/components/IbkrAccountView.tsx), [`src/hooks/useIbkrAccount.ts`](../src/hooks/useIbkrAccount.ts)) | Nginx `/api/v1/ibkr/*` -> `fractanomics-back` & `localStorage` prefs | Authenticated mount (status/snapshot), `/ibkr` nav, Sync Now, Upload XML, Export CSV | Displays real IBKR holdings, cash/FX, trades, dividends/flows, NAV curve (`lightweight-charts` v5), live intraday quote overlay toggle, read-only `IBKR Holdings` watchlist, and subtle `IBKR` badges |
| Recent Strategy Entries Scanner (`/entries`) | `RecentEntriesView` + `RecentEntriesColumnFilters` + `recentEntriesFilters` + `useRecentEntries` + `recentEntriesCache` + `marketCap` ([`src/components/RecentEntriesView.tsx`](../src/components/RecentEntriesView.tsx), [`src/components/RecentEntriesColumnFilters.tsx`](../src/components/RecentEntriesColumnFilters.tsx), [`src/utils/recentEntriesFilters.ts`](../src/utils/recentEntriesFilters.ts), [`src/utils/recentEntriesCache.ts`](../src/utils/recentEntriesCache.ts), [`src/utils/marketCap.ts`](../src/utils/marketCap.ts)) | RAM + IndexedDB `recent_entries` (versioned by registered strategy IDs) + `GET /api/v1/strategies/recent-entries` (fallback: `POST .../stream`) | Navigating to `/entries`, Refresh, Level-1 & Level-2 column filters, pagination, Export CSV | Instantly retrieves precomputed curated snapshot with freshness pill and stale-while-revalidate, USD-equivalent Market Cap sort/tiers, Top 1/3/5/10/25% index-tier filter, unified table with `IBKR` held badges and sortable **IBKR Value** column, distinct Strategy pills (`Norm200 1σ`, `HA MA 1M`) + **`Both`** confluence badges on desktop & mobile cards, collapsible Level-2 multichoice column filters (incl. upgraded **Strategy** filter with `Both (same asset)` replacing the removed top All/Sigma switch), and CSV export with `Confluence` + IBKR columns |
| Account-Owned Portfolio & Multi-Watchlist Sync | `usePortfolioSync` + `usePinnedWatchlist` ([`src/hooks/usePortfolioSync.ts`](../src/hooks/usePortfolioSync.ts)) | `localStorage` + Nginx `/api/v1/portfolio` & `/api/v1/portfolio/import-legacy` -> `fractanomics-back` | Authenticated mount, mutations, one-time legacy key import, or `409` conflict recovery | Syncs multi-strategy (`norm200_1s` / `ha_ma_1m`) portfolio intervals, watchlists, pins, and custom instruments directly to the signed-in account with `If-Match`/`ETag` CAS |
| 3-Scope Sidebar, Market Directory, Live Presets & 1-Click Rows | `WatchlistRail` + `WatchlistStarPopover` + `WatchlistManagerModal` ([`src/components/WatchlistRail.tsx`](../src/components/WatchlistRail.tsx)) | React Portals, `@tanstack/react-virtual`, `localStorage` & `usePortfolioSync` | Scope switch, directory/preset actions, row toggle, keyboard navigation | Manages multi-watchlists, Live Rules, read-only `IBKR Holdings` inspection, and subtle `IBKR` row badges |
| Mobile Shell (`< 768px`) | `Header`, `MobileBottomNav`, `MobileWatchlistSheet`, `ChartControlsSheet` | Browser `matchMedia`, History API, React Portals & `scrollLock.ts` | Viewport `< 768px` | Chart-first mobile layout with compact account menu trigger (incl. `IBKR Account`) & 5-tab bottom nav |
| Watchlist & Market Strategy Stats (Hybrid Cached) | `WatchlistStrategyStatsView` + `useWatchlistStatsSimulation` + `strategyCache` | Tier 1 RAM LRU, Tier 2 IndexedDB, `/api/v1/markets/candles/bundle` | Stats view mount, inline strategy switcher (`Norm200 1σ` / `HA MA 1M`), scope/rule/param change, Refresh, Export CSV | Instant cached summaries & local recompute across watchlists/indices for both strategies |
| Multi-Horizon Buy & Hold Profit | `BuyHoldHorizonsSection` + `useBuyHoldHorizons` | Nginx unbuffered `= /api/v1/strategies/buy-hold-horizons/stream` | Stats view mount, strategy/rule/param change, Refresh, Export CSV | Displays 7 Jan-1 horizons (`YTD`..`Y-20`) with XIRR & standalone start-year metrics across `norm200_1s` and `ha_ma_1m` |
| Currency-Neutral Portfolio Accounting & 2-Pane TWR Chart | `usePortfolioSimulation` + `PortfolioWorkspaceView` | Shared `useCandleCache`, `lightweight-charts` v5 | Portfolio view mount or mutation | Simulates `[addedAt, removedAt]` multi-strategy intervals (`norm200_1s` / `ha_ma_1m`) with `NOMINAL • FX-HEDGED` labeling |
| Portfolio Membership Dialog & CSV/JSON | `PortfolioMembershipDialog`, `portfolioCsv.ts` ([`src/components/PortfolioMembershipDialog.tsx`](../src/components/PortfolioMembershipDialog.tsx)) | React Portal & Browser Blob downloads | Row `[⋯]` -> `"Portfolio position…"`, Export CSV, Backup JSON | Validates backdated multi-strategy intervals with strategy picker and exports CSV/backups |
| Multi-Asset Catalog, Quotes & Search | `useMarketData` -> `fetchCatalog` / `fetchMarkets` / `searchMarkets` | Nginx `/api/*` -> `fractanomics-back` | Authenticated boot, scope/page change, search (`2+` chars), 60s timer | Loads 110 core + 1,538 curated stocks & scoped quotes |
| Bounded LRU Candle Cache & Shared Strategy Scanner | `useCandleCache` + `strategyCache` + `useWatchlistStrategy` | RAM LRU, IndexedDB `fractanomics-cache-v1`, `/candles/bundle` | Terminal active with `?strategy=norm200_1s` or `?strategy=ha_ma_1m` | Scans active-scope symbols sharing cached summaries & bundles |
| Strategy Controls, Overlays, KPIs & Trade Ledger | `StrategyToolbarControl`, `StrategyPanel`, `BuyHoldProfitDetailModal` | React Portals, Canvas (`lightweight-charts` v5) & Blob CSV | Terminal strategy enabled | Edits params, renders Norm200 or `1D` MA Stack (`21/50/100/200`) overlays + live `1M HA` status badge, KPIs & downloadable Trade Ledger |
| Lazy Comparator Cache & 3-Chart Ratio View | `ComparatorView` + `useComparatorData` | `fetchCandles` & `searchMarkets` -> `/api/*` | `/comparator` active | Compares up to 8 normalized asset ratios on exact UTC intersections |
| Interactive Trading Guide & Rulebook | `InfoGuideDrawer` | Browser UI (client-side only) | Header `Guide` or contextual `?` buttons | Slide-over drawer with live snapshot and 5 reference tabs |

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
    Claude["claude.yml (@claude mentions, Sonnet High + Opus Advisor)"]
    PRReview["pr-review.yml (Auto-fix, CI + Preview gate, squash-merge)"]
    SecReview["security-review.yml (Mon/Wed/Fri Opus Medium security audit & fix PR)"]
    UpdatePlugins["update-claude-plugins.yml (Sunday 05:20 UTC, vendored plugin sync PR)"]
    DeployCert["deploy-cert.yml (env: cert)"]
    PromoteProd["promote-prod.yml (env: prod)"]
  end

  subgraph AI["Claude Code / Anthropic API"]
    Anthropic["anthropics/claude-code-action@v1 (CLAUDE_CODE_OAUTH_TOKEN)"]
    Plugins[".claude/plugins (vendored anthropics/claude-plugins-official subset, checksum-pinned)"]
    Upstream["anthropics/claude-plugins-official (GitHub tarball)"]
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
  PR -->|"On PR open / sync / ready / reopen"| PRReview
  PR -->|"On PR close"| Cleanup
  Claude -->|"Interactive @claude responses"| Anthropic
  PRReview -->|"Sonnet High + Opus Advisor review & auto-fix"| Anthropic
  PRReview -->|"Polls CI + PR Preview; squash-merges (ORCHESTRATION_PAT)"| Merge
  SecReview -->|"Opus (latest) Medium security scan & fix"| Anthropic
  SecReview -->|"Opens/updates rolling PR (ORCHESTRATION_PAT)"| PR
  UpdatePlugins -->|"Downloads pinned upstream SHA, validates checksums"| Upstream
  UpdatePlugins -->|"Opens/updates rolling PR chore/update-claude-plugins (ORCHESTRATION_PAT)"| PR
  Plugins -.->|"plugin_marketplaces: ./.claude/plugins"| Anthropic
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
| [`.github/workflows/claude.yml`](../.github/workflows/claude.yml) (`Claude Code`) | `issue_comment`, `pull_request_review_comment`, `pull_request_review`, `issues` (when mentioning `@claude`) | Anthropic API via `anthropics/claude-code-action@v1` (`CLAUDE_CODE_OAUTH_TOKEN`), GitHub API | Runs interactive `@claude` assistant using floating Sonnet (High) + Opus Advisor; gracefully skips if token is unavailable |
| [`.github/workflows/pr-review.yml`](../.github/workflows/pr-review.yml) (`PR Review`) + [`.github/workflows/prompts/pr-review.md`](../.github/workflows/prompts/pr-review.md) | `pull_request` (`opened`, `synchronize`, `ready_for_review`, `reopened`, non-draft), `workflow_dispatch` | Anthropic API (`CLAUDE_CODE_OAUTH_TOKEN`), GitHub REST/PR API (`ORCHESTRATION_PAT` / `GITHUB_TOKEN`) | Automated Sonnet (High) + Opus Advisor PR review with in-place `[skip pr-review]` auto-fix, 3-round cap (`needs-human-review`), `review:approved` / `review:changes-requested` labels, zero-token `merge_only` fast-path, exact-SHA `CI` + `PR Preview` gating, and squash-merge; loads vendored review plugins (`code-review`, `pr-review-toolkit`, `security-guidance`, `code-simplifier`, `claude-md-management`) |
| [`.github/workflows/security-review.yml`](../.github/workflows/security-review.yml) (`Security Review`) + [`.github/workflows/prompts/security-review.md`](../.github/workflows/prompts/security-review.md) + [`.github/workflows/scripts/security_review_publish.py`](../.github/workflows/scripts/security_review_publish.py) | `schedule` (`20 6 * * 1,3,5` UTC — Mon/Wed/Fri), `workflow_dispatch` (`dry_run`, `open_as_draft`) | Anthropic API (`CLAUDE_CODE_OAUTH_TOKEN`), npm registry (`npm audit`), GitHub REST/PR/Issues API (`ORCHESTRATION_PAT` / `GITHUB_TOKEN`) | Automated floating Claude Opus (Medium) security audit & remediation; classifies findings as Critical/High/Medium/Low, writes `$GITHUB_STEP_SUMMARY`, pushes rolling branch `security/automated-audit` with remediation PR (or deduplicated tracking issue for manual-only findings); see [`docs/security-review-workflow.md`](security-review-workflow.md) |
| [`.github/workflows/update-claude-plugins.yml`](../.github/workflows/update-claude-plugins.yml) (`Update Claude Plugins`) + [`sync_claude_plugins.py`](../.github/workflows/scripts/sync_claude_plugins.py) | `schedule` (`20 5 * * 0` UTC), `workflow_dispatch` (`dry_run`, `target_ref`) | GitHub API/tarball of `anthropics/claude-plugins-official`, GitHub PR API (`ORCHESTRATION_PAT` / `GITHUB_TOKEN`) | Refreshes the vendored `.claude/plugins/` marketplace, verifies SHA-256 manifest, and opens/updates PR `chore/update-claude-plugins` (hook changes flagged `needs-human-review`) |
| [`.github/workflows/pr-preview.yml`](../.github/workflows/pr-preview.yml) | `pull_request` (`opened`, `synchronize`, `reopened`, same-repo only) | GCP WIF (`WIF_PROVIDER`, `WIF_SERVICE_ACCOUNT`), Artifact Registry (`ARTIFACT_REGISTRY_REPO`), Cloud Run (`GCP_PROJECT_ID`, `GCP_REGION`), GitHub PR Comments API | Deploys zero-traffic `--tag pr-N` preview on `fractanomics-front-cert` wired to `fractanomics-back-cert` and verifies JSON `/health` + `/api/v1/health` |
| [`.github/workflows/pr-preview-cleanup.yml`](../.github/workflows/pr-preview-cleanup.yml) | `pull_request` (`closed`, same-repo only) | GCP WIF, Cloud Run, GitHub PR Comments API | Removes `pr-N` Cloud Run traffic tag when the PR closes |
| [`.github/workflows/deploy-cert.yml`](../.github/workflows/deploy-cert.yml) | `push` (`main`), `workflow_dispatch` (env: `cert`) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-cert` & `fractanomics-front-cert` | Builds immutable `@sha256` digest, injects backend URL, deploys `cert`, routes 100% traffic (`--to-revisions`), and validates JSON `/health` + `/api/v1/health` |
| [`.github/workflows/promote-prod.yml`](../.github/workflows/promote-prod.yml) | `workflow_dispatch` (env: `prod` manual approval) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-prod`, `fractanomics-front-cert` & `fractanomics-front-prod` | Resolves the active serving (`percent > 0`) `cert` revision digest (or a strictly validated `^sha256:[0-9a-f]{64}$` `image_digest` input passed via `env`, never interpolated into shell), promotes it to `prod` with zero rebuild, routes 100% traffic (`--to-revisions`), and verifies JSON health end-to-end |
