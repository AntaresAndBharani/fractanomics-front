import type { ReactNode } from "react";
import { ChevronDown, HelpCircle, Moon, RefreshCw, Sun } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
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
  entriesHref?: string;
  ibkrHref?: string;
  ibkrStatusTone?: "connected" | "error" | "idle";
  onOpenGuide?: () => void;
  mobileSymbol?: string;
  mobilePriceLabel?: string;
  mobileChangeLabel?: string;
  mobileChangePositive?: boolean;
  onOpenWatchlistSheet?: () => void;
  accountMenu?: ReactNode;
  mobileAccountMenu?: ReactNode;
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
  entriesHref = "/entries",
  ibkrHref = "/ibkr",
  ibkrStatusTone = "idle",
  onOpenGuide,
  accountMenu,
  mobileAccountMenu,
  mobileSymbol,
  mobilePriceLabel,
  mobileChangeLabel,
  mobileChangePositive = true,
  onOpenWatchlistSheet,
}: HeaderProps) {
  const isMobile = useIsMobile();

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

  if (isMobile) {
    return (
      <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#131b2b]/95 backdrop-blur-md px-3 py-1.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          {onOpenWatchlistSheet && mobileSymbol ? (
            <button
              type="button"
              data-testid="mobile-symbol-trigger"
              aria-label={`Open watchlist and search (current symbol ${mobileSymbol})`}
              onClick={onOpenWatchlistSheet}
              className="min-h-[44px] max-w-[60%] min-w-0 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0b0f17] text-left flex items-center gap-2 transition-colors hover:border-cyan-500/60"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 min-w-0">
                  <span className="text-xs font-mono font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                    {mobileSymbol}
                  </span>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-slate-400 shrink-0"
                    aria-hidden="true"
                  />
                </div>
                {(mobilePriceLabel || mobileChangeLabel) && (
                  <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums leading-tight min-w-0">
                    {mobilePriceLabel && (
                      <span className="text-slate-700 dark:text-slate-200 truncate">
                        {mobilePriceLabel}
                      </span>
                    )}
                    {mobileChangeLabel && (
                      <span
                        className={`shrink-0 font-medium ${
                          mobileChangePositive
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {mobileChangeLabel}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </button>
          ) : (
            <div className="flex items-center gap-2 min-w-0 min-h-[44px]">
              <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                F
              </div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                Fractanomics
              </h1>
            </div>
          )}

          <div className="flex items-center gap-1 shrink-0">
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                data-testid="header-guide-button"
                aria-label="Open trading guide and indicator info"
                className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center transition-opacity hover:opacity-90"
              >
                <HelpCircle
                  className="w-4 h-4 text-blue-600 dark:text-blue-400"
                  aria-hidden="true"
                />
              </button>
            )}

            <button
              type="button"
              onClick={onRefresh}
              aria-label="Refresh market data"
              title={`Auto refresh in ${countdown}s`}
              className="relative min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center transition-opacity hover:opacity-90"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span
                aria-hidden="true"
                className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-slate-100 dark:ring-slate-800 ${dotColor}`}
              />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle dark or light theme"
              className="min-w-[44px] min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 flex items-center justify-center transition-opacity hover:opacity-90"
            >
              {theme === "dark" ? (
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            {mobileAccountMenu}
          </div>
        </div>
      </header>
    );
  }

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
                href={entriesHref}
                aria-current={activeView === "entries" ? "page" : undefined}
                onClick={(e) => handleNavClick(e, "entries")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  activeView === "entries"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                Entries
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
              <a
                href={ibkrHref}
                data-testid="header-nav-ibkr"
                aria-current={activeView === "ibkr" ? "page" : undefined}
                onClick={(e) => handleNavClick(e, "ibkr")}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors inline-flex items-center gap-1.5 ${
                  activeView === "ibkr"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                }`}
              >
                <span>IBKR</span>
                {ibkrStatusTone !== "idle" && (
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full ${
                      ibkrStatusTone === "error" ? "bg-rose-400" : "bg-emerald-400"
                    }`}
                  />
                )}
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
          {accountMenu}
        </div>
      </div>
    </header>
  );
}
