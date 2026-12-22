import { ArrowLeft } from "lucide-react";

interface SidebarConstituentsHeaderProps {
  originLabel: string;
  indexName: string;
  count: number;
  onBack: () => void;
  className?: string;
}

export function SidebarConstituentsHeader({
  originLabel,
  indexName,
  count,
  onBack,
  className = "",
}: SidebarConstituentsHeaderProps) {
  return (
    <div
      data-testid="constituents-drilldown-header"
      className={`min-w-0 flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-500/40 text-xs ${className}`}
    >
      <button
        type="button"
        data-testid="drilldown-back-btn"
        onClick={onBack}
        className="inline-flex items-center gap-1 font-medium text-cyan-700 dark:text-cyan-300 hover:underline min-w-0 truncate"
      >
        <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">Back to {originLabel}</span>
      </button>
      <span className="font-mono text-[10.5px] text-slate-600 dark:text-slate-300 min-w-0 flex items-center gap-1 shrink">
        <span className="truncate">{indexName}</span>
        <span className="shrink-0">({count})</span>
      </span>
    </div>
  );
}
