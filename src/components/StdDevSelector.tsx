import { STD_DEV_MULTIPLIERS, type StdDevOption } from "../types/market";

interface StdDevSelectorProps {
  value: StdDevOption;
  onChange: (next: StdDevOption) => void;
  groupLabel: string;
  testIdPrefix: string;
  compact?: boolean;
  dimmed?: boolean;
  label?: string;
  mobileTouch?: boolean;
  onOpenInfo?: () => void;
  infoLabel?: string;
  infoTitle?: string;
}

export function StdDevSelector({
  value,
  onChange,
  groupLabel,
  testIdPrefix,
  compact = false,
  dimmed = false,
  label,
  mobileTouch = false,
  onOpenInfo,
  infoLabel = "Explain Normalized Index and standard deviation bands",
  infoTitle = "Open Trading Guide & σ reference",
}: StdDevSelectorProps) {
  const options: ReadonlyArray<{
    option: StdDevOption;
    text: string;
    ariaLabel: string;
    title: string;
    testIdSuffix: string;
  }> = [
    {
      option: "off",
      text: "Off",
      ariaLabel: "Off",
      title: "Hide ±σ standard deviation bands",
      testIdSuffix: "off",
    },
    ...STD_DEV_MULTIPLIERS.map((mult) => ({
      option: mult as StdDevOption,
      text: `${mult}σ`,
      ariaLabel: `${mult}σ`,
      title: `Rolling log-space ±${mult}σ band`,
      testIdSuffix: String(mult),
    })),
  ];

  const padClass = compact ? "px-1.5 py-0.5" : "px-2 py-1";
  const touchClass = mobileTouch ? "min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0" : "";
  const infoSizeClass = mobileTouch ? "w-11 h-11 md:w-6 md:h-6" : "w-6 h-6";

  return (
    <div
      className={`inline-flex items-center gap-1.5 transition-opacity ${
        dimmed ? "opacity-60" : "opacity-100"
      }`}
    >
      {label && (
        <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
          {label}
        </span>
      )}
      <div
        role="group"
        aria-label={groupLabel}
        className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] p-0.5 shrink-0"
      >
        {options.map((item) => {
          const active = value === item.option;
          return (
            <button
              key={item.testIdSuffix}
              type="button"
              data-testid={`${testIdPrefix}-${item.testIdSuffix}`}
              aria-label={item.ariaLabel}
              aria-pressed={active}
              title={item.title}
              onClick={() => onChange(item.option)}
              className={`${padClass} ${touchClass} rounded-md text-xs font-mono font-medium transition-colors ${
                active
                  ? "bg-blue-600 text-white"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
              }`}
            >
              {item.text}
            </button>
          );
        })}
      </div>

      {onOpenInfo && (
        <button
          type="button"
          onClick={onOpenInfo}
          aria-label={infoLabel}
          title={infoTitle}
          data-testid={`${testIdPrefix}-info`}
          className={`inline-flex items-center justify-center ${infoSizeClass} rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b0f17] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 text-xs font-mono font-bold transition-colors shrink-0`}
        >
          ?
        </button>
      )}
    </div>
  );
}
