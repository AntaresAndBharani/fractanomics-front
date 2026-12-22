import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildLocationHref,
  buildTerminalHref,
  parseLocationState,
  parseTerminalPaneMode,
  parseTerminalStrategyParams,
  type AppView,
  type ComparatorUrlState,
  type ParsedLocationState,
  type TerminalPaneMode,
  type TerminalStrategyUrlState,
} from "../utils/urlState";

export interface AppRouteControls {
  view: AppView;
  terminalView: TerminalPaneMode;
  comparator: ComparatorUrlState;
  terminalStrategy: TerminalStrategyUrlState;
  setView: (nextView: AppView, catalogSymbols?: readonly string[]) => void;
  setTerminalView: (nextMode: TerminalPaneMode) => void;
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
  terminalStrategy: TerminalStrategyUrlState;
}

function readInitialRouteState(): CombinedRouteState {
  const loc = parseLocationState(window.location.pathname, window.location.search);
  const terminalStrategy = parseTerminalStrategyParams(window.location.search);
  const terminalView = parseTerminalPaneMode(window.location.search);
  return {
    ...loc,
    terminalView,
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
        prev.terminalView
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

  const setTerminalView = useCallback((nextMode: TerminalPaneMode) => {
    const prev = routeRef.current;
    if (prev.view === "terminal" && prev.terminalView === nextMode) {
      return;
    }
    const nextHref = buildTerminalHref(prev.terminalStrategy, nextMode);
    const currentHref = `${window.location.pathname}${window.location.search}`;
    if (nextHref !== currentHref) {
      window.history.pushState(null, "", nextHref);
    }
    const next: CombinedRouteState = {
      ...prev,
      view: "terminal",
      terminalView: nextMode,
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
        const nextHref = buildTerminalHref(nextStrategy, prev.terminalView);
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
    comparator: routeState.comparator,
    terminalStrategy: routeState.terminalStrategy,
    setView,
    setTerminalView,
    updateComparator,
    updateTerminalStrategy,
  };
}
