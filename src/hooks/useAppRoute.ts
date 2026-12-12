import { useCallback, useEffect, useRef, useState } from "react";
import {
  buildLocationHref,
  parseLocationState,
  type AppView,
  type ComparatorUrlState,
  type ParsedLocationState,
} from "../utils/urlState";

export interface AppRouteControls {
  view: AppView;
  comparator: ComparatorUrlState;
  setView: (nextView: AppView, catalogSymbols?: readonly string[]) => void;
  updateComparator: (
    updater:
      | ComparatorUrlState
      | ((prev: ComparatorUrlState) => ComparatorUrlState),
    catalogSymbols?: readonly string[]
  ) => void;
}

export function useAppRoute(): AppRouteControls {
  const [routeState, setRouteState] = useState<ParsedLocationState>(() =>
    parseLocationState(window.location.pathname, window.location.search)
  );
  const routeRef = useRef(routeState);
  routeRef.current = routeState;

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseLocationState(
        window.location.pathname,
        window.location.search
      );
      routeRef.current = parsed;
      setRouteState(parsed);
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
      const nextHref = buildLocationHref(nextView, prev.comparator, catalogSymbols);
      window.history.pushState(null, "", nextHref);
      const next: ParsedLocationState = {
        ...prev,
        view: nextView,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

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
          window.history.replaceState(null, "", nextHref);
        }
      }
      const next: ParsedLocationState = {
        ...prev,
        comparator: nextComparator,
      };
      routeRef.current = next;
      setRouteState(next);
    },
    []
  );

  return {
    view: routeState.view,
    comparator: routeState.comparator,
    setView,
    updateComparator,
  };
}
