import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IbkrAccountView } from "./IbkrAccountView";
import type { UseIbkrAccountResult } from "../hooks/useIbkrAccount";
import type { IbkrSnapshotDocument } from "../types/ibkr";

vi.mock("./IbkrNavChart", () => ({
  IbkrNavChart: ({ baseCurrency }: { baseCurrency: string }) => (
    <div data-testid="ibkr-nav-chart-stub">NAV Chart ({baseCurrency})</div>
  ),
}));

const SAMPLE_SNAPSHOT: IbkrSnapshotDocument = {
  schema_version: 1,
  synced_at: "2026-12-30T17:40:00Z",
  source: "flex_api",
  statement_from: "2026-01-01",
  statement_to: "2026-12-29",
  resolved_instruments: [],
  accounts: [
    {
      summary: {
        account_id: "U10924821",
        account_alias: "Main",
        base_currency: "EUR",
        report_date: "2026-12-29",
        nav_base: 10000,
        invested_base: 6000,
        cash_base: 4000,
        unrealized_pnl_base: 1000,
        unrealized_pnl_pct: 20,
        realized_pnl_base: 500,
        mapped_positions_count: 1,
        unmapped_positions_count: 1,
      },
      positions: [
        {
          account_id: "U10924821",
          ibkr_symbol: "NVDA",
          portal_symbol: "NVDA",
          mapped: true,
          description: "NVIDIA CORP",
          asset_category: "STK",
          listing_exchange: "NASDAQ",
          isin: "US67066G1040",
          conid: "4815747",
          currency: "USD",
          quantity: 10,
          multiplier: 1,
          avg_cost: 100,
          eod_price: 140,
          position_value_native: 1400,
          position_value_base: 1260,
          cost_basis_base: 900,
          unrealized_pnl_base: 360,
          unrealized_pnl_pct: 40,
          fx_rate_to_base: 0.9,
          report_date: "2026-12-29",
        },
        {
          account_id: "U10924821",
          ibkr_symbol: "SPX C6000",
          portal_symbol: null,
          mapped: false,
          description: "SPX Call",
          asset_category: "OPT",
          listing_exchange: "CBOE",
          isin: "",
          conid: "99999",
          currency: "USD",
          quantity: 1,
          multiplier: 100,
          avg_cost: 10,
          eod_price: 15,
          position_value_native: 1500,
          position_value_base: 1350,
          cost_basis_base: 900,
          unrealized_pnl_base: 450,
          unrealized_pnl_pct: 50,
          fx_rate_to_base: 0.9,
          report_date: "2026-12-29",
        },
      ],
      trades: [
        {
          trade_id: "T1",
          account_id: "U10924821",
          trade_date: "2026-12-20",
          date_time: "2026-12-20 15:30:00",
          ibkr_symbol: "NVDA",
          portal_symbol: "NVDA",
          mapped: true,
          description: "NVIDIA CORP",
          asset_category: "STK",
          side: "BUY",
          quantity: 10,
          trade_price: 100,
          proceeds: -1000,
          commission: -1,
          currency: "USD",
          realized_pnl_base: 0,
          fx_rate_to_base: 0.9,
        },
      ],
      cash_balances: [
        {
          account_id: "U10924821",
          currency: "EUR",
          ending_cash: 4000,
          fx_rate_to_base: 1,
          base_value: 4000,
          interest_ytd: 45,
          dividends_ytd: 120,
        },
      ],
      cash_flows: [
        {
          transaction_id: "TX1",
          account_id: "U10924821",
          date: "2026-12-15",
          flow_type: "Dividends",
          ibkr_symbol: "NVDA",
          portal_symbol: "NVDA",
          description: "NVDA Div",
          currency: "USD",
          gross_amount: 10,
          withholding_tax: 0,
          net_amount_base: 9,
          fx_rate_to_base: 0.9,
        },
      ],
      nav_history: [],
    },
  ],
};

function makeBaseIbkr(overrides: Partial<UseIbkrAccountResult> = {}): UseIbkrAccountResult {
  return {
    status: {
      connected: false,
      has_snapshot: false,
      encryption_configured: true,
      token_hint: null,
      query_id: null,
      token_expires_at: null,
      token_expiring_soon: false,
      token_expired: false,
      last_synced_at: null,
      last_sync_source: null,
      last_sync_error: null,
      last_sync_error_code: null,
      account_ids: [],
    },
    snapshot: null,
    loading: false,
    syncing: false,
    error: null,
    errorCode: null,
    liveOverlay: true,
    maskIds: true,
    setLiveOverlay: vi.fn(),
    setMaskIds: vi.fn(),
    selectedAccountId: null,
    setSelectedAccountId: vi.fn(),
    activeValuation: null,
    ibkrHeldBySymbol: new Map(),
    ibkrHoldingsBySymbol: new Map(),
    ibkrHeldSymbols: [],
    ibkrVirtualWatchlist: null,
    ibkrCatalogInstruments: [],
    reload: vi.fn(async () => {}),
    saveConnection: vi.fn(async () => ({ ok: true })),
    disconnect: vi.fn(async () => ({ ok: true })),
    syncNow: vi.fn(async () => ({ ok: true })),
    uploadXml: vi.fn(async () => ({ ok: true })),
    clearError: vi.fn(),
    ...overrides,
  };
}

describe("IbkrAccountView", () => {
  it("renders onboarding empty state when no snapshot exists", () => {
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={makeBaseIbkr()}
        onInspectSymbol={vi.fn()}
      />
    );
    expect(
      screen.getByText(/Connect your Interactive Brokers account/i)
    ).toBeInTheDocument();
    expect(screen.getByTestId("ibkr-open-flex-setup")).toBeInTheDocument();
    expect(screen.getByTestId("ibkr-open-xml-upload")).toBeInTheDocument();
  });

  it("renders populated KPIs, switches tabs, toggles live overlay, and inspects chart", () => {
    const onInspectSymbol = vi.fn();
    const setLiveOverlay = vi.fn();
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      status: {
        ...makeBaseIbkr().status,
        connected: true,
        has_snapshot: true,
        token_hint: "••••4821",
        query_id: "1048291",
      },
      selectedAccountId: "U10924821",
      setLiveOverlay,
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p, idx) => ({
          ...p,
          markPrice: p.eod_price,
          usingLive: idx === 0,
          liveSkippedReason: idx === 1 ? "currency_mismatch" : null,
          liveQuoteCurrency: idx === 1 ? "EUR" : null,
          costBasisAvailable: true,
          displayValueBase: p.position_value_base,
          displayUnrealizedBase: p.unrealized_pnl_base,
          displayUnrealizedPct: p.unrealized_pnl_pct,
          intradayDeltaBase: 0,
          weightNavPct: (p.position_value_base / 10000) * 100,
        })),
        navBase: 10000,
        investedBase: 6000,
        cashBase: 4000,
        unrealizedBase: 1000,
        unrealizedPct: 20,
        costBasisCoveredCount: 2,
        missingCostBasisCount: 0,
        realizedBase: 500,
        intradayDeltaBase: 0,
        liveMappedCount: 1,
      },
    });

    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={onInspectSymbol}
      />
    );

    expect(screen.getByText(/U\*\*\*4821/)).toBeInTheDocument();
    expect(screen.getByText("IBKR-only")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Weight" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Unrealized P&L (EUR)" })).toBeInTheDocument();
    expect(screen.queryByTestId("ibkr-missing-cost-basis-banner")).not.toBeInTheDocument();
    const nvdaWeight = screen.getByTestId("ibkr-position-weight-NVDA");
    expect(nvdaWeight).toHaveTextContent("12.6%");
    expect(nvdaWeight).toHaveAttribute(
      "title",
      expect.stringContaining("12.60% of 10,000.00 EUR NAV")
    );
    expect(screen.getByTestId("ibkr-position-weight-SPX C6000")).toHaveTextContent("13.5%");
    expect(
      screen.getByTitle(/Live quote currency \(EUR\) differs from IBKR holding currency \(USD\)/i)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("ibkr-live-toggle"));
    expect(setLiveOverlay).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByRole("button", { name: /Chart/i }));
    expect(onInspectSymbol).toHaveBeenCalledWith("NVDA");

    fireEvent.click(screen.getByRole("tab", { name: /Trades \(1\)/i }));
    expect(screen.getByText("BUY")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Cash & FX/i }));
    expect(screen.getByText("EUR")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Dividends & Flows/i }));
    expect(screen.getByText("Dividends")).toBeInTheDocument();
  });

  it("renders amber guidance banner and em-dash cells when cost basis is missing", () => {
    const syncNow = vi.fn(async () => ({ ok: true }));
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      status: {
        ...makeBaseIbkr().status,
        connected: true,
        has_snapshot: true,
        token_hint: "••••4821",
        query_id: "1048291",
      },
      syncNow,
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p) => ({
          ...p,
          avg_cost: 0,
          cost_basis_base: 0,
          cost_basis_available: false,
          markPrice: p.eod_price,
          usingLive: false,
          liveSkippedReason: null,
          liveQuoteCurrency: null,
          costBasisAvailable: false,
          displayValueBase: p.position_value_base,
          displayUnrealizedBase: null,
          displayUnrealizedPct: null,
          intradayDeltaBase: 0,
          weightNavPct: (p.position_value_base / 10000) * 100,
        })),
        navBase: 10000,
        investedBase: 6000,
        cashBase: 4000,
        unrealizedBase: null,
        unrealizedPct: null,
        costBasisCoveredCount: 0,
        missingCostBasisCount: 2,
        realizedBase: 0,
        intradayDeltaBase: 0,
        liveMappedCount: 0,
      },
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    const banner = screen.getByTestId("ibkr-missing-cost-basis-banner");
    expect(banner).toHaveTextContent(/Cost basis is missing from your IBKR Flex statement/i);
    expect(banner).toHaveTextContent(/Cost Basis Price/i);
    expect(banner).toHaveTextContent(/Account Information/i);

    const kpi = screen.getByTestId("ibkr-kpi-unrealized");
    expect(kpi).toHaveTextContent("—");
    expect(kpi).toHaveTextContent(/Cost basis missing in Flex XML/i);

    // Clicking Sync Now in banner triggers syncNow
    const syncButtons = screen.getAllByRole("button", { name: /^Sync Now$/i });
    fireEvent.click(syncButtons[0]);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("renders partial cost basis coverage count in KPI card", () => {
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p, idx) => ({
          ...p,
          avg_cost: idx === 0 ? 0 : p.avg_cost,
          cost_basis_base: idx === 0 ? 0 : p.cost_basis_base,
          markPrice: p.eod_price,
          usingLive: false,
          liveSkippedReason: null,
          liveQuoteCurrency: null,
          costBasisAvailable: idx !== 0,
          displayValueBase: p.position_value_base,
          displayUnrealizedBase: idx === 0 ? null : p.unrealized_pnl_base,
          displayUnrealizedPct: idx === 0 ? null : p.unrealized_pnl_pct,
          intradayDeltaBase: 0,
          weightNavPct: (p.position_value_base / 10000) * 100,
        })),
        navBase: 10000,
        investedBase: 6000,
        cashBase: 4000,
        unrealizedBase: 450,
        unrealizedPct: 50,
        costBasisCoveredCount: 1,
        missingCostBasisCount: 1,
        realizedBase: 0,
        intradayDeltaBase: 0,
        liveMappedCount: 0,
      },
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    expect(screen.getByTestId("ibkr-missing-cost-basis-banner")).toHaveTextContent(
      /1 of 2 open positions/i
    );
    expect(screen.getByTestId("ibkr-kpi-unrealized")).toHaveTextContent(
      /\+50\.00% on cost \(1 of 2 with cost\)/i
    );
  });

  it("renders dash for unavailable weight and signed percentage for short positions", () => {
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p, idx) => ({
          ...p,
          markPrice: p.eod_price,
          usingLive: false,
          liveSkippedReason: null,
          liveQuoteCurrency: null,
          costBasisAvailable: true,
          displayValueBase: idx === 1 ? -500 : p.position_value_base,
          displayUnrealizedBase: p.unrealized_pnl_base,
          displayUnrealizedPct: p.unrealized_pnl_pct,
          intradayDeltaBase: 0,
          weightNavPct: idx === 0 ? null : -5,
        })),
        navBase: 10000,
        investedBase: 760,
        cashBase: 4000,
        unrealizedBase: 1000,
        unrealizedPct: 20,
        costBasisCoveredCount: 2,
        missingCostBasisCount: 0,
        realizedBase: 500,
        intradayDeltaBase: 0,
        liveMappedCount: 0,
      },
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    const nvdaWeight = screen.getByTestId("ibkr-position-weight-NVDA");
    expect(nvdaWeight).toHaveTextContent("—");
    expect(nvdaWeight).toHaveAttribute("title", "Weight unavailable (NAV ≤ 0)");

    const spxWeight = screen.getByTestId("ibkr-position-weight-SPX C6000");
    expect(spxWeight).toHaveTextContent("-5.0%");
  });

  it("renders error banner while preserving cached snapshot", () => {
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      error: "IBKR Flex token is expired.",
      errorCode: "IBKR_TOKEN_INVALID",
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p) => ({
          ...p,
          markPrice: p.eod_price,
          usingLive: false,
          liveSkippedReason: null,
          liveQuoteCurrency: null,
          costBasisAvailable: true,
          displayValueBase: p.position_value_base,
          displayUnrealizedBase: p.unrealized_pnl_base,
          displayUnrealizedPct: p.unrealized_pnl_pct,
          intradayDeltaBase: 0,
          weightNavPct: (p.position_value_base / 10000) * 100,
        })),
        navBase: 10000,
        investedBase: 6000,
        cashBase: 4000,
        unrealizedBase: 1000,
        unrealizedPct: 20,
        costBasisCoveredCount: 2,
        missingCostBasisCount: 0,
        realizedBase: 500,
        intradayDeltaBase: 0,
        liveMappedCount: 0,
      },
    });
    render(
      <IbkrAccountView
        theme="light"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/IBKR_TOKEN_INVALID/i);
    expect(screen.getByRole("button", { name: /Update Flex Token/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry Sync/i })).not.toBeInTheDocument();
    expect(screen.getByText("NVDA")).toBeInTheDocument();
  });

  it("renders amber Retry Sync and Dismiss controls for HTTP 403 upstream error", () => {
    const syncNow = vi.fn(async () => ({ ok: true }));
    const clearError = vi.fn();
    const acct = SAMPLE_SNAPSHOT.accounts[0];
    const ibkr = makeBaseIbkr({
      snapshot: SAMPLE_SNAPSHOT,
      status: {
        ...makeBaseIbkr().status,
        connected: true,
        has_snapshot: true,
      },
      error: "IBKR Flex Web Service returned HTTP 403.",
      errorCode: "IBKR_UPSTREAM_UNAVAILABLE",
      syncNow,
      clearError,
      activeValuation: {
        account: acct,
        positions: acct.positions.map((p) => ({
          ...p,
          markPrice: p.eod_price,
          usingLive: false,
          liveSkippedReason: null,
          liveQuoteCurrency: null,
          costBasisAvailable: true,
          displayValueBase: p.position_value_base,
          displayUnrealizedBase: p.unrealized_pnl_base,
          displayUnrealizedPct: p.unrealized_pnl_pct,
          intradayDeltaBase: 0,
          weightNavPct: (p.position_value_base / 10000) * 100,
        })),
        navBase: 10000,
        investedBase: 6000,
        cashBase: 4000,
        unrealizedBase: 1000,
        unrealizedPct: 20,
        costBasisCoveredCount: 2,
        missingCostBasisCount: 0,
        realizedBase: 500,
        intradayDeltaBase: 0,
        liveMappedCount: 0,
      },
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/HTTP 403/i);
    expect(alert).toHaveTextContent(/likely still valid/i);
    expect(alert).toHaveTextContent(/Valid For IP Address/i);
    expect(screen.queryByRole("button", { name: /Update Flex Token/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Retry Sync/i }));
    expect(syncNow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /Dismiss error/i }));
    expect(clearError).toHaveBeenCalledTimes(1);
    expect(screen.getByText("NVDA")).toBeInTheDocument();
  });

  it("renders error-aware Retry Sync banner in empty state when connected and HTTP 403 occurs", () => {
    const syncNow = vi.fn(async () => ({ ok: true }));
    const ibkr = makeBaseIbkr({
      snapshot: null,
      status: {
        ...makeBaseIbkr().status,
        connected: true,
      },
      error: "IBKR Flex Web Service returned HTTP 403.",
      errorCode: "IBKR_UPSTREAM_UNAVAILABLE",
      syncNow,
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/HTTP 403/i);
    expect(alert).not.toHaveTextContent(/Showing last successful snapshot/i);
    fireEvent.click(screen.getByRole("button", { name: /Retry Sync/i }));
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("shows Connect Flex API instead of Retry Sync when disconnected after initial HTTP 403", () => {
    const syncNow = vi.fn(async () => ({ ok: true }));
    const ibkr = makeBaseIbkr({
      snapshot: null,
      status: {
        ...makeBaseIbkr().status,
        connected: false,
      },
      error: "IBKR Flex Web Service returned HTTP 403.",
      errorCode: "IBKR_UPSTREAM_UNAVAILABLE",
      syncNow,
    });
    render(
      <IbkrAccountView
        theme="dark"
        ibkr={ibkr}
        onInspectSymbol={vi.fn()}
      />
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/HTTP 403/i);
    expect(screen.queryByRole("button", { name: /Retry Sync/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Connect Flex API/i }));
    expect(screen.getByTestId("ibkr-connection-modal")).toBeInTheDocument();
    expect(syncNow).not.toHaveBeenCalled();
  });
});
