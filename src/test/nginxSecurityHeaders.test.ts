import { describe, expect, it } from "vitest";
import dockerfile from "../../Dockerfile?raw";
import siteTemplate from "../../nginx/default.conf.template?raw";
import securityHeaders from "../../nginx/security-headers.conf?raw";

const SNIPPET_PATH = "/etc/nginx/snippets/fractanomics-security-headers.conf";
const INCLUDE_DIRECTIVE = `include ${SNIPPET_PATH};`;

function headerValue(name: string): string | null {
  const re = new RegExp(`^\\s*add_header\\s+${name}\\s+"([^"]*)"\\s+always;`, "im");
  const match = securityHeaders.match(re);
  return match ? match[1] : null;
}

function locationBlocks(conf: string): Array<{ header: string; body: string }> {
  const blocks: Array<{ header: string; body: string }> = [];
  const re = /location\s+([^{]+)\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(conf)) !== null) {
    blocks.push({ header: match[1].trim(), body: match[2] });
  }
  return blocks;
}

describe("nginx security response headers", () => {
  it("defines CSP, nosniff, frame, referrer, and permissions headers with `always`", () => {
    const csp = headerValue("Content-Security-Policy");
    expect(csp).not.toBeNull();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("frame-ancestors 'none'");

    expect(headerValue("X-Content-Type-Options")).toBe("nosniff");
    expect(headerValue("X-Frame-Options")).toBe("DENY");
    expect(headerValue("Referrer-Policy")).toBe("no-referrer");
    expect(headerValue("Permissions-Policy")).toContain("camera=()");
  });

  it("includes the header snippet at server level", () => {
    const beforeFirstLocation = siteTemplate.split(/\n\s*location\s/)[0];
    expect(beforeFirstLocation).toContain(INCLUDE_DIRECTIVE);
    expect(beforeFirstLocation).toMatch(/server_tokens\s+off;/);
  });

  it("re-includes the snippet in every location that declares its own add_header", () => {
    const blocks = locationBlocks(siteTemplate);
    expect(blocks.length).toBeGreaterThan(0);
    const withAddHeader = blocks.filter((b) => /\badd_header\b/.test(b.body));
    expect(withAddHeader.map((b) => b.header)).toEqual(
      expect.arrayContaining(["/assets/", "= /index.html"])
    );
    for (const block of withAddHeader) {
      expect(block.body, `location ${block.header}`).toContain(INCLUDE_DIRECTIVE);
    }
  });

  it("ships the snippet into the container image at the included path", () => {
    expect(dockerfile).toMatch(
      new RegExp(`COPY[^\\n]*nginx/security-headers\\.conf\\s+${SNIPPET_PATH.replace(/[.]/g, "\\.")}`)
    );
    expect(dockerfile).toMatch(/install -d[^\n]*\/etc\/nginx\/snippets/);
  });
});
