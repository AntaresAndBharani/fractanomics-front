# Architecture & Infrastructure — `fractanomics-front`

> Canonical system, runtime, cloud infrastructure, and CI/CD delivery documentation for `fractanomics-front` (synchronized under Global Rule 4).

## Overview

`fractanomics-front` is a React 19 + TypeScript + Vite + Tailwind CSS trading terminal powered by TradingView `lightweight-charts` v5 across URL-synced views: **Market Terminal (`/`)**, **Portfolio Workspace (`/?view=portfolio`)**, **Strategy Stats (`/?view=watchlist-stats` and `/?view=watchlist-stats&scope=...`)**, and **Asset Comparator (`/comparator`)**. On `/`, it renders a categorized multi-asset watchlist covering **110 core instruments** (including `US500`, `US100`, `IBEX35`, `HSI`, `HSCEI`, `HSTECH`, `CSI300`, `SSEC`, `SZSE`, commodities, ETFs, crypto, and crypto ETFs) plus **1,538 deduplicated curated constituent stocks** across 12 headline indices (with Yahoo `market_cap` metadata) alongside **keyless live search (`/api/v1/markets/search`)** for arbitrary Yahoo Finance (incl. `EQUITY`) & Binance SPOT instruments. The modular `WatchlistRail` (`src/components/sidebar/*`, desktop track `minmax(340px,380px)`) pairs a compact **Portfolio Workspace strip** with a **3-scope segmented header** (`Watchlists`, `Positions`, and `Markets`), an **`ActiveTargetBar`** (`Adding to:`) synced to the active watchlist, a searchable grouped **`MarketDirectoryCombobox`** (*Stocks by Index* + *Asset Classes*) paired with a sibling **`Stats`** button and untruncated scrollable **`QuickMarketChipStrip`**, a **`SidebarConstituentsHeader`** paired with a sibling **`Stats`** button when drilled into index constituents, a **`LivePresetBar`** (`3/5/10/25%/50%/All/Custom`, Market Cap ranked, `Math.ceil` rounding) + **`CustomPresetPopover`**, an **`ActiveRulesStrip`** inside `Watchlists`, **`UndoToast`** feedback, and `WatchlistManagerModal`. It persists the last-used tab & stock index in `localStorage` (`fractanomics.sidebar.state`), supports **up to 20 watchlists × 1,000 symbols + max 20 client-resolved `WatchlistIndexRule` entries per list**, provides **non-overlapping 3-zone asset rows** (`[Identity/Signal] | [Price/%] | [+ / ✓ / ⚡ / ⊘] [⋯]`, where `[⋯]` opens `WatchlistStarPopover` with rule-lock badges/Exclude and `"Portfolio position…"`), partitions search into **`In <Scope>`** and **`Everywhere`**, virtualizes large lists (`>50` rows) via `@tanstack/react-virtual`, scopes `/api/v1/markets?symbols=` 60s quote polling to the visible viewport window (`<=48` symbols/poll, chunked max 50/request), uses bounded LRU `useCandleCache` (`48` entries + `storeInCache: false` scan mode) plus the two-tier **`strategyCache`** (RAM LRUs + browser IndexedDB `fractanomics-cache-v1` storing `stat_summaries` & compact `candles_1d`) backed by curated pre-gzipped **`/api/v1/markets/candles/bundle`** downloads, and runs a low-RAM **1D Strategy scanner** (`useWatchlistStrategy`, lightweight `memoryStatuses` LRU with `includeDailySeries: false`) strictly over active-scope symbols (so scan counts match `All (N)`). In **Watchlist & Market Strategy Stats (`/?view=watchlist-stats` / `?view=watchlist-stats&scope=tab:*|index:*`)**, users evaluate the active strategy across any single rule-resolved watchlist, **All Watchlists**, any **Asset Class**, or any **Stock Index** via `useWatchlistStatsSimulation` (hybrid cached 4-stage runner: RAM LRU → IndexedDB summaries → IndexedDB candles chunked recompute → GCS bundle with per-symbol fallback, plus freshness pill & surgical Refresh), pooling trades and UTC date-aligned equity curves in `watchlistStatsEngine.ts` with `NOMINAL • FX-HEDGED` labeling for mixed-currency books, virtualized desktop breakdown (`>50` rows), paginated mobile cards (`50` per page), include/exclude toggles, live-synced sidebar market selection, click-to-jump-to-chart rows, and CSV export (`watchlistStatsCsv.ts`). In **Portfolio Workspace (`/?view=portfolio`)**, empty-state quick-add chips cap at 5 core assets, and users manage currency-neutral nominal strategy intervals (`[addedAt, removedAt]`, `watchlists` + `rules`, `pinned_symbols`, and `custom_instruments` persisted keylessly via `GET/PUT /api/v1/portfolio` with SHA-256 `X-Portfolio-Key` & `If-Match`/`ETag` CAS). On `/comparator`, users compare up to 8 lazy-fetched normalized series with rule-resolved custom watchlist presets and a searchable `AssetPickerPopover`.

## View 1 — Runtime & Cloud Infrastructure

```mermaid
flowchart LR
  subgraph Browser["Client Browser (SPA Runtime)"]
    App["App & Route State (src/App.tsx, useAppRoute.ts, useMarketData.ts, useTheme.ts)"]
    Pins["Multi-Watchlists & Custom Symbols (usePinnedWatchlist.ts, WatchlistStarPopover.tsx, WatchlistManagerModal.tsx)"]
    Cache["Shared Candle & Strategy Cache (useCandleCache.ts, strategyCache.ts, useWatchlistStrategy.ts, useWatchlistStatsSimulation.ts, usePortfolioSimulation.ts)"]
    PortfolioSync["Keyless Workspace & Portfolio Sync (usePortfolioSync.ts, portfolioCsv.ts)"]
    Chart["MarketChart & Primitives (MarketChart.tsx, bandPrimitive.ts, strategyPrimitive.ts, CohortCrosshairCard.tsx)"]
    PortfolioUI["Portfolio Workspace & Modals (PortfolioWorkspaceView.tsx, PortfolioPerformanceChart.tsx, PortfolioMembershipDialog.tsx, PortfolioPairModal.tsx)"]
    WatchlistStatsUI["Watchlist & Market Strategy Stats (WatchlistStrategyStatsView.tsx, watchlistStatsCsv.ts)"]
    StrategyUI["Strategy Controls, KPI Modal, Ledger & CSV (StrategyToolbarControl.tsx, StrategyPanel.tsx, StrategyKpiDetailModal.tsx, BuyHoldProfitDetailModal.tsx, BuyHoldProfitChart.tsx, buyHoldProfitAnalytics.ts, strategyCsv.ts)"]
    Comparator["ComparatorView, Picker & 3 Synced Charts (ComparatorView.tsx, ComparatorToolbar.tsx, AssetPickerPopover.tsx, ComparatorChart.tsx, useComparatorData.ts)"]
    Guide["Info & Rulebook Drawer (InfoGuideDrawer.tsx, scrollLock.ts)"]
    MobileShell["Mobile Shell below 768px (useIsMobile.ts, Header.tsx compact mode, MobileBottomNav.tsx, MobileWatchlistSheet.tsx, ChartControlsSheet.tsx)"]
    Indicators["Indicators, Strategy & Portfolio Engine (indicators.ts, comparator.ts, bands.ts, strategies/*, portfolioEngine.ts, watchlistStatsEngine.ts)"]
    Formatter["UTC, Multi-Currency & URL State (format.ts, chartOptions.ts, urlState.ts)"]
    ApiClient["API Client (src/api/client.ts, AbortController, Bundle Tuple Codec)"]
    Storage["Browser localStorage (theme, portfolio.key, watchlists, watchlist.*, sidebar.state), IndexedDB (fractanomics-cache-v1: stat_summaries & candles_1d) & History URL"]
  end

  subgraph FrontCloudRun["Google Cloud Run: fractanomics-front-cert / prod (europe-west1)"]
    Entrypoint["15-fractanomics.envsh + 20-envsubst-on-templates.sh"]
    Nginx["Unprivileged Nginx (:8080, GZip + /health + SPA /dist)"]
    ApiProxy["Nginx /api/* Reverse Proxy (SNI + Host header, forwards X-Portfolio-Key & If-Match)"]
  end

  subgraph BackService["Backend Service"]
    BackRun["Cloud Run: fractanomics-back-cert / prod (110 core + 1,538 stocks catalog, Search, On-Demand 1D GCS, Pre-Gzipped Bundles, Portfolio CAS JSON)"]
  end

  App -->|"Reads/persists theme & URL state (/ vs /?view=portfolio vs /?view=watchlist-stats&scope=... vs /comparator)"| Storage
  App -->|"Renders pooled 8-KPI watchlist/market stats, cache freshness pill, sortable table & CSV export"| WatchlistStatsUI
  App -->|"Manages watchlists (max 20x1000 + live rules), 1-click toggle & [⋯] picker"| Pins
  Pins -->|"Persists watchlists, activeId, mirrored pinned & custom"| Storage
  App -->|"Computes HA, MAs, Index Norm, MA Speed & ±kσ stats"| Indicators
  App -->|"Converts UTC epochs & formats native currencies / 1D-3Y / P&L labels"| Formatter
  App -->|"Renders Terminal Price, Currency Badge, Norm ±kσ, MA Speed & Strategy Overlays"| Chart
  App -->|"Renders Nominal FX-Hedged Portfolio KPIs, 2-Pane TWR/DD Chart & Modals"| PortfolioUI
  App -->|"Reads/mutates CAS Portfolio intervals & workspace prefs"| PortfolioSync
  PortfolioSync -->|"Reads/stores fractanomics.portfolio.key & strips ?pair="| Storage
  PortfolioSync -->|"GET/PUT /api/v1/portfolio (intervals, watchlists, pinned_symbols, custom_instruments)"| ApiClient
  App -->|"Renders Strategy Config Popover, KPI Strip, Buy & Hold Modal/Chart, Ledger & CSV Export"| StrategyUI
  App -->|"Renders 3 Synced Ratio Charts (max 8 lines), Watchlist/Category Presets & AssetPickerPopover"| Comparator
  Comparator -->|"Debounced search & live asset lookup (/api/v1/markets/search)"| ApiClient
  App -->|"Opens Guide / Strategy Rulebook Drawer with Live Snapshot"| Guide
  App -->|"Below 768px swaps inline sidebar for compact header trigger, bottom nav & watchlist bottom sheet (reuses WatchlistRail variant=sheet)"| MobileShell
  MobileShell -->|"Navigates existing URL routes (/, /?view=portfolio, /?view=watchlist-stats&scope=..., /comparator)"| Storage
  App -->|"Deduplicates 1D history & stat summaries across Stats, Sidebar & Portfolio"| Cache
  Cache -->|"Persists/reads stat_summaries & compact candles_1d (02:00 UTC cutoff + strategyVersion)"| Storage
  Cache -->|"Simulates Norm200 ±1σ closed-bar & windowed intervals (chunked local recompute)"| Indicators
  Cache -->|"GET /api/v1/markets/candles/bundle?scope=... (&part=N stream, /candles fallback)"| ApiClient
  Comparator -->|"Computes Norm(Asset)/Norm(Base) & rolling log ±kσ"| Indicators
  Comparator -->|"Lazy cached /candles for [base, ...selected]"| ApiClient
  App -->|"Boot catalog (/markets/catalog) & scoped 60s quotes (/markets?symbols=...)"| ApiClient
  ApiClient -->|"Same-origin HTTPS GET/PUT /api/*"| ApiProxy
  App -->|"Initial SPA (/ or /comparator) & gzipped static assets"| Nginx
  Entrypoint -->|"Renders default.conf on boot using BACKEND_URL & PORT"| Nginx
  ApiProxy -->|"HTTPS proxy_pass (BACKEND_URL + proxy_ssl_server_name on)"| BackRun
```

### System & Infrastructure Inventory

| System | Hosting / Provider | Auth / Secret Names | Guardrails / Notes | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `fractanomics-front-cert` / `fractanomics-front-prod` | Google Cloud Run (`europe-west1`, `nginxinc/nginx-unprivileged:1.27-alpine`) | Public `--allow-unauthenticated`; runtime env vars `PORT`, `BACKEND_URL`, `NGINX_ENVSUBST_FILTER` | Build-once immutable container image; scales to zero (`--min-instances=0`); bounded max instances (`3` cert / `5` prod); `gzip on` for JSON/JS/CSS; SPA `try_files` serves `/`, `/?view=portfolio`, `/?view=watchlist-stats`, and `/comparator` | Serves compiled SPA static assets and `/health` |
| Nginx `/api/*` Reverse Proxy | Embedded inside `fractanomics-front` container | Forwards client headers (`X-Portfolio-Key`, `If-Match`) and exposes `ETag` to same-origin SPA | `15-fractanomics.envsh` derives `BACKEND_HOST` and enables TLS SNI (`proxy_ssl_server_name on`), 5s connect / 30s read / 20s send timeouts, `gzip_proxied any` | Eliminates browser CORS and proxies compressed market candles, bundles, catalog/search JSON, and portfolio CAS JSON |
| `fractanomics-back-cert` / `fractanomics-back-prod` | Google Cloud Run (`europe-west1`) | Client-held `X-Portfolio-Key` workspace secret (256-bit base64url, hashed server-side); public market routes | Resolved dynamically during deploy via `gcloud run services describe` (or optional `BACKEND_CERT_URL` / `BACKEND_PROD_URL` override) | Supplies 110 core + 1,538 curated stocks catalog, keyless Yahoo (incl. `EQUITY`)/Binance live search, scoped live quotes, daily-synced & on-demand `1D`–`3Y` OHLCV snapshots, pre-gzipped curated market candle bundles (`/candles/bundle`), and CAS portfolio/workspace persistence |
| Browser `localStorage` | User browser storage | Client-only keys `fractanomics.theme`, `fractanomics.portfolio.key`, `fractanomics.watchlists`, `fractanomics.watchlist.activeId`, `fractanomics.watchlist.pinned`, `fractanomics.watchlist.custom`, `fractanomics.sidebar.state` | Wrapped in `try/catch`; migrates legacy `pinned` into default watchlist while preserving explicit `[]` vs missing `null` (Core 5); mirrors default symbols to `pinned`; `sidebar.state` validates `{ tab, stockIndex }` via allowlist; portfolio key is lazily provisioned on first interval mutation (zero remote calls before unpaired browsing) | Persists Light/Dark terminal theme, workspace sync key, multiple custom watchlists + active selection, legacy pinned mirror, custom live-searched instruments, and last-used sidebar scope/stock index |
| Browser `IndexedDB` (`fractanomics-cache-v1`) | User browser storage | None (client-only cache; zero secrets/keys) | Stores `stat_summaries` (cap `6,000`) and compact tuple `candles_1d` (cap `2,000`); invalidates at daily `02:00 UTC` cutoff (`30m` TTL during `00:00–01:59 UTC`) and on `STRATEGY_CACHE_VERSION` bump; skips caching error summaries; surgical per-symbol invalidation; prunes oldest `25%` on `QuotaExceededError` and degrades silently to RAM-only when unavailable | Persists strategy stats summaries and compact `1D` candles across navigation, market switches, and browser reloads so repeat visits are instant and parameter tweaks recompute locally with zero network calls |
| Browser History & URL State | User browser History API (`window.location` / `URLSearchParams`) | Strips transient `?pair=<key>` immediately after `localStorage` import | Sanitized route (`/` or `/comparator`), Terminal pane (`view=portfolio`, `view=watchlist-stats` + validated `scope=tab:*\|index:*\|__all__`), Comparator params (`base`, `assets` capped at 8, `SYMBOL_RE` allowing `^`/`=` for indices/futures, `interval`, `scale`, `sync`, `sd`), and Terminal strategy params; defaults keep `/` clean | Preserves active view, Comparator config, Portfolio view, Watchlist/Market Stats view & scope, and Terminal strategy config across reloads and navigation |

### Functionality → System Call Matrix

| Functionality / User Flow | Entry Point | Target System | When Called / Trigger | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| Container boot proxy config | `15-fractanomics.envsh` ([`nginx/15-fractanomics.envsh`](../nginx/15-fractanomics.envsh)) | Nginx config template | Container startup prior to Nginx master process | Renders `/etc/nginx/conf.d/default.conf` with `PORT`, `BACKEND_URL`, and `BACKEND_HOST` |
| Container readiness probe | `/health` ([`nginx/default.conf.template`](../nginx/default.conf.template)) | Nginx static response | Cloud Run health check & post-deploy smoke test | Returns `200 {"status":"ok","service":"fractanomics-front"}` without hitting backend |
| SPA navigation, Portfolio/Stats toggle & URL pairing | `useAppRoute`, `parseTerminalPaneMode`, `parseStatsScope` & `extractAndStripPairFromUrl` ([`src/hooks/useAppRoute.ts`](../src/hooks/useAppRoute.ts)) | Browser History API & Nginx SPA fallback | Header tab click, `SidebarPortfolioStrip`, Watchlists/Markets/Constituents `Stats` buttons, context-aware `MobileBottomNav` `Stats` tab, `Alt+P`, `?view=portfolio`, `?view=watchlist-stats` (+ `&scope=`), or one-time `?pair=` load | Switches between Chart, `/?view=portfolio`, `/?view=watchlist-stats` (with optional `&scope=`), and `/comparator`, and strips `?pair=` cleanly after importing key |
| Keyless Portfolio & Multi-Watchlist Sync | `usePortfolioSync` + `usePinnedWatchlist` + `watchlistRules.ts` ([`src/hooks/usePortfolioSync.ts`](../src/hooks/usePortfolioSync.ts), [`src/hooks/usePinnedWatchlist.ts`](../src/hooks/usePinnedWatchlist.ts), [`src/utils/watchlistRules.ts`](../src/utils/watchlistRules.ts)) | `localStorage` + Nginx `/api/v1/portfolio` -> `fractanomics-back` | Initial mount (if key saved), Add/Manage/Liquidate/Delete mutations, Watchlist CRUD/rules/reorder/pin/search edits (when paired), JSON Restore, or `409` recovery | Persists CAS `If-Match`/`ETag` portfolio intervals, `watchlists` (max 20×1,000 symbols + max 20 client-resolved `WatchlistIndexRule` entries per list), mirrored `pinned_symbols`, and `custom_instruments` (`schema_version=1`) across devices |
| 3-Scope Sidebar, Market Directory, Live Presets & 1-Click Rows | `WatchlistRail` + `src/components/sidebar/*` (`ActiveTargetBar`, `MarketDirectoryCombobox`, `QuickMarketChipStrip`, `LivePresetBar`, `CustomPresetPopover`, `ActiveRulesStrip`, `SidebarAssetRow`, `SidebarScopeHeader`, `SidebarConstituentsHeader`), `WatchlistStarPopover`, `WatchlistManagerModal`, `UndoToast` ([`src/components/WatchlistRail.tsx`](../src/components/WatchlistRail.tsx), [`src/components/WatchlistStarPopover.tsx`](../src/components/WatchlistStarPopover.tsx), [`src/components/WatchlistManagerModal.tsx`](../src/components/WatchlistManagerModal.tsx), [`src/components/UndoToast.tsx`](../src/components/UndoToast.tsx)) | React Portals (`document.body` `z-40`/`z-50`), `@tanstack/react-virtual`, `localStorage` & `usePortfolioSync` | Scope switch, `Adding to:` active target switch, grouped Market Combobox or untruncated Quick Chips (+ sibling `Stats` button), `3/5/10/25%/50%/All/Custom` Live Rule presets (Market Cap ranked, `Math.ceil`), 1-click `[+/✓/⚡/⊘]` toggle with Undo toast, `[⋯]` multi-list picker + `"Portfolio position…"`, `↑`/`↓`/`Enter`/`/`/`Esc` | Replaces truncated tabs and hover overlays with non-overlapping 3-zone rows (`minmax(340px,380px)` desktop track), client-resolved Live Rules with exclusions/detach, disabled unavailable feeds, virtualized large lists (`>50` rows), Market/Constituents Stats triggers, and preserved `PortfolioMembershipDialog` access |
| Mobile Shell, Bottom Nav, Watchlist & Chart Controls Sheets (`< 768px`) | `useIsMobile` (`(max-width: 767px)`), `useSheetBackNavigation`, compact `Header`, `MobileBottomNav`, `MobileWatchlistSheet` wrapping `WatchlistRail variant="sheet"`, `ChartControlsSheet` ([`src/hooks/useIsMobile.ts`](../src/hooks/useIsMobile.ts), [`src/hooks/useSheetBackNavigation.ts`](../src/hooks/useSheetBackNavigation.ts), [`src/components/MobileWatchlistSheet.tsx`](../src/components/MobileWatchlistSheet.tsx)) | Browser `matchMedia`, History API (`pushState`/`popstate` back-button dismissal), React Portals (`z-30`/`z-40`) & ref-counted `scrollLock.ts` | Viewport below `768px`: tapping header `SYMBOL ▾` opens the watchlist sheet; tapping `Indicators` opens `ChartControlsSheet`; Android/browser back dismisses top sheet; bottom-nav `Stats` opens active Market or Watchlist Stats context-aware; `Esc`/backdrop/`✕` close topmost sheet | Chart-first compact header (`44–48px` touch targets, `interactive-widget=resizes-content`, `overscroll-behavior-y: contain`), fixed safe-area bottom nav, `88dvh` watchlist sheet with target/directory/preset/stats controls, and `85dvh` chart indicators sheet |
| Watchlist & Market Strategy Stats (Hybrid Cached) | `WatchlistStrategyStatsView` -> `useWatchlistStatsSimulation` -> `strategyCache` -> `aggregateWatchlistStats` & `downloadWatchlistStatsCsv` ([`src/components/WatchlistStrategyStatsView.tsx`](../src/components/WatchlistStrategyStatsView.tsx), [`src/hooks/useWatchlistStatsSimulation.ts`](../src/hooks/useWatchlistStatsSimulation.ts), [`src/utils/strategyCache.ts`](../src/utils/strategyCache.ts), [`src/utils/watchlistStatsEngine.ts`](../src/utils/watchlistStatsEngine.ts), [`src/utils/watchlistStatsCsv.ts`](../src/utils/watchlistStatsCsv.ts)) | Tier 1 RAM LRU (`600` summaries / `2,400` statuses), Tier 2 IndexedDB (`stat_summaries` + `candles_1d`), Nginx `/api/v1/markets/candles/bundle` (multi-part `?part=N` stream, fallback `/candles`), `@tanstack/react-virtual` | Opening Stats, switching Market/Watchlist scope, editing Start Date / Buy-Trade (local recompute from IDB candles), clicking surgical `Refresh` pill, toggling asset checkboxes, or clicking `Export CSV` | Serves instant cached summaries across navigation/reloads, recomputes param tweaks locally with zero HTTP calls, streams compressed GCS bundle parts (`fetchBundleScopeParts`, concurrency `2`) per curated cold scope (graceful fallback to per-symbol `/candles`), pools 8 KPI cards, virtualizes desktop table + paginates mobile cards, and exports CSV |
| Currency-Neutral Portfolio Accounting & 2-Pane TWR Chart | `usePortfolioSimulation` -> `computePortfolioAnalytics` -> `PortfolioWorkspaceView` / `PortfolioPerformanceChart` ([`src/utils/portfolioEngine.ts`](../src/utils/portfolioEngine.ts)) | Shared `useCandleCache` (`1D`), `instruments` quotes, Browser Canvas (`lightweight-charts` v5) | Portfolio view mount, interval mutation, manual refresh, or 60s market poll | Deduplicates `1D` warmup indicators per symbol, simulates `[addedAt, removedAt]` intervals, formats row amounts in native currency (`formatMoneyInCurrency`), surfaces `NOMINAL • FX-HEDGED` on multi-currency books, and plots 2-pane TWR %/Drawdown % |
| Portfolio Membership Dialog, Pairing Modal & CSV/JSON | `PortfolioMembershipDialog`, `PortfolioPairModal`, `portfolioCsv.ts` ([`src/components/PortfolioMembershipDialog.tsx`](../src/components/PortfolioMembershipDialog.tsx)) | React Portals (`document.body` `z-40`) & Browser Blob downloads | Clicking row `[⋯]` -> `"Portfolio position…"`, amber position badge, Export CSV, or Sync/Pair chip | Validates non-overlapping backdated start dates and per-asset `norm200_1s` params in asset currency, exports tab CSVs / JSON backups (including `watchlists` + `rules`, pins & custom instruments), and pairs keys |
| Multi-Asset Catalog, `Stocks` Drill-Down & Windowed Quotes | `useMarketData` + `WatchlistRail` (`SidebarSearchResults`, `SidebarConstituentsHeader`) + `ChartHeader` -> `fetchCatalog` / `fetchMarkets` ([`src/hooks/useMarketData.ts`](../src/hooks/useMarketData.ts), [`src/components/WatchlistRail.tsx`](../src/components/WatchlistRail.tsx), [`src/utils/stockIndices.ts`](../src/utils/stockIndices.ts)) | Nginx `/api/*` -> `fractanomics-back` | Boot (`/markets/catalog` incl. `market_cap`), active watchlist/scope/index/page/scroll window change, `In <Scope>` + `Everywhere` search (`2+` chars -> `searchMarkets` with Retry), 60s timer | Loads 110 core + 1,538 curated stocks with `market_cap`, scopes 60s quote polling to the visible viewport window (`<=48` symbols/poll on large watchlists & `Stocks` pages, chunked max `50`/request), provides in-sidebar Index → Stocks drill-down, and caps `Everywhere` search to `50` rows |
| Bounded LRU Candle Cache & Shared Strategy Scanner | `useCandleCache` + `strategyCache` + `useWatchlistStrategy` -> `simulateNorm200MeanReversion` ([`src/hooks/useCandleCache.ts`](../src/hooks/useCandleCache.ts), [`src/utils/strategyCache.ts`](../src/utils/strategyCache.ts), [`src/hooks/useWatchlistStrategy.ts`](../src/hooks/useWatchlistStrategy.ts)) | Bounded RAM LRU (`48` candles / `600` summaries / `2,400` statuses), IndexedDB `fractanomics-cache-v1`, `/api/v1/markets/candles/bundle` (fallback `/candles`) | When Terminal is active and `?strategy=norm200_1s` is enabled (initial load, active watchlist/tab/index switch, refresh, or param change) | Scans active-scope symbols sharing cached summaries, compact `1D` candles, and in-flight market bundles with Watchlist/Market Stats |
| Strategy Configuration Popover, Auto-Snap & Drift Guard | `StrategyToolbarControl` -> `ChartToolbar` ([`src/components/StrategyToolbarControl.tsx`](../src/components/StrategyToolbarControl.tsx)) | React Portal (`document.body` `z-40`) & `useAppRoute` | Clicking Row 2 `Strategies` / `Strat:` chip, editing debounced params, switching intervals away from `1D` | Auto-snaps to `1D • Norm200 • 1σ`, edits validated params in asset native currency via portalized popover or mobile sheet, controls overlay layers, and alerts/recovers drifted views |
| Chart Strategy Overlays & Cohort Focus | `StrategyPricePrimitive`, `StrategyNormPrimitive` & `CohortCrosshairCard` ([`src/utils/strategyPrimitive.ts`](../src/utils/strategyPrimitive.ts)) | Browser Canvas (`lightweight-charts` v5) | On `1D` when strategy is enabled; crosshair hover, chart click, ledger row click, or `Esc` | Renders entry/exit markers, `×N` bar clusters, currency-neutral SL/entry labels, initial SL lines, `Norm200` crossover rings, and Cohort Focus panning |
| Strategy KPIs, Buy & Hold Modal/Chart & Ledger CSV | `StrategyPanel`, `BuyHoldProfitDetailModal`, `BuyHoldProfitChart`, `computeBuyHoldProfitAnalytics`, `buildStrategyCsv` & `buildBuyHoldProfitCsv` ([`src/components/StrategyPanel.tsx`](../src/components/StrategyPanel.tsx)) | Browser DOM, React Portal (`document.body` `z-40`), Browser Canvas (`lightweight-charts` v5) & Blob download | Below chart on `/` whenever a strategy is active; clicking `Buy & Hold Profit` KPI card opens the detail modal | Displays currency-formatted KPI strip with interactive `Buy & Hold Profit` card opening Trader/Economist analytics (XIRR, TWR, Sharpe/Sortino/Calmar, head-to-head table, interactive chart, per-lot breakdown & CSV export), inline `Alloc` edit, RFC 4180 Trade Ledger CSV download, and collapsible Trade Ledger |
| Lazy Comparator Cache, Picker & Watchlist/Category Presets | `useComparatorData` + `ComparatorToolbar` + `AssetPickerPopover` ([`src/hooks/useComparatorData.ts`](../src/hooks/useComparatorData.ts), [`src/components/AssetPickerPopover.tsx`](../src/components/AssetPickerPopover.tsx)) | `fetchCandles` & `searchMarkets` -> Nginx `/api/*` -> `fractanomics-back` | Only when `/comparator` active: mount (Core 5 default), base swap, picker/search add (cap 8), watchlist/category preset click, `interval` switch, refresh | Lazily fetches uncached `[base, ...selected]` series, resolves Live Rule watchlists into one-click presets (preserving `baseSymbol`, capped at 8), keeps `<select>` compact for stocks, and filters `Stocks` by country-grouped index with capped previews + live `EQUITY` search |
| Multi-decade multi-pane chart & indicators | `MarketChart`, `OhlcLegend`, `computeIndicators`, `computeMaSpeedAverages` & `RollingBandPrimitive` ([`src/components/MarketChart.tsx`](../src/components/MarketChart.tsx), [`src/utils/chartOptions.ts`](../src/utils/chartOptions.ts)) | Browser Canvas (`lightweight-charts` v5) | Candle update, `All` fit, `Lin`/`Log` scale, `Candles`/`HA`/`Line`, `Vol`/`SMA 20`/`EMA 50`/`SMA 200`/`SMA 1000`, `Idx Norm`, `σ` toggle, `MA Speed` | Renders pre-1970-safe `BusinessDay` price & HA candles, linear sub-panes with `1.000` / `0` baselines, rolling log-space `±kσ` bands, MA Speed overlays, `ChartHeader` currency badges, and touch-safe `vertTouchDrag: false` / `touch-pan-y` scrolling |
| Synchronized 3-chart Relative Index Normalization | `ComparatorView`, `ComparatorChart`, `computeComparatorData` & `RollingBandPrimitive` ([`src/components/ComparatorView.tsx`](../src/components/ComparatorView.tsx)) | Browser Canvas (`lightweight-charts` v5) | Base/asset chip toggle, `1D`–`3Y` interval, `1Y`–`All` zoom presets, `Std Dev` (`Off`/`1σ`–`3σ`), `Lin`/`Log` scale, `Sync` zoom/pan/crosshair, or Maximize | Computes `Norm(Asset, N)/Norm(Base, N)` (`50`/`200`/`1000`) on exact UTC intersections with `1.000` baseline, rolling log-space `±kσ` bands, shared whitespace sync, and fullscreen mode |
| Interactive Trading Guide, Rulebook & Live Snapshot | `InfoGuideDrawer` triggered from `Header`, `ChartToolbar`, `ComparatorToolbar`, `StrategyToolbarControl`, or `StrategyPanel` ([`src/components/InfoGuideDrawer.tsx`](../src/components/InfoGuideDrawer.tsx)) | Browser UI (100% client-side state; zero backend calls) | Header `Guide` click, contextual `?` buttons, or `Rulebook` CTA | Opens right-side slide-over drawer (`Esc`/backdrop dismissible with ref-counted scroll lock) displaying live statistical snapshot plus 5 reference tabs |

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
    DeployCert["deploy-cert.yml (env: cert)"]
    PromoteProd["promote-prod.yml (env: prod)"]
  end

  subgraph AI["Claude Code / Anthropic API"]
    Anthropic["anthropics/claude-code-action@v1 (CLAUDE_CODE_OAUTH_TOKEN)"]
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
| [`.github/workflows/pr-review.yml`](../.github/workflows/pr-review.yml) (`PR Review`) + [`.github/workflows/prompts/pr-review.md`](../.github/workflows/prompts/pr-review.md) | `pull_request` (`opened`, `synchronize`, `ready_for_review`, `reopened`, non-draft), `workflow_dispatch` | Anthropic API (`CLAUDE_CODE_OAUTH_TOKEN`), GitHub REST/PR API (`ORCHESTRATION_PAT` / `GITHUB_TOKEN`) | Automated Sonnet (High) + Opus Advisor PR review with in-place `[skip pr-review]` auto-fix, 3-round cap (`needs-human-review`), `review:approved` / `review:changes-requested` labels, zero-token `merge_only` fast-path, exact-SHA `CI` + `PR Preview` gating, and squash-merge |
| [`.github/workflows/pr-preview.yml`](../.github/workflows/pr-preview.yml) | `pull_request` (`opened`, `synchronize`, `reopened`, same-repo only) | GCP WIF (`WIF_PROVIDER`, `WIF_SERVICE_ACCOUNT`), Artifact Registry (`ARTIFACT_REGISTRY_REPO`), Cloud Run (`GCP_PROJECT_ID`, `GCP_REGION`), GitHub PR Comments API | Deploys zero-traffic `--tag pr-N` preview on `fractanomics-front-cert` wired to `fractanomics-back-cert` and verifies JSON `/health` + `/api/v1/health` |
| [`.github/workflows/pr-preview-cleanup.yml`](../.github/workflows/pr-preview-cleanup.yml) | `pull_request` (`closed`, same-repo only) | GCP WIF, Cloud Run, GitHub PR Comments API | Removes `pr-N` Cloud Run traffic tag when the PR closes |
| [`.github/workflows/deploy-cert.yml`](../.github/workflows/deploy-cert.yml) | `push` (`main`), `workflow_dispatch` (env: `cert`) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-cert` & `fractanomics-front-cert` | Builds immutable `@sha256` digest, injects backend URL, deploys `cert`, routes 100% traffic (`--to-revisions`), and validates JSON `/health` + `/api/v1/health` |
| [`.github/workflows/promote-prod.yml`](../.github/workflows/promote-prod.yml) | `workflow_dispatch` (env: `prod` manual approval) | GCP WIF, Artifact Registry, Cloud Run `fractanomics-back-prod`, `fractanomics-front-cert` & `fractanomics-front-prod` | Resolves the active serving (`percent > 0`) `cert` revision digest, promotes it to `prod` with zero rebuild, routes 100% traffic (`--to-revisions`), and verifies JSON health end-to-end |
