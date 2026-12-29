import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const pluginsDir = join(root, ".claude", "plugins");
const workflows = join(root, ".github", "workflows");
const MARKETPLACE = "fractanomics-official-plugins";

const read = (p: string): string => readFileSync(p, "utf8");
const manifest = JSON.parse(read(join(pluginsDir, "manifest.json")));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe("vendored Claude plugins", () => {
  it("matches the manifest file set and SHA-256 checksums", () => {
    for (const name of manifest.plugins as string[]) {
      const dir = join(pluginsDir, "plugins", name);
      const expected = manifest.plugin_metadata[name].files as Record<string, string>;
      const actual = walk(dir).map((f) => relative(dir, f).split("\\").join("/"));
      expect(actual.sort()).toEqual(Object.keys(expected).sort());
      for (const rel of actual) {
        const data = readFileSync(join(dir, rel));
        expect(createHash("sha256").update(data).digest("hex")).toBe(expected[rel]);
      }
    }
  });

  it("lists exactly the manifest plugins in marketplace.json", () => {
    const mp = JSON.parse(read(join(pluginsDir, ".claude-plugin", "marketplace.json")));
    expect(mp.name).toBe(MARKETPLACE);
    expect(mp.plugins.map((p: { name: string }) => p.name).sort()).toEqual(
      [...manifest.plugins].sort(),
    );
  });

  it("keeps excluded content out of the vendored tree", () => {
    const files = walk(pluginsDir).map((f) => relative(pluginsDir, f));
    expect(files.some((f) => f.endsWith(".png"))).toBe(false);
    expect(files.some((f) => /(^|\/)tests\//.test(f))).toBe(false);
  });
});

describe("Claude workflows", () => {
  it.each([
    ["claude", ["code-review", "pr-review-toolkit", "security-guidance", "frontend-design"]],
    ["pr-review", ["code-review", "pr-review-toolkit", "security-guidance"]],
    ["security-review", ["security-guidance"]],
  ])("%s loads the vendored marketplace", (name, plugins) => {
    const text = read(join(workflows, `${name}.yml`));
    expect(text).toContain("plugin_marketplaces: ./.claude/plugins");
    for (const plugin of plugins) expect(text).toContain(`${plugin}@${MARKETPLACE}`);
    for (const m of text.matchAll(new RegExp(`(\\S+)@${MARKETPLACE}`, "g"))) {
      expect(manifest.plugins).toContain(m[1]);
    }
  });

  it("keeps PR review auto-merge intact", () => {
    const text = read(join(workflows, "pr-review.yml"));
    expect(text).toContain("gh pr merge");
    expect(text).toContain("--match-head-commit");
    expect(text).toContain("[skip pr-review]");
    expect(text).toContain("baseRefName,comments,labels");
  });

  it("does not expose GH_TOKEN at job level in security review", () => {
    const text = read(join(workflows, "security-review.yml"));
    expect(text).toMatch(/Publish security report[\s\S]*GH_TOKEN:/);
    expect(text.split("steps:")[0]).not.toContain("GH_TOKEN");
  });

  it("update workflow honours the contract", () => {
    const file = join(workflows, "update-claude-plugins.yml");
    expect(existsSync(file)).toBe(true);
    const text = read(file);
    expect(text).toContain('cron: "20 5 * * 0"');
    expect(text).toContain("actions/checkout@v7");
    expect(text).toContain("actions/setup-python@v7");
    for (const flag of ["--sync", "--check", "--publish"]) expect(text).toContain(flag);
    for (const m of text.matchAll(/run: \|\n((?:\s{10,}.*\n)+)/g)) {
      expect(m[1]).not.toContain("${{");
    }
  });

  it("gates plugin hook changes and needs-human-review before [skip pr-review]", () => {
    const text = read(join(workflows, "pr-review.yml"));
    expect(text).toContain("needs-human-review");
    expect(text).toContain("pr-review-hooks-gate");
    expect(text).toContain("^\\.claude/plugins/(.*/)?hooks(/|$)");
    expect(text).toContain("PR_FILES=$(gh api --paginate");
    expect(text).toContain('<<< "$PR_FILES"');
    expect(text.indexOf("pr-review-hooks-gate")).toBeLessThan(text.indexOf('"[skip pr-review]"'));
  });

  it.each(["claude", "pr-review", "security-review"])("disables LLM hooks in %s", (name) => {
    const text = read(join(workflows, `${name}.yml`));
    for (const guard of [
      'ENABLE_CODE_SECURITY_REVIEW: "0"',
      'ENABLE_STOP_REVIEW: "0"',
      'ENABLE_COMMIT_REVIEW: "0"',
    ]) {
      expect(text).toContain(guard);
    }
  });

  it("uses ORCHESTRATION_PAT fallback on update workflow checkout", () => {
    const text = read(join(workflows, "update-claude-plugins.yml"));
    expect(text).toContain("token: ${{ secrets.ORCHESTRATION_PAT || secrets.GITHUB_TOKEN }}");
  });
});
