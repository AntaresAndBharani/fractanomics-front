import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildLocationHref,
  buildTerminalHref,
  parseLocationState,
  parseStatsScope,
  parseTerminalPaneMode,
  parseTerminalStrategyParams,
  sanitizeStatsScope,
  type AppView,
  type ComparatorUrlState,
  type ParsedLocationState,
  type TerminalPaneMode,
  type TerminalStrategyUrlState,
} from "../utils/urlState";

export interface AppRouteControls {
  view: AppView;
  terminalView: TerminalPaneMode;
  statsScope: string | null;
  comparator: ComparatorUrlState;
  terminalStrategy: TerminalStrategyUrlState;
  setView: (nextView: AppView, catalogSymbols?: readonly string[]) => void;
  setTerminalView: (
    nextMode: TerminalPaneMode,
    options?: { statsScope?: string | null }
  ) => void;
  setStatsScope: (nextScope: string | null) => void;
  updateComparator: (
    updater:
      | ComparatorUrlState
      | ((prev: ComparatorUrlState) => ComparatorUrlState),
    catalogSymbols?: readonly string[]
  ) => void;
  updateTerminalStrategy: (
    updater:
      | TerminalStrategyUrlState
      | ((prev: TerminalStrategyUrlState) => TerminalStrategyUrlState)
  ) => void;
}

interface CombinedRouteState extends ParsedLocationState {
  terminalView: TerminalPaneMode;
  statsScope: string | null;
  terminalStrategy: TerminalStrategyUrlState;
}

function readInitialRouteState(): CombinedRouteState {
  const loc = parseLocationState(window.location.pathname, window.location.search);
  const terminalStrategy = parseTerminalStrategyParams(window.location.search);
  const terminalView = parseTerminalPaneMode(window.location.search);
  const statsScope = parseStatsScope(window.location.search);
  return {
    ...loc,
    terminalView,
    statsScope,
    terminalStrategy,
  };
}

export function useAppRoute(): AppRouteControls {
  const [routeState, setRouteState] = useState<CombinedRouteState>(readInitialRouteState);
  const routeRef = useRef(routeState);
  routeRef.current = routeState;

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseLocationState(
        window.location.pathname,
        window.location.search
      );
      const next: CombinedRouteState = {
        ...parsed,
        terminalView:
          parsed.view === "terminal"
            ? parseTerminalPaneMode(window.location.search)
            : routeRef.current.terminalView,
        statsScope:
          parsed.view === "terminal"
            ? parseStatsScope(window.location.search)
            : routeRef.current.statsScope,
        terminalStrategy:
          parsed.view === "terminal"
            ? parseTerminalStrategyParams(window.location.search)
            : routeRef.current.terminalStrategy,
      };
      routeRef.current = next;
      setRouteState(next);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const setView = useCallback(
    (nextView: AppView, catalogSymbols?: readonly string[]) => {
      const prev = routeRef.current;
      if (prev.view === nextView) {
        return;
      }
      const nextHref = buildLocationHref(
        nextView,
        prev.comparator,
        catalogSymbols,
        prev.terminalStrategy,
        prev.terminalView,
        prev.statsScope
      );
      window.history.pushState(null, "", nextHref);
      const next: CombinedRouteState = {
        ...prev,
        view: nextView,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

  const setTerminalView = useCallback(
    (nextMode: TerminalPaneMode, options?: { statsScope?: string | null }) => {
      const prev = routeRef.current;
      const hasExplicitScope = Boolean(options && "statsScope" in options);
      const nextScope = hasExplicitScope
        ? sanitizeStatsScope(options?.statsScope)
        : nextMode === "watchlist-stats"
          ? prev.statsScope
          : null;
      if (
        prev.view === "terminal" &&
        prev.terminalView === nextMode &&
        prev.statsScope === nextScope
      ) {
        return;
      }
      const nextHref = buildTerminalHref(prev.terminalStrategy, nextMode, nextScope);
      const currentHref = `${window.location.pathname}${window.location.search}`;
      if (nextHref !== currentHref) {
        window.history.pushState(null, "", nextHref);
      }
      const next: CombinedRouteState = {
        ...prev,
        view: "terminal",
        terminalView: nextMode,
        statsScope: nextScope,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

  const setStatsScope = useCallback((rawScope: string | null) => {
    const cleanScope = sanitizeStatsScope(rawScope);
    const prev = routeRef.current;
    if (prev.statsScope === cleanScope) {
      return;
    }
    if (prev.view === "terminal" && prev.terminalView === "watchlist-stats") {
      const nextHref = buildTerminalHref(
        prev.terminalStrategy,
        "watchlist-stats",
        cleanScope
      );
      const currentHref = `${window.location.pathname}${window.location.search}`;
      if (nextHref !== currentHref) {
        window.history.replaceState(window.history.state, "", nextHref);
      }
    }
    const next: CombinedRouteState = {
      ...prev,
      statsScope: cleanScope,
    };
    routeRef.current = next;
    setRouteState(next);
  }, []);

  const updateComparator = useCallback(
    (
      updater:
        | ComparatorUrlState
        | ((prev: ComparatorUrlState) => ComparatorUrlState),
      catalogSymbols?: readonly string[]
    ) => {
      const prev = routeRef.current;
      const nextComparator =
        typeof updater === "function" ? updater(prev.comparator) : updater;
      if (prev.view === "comparator") {
        const nextHref = buildLocationHref(
          "comparator",
          nextComparator,
          catalogSymbols
        );
        const currentHref = `${window.location.pathname}${window.location.search}`;
        if (nextHref !== currentHref) {
          // Preserve history.state so overlay back-navigation tokens survive URL sync.
          window.history.replaceState(window.history.state, "", nextHref);
        }
      }
      const next: CombinedRouteState = {
        ...prev,
        comparator: nextComparator,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

  const updateTerminalStrategy = useCallback(
    (
      updater:
        | TerminalStrategyUrlState
        | ((prev: TerminalStrategyUrlState) => TerminalStrategyUrlState)
    ) => {
      const prev = routeRef.current;
      const nextStrategy =
        typeof updater === "function" ? updater(prev.terminalStrategy) : updater;
      if (prev.view === "terminal") {
        const nextHref = buildTerminalHref(
          nextStrategy,
          prev.terminalView,
          prev.statsScope
        );
        const currentHref = `${window.location.pathname}${window.location.search}`;
        if (nextHref !== currentHref) {
          // Preserve history.state so overlay back-navigation tokens survive URL sync.
          window.history.replaceState(window.history.state, "", nextHref);
        }
      }
      const next: CombinedRouteState = {
        ...prev,
        terminalStrategy: nextStrategy,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

  return {
    view: routeState.view,
    terminalView: routeState.terminalView,
    statsScope: routeState.statsScope,
    comparator: routeState.comparator,
    terminalStrategy: routeState.terminalStrategy,
    setView,
    setTerminalView,
    setStatsScope,
    updateComparator,
    updateTerminalStrategy,
  };
}
