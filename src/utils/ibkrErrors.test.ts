import { describe, expect, it } from "vitest";
import { describeIbkrError } from "./ibkrErrors";

describe("describeIbkrError", () => {
  it("maps upstream HTTP 403 to warning with retry action and IP restriction hint", () => {
    const res = describeIbkrError(
      "IBKR_UPSTREAM_UNAVAILABLE",
      "IBKR Flex Web Service returned HTTP 403."
    );
    expect(res.tone).toBe("warning");
    expect(res.primaryAction).toBe("retry");
    expect(res.title).toMatch(/HTTP 403/i);
    expect(res.description).toMatch(/likely still valid/i);
    expect(res.hint).toMatch(/Valid For IP Address/i);
  });

  it("maps non-403 upstream errors to warning with retry action", () => {
    const res = describeIbkrError(
      "IBKR_UPSTREAM_UNAVAILABLE",
      "IBKR Flex Web Service returned HTTP 502."
    );
    expect(res.tone).toBe("warning");
    expect(res.primaryAction).toBe("retry");
    expect(res.title).toBe("Sync failed (IBKR_UPSTREAM_UNAVAILABLE)");
    expect(res.description).toBe("IBKR Flex Web Service returned HTTP 502.");
    expect(res.hint).toBeUndefined();
  });

  it("maps token errors to rose error with update token action", () => {
    const res = describeIbkrError(
      "IBKR_TOKEN_INVALID",
      "IBKR Flex token is expired or invalid."
    );
    expect(res.tone).toBe("error");
    expect(res.primaryAction).toBe("token");
    expect(res.title).toMatch(/token is invalid or expired/i);
  });

  it("maps query and request errors to rose error with update token action", () => {
    for (const code of ["IBKR_QUERY_INVALID", "IBKR_REQUEST_INVALID"]) {
      const res = describeIbkrError(code, "Bad query configuration.");
      expect(res.tone).toBe("error");
      expect(res.primaryAction).toBe("token");
      expect(res.title).toMatch(/query configuration is invalid/i);
    }
  });

  it("maps rate limit errors to warning with retry action", () => {
    for (const code of ["IBKR_RATE_LIMITED", "RATE_LIMITED"]) {
      const res = describeIbkrError(code, "Wait a minute.");
      expect(res.tone).toBe("warning");
      expect(res.primaryAction).toBe("retry");
      expect(res.title).toMatch(/rate limit/i);
    }
  });

  it("maps statement timeout to warning with retry action", () => {
    const res = describeIbkrError("IBKR_STATEMENT_TIMEOUT", "Still generating.");
    expect(res.tone).toBe("warning");
    expect(res.primaryAction).toBe("retry");
    expect(res.title).toMatch(/timed out/i);
  });

  it("maps IBKR_NOT_CONNECTED to error with token/connect action", () => {
    const res = describeIbkrError("IBKR_NOT_CONNECTED", "Connect IBKR first.");
    expect(res.tone).toBe("error");
    expect(res.primaryAction).toBe("token");
    expect(res.title).toMatch(/not connected/i);
  });

  it("falls back safely for unknown or null codes", () => {
    const res = describeIbkrError(null, "");
    expect(res.tone).toBe("warning");
    expect(res.primaryAction).toBe("retry");
    expect(res.title).toBe("Sync failed");
    expect(res.description).toMatch(/Please try again/i);
  });
});
