import {
  ColorType,
  CrosshairMode,
  TickMarkType,
  isBusinessDay,
  type Time,
} from "lightweight-charts";
import type { Interval, ThemeMode } from "../types/market";
import {
  epochSecondsToIsoDate,
  formatUtcTimestamp,
  isoDateToEpochSeconds,
} from "./format";

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function timeToIsoDate(time: Time): string | null {
  if (typeof time === "string") {
    return time;
  }
  if (typeof time === "number") {
    return epochSecondsToIsoDate(time);
  }
  if (isBusinessDay(time)) {
    const year = String(time.year).padStart(4, "0");
    const month = String(time.month).padStart(2, "0");
    const day = String(time.day).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  return null;
}

export function formatAxisTickMark(
  time: Time,
  tickMarkType: TickMarkType
): string | null {
  const iso = timeToIsoDate(time);
  if (!iso) return null;
  const [yStr, mStr, dStr] = iso.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = dStr ?? "01";
  const mon = MONTHS_SHORT[monthIdx] ?? "Jan";

  if (tickMarkType === TickMarkType.Year) {
    return String(year);
  }
  if (tickMarkType === TickMarkType.Month) {
    // 8 chars max recommended by lightweight-charts; preserves 4-digit year for pre-1970 clarity
    return `${mon} ${year}`;
  }
  if (tickMarkType === TickMarkType.DayOfMonth) {
    return `${mon} ${day}`;
  }
  return null;
}

export function computeMinBarSpacing(containerWidth: number, barCount: number): number {
  if (barCount <= 0) {
    return 0.5;
  }
  return Math.min(0.5, Math.max(0.01, (containerWidth / barCount) * 0.75));
}

export function getBaseChartOptions(
  theme: ThemeMode,
  intervalRef: { current: Interval }
) {
  const isDark = theme === "dark";
  return {
    layout: {
      background: { type: ColorType.Solid, color: isDark ? "#131b2b" : "#ffffff" },
      textColor: isDark ? "#94a3b8" : "#475569",
      panes: {
        enableResize: true,
        separatorColor: isDark ? "#243047" : "#cbd5e1",
        separatorHoverColor: isDark
          ? "rgba(59, 130, 246, 0.45)"
          : "rgba(37, 99, 235, 0.35)",
      },
    },
    grid: {
      vertLines: { color: isDark ? "#1e293d" : "#e2e8f0" },
      horzLines: { color: isDark ? "#1e293d" : "#e2e8f0" },
    },
    rightPriceScale: {
      borderColor: isDark ? "#243047" : "#cbd5e1",
    },
    timeScale: {
      borderColor: isDark ? "#243047" : "#cbd5e1",
      timeVisible: false,
      secondsVisible: false,
      tickMarkFormatter: (time: Time, tickMarkType: TickMarkType) =>
        formatAxisTickMark(time, tickMarkType),
    },
    localization: {
      dateFormat: "dd MMM yyyy",
      timeFormatter: (time: Time) => {
        const iso = timeToIsoDate(time);
        if (!iso) return "";
        return formatUtcTimestamp(isoDateToEpochSeconds(iso), intervalRef.current);
      },
    },
    crosshair: {
      mode: CrosshairMode.Normal,
    },
    handleScroll: {
      mouseWheel: true,
      pressedMouseMove: true,
      horzTouchDrag: true,
      vertTouchDrag: false,
    },
    handleScale: {
      axisPressedMouseMove: true,
      mouseWheel: true,
      pinch: true,
    },
  };
}
