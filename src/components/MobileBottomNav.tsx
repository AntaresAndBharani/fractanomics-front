import { BarChart3, Briefcase, LineChart, Radar, Scale } from "lucide-react";
import type { AppView, TerminalPaneMode } from "../utils/urlState";

interface MobileBottomNavProps {
  activeView: AppView;
  terminalView: TerminalPaneMode;
  terminalHref: string;
  portfolioHref: string;
  comparatorHref: string;
  entriesHref?: string;
  watchlistStatsHref: string;
  onSelectTerminalPane: (mode: TerminalPaneMode) => void;
  onSelectComparator: () => void;
  onSelectEntries?: () => void;
}

function shouldInterceptClick(event: React.MouseEvent<HTMLAnchorElement>): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

export function MobileBottomNav({
  activeView,
  terminalView,
  terminalHref,
  portfolioHref,
  comparatorHref,
  entriesHref = "/entries",
  watchlistStatsHref,
  onSelectTerminalPane,
  onSelectComparator,
  onSelectEntries,
}: MobileBottomNavProps) {
  const tabs = [
    {
      id: "chart" as const,
      label: "Terminal",
      href: terminalHref,
      active: activeView === "terminal" && terminalView === "chart",
      icon: LineChart,
      onClick: () => onSelectTerminalPane("chart"),
    },
    ...(onSelectEntries
      ? [
          {
            id: "entries" as const,
            label: "Entries",
            href: entriesHref,
            active: activeView === "entries",
            icon: Radar,
            onClick: onSelectEntries,
          },
        ]
      : []),
    {
      id: "portfolio" as const,
      label: "Portfolio",
      href: portfolioHref,
      active: activeView === "terminal" && terminalView === "portfolio",
      icon: Briefcase,
      onClick: () => onSelectTerminalPane("portfolio"),
    },
    {
      id: "comparator" as const,
      label: "Compare",
      href: comparatorHref,
      active: activeView === "comparator",
      icon: Scale,
      onClick: onSelectComparator,
    },
    {
      id: "watchlist-stats" as const,
      label: "Stats",
      href: watchlistStatsHref,
      active: activeView === "terminal" && terminalView === "watchlist-stats",
      icon: BarChart3,
      onClick: () => onSelectTerminalPane("watchlist-stats"),
    },
  ];

  return (
    <nav
      aria-label="Primary mobile navigation"
      data-testid="mobile-bottom-nav"
      className="fixed bottom-0 inset-x-0 z-20 md:hidden border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#131b2b]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]"
    >
      <div className={`grid ${tabs.length >= 5 ? "grid-cols-5" : "grid-cols-4"} gap-0.5 px-1.5 pt-1 pb-1`}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <a
              key={tab.id}
              href={tab.href}
              data-testid={`mobile-nav-${tab.id}`}
              aria-current={tab.active ? "page" : undefined}
              onClick={(event) => {
                if (!shouldInterceptClick(event)) return;
                event.preventDefault();
                tab.onClick();
              }}
              className={`min-h-[48px] rounded-lg flex flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors ${
                tab.active
                  ? "text-blue-600 dark:text-blue-400 bg-blue-500/[0.08] dark:bg-blue-500/[0.12] font-semibold"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full leading-tight">{tab.label}</span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
