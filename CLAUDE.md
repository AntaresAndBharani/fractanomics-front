# CLAUDE.md — Fractanomics Frontend

React 19 / TypeScript / Vite single-page app (`AntaresAndBharani/fractanomics-front`) served by Nginx on Cloud Run; proxies `/api/*` to `fractanomics-back`.

## Commands
- Install: `npm ci`
- Lint: `npm run lint` (ESLint 9; `.claude` is ignored)
- Types: `npm run typecheck`
- Tests: `npm test` (Vitest + Testing Library, jsdom)
- Build: `npm run build`
- Vendored plugin integrity: `python3 .github/workflows/scripts/sync_claude_plugins.py --check`

## Layout
- `src/components/` UI (auth screens: `LoginView`, `AccountMenu`, `ChangePasswordModal`); `src/hooks/` (`useAuth`, data and simulation hooks); `src/api/`, `src/strategies/`, `src/utils/`, `src/test/`
- `nginx/` (`default.conf.template`, shared `security-headers.conf`), `Dockerfile`, `docs/architecture.md`
- `.github/workflows/` CI, previews, deploys, Claude workflows; `.claude/plugins/` vendored plugin marketplace (never hand-edit)

## Invariants
- Cookie-session auth with CSRF; `returnTo` must stay open-redirect safe (legacy `/forgot-password` and `/reset-password` are rejected); password resets are operator CLI-only. Legacy `X-Portfolio-Key` / `?pair=` is import-only.
- Security headers live in `nginx/security-headers.conf` and must be included in every `location` that sets headers.
- Repo uses Git `sha256` objects: workflows must use `actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-python@v7`.
- Never put `${{ inputs.* }}` / `${{ github.event.* }}` directly in `run:` blocks; pass them via `env:`.
- Update `docs/architecture.md` whenever systems, entry points, secrets or workflows change; PRs declare `Architecture Impact:`.
- Never commit secrets (names only in docs), `.env`, or temp artifacts (`pr_meta.json`, `pr_diff.txt`, `pr_review_output.json`, `security_review_output.json`).
- Keep files UTF-8 without BOM, LF endings.

## Claude automation
`claude.yml` (@claude), `pr-review.yml` (review, auto-fix, auto-merge), `security-review.yml` (scheduled audit) and `update-claude-plugins.yml` (weekly vendored plugin sync) load plugins from `./.claude/plugins`. Security hints for `security-guidance` are in `.claude/claude-security-guidance.md`.
