"use client";

import { useMemo } from "react";
import { Radio, Clock, ShieldCheck, FastForward } from "lucide-react";
import { ForecastPoint } from "@/lib/api";
import { getAQITextColor } from "@/lib/aqi-colors";

interface TimelineScrubberProps {
  currentOffset: number; // 0 = live, +6, +12, +24, +48, +72
  onChangeOffset: (offset: number) => void;
  city: string;
  isMock?: boolean;
  cityAvgAQI?: number | null;
  forecastPoints?: ForecastPoint[];
}

const HORIZONS = [
  { offset: 0, label: "LIVE" },
  { offset: 6, label: "+6h" },
  { offset: 12, label: "+12h" },
  { offset: 24, label: "+24h" },
  { offset: 48, label: "+48h" },
  { offset: 72, label: "+72h" },
] as const;

export function TimelineScrubber({
  currentOffset,
  onChangeOffset,
  city,
  isMock = false,
  cityAvgAQI = null,
  forecastPoints = [],
}: TimelineScrubberProps) {
  const horizonMetrics = useMemo(() => {
    const map = new Map<number, number>();
    if (cityAvgAQI !== null) map.set(0, Math.round(cityAvgAQI));
    for (const pt of forecastPoints) {
      if (typeof pt.horizon_hours === "number" && typeof pt.predicted_aqi === "number") {
        map.set(pt.horizon_hours, Math.round(pt.predicted_aqi));
      }
    }
    return map;
  }, [cityAvgAQI, forecastPoints]);

  const cleanestWindow = useMemo(() => {
    const next24 = forecastPoints.filter((p) => p.horizon_hours > 0 && p.horizon_hours <= 24);
    if (next24.length < 2) return null;
    let bestIdx = 0;
    let bestAvg = Infinity;
    for (let i = 0; i < next24.length - 1; i++) {
      const avg = (next24[i].predicted_aqi + next24[i + 1].predicted_aqi) / 2;
      if (avg < bestAvg) {
        bestAvg = avg;
        bestIdx = i;
      }
    }
    const fmt = (p: ForecastPoint) => {
      const d = new Date(p.forecast_for);
      return Number.isNaN(d.getTime())
        ? `+${p.horizon_hours}h`
        : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    };
    return {
      range: `${fmt(next24[bestIdx])}–${fmt(next24[bestIdx + 1])}`,
      aqi: Math.round(bestAvg),
      offset: next24[bestIdx].horizon_hours,
    };
  }, [forecastPoints]);

  const targetTime = useMemo(() => {
    const d = new Date();
    d.setHours(d.getHours() + currentOffset);
    return {
      time: d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true }),
      date: d.toLocaleDateString([], { month: "short", day: "numeric" }),
    };
  }, [currentOffset]);

  const activeHorizonAqi = horizonMetrics.get(currentOffset);
  const liveAqi = horizonMetrics.get(0);
  const deltaFromLive =
    currentOffset !== 0 && activeHorizonAqi !== undefined && liveAqi !== undefined
      ? activeHorizonAqi - liveAqi
      : null;

  return (
    <div className="absolute bottom-4 left-3 right-3 z-[450] pointer-events-auto">
      <div className="bg-surface-2/95 backdrop-blur-md border border-border-subtle rounded-2xl px-3.5 py-2.5 shadow-2xl max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2.5 text-text-primary">
        {/* Horizon Switcher Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {HORIZONS.map((h) => {
            const active = currentOffset === h.offset;
            const aqi = horizonMetrics.get(h.offset);
            const isLive = h.offset === 0;
            return (
              <button
                key={h.offset}
                type="button"
                onClick={() => onChangeOffset(h.offset)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                  active
                    ? isLive
                      ? "bg-red-500/15 border-red-500/45 text-red-700 dark:text-red-300 shadow-sm"
                      : "bg-orange-500/20 border-orange-500/50 text-orange-700 dark:text-orange-300 shadow-sm"
                    : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-text-primary hover:border-border-hover"
                }`}
              >
                {isLive ? (
                  <Radio className={`w-3 h-3 ${active ? "animate-pulse text-red-500" : ""}`} />
                ) : (
                  <FastForward className="w-3 h-3 opacity-70" />
                )}
                <span>{isLive && isMock ? "DEMO" : h.label}</span>
                {aqi !== undefined && (
                  <span
                    className="font-mono text-[10px] font-black px-1 py-0.5 rounded bg-surface-2/80"
                    style={{ color: getAQITextColor(aqi) }}
                  >
                    {aqi}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Cleanest Hours Today + Delta + Target Timestamp */}
        <div className="flex flex-wrap items-center gap-2.5 ml-auto text-xs">
          {deltaFromLive !== null && (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${
                deltaFromLive <= 0
                  ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                  : "bg-amber-500/12 border-amber-500/30 text-amber-700 dark:text-amber-300"
              }`}
            >
              +{currentOffset}h: {deltaFromLive > 0 ? `+${deltaFromLive}` : deltaFromLive} AQI vs Live
            </span>
          )}
          {cleanestWindow && (
            <button
              type="button"
              onClick={() => onChangeOffset(cleanestWindow.offset)}
              title={`Jump map to cleanest predicted window in ${city}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors text-[11px] font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>
                Cleanest 24h: {cleanestWindow.range} (AQI {cleanestWindow.aqi})
              </span>
            </button>
          )}

          <div
            className="flex items-center gap-1.5 text-text-secondary font-mono text-[11px] pl-1"
            suppressHydrationWarning
          >
            <Clock className="w-3.5 h-3.5 text-orange-500" />
            <span className="text-text-primary font-semibold" suppressHydrationWarning>
              {targetTime.time}
            </span>
            <span className="text-text-muted" suppressHydrationWarning>
              · {targetTime.date}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
