import type {
  RecentEntriesStreamFrame,
  RecentEntriesStreamRequest,
} from "../types/entries";
import type {
  BuyHoldHorizonsStreamFrame,
  BuyHoldHorizonsStreamRequest,
  Candle,
  CandleBundleAssetWire,
  CandleBundleResponse,
  CandleFlag,
  CandlesResponse,
  CatalogResponse,
  CompactCandleTuple,
  Interval,
  MarketSearchResponse,
  MarketsResponse,
} from "../types/market";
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

export async function fetchCatalog(signal?: AbortSignal): Promise<CatalogResponse> {
  const response = await fetch("/api/v1/markets/catalog", {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as CatalogResponse;
}

export async function searchMarkets(
  query: string,
  limit = 15,
  signal?: AbortSignal
): Promise<MarketSearchResponse> {
  const params = new URLSearchParams({
    q: query.trim(),
    limit: String(limit),
  });
  const response = await fetch(`/api/v1/markets/search?${params.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as MarketSearchResponse;
}

export async function fetchMarkets(
  signalOrOptions?:
    | AbortSignal
    | { symbols?: readonly string[]; signal?: AbortSignal }
): Promise<MarketsResponse> {
  let signal: AbortSignal | undefined;
  let symbols: readonly string[] | undefined;

  if (
    signalOrOptions &&
    typeof signalOrOptions === "object" &&
    "aborted" in signalOrOptions
  ) {
    signal = signalOrOptions;
  } else if (signalOrOptions && typeof signalOrOptions === "object") {
    signal = signalOrOptions.signal;
    symbols = signalOrOptions.symbols;
  }

  let url = "/api/v1/markets";
  if (symbols && symbols.length > 0) {
    const cleaned = [...new Set(symbols.map((s) => s.trim().toUpperCase()).filter(Boolean))];
    if (cleaned.length > 0) {
      url = `/api/v1/markets?symbols=${encodeURIComponent(cleaned.join(","))}`;
    }
  }

  const response = await fetch(url, {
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

const FLAG_BIT_SYNTHETIC_OHLC = 1;
const FLAG_BIT_ROLL_SUSPECT = 2;

export function compactCandleTuples(candles: readonly Candle[]): CompactCandleTuple[] {
  const out: CompactCandleTuple[] = new Array(candles.length);
  for (let i = 0; i < candles.length; i++) {
    const bar = candles[i];
    let mask = 0;
    if (bar.flags && bar.flags.length > 0) {
      for (const flag of bar.flags) {
        if (flag === "synthetic_ohlc") mask |= FLAG_BIT_SYNTHETIC_OHLC;
        else if (flag === "roll_suspect") mask |= FLAG_BIT_ROLL_SUSPECT;
      }
    }
    out[i] =
      mask !== 0
        ? [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume, mask]
        : [bar.time, bar.open, bar.high, bar.low, bar.close, bar.volume];
  }
  return out;
}

export function expandCompactCandles(tuples: readonly CompactCandleTuple[]): Candle[] {
  const out: Candle[] = new Array(tuples.length);
  for (let i = 0; i < tuples.length; i++) {
    const t = tuples[i];
    const mask = t.length > 6 ? (t[6] ?? 0) : 0;
    if (mask !== 0) {
      const flags: CandleFlag[] = [];
      if (mask & FLAG_BIT_SYNTHETIC_OHLC) flags.push("synthetic_ohlc");
      if (mask & FLAG_BIT_ROLL_SUSPECT) flags.push("roll_suspect");
      out[i] = {
        time: t[0],
        open: t[1],
        high: t[2],
        low: t[3],
        close: t[4],
        volume: t[5],
        flags,
      };
    } else {
      out[i] = {
        time: t[0],
        open: t[1],
        high: t[2],
        low: t[3],
        close: t[4],
        volume: t[5],
      };
    }
  }
  return out;
}

export function bundleAssetToCandlesResponse(
  symbol: string,
  asset: CandleBundleAssetWire
): CandlesResponse {
  return {
    symbol,
    name: asset.name,
    category: asset.category,
    interval: "1D",
    provider: asset.provider,
    upstream_symbol: asset.upstream_symbol,
    decimals: asset.decimals,
    currency: asset.currency ?? "USD",
    stale: false,
    warning: null,
    updated_at: asset.updated_at,
    candles: expandCompactCandles(asset.c),
  };
}

export async function fetchCandlesBundle(
  scope: string,
  options?: { part?: number; refresh?: boolean; signal?: AbortSignal }
): Promise<CandleBundleResponse> {
  const params = new URLSearchParams({ scope: scope.trim() });
  if (typeof options?.part === "number" && options.part > 0) {
    params.set("part", String(options.part));
  }
  if (options?.refresh) {
    params.set("refresh", "true");
  }
  const response = await fetch(`/api/v1/markets/candles/bundle?${params.toString()}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal: options?.signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  return (await response.json()) as CandleBundleResponse;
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

export async function streamBuyHoldHorizons(
  request: BuyHoldHorizonsStreamRequest,
  onFrame: (frame: BuyHoldHorizonsStreamFrame) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch("/api/v1/strategies/buy-hold-horizons/stream", {
    method: "POST",
    headers: {
      Accept: "application/x-ndjson",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  if (!response.body) {
    const text = await response.text();
    for (const rawLine of text.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      onFrame(JSON.parse(trimmed) as BuyHoldHorizonsStreamFrame);
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        onFrame(JSON.parse(trimmed) as BuyHoldHorizonsStreamFrame);
      }
    }
    buffer += decoder.decode();
    const trailing = buffer.trim();
    if (trailing) {
      onFrame(JSON.parse(trailing) as BuyHoldHorizonsStreamFrame);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamRecentEntries(
  request: RecentEntriesStreamRequest,
  onFrame: (frame: RecentEntriesStreamFrame) => void,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch("/api/v1/strategies/recent-entries/stream", {
    method: "POST",
    headers: {
      Accept: "application/x-ndjson",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(response);
  }
  if (!response.body) {
    const text = await response.text();
    for (const rawLine of text.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      onFrame(JSON.parse(trimmed) as RecentEntriesStreamFrame);
    }
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        onFrame(JSON.parse(trimmed) as RecentEntriesStreamFrame);
      }
    }
    buffer += decoder.decode();
    const trailing = buffer.trim();
    if (trailing) {
      onFrame(JSON.parse(trailing) as RecentEntriesStreamFrame);
    }
  } finally {
    reader.releaseLock();
  }
}
