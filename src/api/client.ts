import type { CandlesResponse, Interval, MarketsResponse } from "../types/market";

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
      detail?: string | { code?: string; message?: string };
    };
    if (typeof payload.detail === "string" && payload.detail.trim()) {
      message = payload.detail;
    } else if (payload.detail && typeof payload.detail === "object") {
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
