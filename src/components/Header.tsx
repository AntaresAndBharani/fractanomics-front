import { HelpCircle, Moon, RefreshCw, Sun } from "lucide-react";
import type { ThemeMode } from "../types/market";
import type { AppView } from "../utils/urlState";

interface HeaderProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onRefresh: () => void;
  countdown: number;
  isRefreshing: boolean;
  statusTone: "healthy" | "stale" | "error";
  activeView?: AppView;
  onSelectView?: (view: AppView) => void;
  wide?: boolean;
  terminalHref?: string;
  comparatorHref?: string;
  onOpenGuide?: () => void;
}

export function Header({
  theme,
  onToggleTheme,
  onRefresh,
  countdown,
  isRefreshing,
  statusTone,
  activeView = "terminal",
  onSelectView,
  wide = false,
  terminalHref = "/",
  comparatorHref = "/comparator",
  onOpenGuide,
}: HeaderProps) {
  const dotColor =
    statusTone === "error"
      ? "bg-rose-500"
      : statusTone === "stale"
        ? "bg-amber-500"
        : "bg-emerald-500";

  const handleNavClick = (
    event: React.MouseEvent<HTMLAnchorElement>,
    targetView: AppView
  ) => {
    if (
      !onSelectView ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    onSelectView(targetView);
  };

  return (
    <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131b2b] px-4 py-3">
      <div
        className={`${
          wide ? "max-w-[1680px]" : "max-w-7xl"
        } mx-auto flex flex-wrap items-center justify-between gap-3`}
      >
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
              F
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                Fractanomics
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Global Macro &amp; Crypto Market Terminal
              </p>
            </div>
          </div>

          {onSelectView && (
            <nav
              aria-label="Primary views"
              className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] p-0.5"
            >
              <a
                href={terminalHref}
                aria-current={activeView === "terminal" ? "page" : undefined}
                onClick={(e) => handleNavClick(e, "terminal")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  activeView === "terminal"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                Terminal
              </a>
              <a
                href={comparatorHref}
                aria-current={activeView === "comparator" ? "page" : undefined}
                onClick={(e) => handleNavClick(e, "comparator")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  activeView === "comparator"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                Comparator
              </a>
            </nav>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-xs">
            <span className={`w-2 h-2 rounded-full ${dotColor}`} aria-hidden="true" />
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Auto {countdown}s
            </span>
          </div>

          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              data-testid="header-guide-button"
              aria-label="Open trading guide and indicator info"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:opacity-90 text-xs font-medium transition-opacity"
            >
              <HelpCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Guide</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            aria-label="Refresh market data"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:opacity-90 text-xs font-medium transition-opacity"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle dark or light theme"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:opacity-90 text-xs font-medium transition-opacity"
          >
            {theme === "dark" ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
