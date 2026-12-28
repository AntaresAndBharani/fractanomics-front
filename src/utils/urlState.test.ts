import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMPARATOR_URL_STATE,
  DEFAULT_TERMINAL_STRATEGY_STATE,
  buildLocationHref,
  buildTerminalHref,
  extractAndStripPairFromUrl,
  parseLocationState,
  parseStatsScope,
  parseStdDevParam,
  parseTerminalPaneMode,
  parseTerminalStrategyParams,
  resolveSelectedAssets,
  sanitizeStatsScope,
} from "./urlState";

const CATALOG = ["US500", "US100", "XAUUSD", "XAGUSD", "BTCUSD"] as const;

describe("urlState utilities", () => {
  it("parses root and comparator routes with sanitized query parameters", () => {
    expect(parseLocationState("/", "")).toEqual({
      view: "terminal",
      comparator: DEFAULT_COMPARATOR_URL_STATE,
    });

    expect(parseLocationState("/entries", "")).toEqual({
      view: "entries",
      comparator: DEFAULT_COMPARATOR_URL_STATE,
    });

    expect(parseLocationState("/entries/", "")).toEqual({
      view: "entries",
      comparator: DEFAULT_COMPARATOR_URL_STATE,
    });

    expect(buildLocationHref("entries", DEFAULT_COMPARATOR_URL_STATE, CATALOG)).toBe(
      "/entries"
    );

    expect(
      parseLocationState(
        "/comparator",
        "?base=btcusd&assets=us500,xauusd,btcusd,us500&interval=1w&scale=log&sync=0&sd=2.5"
      )
    ).toEqual({
      view: "comparator",
      comparator: {
        base: "BTCUSD",
        assets: ["US500", "XAUUSD"],
        interval: "1W",
        scale: "log",
        sync: false,
        sd: 2.5,
      },
    });

    expect(parseLocationState("/comparator/", "?assets=none&sync=1&sd=off")).toEqual({
      view: "comparator",
      comparator: {
        base: "US500",
        assets: [],
        interval: "1D",
        scale: "linear",
        sync: true,
        sd: "off",
      },
    });
  });

  it("sanitizes invalid query parameter values safely to defaults", () => {
    expect(
      parseLocationState(
        "/comparator",
        "?base=bad!sym&interval=99Z&scale=weird&sync=maybe&sd=99"
      )
    ).toEqual({
      view: "comparator",
      comparator: {
        base: "US500",
        assets: null,
        interval: "1D",
        scale: "linear",
        sync: true,
        sd: 1.5,
      },
    });

    // Legacy URLs omitting ?sd= safely default to 1.5
    expect(
      parseLocationState("/comparator", "?base=US500&interval=1D&scale=linear&sync=1")
        .comparator.sd
    ).toBe(1.5);

    expect(parseStdDevParam("off")).toBe("off");
    expect(parseStdDevParam("1")).toBe(1);
    expect(parseStdDevParam("1.5")).toBe(1.5);
    expect(parseStdDevParam("2")).toBe(2);
    expect(parseStdDevParam("2.5")).toBe(2.5);
    expect(parseStdDevParam("3")).toBe(3);
    expect(parseStdDevParam("4")).toBe(1.5);
  });

  it("serializes comparator state cleanly and preserves explicit clear vs default all", () => {
    expect(buildLocationHref("terminal", DEFAULT_COMPARATOR_URL_STATE, CATALOG)).toBe(
      "/"
    );

    // Default (all selected) omits assets param and emits sd=1.5
    expect(buildLocationHref("comparator", DEFAULT_COMPARATOR_URL_STATE, CATALOG)).toBe(
      "/comparator?base=US500&interval=1D&scale=linear&sync=1&sd=1.5"
    );

    // Explicitly passing every non-base asset also produces clean URL without redundant assets param
    expect(
      buildLocationHref(
        "comparator",
        {
          base: "US500",
          assets: ["US100", "XAUUSD", "XAGUSD", "BTCUSD"],
          interval: "1D",
          scale: "linear",
          sync: true,
          sd: 1.5,
        },
        CATALOG
      )
    ).toBe("/comparator?base=US500&interval=1D&scale=linear&sync=1&sd=1.5");

    // Subset serializes explicit assets and custom sd
    expect(
      buildLocationHref(
        "comparator",
        {
          base: "US500",
          assets: ["US100", "BTCUSD"],
          interval: "1M",
          scale: "log",
          sync: false,
          sd: 2,
        },
        CATALOG
      )
    ).toBe(
      "/comparator?base=US500&assets=US100%2CBTCUSD&interval=1M&scale=log&sync=0&sd=2"
    );

    // Explicit empty selection serializes as assets=none and sd=off
    expect(
      buildLocationHref(
        "comparator",
        {
          base: "US500",
          assets: [],
          interval: "1D",
          scale: "linear",
          sync: true,
          sd: "off",
        },
        CATALOG
      )
    ).toBe("/comparator?base=US500&assets=none&interval=1D&scale=linear&sync=1&sd=off");
  });

  it("resolves selected assets against catalog and base symbol", () => {
    expect(resolveSelectedAssets(null, "BTCUSD", CATALOG)).toEqual([
      "US500",
      "US100",
      "XAUUSD",
      "XAGUSD",
    ]);

    expect(
      resolveSelectedAssets(["US500", "UNKNOWN", "BTCUSD", "XAUUSD"], "BTCUSD", CATALOG)
    ).toEqual(["US500", "XAUUSD"]);

    expect(resolveSelectedAssets([], "US500", CATALOG)).toEqual([]);
  });

  it("parses, clamps, and concisely serializes Terminal strategy parameters and portfolio view", () => {
    expect(parseTerminalStrategyParams("")).toEqual(DEFAULT_TERMINAL_STRATEGY_STATE);
    expect(parseTerminalPaneMode("")).toBe("chart");
    expect(parseTerminalPaneMode("?view=portfolio")).toBe("portfolio");
    expect(parseTerminalPaneMode("?view=watchlist-stats")).toBe("watchlist-stats");
    expect(buildTerminalHref(DEFAULT_TERMINAL_STRATEGY_STATE)).toBe("/");
    expect(buildTerminalHref(DEFAULT_TERMINAL_STRATEGY_STATE, "portfolio")).toBe(
      "/?view=portfolio"
    );
    expect(
      buildTerminalHref(DEFAULT_TERMINAL_STRATEGY_STATE, "watchlist-stats")
    ).toBe("/?view=watchlist-stats");
    expect(
      buildLocationHref(
        "terminal",
        DEFAULT_COMPARATOR_URL_STATE,
        CATALOG,
        DEFAULT_TERMINAL_STRATEGY_STATE,
        "portfolio"
      )
    ).toBe("/?view=portfolio");
    expect(
      buildLocationHref(
        "terminal",
        DEFAULT_COMPARATOR_URL_STATE,
        CATALOG,
        DEFAULT_TERMINAL_STRATEGY_STATE,
        "watchlist-stats"
      )
    ).toBe("/?view=watchlist-stats");
    expect(
      buildTerminalHref(
        DEFAULT_TERMINAL_STRATEGY_STATE,
        "watchlist-stats",
        "index:US500"
      )
    ).toBe("/?view=watchlist-stats&scope=index%3AUS500");
    expect(
      buildTerminalHref(DEFAULT_TERMINAL_STRATEGY_STATE, "chart", "index:US500")
    ).toBe("/");
    expect(parseStatsScope("?view=watchlist-stats&scope=index:us500")).toBe(
      "index:US500"
    );
    expect(parseStatsScope("?view=watchlist-stats&scope=tab:crypto_etfs")).toBe(
      "tab:crypto_etfs"
    );
    expect(parseStatsScope("?view=watchlist-stats&scope=__all__")).toBe("__all__");
    expect(parseStatsScope("?view=chart&scope=index:US500")).toBeNull();
    expect(sanitizeStatsScope("tab:invalid")).toBeNull();
    expect(sanitizeStatsScope("index:../bad")).toBeNull();

    // Default active strategy omits default parameter values (alloc=100)
    expect(DEFAULT_TERMINAL_STRATEGY_STATE.alloc).toBe(100);
    expect(
      buildTerminalHref({
        ...DEFAULT_TERMINAL_STRATEGY_STATE,
        strategyId: "norm200_1s",
      })
    ).toBe("/?strategy=norm200_1s");
    expect(
      buildTerminalHref({
        ...DEFAULT_TERMINAL_STRATEGY_STATE,
        strategyId: "norm200_1s",
        alloc: 1000,
      })
    ).toBe("/?strategy=norm200_1s&alloc=1000");

    // Custom params round-trip cleanly; out-of-range values clamp safely
    const parsed = parseTerminalStrategyParams(
      "?strategy=norm200_1s&alloc=5000&fee=0.1&sl=25&tstop=180&rearm=2&start=2015-01-02&ledger=open"
    );
    expect(parsed).toEqual({
      strategyId: "norm200_1s",
      alloc: 5000,
      fee: 0.1,
      sl: 25,
      tstop: 180,
      rearm: 2,
      start: "2015-01-02",
      ledger: true,
    });
    expect(buildTerminalHref(parsed)).toBe(
      "/?strategy=norm200_1s&alloc=5000&fee=0.1&sl=25&tstop=180&rearm=2&start=2015-01-02&ledger=open"
    );
    expect(buildTerminalHref(parsed, "portfolio")).toBe(
      "/?view=portfolio&strategy=norm200_1s&alloc=5000&fee=0.1&sl=25&tstop=180&rearm=2&start=2015-01-02&ledger=open"
    );

    const clamped = parseTerminalStrategyParams(
      "?strategy=unknown_strat&alloc=-50&fee=99&sl=0&tstop=99999&rearm=9&start=2020-99-99"
    );
    expect(clamped).toEqual({
      strategyId: null,
      alloc: 10,
      fee: 5,
      sl: 1,
      tstop: 2500,
      rearm: 4,
      start: null,
      ledger: false,
    });

    expect(extractAndStripPairFromUrl("/", "?view=portfolio", "")).toEqual({
      pairKey: null,
      strippedHref: null,
    });
    expect(
      extractAndStripPairFromUrl(
        "/",
        "?view=portfolio&pair=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
        ""
      )
    ).toEqual({
      pairKey: "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789",
      strippedHref: "/?view=portfolio",
    });
  });

  it("supports expanded ticker characters, defaults 108-asset comparator to Core 5, and caps at 8 assets", () => {
    const bigCatalog = [
      ...CATALOG,
      "IBEX35",
      "NATGAS",
      "CL=F",
      "^GSPC",
      "BTC-EUR",
      "IBIT",
      "ETHA",
      "VWCE",
      "DAX",
      "HSI",
    ];

    // Defaults to Core 5 minus base rather than all catalog items
    expect(resolveSelectedAssets(null, "US500", bigCatalog)).toEqual([
      "US100",
      "XAUUSD",
      "XAGUSD",
      "BTCUSD",
    ]);

    // Accepts Yahoo/Binance characters (=, ^, -, .) while rejecting .. traversal
    const parsed = parseLocationState(
      "/comparator",
      "?base=^GSPC&assets=CL=F,BTC-EUR,IBEX35,NATGAS,IBIT,ETHA,VWCE,DAX,HSI,../etc"
    );
    expect(parsed.comparator.base).toBe("^GSPC");
    expect(parsed.comparator.assets).toHaveLength(8);
    expect(parsed.comparator.assets).toContain("CL=F");
    expect(parsed.comparator.assets).toContain("BTC-EUR");
    expect(parsed.comparator.assets).not.toContain("../ETC");
    expect(parsed.comparator.assets).not.toContain("HSI");
  });
});
