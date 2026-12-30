import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const workflowsDir = join(__dirname, "..", "..", ".github", "workflows");

// Untrusted / event-derived contexts must reach shell scripts via `env:` only,
// never as `${{ ... }}` interpolated directly into a `run:` block (CWE-78).
// The scan covers the whole expression body, so wrapped forms such as
// `format('{0}', inputs.x)` or `a || github.event.x` are caught too.
// `github.event_name` is a trusted constant and stays allowed.
const UNTRUSTED_EXPR_RE =
  /\$\{\{(?:(?!\}\}).)*?(?:github\.event(?!_)|\binputs\.|github\.head_ref)/;

function findRunBlockInjections(yaml: string): string[] {
  const hits: string[] = [];
  const lines = yaml.split("\n");
  let runIndent = -1;
  lines.forEach((line, i) => {
    const trimmed = line.trimStart();
    const indent = line.length - trimmed.length;
    if (runIndent >= 0) {
      if (trimmed && indent <= runIndent) {
        runIndent = -1;
      } else {
        if (UNTRUSTED_EXPR_RE.test(line)) hits.push(`${i + 1}: ${trimmed}`);
        return;
      }
    }
    const run = /^(?:-\s+)?run:\s*(.*)$/.exec(trimmed);
    if (!run) return;
    if (/^[|>][-+]?\s*$/.test(run[1])) {
      runIndent = indent;
    } else if (UNTRUSTED_EXPR_RE.test(run[1])) {
      hits.push(`${i + 1}: ${trimmed}`);
    }
  });
  return hits;
}

describe("GitHub Actions expression injection guard", () => {
  it("detects untrusted expressions inside run blocks", () => {
    const sample = [
      "steps:",
      "  - name: bad",
      "    run: |",
      '      PR_NUM="${{ github.event.pull_request.number }}"',
      "  - name: ok",
      "    env:",
      "      PR_NUMBER: ${{ github.event.pull_request.number }}",
      "    run: |",
      '      PR_NUM="${PR_NUMBER}"',
      "  - run: echo ${{ inputs.target }}",
      "  - name: wrapped",
      "    run: |",
      "      echo ${{ format('{0}', inputs.target) }}",
      "  - name: trusted constant",
      "    run: |",
      "      echo ${{ github.event_name }}",
    ].join("\n");
    expect(findRunBlockInjections(sample)).toHaveLength(3);
  });

  const files = readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f));
  it.each(files)("%s passes event/input contexts to run blocks via env only", (file) => {
    const yaml = readFileSync(join(workflowsDir, file), "utf8");
    expect(findRunBlockInjections(yaml)).toEqual([]);
  });
});
