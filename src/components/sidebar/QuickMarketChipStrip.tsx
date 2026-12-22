import type { MarketDirectoryItem } from "../../utils/stockIndices";

interface QuickMarketChipStripProps {
  items: readonly MarketDirectoryItem[];
  selectedId: string;
  onSelect: (item: MarketDirectoryItem) => void;
  compact?: boolean;
}

export function QuickMarketChipStrip({
  items,
  selectedId,
  onSelect,
  compact = false,
}: QuickMarketChipStripProps) {
  if (items.length === 0) return null;
  return (
    <div
      className="flex items-center gap-1.5 overflow-x-auto thin-scrollbar whitespace-nowrap pb-0.5 [mask-image:linear-gradient(to_right,black_90%,transparent_100%)]"
      role="tablist"
      aria-label="Quick market switch"
    >
      {items.map((item) => {
        const isActive = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-testid={`quick-chip-${item.id}`}
            aria-selected={isActive}
            onClick={() => onSelect(item)}
            className={`shrink-0 px-2.5 ${
              compact ? "py-1" : "py-1.5"
            } rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
              isActive
                ? "border-cyan-500 bg-cyan-50 dark:bg-cyan-950/35 text-cyan-700 dark:text-cyan-300"
                : "border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:border-cyan-500/50 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            {item.shortCode}
          </button>
        );
      })}
    </div>
  );
}
