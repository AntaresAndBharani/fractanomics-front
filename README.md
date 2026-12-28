# Fractanomics Front

Interactive **React 19 + TypeScript + Vite + Tailwind CSS** trading terminal powered by TradingView `lightweight-charts`, served via an unprivileged Nginx container on **Google Cloud Run** (`europe-west1`).

## 🗺️ System & Infrastructure Architecture

See [`docs/architecture.md`](docs/architecture.md) for the canonical runtime, Nginx proxy, Cloud Run infrastructure, feature-to-system call matrix, and CI/CD delivery diagrams.

## Features

- **108-Asset Categorized Watchlist & Live Search:** Browse curated global assets across **Pinned** (Core 5 default in `localStorage`), **Portfolio**, **Indices** (`US500`, `US100`, `IBEX35`, `HSI`, `SSEC`, `SZSE`, etc.), **Commodities** (`XAUUSD`, `XAGUSD`, `NATGAS`, energy, metals, ags), **ETFs** (`VWCE`, `IWDA`, `ASHR`, `EWP`), **Crypto**, and **Crypto ETFs** (`IBIT`, `FBTC`, `ETHA`, `BSOL`), or search Yahoo Finance & Binance live (`/api/v1/markets/search`) and pin/compare any non-equity index, ETF, commodity future, or crypto instrument with native `currency` badges and active-tab scoped `/api/v1/markets?symbols=` quotes.
- **Full-History Multi-Decade Charts (`1D`–`3Y`):** Candlestick, **Heikin Ashi (`HA`)**, and Line views across `1D` (default), `1W`, `2W`, `1M`, `2M`, `3M`, `1Y`, `2Y`, and `3Y` timeframes spanning inception to present (including `1927–present` on `US500`), with one-click **`All`** fit, **Linear / Logarithmic** price scaling, Volume histogram, single-pass **SMA 20 / EMA 50 / SMA 200 / SMA 1000** overlays, a synced linear **Index Normalization (`50`/`200`/`1000`)** sub-pane with rolling log-space **`±kσ` bands** (`Off`, `1σ`, `1.5σ` default, `2σ`, `2.5σ`, `3σ`), adaptive breach shading, live z-score readouts, and zoom/pan preservation across toggles.
- **Asset Comparator (`/comparator`):** Full-width multi-asset comparison workspace rendering three synchronized `lightweight-charts` v5 charts (**Norm 50**, **Norm 200**, **Norm 1000**) plotting `Norm(Asset, N) / Norm(Base, N)` (defaulting to Core 5, capped at 8 compared series, with lazy fetching, category presets, and a searchable grouped `AssetPickerPopover`), complete with per-series rolling log-space **`±kσ` bands**, outside-band breach pockets, live z-scores, grouped Base selector, `1Y`/`3Y`/`5Y`/`10Y`/`All` zoom presets, `Lin`/`Log` scaling, `Sync` toggle, per-chart Maximize fullscreen mode, and shareable `?sd=` URL state.
- **Interactive Trading Guide (`Guide` / `?`):** Slide-over reference drawer displaying a live statistical snapshot of active z-scores and band breaches alongside structured explanations for Normalized Index interpretation, Relative Comparator `±kσ` symmetry, and multi-horizon trading conclusions.
- **Currency-Neutral Portfolio Workspace (`/?view=portfolio`):** Strategy-synced multi-asset portfolio tracker built into the Terminal (`My Portfolio` card and `Alt+P` shortcut) with per-asset `[addedAt, removedAt]` interval rules in native asset currency (`NOMINAL • FX-HEDGED` banner when multi-currency), frozen same-day live liquidation vs historical `1D` closes, Committed-Capital TWR % & Underwater Drawdown % 2-pane charting, Active/Closed/Lots inspection with CSV export, and keyless cross-device persistence (`X-Portfolio-Key` + `If-Match`/`ETag` CAS syncing intervals, `pinned_symbols`, & `custom_instruments`, plus `?pair=` sync & JSON backup/restore).
- **Resilience & UX:** Dark mode default with Light toggle (`localStorage`), 60-second visibility-aware active-tab live watchlist refresh, GZip-compressed proxy payloads, and explicit **Loading**, **Stale Snapshot**, **Empty**, and **Error/Retry** states.
- **Build-Once Container:** Nginx derives `BACKEND_HOST` and configures `/api/*` reverse proxying at startup from `BACKEND_URL` without rebuilding images across environments.

## Local Development & Verification

```bash
cp .env.example .env
npm ci

# Start local dev server (proxies /api/* to http://localhost:8000)
npm run dev

# Run lint, typecheck, unit/component tests, and production bundle
npm run lint
npm run typecheck
npm test
npm run build

# Build production Nginx container locally
docker build -t fractanomics-front:local .
```

## Trunk-Based Workflow & Google Cloud Deployment

1. **Bootstrap GCP & GitHub (one-time):** Run `infra/bootstrap-gcp-github.sh` (or `.ps1`) from the `fractanomics-back` repository (provisions both repositories).
2. **Feature branches -> PR to `main`:** `.github/workflows/ci.yml` (`CI`) validates linting, TypeScript, Vitest suite, Vite build, and Docker build; `.github/workflows/pr-preview.yml` deploys an ephemeral `--no-traffic` tagged revision on `fractanomics-front-cert` (auto-cleaned on close).
3. **Squash-merge to `main`:** `.github/workflows/deploy-cert.yml` builds an immutable `@sha256` digest, resolves `fractanomics-back-cert` automatically, deploys `fractanomics-front-cert`, and smoke-tests both `/health` and `/api/v1/health`. *(Deploy `fractanomics-back` to `cert` before `fractanomics-front`.)*
4. **Promote to `prod`:** Trigger `.github/workflows/promote-prod.yml` via `workflow_dispatch` (gated by `prod` GitHub Environment approval) after promoting `fractanomics-back` to `prod`.
5. **Automated Claude Workflows:** Interactive `@claude` assistant ([`.github/workflows/claude.yml`](.github/workflows/claude.yml)), automated PR review & auto-fix ([`.github/workflows/pr-review.yml`](.github/workflows/pr-review.yml)), and scheduled **Mon/Wed/Fri** (`06:20 UTC`) Claude Opus (Medium) security audit & remediation PRs ([`.github/workflows/security-review.yml`](.github/workflows/security-review.yml); see [`docs/security-review-workflow.md`](docs/security-review-workflow.md)).

> **Note:** Both `fractanomics-front` and `fractanomics-back` use Git **SHA-256** repositories; all workflows use `actions/checkout@v7`.

## License

[MIT](LICENSE)
