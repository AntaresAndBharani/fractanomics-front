# Fractanomics Front

Interactive **React 19 + TypeScript + Vite + Tailwind CSS** trading terminal powered by TradingView `lightweight-charts`, served via an unprivileged Nginx container on **Google Cloud Run** (`europe-west1`).

## 🗺️ System & Infrastructure Architecture

See [`docs/architecture.md`](docs/architecture.md) for the canonical runtime, Nginx proxy, Cloud Run infrastructure, feature-to-system call matrix, and CI/CD delivery diagrams.

## Features (V1)

- **Core 5 Watchlist Rail:** Live price & session/24h change for `US500`, `US100`, `XAUUSD`, `XAGUSD`, and `BTCUSD` via a single `/api/v1/markets` call.
- **Interactive Charts:** Candlestick & Line views across `15m`, `1H`, `4H`, `1D`, and `1W` timeframes with Volume histogram, client-side **SMA 20** / **EMA 50** overlays, and live crosshair OHLCV readout.
- **Resilience & UX:** Dark mode default with Light toggle (`localStorage`), 60-second auto-refresh paused on background tabs, and explicit **Loading**, **Stale Cache**, **Empty**, and **Error/Retry** states.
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

1. **Bootstrap GCP & GitHub (one-time):** Run `infra/bootstrap-gcp-github.sh` from the `fractanomics-back` repository (provisions both repositories).
2. **Feature branches -> PR to `main`:** `.github/workflows/ci.yml` (`CI`) validates linting, TypeScript, Vitest suite, Vite build, and Docker build; `.github/workflows/pr-preview.yml` deploys an ephemeral `--no-traffic` tagged revision on `fractanomics-front-cert` (auto-cleaned on close).
3. **Squash-merge to `main`:** `.github/workflows/deploy-cert.yml` builds an immutable `@sha256` digest, resolves `fractanomics-back-cert` automatically, deploys `fractanomics-front-cert`, and smoke-tests both `/healthz` and `/api/v1/health`. *(Deploy `fractanomics-back` to `cert` before `fractanomics-front`.)*
4. **Promote to `prod`:** Trigger `.github/workflows/promote-prod.yml` via `workflow_dispatch` (gated by `prod` GitHub Environment approval) after promoting `fractanomics-back` to `prod`.

> **Note:** Both `fractanomics-front` and `fractanomics-back` use Git **SHA-256** repositories; all workflows use `actions/checkout@v7`.

## License

[MIT](LICENSE)
