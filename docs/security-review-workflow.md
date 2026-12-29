# Scheduled Security Review Workflow

Automated **Security Expert & Remediation** workflow powered by the **Claude GitHub App** (`anthropics/claude-code-action@v1`) running the latest **Claude Opus** model (`--model opus`) at **Medium effort** (`--effort medium`) every **Monday, Wednesday, and Friday**.

## Schedule & Triggers

| Trigger | Configuration | Purpose |
| :--- | :--- | :--- |
| Scheduled | `cron: "20 6 * * 1,3,5"` (Mon / Wed / Fri at `06:20 UTC`) | Staggered 20 minutes after `fractanomics-back` (`06:00 UTC`) to avoid concurrent Opus quota bursts. |
| Manual (`workflow_dispatch`) | `dry_run` (`false`), `open_as_draft` (`false`) | Allows on-demand audits, dry-run Step Summary checks, or optional Draft PR creation. |

## Files

- [`.github/workflows/security-review.yml`](../.github/workflows/security-review.yml) — GitHub Actions workflow (`actions/checkout@v7` & `actions/setup-node@v7` for SHA-256 Git compliance).
- [`.github/workflows/prompts/security-review.md`](../.github/workflows/prompts/security-review.md) — Tailored React/TypeScript/Nginx/npm security audit prompt, severity rubric, verification rules, and JSON output schema.
- [`.github/workflows/scripts/security_review_publish.py`](../.github/workflows/scripts/security_review_publish.py) — Shared stdlib Python publisher that classifies findings, syncs labels, writes `$GITHUB_STEP_SUMMARY`, and opens/updates the rolling PR or tracking issue.

## Workflow Lifecycle

1. **Token Check:** Gracefully skips with a `::notice::` if `CLAUDE_CODE_OAUTH_TOKEN` is missing.
2. **Environment Setup:** Checks out `main` (`fetch-depth: 0`), records `BASE_SHA`, sets up Node.js 22, and runs `npm ci`.
3. **Audit & Remediation (Claude Opus Medium):**
   - Scans the repository using `--model opus --effort medium --max-turns 120 --permission-mode default --allowedTools "Read,Write,Edit,MultiEdit,Grep,Glob,Bash" --disallowedTools "Agent,Task"`.
   - Applies safe, minimal in-place fixes for confirmed vulnerabilities with focused regression tests (`*.test.ts` / `*.test.tsx`).
   - Runs `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` synchronously.
   - Emits `security_review_output.json` in the repo root (never runs `git commit`, `git push`, or `gh pr create` itself).
4. **Deterministic Publication (`security_review_publish.py`):**
   - Copies `security_review_output.json` to `/tmp/security_review_output.json` and deletes the workspace copy before staging.
   - Recomputes severity counts and always renders all four sections (**Critical**, **High**, **Medium**, **Low**) in `$GITHUB_STEP_SUMMARY`.
   - **Code fixes present:** Commits and pushes to the rolling branch `security/automated-audit` (skipping redundant pushes when the tree is unchanged) and opens/updates a **Ready for review (non-draft) PR** targeting `main` with PR template sections (`Change Summary`, `Vulnerability Classification`, `Pre-PR Audit & Blast-Radius`, `Verification Checklist`).
   - **Manual-action-only findings (no code diff):** Creates or updates a single deduplicated tracking issue marked with `<!-- automated-security-audit-unfixed -->`.
   - **Zero findings:** Writes a clean Step Summary and exits green without creating a branch or PR.
5. **PR Review Integration:** Because remediation PRs open as **Ready for review (non-draft)** by default, `CI`, `PR Preview`, and automated `PR Review` run immediately. Pass `open_as_draft=true` on manual `workflow_dispatch` if you want to hold a PR in Draft first.

## Severity Classification & Labels

| Severity | Label | Color | Definition |
| :--- | :--- | :--- | :--- |
| 🔴 **Critical** | `severity:critical` | `#B60205` | Unauthenticated RCE, direct credential exposure, or arbitrary script execution affecting all users. |
| 🟠 **High** | `severity:high` | `#D93F0B` | Stored/reflected XSS, exploitable CSV/URL/command injection, high runtime CVE, capability-key leak, or write-permission Actions injection. |
| 🟡 **Medium** | `severity:medium` | `#FBCA04` | Missing important HTTP security headers, unsafe JSON import/prototype-pollution risk, moderate runtime CVE, or broad workflow permissions. |
| 🔵 **Low** | `severity:low` | `#0E8A16` | Minor hardening improvements, low-risk dev-only CVE, or defensive validation/logging hygiene. |

All remediation PRs and tracking issues also carry `security` (`#B60205`) and `automated-security-audit` (`#5319E7`). Labels are created/updated idempotently (`--force`) and stale `severity:*` labels are removed when a rolling PR is updated.

## Frontend Audit Scope (`fractanomics-front`)

- React 19 / TypeScript XSS vectors (`dangerouslySetInnerHTML`, unsafe DOM/URLs), query parameter sanitization (`?sd=`, `?view=`, reset `?token=`, `returnTo`), CSV formula injection (`buildStrategyCsv`, `buildBuyHoldProfitCsv`), prototype pollution / JSON import safety, and `localStorage` parsing.
- Session-auth UI hygiene (login/reset flows, redirect targets, token scrubbing), legacy capability key (`X-Portfolio-Key` / `?pair=`) import-only privacy hygiene, and secret scanning.
- Nginx reverse-proxy headers (`CSP`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), `/api/*` proxy traversal/header hardening, `nginx/15-fractanomics.envsh` shell safety, and unprivileged container hygiene.
- `package.json` / `package-lock.json` dependency CVEs (`npm audit --json` + safe non-breaking fixes).
- `.github/workflows/` expression injection, least-privilege permissions, and SHA-256 actions compliance.

## Vendored Claude Plugins

The run loads `security-guidance@fractanomics-official-plugins` from the vendored marketplace at `.claude/plugins/` (pinned upstream SHA, SHA-256 manifest verified by `python3 .github/workflows/scripts/sync_claude_plugins.py --check`). Only its deterministic pattern rules are enabled (`ENABLE_PATTERN_RULES=1`, `ENABLE_STOP_REVIEW=0`, `ENABLE_COMMIT_REVIEW=0`). Project guidance is in `.claude/claude-security-guidance.md`. Plugins are refreshed weekly by `update-claude-plugins.yml`. `GH_TOKEN` is scoped to the publish step only (not exposed to `npm ci` or Claude).

## Required Secrets & Permissions

- **Secret names only** (never commit values):
  - `CLAUDE_CODE_OAUTH_TOKEN` — Claude GitHub App OAuth token for `anthropics/claude-code-action@v1`.
  - `ORCHESTRATION_PAT` *(optional, recommended)* — Enables opening PRs that trigger `CI` and `PR Preview`; falls back to `GITHUB_TOKEN`.
- **Workflow permissions:** `contents: write`, `issues: write`, `pull-requests: write`, `id-token: write`, `actions: read`.

## Manual Execution

```bash
# Dry-run scan (Step Summary only, no branch/PR/issue)
gh workflow run security-review.yml -R AntaresAndBharani/fractanomics-front -f dry_run=true

# Live scan opening a Ready-for-Review remediation PR if fixes are produced
gh workflow run security-review.yml -R AntaresAndBharani/fractanomics-front -f dry_run=false

# Optional: hold remediation PR in Draft first
gh workflow run security-review.yml -R AntaresAndBharani/fractanomics-front -f dry_run=false -f open_as_draft=true
```

## Cross-Repository Rollout Blueprint

To adopt this workflow in another `AntaresAndBharani` repository:

1. Copy `.github/workflows/scripts/security_review_publish.py` verbatim.
2. Copy `.github/workflows/security-review.yml` and stagger its Mon/Wed/Fri UTC cron by 20–30 minutes from existing repos to avoid concurrent Opus quota spikes.
3. Adjust checkout/setup action versions for the target repo's Git object format (`@v7` for SHA-256 repos, `@v4`+ for SHA-1 repos) and install that stack's test/lint/audit tools.
4. Tailor `.github/workflows/prompts/security-review.md` to the repository's threat model, architecture invariants, and verification commands.
5. Update `docs/architecture.md` (View 2 Mermaid diagram and Automation & Pipeline Matrix) and `README.md` in the same PR.
6. Ensure `CLAUDE_CODE_OAUTH_TOKEN` (and optionally `ORCHESTRATION_PAT`) are configured in the repository's GitHub Actions secrets.
