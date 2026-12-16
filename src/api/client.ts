import type { CandlesResponse, Interval, MarketsResponse } from "../types/market";
import type {
  PortfolioDocument,
  PortfolioEnvelope,
  PortfolioEnvelopeResponseWire,
} from "../types/portfolio";
import {
  fromPortfolioEnvelopeWire,
  toPortfolioDocumentWire,
} from "../utils/portfolioEngine";

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status})`;
  let code: string | undefined;

  try {
    const payload = (await response.json()) as {
      detail?:
        | string
        | { code?: string; message?: string }
        | Array<{ msg?: string; loc?: unknown[] }>;
    };
    if (typeof payload.detail === "string" && payload.detail.trim()) {
      message = payload.detail;
    } else if (Array.isArray(payload.detail) && payload.detail.length > 0) {
      const msgs = payload.detail
        .map((item) => (item && typeof item.msg === "string" ? item.msg.trim() : ""))
        .filter(Boolean);
      if (msgs.length > 0) {
        message = msgs.join("; ");
      }
      code = "VALIDATION_ERROR";
    } else if (
      payload.detail &&
      typeof payload.detail === "object" &&
      !Array.isArray(payload.detail)
    ) {
      if (payload.detail.message) {
        message = payload.detail.message;
      }
      if (payload.detail.code) {
        code = payload.detail.code;
      }
    }
  } catch {
    if (response.statusText) {
      message = `${response.status} ${response.statusText}`;
    }
  }

  return new ApiError(message, response.status, code);
}

function stripEtagQuotes(raw: string | null): string | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  if (cleaned.startsWith("W/")) {
    cleaned = cleaned.slice(2).trim();
  }
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return /^\d+$/.test(cleaned) ? cleaned : null;
}

export async function fetchMarkets(signal?: AbortSignal): Promise<MarketsResponse> {
  const response = await fetch("/api/v1/markets", {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as MarketsResponse;
}

export async function fetchCandles(
  symbol: string,
  interval: Interval,
  signal?: AbortSignal
): Promise<CandlesResponse> {
  const encodedSymbol = encodeURIComponent(symbol);
  const encodedInterval = encodeURIComponent(interval);
  const response = await fetch(
    `/api/v1/markets/${encodedSymbol}/candles?interval=${encodedInterval}`,
    {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    }
  );
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as CandlesResponse;
}

export async function fetchPortfolio(
  portfolioKey: string,
  signal?: AbortSignal
): Promise<PortfolioEnvelope> {
  const response = await fetch("/api/v1/portfolio", {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-Portfolio-Key": portfolioKey,
    },
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const wire = (await response.json()) as PortfolioEnvelopeResponseWire;
  const envelope = fromPortfolioEnvelopeWire(wire);
  const headerVersion = stripEtagQuotes(response.headers?.get?.("ETag") ?? null);
  return {
    version: headerVersion ?? envelope.version,
    portfolio: envelope.portfolio,
  };
}

export async function savePortfolio(
  portfolioKey: string,
  document: PortfolioDocument,
  expectedVersion: string,
  signal?: AbortSignal
): Promise<PortfolioEnvelope> {
  const cleanVersion = stripEtagQuotes(expectedVersion) ?? expectedVersion.trim();
  const response = await fetch("/api/v1/portfolio", {
    method: "PUT",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Portfolio-Key": portfolioKey,
      "If-Match": `"${cleanVersion}"`,
    },
    body: JSON.stringify(toPortfolioDocumentWire(document)),
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  const wire = (await response.json()) as PortfolioEnvelopeResponseWire;
  const envelope = fromPortfolioEnvelopeWire(wire);
  const headerVersion = stripEtagQuotes(response.headers?.get?.("ETag") ?? null);
  return {
    version: headerVersion ?? envelope.version,
    portfolio: envelope.portfolio,
  };
}
