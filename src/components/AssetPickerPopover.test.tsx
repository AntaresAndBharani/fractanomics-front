import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { AssetPickerPopover } from "./AssetPickerPopover";
import type { CatalogInstrument } from "../types/market";

const MOCK_CATALOG: CatalogInstrument[] = [
  {
    symbol: "US500",
    name: "S&P 500 Index",
    category: "US Equities",
    group: "indices",
    asset_class: "equity_index",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "^GSPC",
    curated: true,
  },
  {
    symbol: "IBEX35",
    name: "IBEX 35 Spain",
    category: "Europe Equities",
    group: "indices",
    asset_class: "equity_index",
    currency: "EUR",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "^IBEX",
    curated: true,
  },
  {
    symbol: "NATGAS",
    name: "Natural Gas Futures",
    category: "Energy",
    group: "commodities",
    asset_class: "continuous_futures",
    currency: "USD",
    decimals: 3,
    provider: "yahoo",
    upstream_symbol: "NG=F",
    curated: true,
  },
  {
    symbol: "IBIT",
    name: "iShares Bitcoin Trust ETF",
    category: "Crypto ETF",
    group: "crypto_etfs",
    asset_class: "etf",
    currency: "USD",
    decimals: 2,
    provider: "yahoo",
    upstream_symbol: "IBIT",
    curated: true,
  },
];

describe("AssetPickerPopover", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("filters curated categories, enforces 8-asset limit, and executes debounced M2 live search", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          query: "LYX",
          results: [
            {
              symbol: "LYXIB.MC",
              name: "Lyxor IBEX 35 ETF",
              category: "ETF",
              group: "etfs",
              asset_class: "etf",
              currency: "EUR",
              decimals: 2,
              provider: "yahoo",
              upstream_symbol: "LYXIB.MC",
              exchange: "MCE",
              curated: false,
            },
          ],
        }),
        { status: 200 }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    const onSelect = vi.fn();
    const onClose = vi.fn();
    const anchor = document.createElement("button");

    const { rerender } = render(
      <AssetPickerPopover
        open={true}
        onClose={onClose}
        anchorEl={anchor}
        catalog={MOCK_CATALOG}
        selectedSymbols={["US100"]}
        excludedSymbols={["US500"]}
        maxSelected={8}
        onSelectSymbol={onSelect}
      />
    );

    // Excluded base symbol US500 is hidden; IBEX35 & NATGAS appear
    expect(screen.queryByTestId("picker-item-US500")).not.toBeInTheDocument();
    expect(screen.getByTestId("picker-item-IBEX35")).toBeInTheDocument();
    expect(screen.getByTestId("picker-item-NATGAS")).toBeInTheDocument();

    // Filter by Commodities category pill
    fireEvent.click(screen.getByRole("button", { name: "Commodities" }));
    expect(screen.getByTestId("picker-item-NATGAS")).toBeInTheDocument();
    expect(screen.queryByTestId("picker-item-IBEX35")).not.toBeInTheDocument();

    // Debounced live search fires after 250ms
    const searchInput = screen.getByLabelText("Search assets to compare");
    fireEvent.change(searchInput, { target: { value: "LYX" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    const liveBtn = await screen.findByTestId("picker-live-item-LYXIB.MC");
    expect(liveBtn).toHaveTextContent("EUR");
    expect(liveBtn).toHaveTextContent("yahoo • MCE");
    fireEvent.click(liveBtn);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ symbol: "LYXIB.MC", curated: false })
    );

    // Clear search and re-render at 8-asset limit -> unselected curated items become disabled
    fireEvent.change(searchInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    rerender(
      <AssetPickerPopover
        open={true}
        onClose={onClose}
        anchorEl={anchor}
        catalog={MOCK_CATALOG}
        selectedSymbols={["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"]}
        excludedSymbols={["US500"]}
        maxSelected={8}
        onSelectSymbol={onSelect}
      />
    );
    expect(screen.getByTestId("picker-item-IBEX35")).toBeDisabled();

    // Escape closes cleanly
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("filters Stocks by country-grouped index and caps preview under All", () => {
    const stocks: CatalogInstrument[] = Array.from({ length: 25 }, (_, i) => ({
      symbol: `STK${i}`,
      name: `Stock ${i}`,
      category: "United States Equity",
      group: "stocks",
      asset_class: "equity",
      currency: "USD",
      decimals: 2,
      provider: "yahoo",
      upstream_symbol: `STK${i}`,
      curated: true,
      indices: i < 5 ? ["US500", "US30"] : ["US500"],
    }));
    const anchor = document.createElement("button");
    render(
      <AssetPickerPopover
        open={true}
        onClose={vi.fn()}
        anchorEl={anchor}
        catalog={[...MOCK_CATALOG, ...stocks]}
        selectedSymbols={[]}
        onSelectSymbol={vi.fn()}
      />
    );

    // Under All with empty query, Stocks section previews 20 items with Browse all 25 CTA
    expect(screen.getByText("Stocks (25)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Browse all 25/i })).toBeInTheDocument();

    // Switch to Stocks pill -> index filter dropdown appears
    fireEvent.click(screen.getByRole("button", { name: "Stocks" }));
    const idxSelect = screen.getByTestId("picker-stocks-index-select");
    fireEvent.change(idxSelect, { target: { value: "US30" } });
    expect(screen.getByTestId("picker-item-STK0")).toBeInTheDocument();
    expect(screen.queryByTestId("picker-item-STK10")).not.toBeInTheDocument();
  });
});
