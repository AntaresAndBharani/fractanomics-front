import { useEffect, useRef } from "react";

let sheetCounter = 0;
const activeSheetStack: string[] = [];
let pendingCleanup: { token: string; timerId: number } | null = null;

function readStateObj(state: unknown): Record<string, unknown> {
  return state && typeof state === "object" ? (state as Record<string, unknown>) : {};
}

/**
 * Push a history entry while a mobile sheet/dialog is open so Android hardware back
 * and browser back gestures dismiss ONLY the topmost overlay instead of leaving the app.
 *
 * Uses a LIFO token stack and deferred cleanup pop with `replaceState` reuse so:
 *  - Nested overlays close strictly one layer per Back press.
 *  - React StrictMode double-effects (and same-tick reopen) reuse the history entry
 *    instead of firing an async `history.back()` that dismisses the new mount.
 */
export function useSheetBackNavigation(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const token = `frac-sheet-${++sheetCounter}`;
    let closedViaPop = false;

    const curState = readStateObj(window.history.state);
    if (pendingCleanup !== null && curState[pendingCleanup.token] === true) {
      // Cancel deferred pop from synchronous unmount (e.g. StrictMode remount) and reuse entry.
      window.clearTimeout(pendingCleanup.timerId);
      const oldToken = pendingCleanup.token;
      pendingCleanup = null;
      const reusedState: Record<string, unknown> = { ...curState };
      delete reusedState[oldToken];
      reusedState[token] = true;
      window.history.replaceState(reusedState, "");
    } else {
      window.history.pushState({ ...curState, [token]: true }, "");
    }

    activeSheetStack.push(token);

    const handlePop = (event: PopStateEvent) => {
      const nextState = readStateObj(event.state);
      if (nextState[token] === true) return;
      if (activeSheetStack[activeSheetStack.length - 1] !== token) return;

      closedViaPop = true;
      activeSheetStack.pop();
      onCloseRef.current();
    };

    window.addEventListener("popstate", handlePop);
    return () => {
      window.removeEventListener("popstate", handlePop);
      const stackIdx = activeSheetStack.lastIndexOf(token);
      if (stackIdx !== -1) {
        activeSheetStack.splice(stackIdx, 1);
      }
      const exitState = readStateObj(window.history.state);
      if (!closedViaPop && exitState[token] === true) {
        const timerId = window.setTimeout(() => {
          const liveState = readStateObj(window.history.state);
          if (pendingCleanup?.token === token) {
            pendingCleanup = null;
            if (liveState[token] === true) {
              window.history.back();
            }
          }
        }, 0);
        pendingCleanup = { token, timerId };
      }
    };
  }, [open]);
}
