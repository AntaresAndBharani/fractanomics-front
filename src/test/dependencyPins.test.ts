import { describe, expect, it } from "vitest";
import lockfileText from "../../package-lock.json?raw";

// Regression guard for security-patched transitive dependencies. A lockfile
// regeneration must never silently reintroduce a version with a known CVE.
const MINIMUM_PATCHED: Record<string, string> = {
  // GHSA-8862-65x6-997w / GHSA-25qv-j4h4-x525 (DoS), fixed in 8.23.4.
  ws: "8.23.4",
};

function compareSemver(a: string, b: string): number {
  const pa = a.split("-")[0].split(".").map(Number);
  const pb = b.split("-")[0].split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

describe("security-patched dependency pins", () => {
  const lock = JSON.parse(lockfileText) as {
    packages: Record<string, { version?: string }>;
  };

  for (const [name, minimum] of Object.entries(MINIMUM_PATCHED)) {
    it(`resolves every ${name} install to >= ${minimum}`, () => {
      const installs = Object.entries(lock.packages).filter(([path]) =>
        path.endsWith(`node_modules/${name}`)
      );
      expect(installs.length).toBeGreaterThan(0);
      for (const [path, meta] of installs) {
        expect(meta.version, path).toBeDefined();
        const version = meta.version as string;
        // Only enforce within the vulnerable 8.x major line.
        if (version.startsWith(`${minimum.split(".")[0]}.`)) {
          expect(compareSemver(version, minimum), `${path}@${version}`).toBeGreaterThanOrEqual(0);
        }
      }
    });
  }
});
