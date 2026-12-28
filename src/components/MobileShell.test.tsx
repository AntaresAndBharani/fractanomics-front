import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Header } from "./Header";
import { MobileBottomNav } from "./MobileBottomNav";
import { MobileWatchlistSheet } from "./MobileWatchlistSheet";
import { WatchlistRail } from "./WatchlistRail";
import { MOBILE_MEDIA_QUERY } from "../hooks/useIsMobile";
import type { CatalogInstrument, InstrumentSummary } from "../types/market";

const SAMPLE_INSTRUMENTS: InstrumentSummary[] = [
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    category: "Crypto",
    provider: "binance",
    upstream_symbol: "BTCUSDT",
    decimals: 2,
    currency: "USD",
    group: "crypto",
    asset_class: "crypto_spot",
    price: 94280.5,
    change: 2210,
    change_percent: 2.41,
    updated_at: "2026-12-21T00:00:00Z",
    stale: false,
  },
];

const SAMPLE_CATALOG: CatalogInstrument[] = [
  {
    symbol: "BTCUSD",
    name: "Bitcoin",
    category: "Crypto",
    provider: "binance",
    upstream_symbol: "BTCUSDT",
    decimals: 2,
    currency: "USD",
    group: "crypto",
    asset_class: "crypto_spot",
  },
];

describe("Mobile Shell components", () => {
  const originalMatchMedia = window.matchMedia;

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    document.body.style.overflow = "";
  });

  function mockMobileViewport() {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === MOBILE_MEDIA_QUERY,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  }

  it("Header renders compact active-symbol trigger and 44px icon controls on mobile", () => {
    mockMobileViewport();
    const onOpenWatchlistSheet = vi.fn();
    const onRefresh = vi.fn();
    const onToggleTheme = vi.fn();
    const onOpenGuide = vi.fn();

    render(
      <Header
        theme="dark"
        onToggleTheme={onToggleTheme}
        onRefresh={onRefresh}
        countdown={42}
        isRefreshing={false}
        statusTone="healthy"
        mobileSymbol="BTCUSD"
        mobilePriceLabel="94,280.50"
        mobileChangeLabel="+2.41%"
        mobileChangePositive={true}
        onOpenWatchlistSheet={onOpenWatchlistSheet}
        onOpenGuide={onOpenGuide}
      />
    );

    const trigger = screen.getByTestId("mobile-symbol-trigger");
    expect(trigger).toHaveTextContent("BTCUSD");
    expect(trigger).toHaveTextContent("94,280.50");
    expect(trigger).toHaveTextContent("+2.41%");
    expect(trigger.className).toContain("min-h-[44px]");

    fireEvent.click(trigger);
    expect(onOpenWatchlistSheet).toHaveBeenCalledTimes(1);

    const guideBtn = screen.getByTestId("header-guide-button");
    expect(guideBtn.className).toContain("min-w-[44px]");
    fireEvent.click(guideBtn);
    expect(onOpenGuide).toHaveBeenCalledTimes(1);

    expect(screen.queryByText("Global Macro & Crypto Market Terminal")).not.toBeInTheDocument();
  });

  it("MobileBottomNav marks active route and dispatches navigation callbacks", () => {
    const onSelectTerminalPane = vi.fn();
    const onSelectComparator = vi.fn();

    render(
      <MobileBottomNav
        activeView="terminal"
        terminalView="portfolio"
        terminalHref="/"
        portfolioHref="/?view=portfolio"
        comparatorHref="/comparator"
        watchlistStatsHref="/?view=watchlist-stats"
        onSelectTerminalPane={onSelectTerminalPane}
        onSelectComparator={onSelectComparator}
      />
    );

    expect(screen.getByTestId("mobile-nav-portfolio")).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("mobile-nav-chart")).not.toHaveAttribute("aria-current");

    fireEvent.click(screen.getByTestId("mobile-nav-chart"));
    expect(onSelectTerminalPane).toHaveBeenCalledWith("chart");

    fireEvent.click(screen.getByTestId("mobile-nav-comparator"));
    expect(onSelectComparator).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("mobile-nav-watchlist-stats"));
    expect(onSelectTerminalPane).toHaveBeenCalledWith("watchlist-stats");
  });

  it("Header renders Entries nav link between Terminal and Comparator", () => {
    const onSelectView = vi.fn();
    render(
      <Header
        theme="dark"
        onToggleTheme={vi.fn()}
        onRefresh={vi.fn()}
        countdown={42}
        isRefreshing={false}
        statusTone="healthy"
        activeView="entries"
        onSelectView={onSelectView}
      />
    );

    const entriesLink = screen.getByRole("link", { name: "Entries" });
    expect(entriesLink).toHaveAttribute("href", "/entries");
    expect(entriesLink).toHaveAttribute("aria-current", "page");

    fireEvent.click(entriesLink);
    expect(onSelectView).toHaveBeenCalledWith("entries");
  });

  it("MobileBottomNav renders Entries tab in 5-column grid when onSelectEntries is provided", () => {
    const onSelectEntries = vi.fn();
    render(
      <MobileBottomNav
        activeView="entries"
        terminalView="chart"
        terminalHref="/"
        portfolioHref="/?view=portfolio"
        comparatorHref="/comparator"
        watchlistStatsHref="/?view=watchlist-stats"
        onSelectTerminalPane={vi.fn()}
        onSelectComparator={vi.fn()}
        onSelectEntries={onSelectEntries}
      />
    );

    const entriesTab = screen.getByTestId("mobile-nav-entries");
    expect(entriesTab).toHaveAttribute("aria-current", "page");
    expect(entriesTab).toHaveAttribute("href", "/entries");
    expect(entriesTab.parentElement?.className).toContain("grid-cols-5");

    fireEvent.click(entriesTab);
    expect(onSelectEntries).toHaveBeenCalledTimes(1);
  });

  it("MobileWatchlistSheet locks scroll, closes on Escape/backdrop/close, and respects escapeDisabled", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <MobileWatchlistSheet open={true} onClose={onClose} escapeDisabled={true}>
        <div>Sheet Content</div>
      </MobileWatchlistSheet>
    );

    expect(screen.getByTestId("mobile-watchlist-sheet")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    // Blocked while higher-priority modal is open
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <MobileWatchlistSheet open={true} onClose={onClose} escapeDisabled={false}>
        <div>Sheet Content</div>
      </MobileWatchlistSheet>
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByTestId("mobile-watchlist-sheet-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId("mobile-watchlist-sheet-close"));
    expect(onClose).toHaveBeenCalledTimes(3);

    rerender(
      <MobileWatchlistSheet open={false} onClose={onClose}>
        <div>Sheet Content</div>
      </MobileWatchlistSheet>
    );
    expect(document.body.style.overflow).toBe("");
  });

  it("WatchlistRail sheet variant uses 16px search input, 44px row actions, and clears filter on Escape before closing sheet", () => {
    const onClose = vi.fn();
    render(
      <MobileWatchlistSheet open={true} onClose={onClose}>
        <WatchlistRail
          variant="sheet"
          instruments={SAMPLE_INSTRUMENTS}
          catalog={SAMPLE_CATALOG}
          pinnedSymbols={["BTCUSD"]}
          activeSymbol="BTCUSD"
          loading={false}
          error={null}
          onTogglePin={vi.fn()}
          onOpenMembershipDialog={vi.fn()}
          onSelectSymbol={vi.fn()}
        />
      </MobileWatchlistSheet>
    );

    const searchInput = screen.getByTestId("watchlist-search-input");
    expect(searchInput.className).toContain("text-base");
    expect(searchInput.className).toContain("h-11");

    const pinBtn = screen.getByTestId("pin-toggle-BTCUSD");
    expect(pinBtn.className).toContain("min-w-[44px]");
    expect(pinBtn.className).toContain("min-h-[44px]");

    // Type filter -> first Escape clears filter without closing sheet
    fireEvent.change(searchInput, { target: { value: "BTC" } });
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(searchInput).toHaveValue("");
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape with empty filter closes the sheet
    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("nested capture-phase Escape listener intercepts Escape before MobileWatchlistSheet closes", () => {
    const onClose = vi.fn();
    const onNestedClose = vi.fn();

    render(
      <MobileWatchlistSheet open={true} onClose={onClose}>
        <div>Sheet Content</div>
      </MobileWatchlistSheet>
    );

    const nestedCapture = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onNestedClose();
      }
    };
    window.addEventListener("keydown", nestedCapture, { capture: true });
    try {
      fireEvent.keyDown(window, { key: "Escape" });
      expect(onNestedClose).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("keydown", nestedCapture, { capture: true });
    }
  });
});
