import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMPARATOR_URL_STATE,
  buildLocationHref,
  parseLocationState,
  resolveSelectedAssets,
} from "./urlState";

const CATALOG = ["US500", "US100", "XAUUSD", "XAGUSD", "BTCUSD"] as const;

describe("urlState utilities", () => {
  it("parses root and comparator routes with sanitized query parameters", () => {
    expect(parseLocationState("/", "")).toEqual({
      view: "terminal",
      comparator: DEFAULT_COMPARATOR_URL_STATE,
    });

    expect(
      parseLocationState(
        "/comparator",
        "?base=btcusd&assets=us500,xauusd,btcusd,us500&interval=1w&scale=log&sync=0"
      )
    ).toEqual({
      view: "comparator",
      comparator: {
        base: "BTCUSD",
        assets: ["US500", "XAUUSD"],
        interval: "1W",
        scale: "log",
        sync: false,
      },
    });

    expect(parseLocationState("/comparator/", "?assets=none&sync=1")).toEqual({
      view: "comparator",
      comparator: {
        base: "US500",
        assets: [],
        interval: "1D",
        scale: "linear",
        sync: true,
      },
    });
  });

  it("sanitizes invalid query parameter values safely to defaults", () => {
    expect(
      parseLocationState(
        "/comparator",
        "?base=bad!sym&interval=99Z&scale=weird&sync=maybe"
      )
    ).toEqual({
      view: "comparator",
      comparator: {
        base: "US500",
        assets: null,
        interval: "1D",
        scale: "linear",
        sync: true,
      },
    });
  });

  it("serializes comparator state cleanly and preserves explicit clear vs default all", () => {
    expect(buildLocationHref("terminal", DEFAULT_COMPARATOR_URL_STATE, CATALOG)).toBe(
      "/"
    );

    // Default (all selected) omits assets param
    expect(buildLocationHref("comparator", DEFAULT_COMPARATOR_URL_STATE, CATALOG)).toBe(
      "/comparator?base=US500&interval=1D&scale=linear&sync=1"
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
        },
        CATALOG
      )
    ).toBe("/comparator?base=US500&interval=1D&scale=linear&sync=1");

    // Subset serializes explicit assets
    expect(
      buildLocationHref(
        "comparator",
        {
          base: "US500",
          assets: ["US100", "BTCUSD"],
          interval: "1M",
          scale: "log",
          sync: false,
        },
        CATALOG
      )
    ).toBe(
      "/comparator?base=US500&assets=US100%2CBTCUSD&interval=1M&scale=log&sync=0"
    );

    // Explicit empty selection serializes as assets=none
    expect(
      buildLocationHref(
        "comparator",
        {
          base: "US500",
          assets: [],
          interval: "1D",
          scale: "linear",
          sync: true,
        },
        CATALOG
      )
    ).toBe("/comparator?base=US500&assets=none&interval=1D&scale=linear&sync=1");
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
});
