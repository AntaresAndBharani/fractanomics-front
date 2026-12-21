import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssetPickerPopover } from "./AssetPickerPopover";
import { ComparatorChart } from "./ComparatorChart";
import { ComparatorToolbar } from "./ComparatorToolbar";
import type { CatalogInstrument, InstrumentSummary } from "../types/market";
import type { ComparatorSyncBus, PeriodComparisonData } from "../utils/comparator";

const SAMPLE_INSTRUMENTS: InstrumentSummary[] = [
  {
    symbol: "US500",
    name: "S&P 500",
    category: "Indices",
    group: "indices",
    asset_class: "equity_index",
    currency: "USD",
    decimals: 2,
    provider: "yfinance",
    upstream_symbol: "^GSPC",
    price: 6000,
    change: 20,
    change_percent: 0.33,
    updated_at: "2026-12-18T00:00:00Z",
    stale: false,
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    category: "Crypto",
    group: "crypto",
    asset_class: "crypto_spot",
    currency: "USD",
    decimals: 2,
    provider: "binance",
    upstream_symbol: "BTCUSDT",
    price: 95000,
    change: 1000,
    change_percent: 1.06,
    updated_at: "2026-12-18T00:00:00Z",
    stale: false,
  },
];

const SAMPLE_CATALOG: CatalogInstrument[] = [
  {
    symbol: "US500",
    name: "S&P 500",
    category: "Indices",
    group: "indices",
    asset_class: "equity_index",
    currency: "USD",
    decimals: 2,
    provider: "yfinance",
    upstream_symbol: "^GSPC",
    curated: true,
  },
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    category: "Crypto",
    group: "crypto",
    asset_class: "crypto_spot",
    currency: "USD",
    decimals: 2,
    provider: "binance",
    upstream_symbol: "BTCUSDT",
    curated: true,
  },
];

const EMPTY_PERIOD_DATA: PeriodComparisonData = {
  period: 50,
  baseBarCount: 0,
  baseHasData: false,
  seriesBySymbol: {},
  lookupBySymbol: {},
  bandStatsBySymbol: {},
  skippedInsufficient: [],
  unionIsoDates: [],
  minIsoDate: null,
  maxIsoDate: null,
};

const NOOP_SYNC_BUS: ComparatorSyncBus = {
  register: vi.fn(),
  onVisibleTimeRangeChange: vi.fn(),
  onCrosshairIsoChange: vi.fn(),
};

describe("Comparator mobile redesign (Phase 2 PR A)", () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it("removes sticky top-0 collision below md, prevents iOS zoom on base select, and collapses chips/controls under Controls toggle", () => {
    render(
      <ComparatorToolbar
        instruments={SAMPLE_INSTRUMENTS}
        catalog={SAMPLE_CATALOG}
        catalogSymbols={["US500", "BTCUSD", "NDX", "GOLD", "WTI", "ETHUSD", "SOLUSD"]}
        baseSymbol="US500"
        selectedAssets={["BTCUSD"]}
        errorsBySymbol={{}}
        interval="1D"
        activePreset="1Y"
        scale="linear"
        syncEnabled={true}
        stdDev={2}
        theme="dark"
        watchlists={[
          {
            id: "wl-long",
            name: "Very Long Custom Watchlist Name For Overflow Check",
            symbols: ["BTCUSD", "US500"],
            isDefault: false,
          },
        ]}
        onBaseChange={vi.fn()}
        onToggleAsset={vi.fn()}
        onSelectAllAssets={vi.fn()}
        onClearAssets={vi.fn()}
        onIntervalChange={vi.fn()}
        onSelectZoomPreset={vi.fn()}
        onScaleChange={vi.fn()}
        onToggleSync={vi.fn()}
        onStdDevChange={vi.fn()}
        onOpenGuide={vi.fn()}
        onApplyPreset={vi.fn()}
      />
    );

    const toolbar = screen.getByRole("region", { name: "Asset comparator controls" });
    expect(toolbar.className).toContain("md:sticky");
    expect(toolbar.className).not.toMatch(/(^|\s)sticky(\s|$)/);

    const baseSelect = screen.getByLabelText("Base asset");
    expect(baseSelect.className).toContain("text-base");
    expect(baseSelect.className).toContain("md:text-xs");
    expect(baseSelect.className).toContain("min-h-[44px]");

    const toggle = screen.getByRole("button", { name: /Controls \(1\)/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.className).toContain("min-h-[44px]");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    const chip = screen.getByTestId("comparator-chip-BTCUSD");
    expect(chip.className).toContain("min-h-[44px]");

    const sdInfo = screen.getByTestId("comparator-sd-info");
    expect(sdInfo.className).toContain("w-11");
    expect(sdInfo.className).toContain("h-11");

    const wlPreset = screen.getByTestId("comparator-watchlist-preset-wl-long");
    expect(wlPreset.className).toContain("min-h-[44px]");
    expect(wlPreset.querySelector("span")?.className).toContain("truncate");
  });

  it("applies touch-pan-y, compact mobile height, safe-area insets when maximized, scrollable legend, and 44px maximize target", () => {
    const { rerender } = render(
      <ComparatorChart
        period={50}
        baseSymbol="US500"
        selectedAssetCount={1}
        data={EMPTY_PERIOD_DATA}
        sharedUnionIsoDates={[]}
        interval="1W"
        scale="linear"
        stdDev="off"
        theme="dark"
        loading={false}
        hoveredIsoDate={null}
        isMaximized={false}
        syncBus={NOOP_SYNC_BUS}
        onToggleMaximize={vi.fn()}
        onSwitchDaily={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );

    const canvas = screen.getByTestId("comparator-canvas-50");
    expect(canvas.className).toContain("touch-pan-y");
    expect(canvas.parentElement?.className).toContain("h-[300px]");
    expect(canvas.parentElement?.className).toContain("sm:h-[480px]");

    const legend = screen.getByTestId("comparator-legend-50");
    expect(legend.className).toContain("overflow-x-auto");
    expect(legend.className).toContain("md:flex-wrap");

    const maxBtn = screen.getByRole("button", { name: "Maximize Norm 50 chart" });
    expect(maxBtn.className).toContain("min-w-[44px]");
    expect(maxBtn.className).toContain("min-h-[44px]");
    expect(maxBtn.className).toContain("sm:px-2.5");

    const switchDailyBtn = screen.getByRole("button", { name: "Switch to 1D" });
    expect(switchDailyBtn.className).toContain("min-h-[44px]");

    rerender(
      <ComparatorChart
        period={50}
        baseSymbol="US500"
        selectedAssetCount={1}
        data={EMPTY_PERIOD_DATA}
        sharedUnionIsoDates={[]}
        interval="1W"
        scale="linear"
        stdDev="off"
        theme="dark"
        loading={false}
        hoveredIsoDate={null}
        isMaximized={true}
        syncBus={NOOP_SYNC_BUS}
        onToggleMaximize={vi.fn()}
        onSwitchDaily={vi.fn()}
        onSelectAllAssets={vi.fn()}
      />
    );

    const card = screen.getByTestId("comparator-card-50");
    expect(card.className).toContain("fixed");
    expect(card.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(card.className).toContain("pb-[env(safe-area-inset-bottom)]");
  });

  it("uses text-base mobile search and stocks select with scrollable 44px filter pills in AssetPickerPopover", () => {
    const stockCatalog: CatalogInstrument[] = [
      ...SAMPLE_CATALOG,
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        category: "US Stocks",
        group: "stocks",
        asset_class: "equity",
        currency: "USD",
        decimals: 2,
        provider: "yfinance",
        upstream_symbol: "AAPL",
        country: "United States",
        indices: ["US500"],
        curated: true,
      },
    ];

    render(
      <AssetPickerPopover
        open={true}
        onClose={vi.fn()}
        anchorEl={null}
        catalog={stockCatalog}
        selectedSymbols={[]}
        excludedSymbols={["US500"]}
        maxSelected={8}
        onSelectSymbol={vi.fn()}
      />
    );

    const searchInput = screen.getByRole("textbox", { name: "Search assets to compare" });
    expect(searchInput.className).toContain("text-base");
    expect(searchInput.className).toContain("md:text-xs");
    expect(searchInput.className).toContain("min-h-[44px]");

    fireEvent.change(searchInput, { target: { value: "AA" } });
    const clearBtn = screen.getByRole("button", { name: "Clear search" });
    expect(clearBtn.className).toContain("min-w-[44px]");
    expect(clearBtn.className).toContain("min-h-[44px]");

    const stocksPill = screen.getByRole("button", { name: "Stocks" });
    expect(stocksPill.className).toContain("min-h-[44px]");
    fireEvent.click(stocksPill);

    const stocksSelect = screen.getByTestId("picker-stocks-index-select");
    expect(stocksSelect.className).toContain("text-base");
    expect(stocksSelect.className).toContain("md:text-xs");
    expect(stocksSelect.className).toContain("min-h-[44px]");
  });
});
