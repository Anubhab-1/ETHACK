"use client";

import { useEffect, useMemo, useState } from "react";
import { Radio, Clock, ShieldCheck, FastForward, Play, Pause } from "lucide-react";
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
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      const idx = HORIZONS.findIndex((h) => h.offset === currentOffset);
      const next = HORIZONS[(idx + 1) % HORIZONS.length].offset;
      onChangeOffset(next);
    }, 1800);
    return () => window.clearInterval(id);
  }, [playing, currentOffset, onChangeOffset]);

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

  const miniSpark = useMemo(() => {
    const series = HORIZONS.map((h) => ({
      offset: h.offset,
      aqi: horizonMetrics.get(h.offset),
    })).filter(
      (p): p is { offset: (typeof HORIZONS)[number]["offset"]; aqi: number } => typeof p.aqi === "number"
    );
    if (series.length < 2) return null;

    const vals = series.map((s) => s.aqi);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = Math.max(15, max - min);

    const coords = series.map((s, idx) => ({
      ...s,
      x: 6 + (idx / (series.length - 1)) * 108,
      y: 22 - ((s.aqi - min) / span) * 16,
    }));

    let path = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      path += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return { coords, path };
  }, [horizonMetrics]);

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
    <div className="absolute bottom-3 sm:bottom-4 left-3 right-3 z-[450] pointer-events-auto">
      <div className="relative overflow-hidden bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border border-slate-900/12 dark:border-white/[0.14] rounded-2xl px-3 sm:px-4 py-2.5 shadow-[0_20px_50px_rgba(0,0,0,0.22)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)] max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2.5 text-slate-900 dark:text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-0 h-[1px]"
          style={{
            background: "linear-gradient(90deg, transparent 0%, rgba(251,191,36,0.55) 50%, transparent 100%)",
          }}
        />

        {/* Play/Pause + Horizon Switcher Pills */}
        <div className="w-full sm:w-auto flex flex-nowrap sm:flex-wrap items-center gap-1.5 overflow-x-auto hide-scrollbar pb-0.5 sm:pb-0">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause forecast playback" : "Play forecast simulation"}
            title={playing ? "Pause timeline" : "Play 72h forecast loop"}
            className={`inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-xl border transition-all cursor-pointer ${playing
              ? "bg-amber-400 text-[#1A0F00] border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.4)]"
              : "bg-slate-900/5 dark:bg-white/[0.06] border-slate-900/12 dark:border-white/15 text-slate-700 dark:text-amber-300 hover:border-amber-400/50"
              }`}
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          {HORIZONS.map((h) => {
            const active = currentOffset === h.offset;
            const aqi = horizonMetrics.get(h.offset);
            const isLive = h.offset === 0;
            return (
              <button
                key={h.offset}
                type="button"
                onClick={() => {
                  setPlaying(false);
                  onChangeOffset(h.offset);
                }}
                aria-pressed={active}
                className={`inline-flex shrink-0 items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${active
                  ? isLive
                    ? "bg-rose-500/15 border-rose-500/50 text-rose-700 dark:text-rose-300 shadow-[0_0_14px_rgba(244,63,94,0.2)]"
                    : "bg-amber-500/20 border-amber-400/60 text-amber-800 dark:text-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.2)]"
                  : "bg-slate-900/[0.03] dark:bg-white/[0.04] border-slate-900/10 dark:border-white/10 text-slate-600 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white hover:border-slate-900/20 dark:hover:border-white/25"
                  }`}
              >
                {isLive ? (
                  <Radio className={`w-3 h-3 ${active ? "animate-pulse text-rose-500" : ""}`} />
                ) : (
                  <FastForward className="w-3 h-3 opacity-70" />
                )}
                <span>{isLive && isMock ? "DEMO" : h.label}</span>
                {aqi !== undefined && (
                  <span
                    className="font-mono text-[10px] font-black px-1 py-0.5 rounded bg-white/80 dark:bg-black/35"
                    style={{ color: getAQITextColor(aqi) }}
                  >
                    {aqi}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Mini Trajectory Curve + Cleanest Window + Target Clock */}
        <div className="flex flex-wrap items-center gap-2.5 ml-auto text-xs">
          {miniSpark && (
            <svg
              viewBox="0 0 120 28"
              className="hidden lg:block w-28 h-7 shrink-0"
              aria-hidden="true"
            >
              <path
                d={miniSpark.path}
                fill="none"
                stroke="#F59E0B"
                strokeWidth="1.75"
                strokeLinecap="round"
                opacity="0.7"
              />
              {miniSpark.coords.map((pt) => {
                const isSelected = pt.offset === currentOffset;
                return (
                  <circle
                    key={pt.offset}
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 3.5 : 1.8}
                    fill={isSelected ? "#FBBF24" : "#38BDF8"}
                    stroke={isSelected ? "#050914" : "none"}
                    strokeWidth={isSelected ? 1.5 : 0}
                  />
                );
              })}
            </svg>
          )}

          {deltaFromLive !== null && (
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold border ${deltaFromLive <= 0
                ? "bg-emerald-500/12 border-emerald-500/35 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/12 border-amber-500/35 text-amber-800 dark:text-amber-300"
                }`}
            >
              +{currentOffset}h: {deltaFromLive > 0 ? `+${deltaFromLive}` : deltaFromLive} AQI
            </span>
          )}

          {cleanestWindow && (
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                onChangeOffset(cleanestWindow.offset);
              }}
              title={`Jump map to cleanest predicted window in ${city}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition-colors text-[11px] font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>
                Cleanest 24h: {cleanestWindow.range} (AQI {cleanestWindow.aqi})
              </span>
            </button>
          )}

          <div
            className="flex items-center gap-1.5 text-slate-600 dark:text-[#9AA6B8] font-mono text-[11px] pl-1"
            suppressHydrationWarning
          >
            <Clock className="w-3.5 h-3.5 text-amber-500" />
            <span className="text-slate-900 dark:text-white font-semibold" suppressHydrationWarning>
              {targetTime.time}
            </span>
            <span className="text-slate-500 dark:text-[#9AA6B8]" suppressHydrationWarning>
              · {targetTime.date}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
