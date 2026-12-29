# Project security guidance (fractanomics-front)

- Never use `dangerouslySetInnerHTML` or unvalidated `href`/`src` values; reject `javascript:` and `data:` URLs.
- `returnTo` and any redirect target must be same-origin relative paths. Reset tokens (`?token=`) must never be logged or sent to third parties.
- CSV exporters (`buildStrategyCsv`, `buildBuyHoldProfitCsv`) must neutralize formula-leading characters. Treat backup/restore JSON and `localStorage` content as untrusted (no prototype pollution).
- Keep response headers in `nginx/security-headers.conf` and included in every `location` that defines `add_header`.
- GitHub Actions: no `${{ inputs.* }}` or `${{ github.event.* }}` in `run:` blocks, least-privilege `permissions:`, `@v7` actions (SHA-256 repo).
- Secrets are referenced by name only (`CLAUDE_CODE_OAUTH_TOKEN`, `ORCHESTRATION_PAT`); never commit values.
