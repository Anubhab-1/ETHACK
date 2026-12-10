"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  Eye,
  EyeOff,
  Flame,
  Navigation,
  Search,
  Sparkles,
  Wind,
  X,
  Clock,
} from "lucide-react";
import { api, HeatmapPoint } from "@/lib/api";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";

interface LayerTogglePatch {
  showWind?: boolean;
  showHotspots?: boolean;
  showSatellite?: boolean;
  showCitizenReports?: boolean;
  showRoute?: boolean;
}

interface SpatialCopilotBarProps {
  city: string;
  heatmapData: HeatmapPoint[];
  cityAvgAQI: number | null;
  windSpeed: number;
  windDir: number;
  cleanCanvas: boolean;
  onToggleCleanCanvas: () => void;
  onFlyToWard: (ward: HeatmapPoint) => void;
  onToggleLayers: (patch: LayerTogglePatch) => void;
  onJumpTimeline: (offsetHours: number) => void;
  onOpenCommuteModal: () => void;
  onOpenCommittee?: () => void;
  inline?: boolean;
}

interface CopilotResult {
  query: string;
  answer: string;
  matchedWard?: HeatmapPoint;
  dominantSource?: string;
  actionsTaken: string[];
}

export function SpatialCopilotBar({
  city,
  heatmapData,
  cityAvgAQI,
  windSpeed,
  windDir,
  cleanCanvas,
  onToggleCleanCanvas,
  onFlyToWard,
  onToggleLayers,
  onJumpTimeline,
  onOpenCommuteModal,
  onOpenCommittee,
  inline = false,
}: SpatialCopilotBarProps) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CopilotResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const worstWard = useMemo(() => {
    if (!heatmapData.length) return null;
    return heatmapData.reduce((best, cur) =>
      (cur.aqi ?? -1) > (best.aqi ?? -1) ? cur : best
    );
  }, [heatmapData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "Escape") {
        setFocused(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const runCommand = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    setLoading(true);
    setFocused(false);

    const lower = trimmed.toLowerCase();
    const actionsTaken: string[] = [];
    const layerPatch: LayerTogglePatch = {};

    // 1. Match ward by name, ward number, or superlative ("worst" / "peak" / "highest")
    let matchedWard = heatmapData.find(
      (w) =>
        lower.includes(w.ward_name.toLowerCase()) ||
        lower.includes(`ward ${w.ward_no}`) ||
        lower.includes(`#${w.ward_no}`)
    );
    if (
      !matchedWard &&
      (lower.includes("worst") ||
        lower.includes("highest") ||
        lower.includes("peak") ||
        lower.includes("severe"))
    ) {
      matchedWard = worstWard ?? undefined;
    }

    if (matchedWard) {
      onFlyToWard(matchedWard);
      actionsTaken.push(`Flew to ${matchedWard.ward_name}`);
    }

    // 2. Match layer toggles
    if (lower.includes("wind") || lower.includes("plume") || lower.includes("dispersion")) {
      layerPatch.showWind = true;
      actionsTaken.push("Wind plumes ON");
    }
    if (lower.includes("hotspot") || lower.includes("fire") || lower.includes("firms")) {
      layerPatch.showHotspots = true;
      actionsTaken.push("FIRMS hotspots ON");
    }
    if (lower.includes("satellite") || lower.includes("s5p") || lower.includes("tropomi")) {
      layerPatch.showSatellite = true;
      actionsTaken.push("Sentinel-5P ON");
    }
    if (lower.includes("citizen") || lower.includes("report")) {
      layerPatch.showCitizenReports = true;
      actionsTaken.push("Citizen reports ON");
    }
    if (Object.keys(layerPatch).length > 0) {
      onToggleLayers(layerPatch);
    }

    // 3. Match timeline jumps (+24h, +48h, +72h, -12h, -24h, live)
    const timeMatch = lower.match(/([+-]?\d+)\s*h/);
    if (timeMatch) {
      const parsed = Math.max(-24, Math.min(72, Number.parseInt(timeMatch[1], 10)));
      if (Number.isFinite(parsed)) {
        onJumpTimeline(parsed);
        actionsTaken.push(`Timeline ${parsed >= 0 ? `+${parsed}h` : `${parsed}h`}`);
      }
    } else if (lower.includes("tomorrow") || lower.includes("forecast")) {
      onJumpTimeline(24);
      actionsTaken.push("Timeline +24h");
    } else if (lower.includes("live") || lower.includes("now")) {
      onJumpTimeline(0);
      actionsTaken.push("Timeline LIVE");
    }

    // 4. Match clean commute route
    if (lower.includes("route") || lower.includes("commute") || lower.includes("cleanest")) {
      onOpenCommuteModal();
      actionsTaken.push("Opened Clean-Air Route Planner");
    }

    // 5. Fetch real attribution + advisory answer
    let dominantSource: string | undefined;
    let answer = "";

    try {
      const targetWard = matchedWard || worstWard;
      if (targetWard) {
        const attr = await api.attribution(targetWard.ward_id).catch(() => null);
        if (attr?.primary_source) {
          const pct = attr.breakdown?.[attr.primary_source];
          dominantSource =
            typeof pct === "number"
              ? `${attr.primary_source} (${Math.round(pct)}%)`
              : attr.primary_source;
        }
      }

      const advisory = await api
        .askAdvisory(
          trimmed,
          "en",
          targetWard?.lat,
          targetWard?.lon
        )
        .catch(() => null);

      if (advisory?.answer) {
        answer = advisory.answer;
      } else if (targetWard) {
        const wAqi = targetWard.aqi ?? 0;
        answer = `${targetWard.ward_name} is currently at AQI ${Math.round(wAqi)} (${getAQILevel(wAqi).label})${
          dominantSource ? `, driven primarily by ${dominantSource}` : ""
        }. Wind is ${windSpeed.toFixed(1)} m/s at ${Math.round(windDir)}°.`;
      } else {
        answer = `${city} spatial telemetry updated. Mean AQI is ${cityAvgAQI ?? "unavailable"}.`;
      }
    } catch {
      answer = matchedWard
        ? `Centered on ${matchedWard.ward_name} (AQI ${Math.round(matchedWard.aqi ?? 0)}).`
        : `Applied spatial command for ${city}.`;
    }

    setResult({
      query: trimmed,
      answer,
      matchedWard,
      dominantSource,
      actionsTaken,
    });
    setLoading(false);
  };

  const quickPrompts = [
    "Fly to worst ward",
    "Wind + hotspots",
    "Forecast +24h",
    "Cleanest route",
  ];

  return (
    <div
      className={
        inline
          ? "hidden md:flex flex-col items-center gap-2 w-full max-w-[480px] min-w-0 pointer-events-none"
          : "hidden md:flex flex-col items-center gap-2 absolute top-3 left-1/2 -translate-x-1/2 z-[820] w-full max-w-[540px] px-3 pointer-events-none"
      }
    >
      {/* Top City Pulse Strip */}
      <div className="pointer-events-auto flex flex-wrap justify-center items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border border-slate-900/12 dark:border-white/[0.14] shadow-xl text-[11px] max-w-full">
        <span className="font-bold text-slate-900 dark:text-white">{city}</span>
        {cityAvgAQI !== null && (
          <span
            className="font-mono font-black px-1.5 py-0.5 rounded-md bg-slate-900/5 dark:bg-black/35"
            style={{ color: getAQITextColor(cityAvgAQI) }}
          >
            AQI {cityAvgAQI}
          </span>
        )}
        {worstWard && (
          <button
            type="button"
            onClick={() => onFlyToWard(worstWard)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
            title="Fly camera to highest-AQI ward"
          >
            <Flame className="w-3 h-3 text-rose-500" />
            <span className="truncate max-w-[140px]">
              Peak: {worstWard.ward_name} ({Math.round(worstWard.aqi ?? 0)})
            </span>
          </button>
        )}
        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-[#9AA6B8] font-mono">
          <Wind className="w-3 h-3 text-sky-400" />
          {windSpeed.toFixed(1)} · {Math.round(windDir)}°
        </span>
        <button
          type="button"
          onClick={onToggleCleanCanvas}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-slate-900/12 dark:border-white/15 bg-slate-900/5 dark:bg-white/[0.06] hover:border-amber-400/50 text-slate-700 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          title={cleanCanvas ? "Show side panels" : "Clean map canvas"}
        >
          {cleanCanvas ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
          <span>{cleanCanvas ? "HUD" : "Focus"}</span>
        </button>
      </div>

      {/* Spatial Copilot Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runCommand(query);
        }}
        className="pointer-events-auto w-full flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border border-slate-900/12 dark:border-white/[0.15] focus-within:border-amber-400/60 shadow-2xl transition-all"
      >
        <Sparkles className={`w-4 h-4 shrink-0 ${loading ? "text-amber-400 animate-spin" : "text-amber-500 dark:text-amber-300"}`} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setFocused(true)}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask AETHER or command map (e.g. 'Why is worst ward spiking?', '+24h')…"
          className="flex-1 bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#9AA6B8] focus:outline-none"
        />
        <kbd className="hidden lg:inline-flex items-center px-1.5 py-0.5 rounded-md border border-slate-900/12 dark:border-white/12 bg-slate-900/5 dark:bg-white/[0.06] text-[10px] font-mono text-slate-500 dark:text-[#9AA6B8]">
          ⌘K
        </kbd>
        <button
          type="submit"
          disabled={loading || !query.trim()}
          aria-label="Run spatial copilot command"
          className="px-3 py-1 rounded-full disabled:opacity-40 text-[#1A0F00] text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 shadow-sm"
          style={{ background: "linear-gradient(135deg, #FDE68A 0%, #FBBF24 50%, #F97316 100%)" }}
        >
          <Search className="w-3 h-3" />
          <span>Go</span>
        </button>
      </form>

      {/* Quick Prompt Chips */}
      {focused && !result && (
        <div className="pointer-events-auto flex flex-wrap justify-center gap-1.5">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => {
                setQuery(prompt);
                void runCommand(prompt);
              }}
              className="px-2.5 py-1 rounded-full bg-surface-2/95 backdrop-blur-md border border-border-subtle hover:border-orange-500/40 text-[11px] text-text-secondary hover:text-text-primary shadow-md transition-colors cursor-pointer"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      {/* Copilot Response Card */}
      {result && (
        <div className="pointer-events-auto w-full rounded-2xl bg-surface-2/95 backdrop-blur-xl border border-orange-500/30 shadow-2xl p-3 space-y-2 animate-slide-up">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-orange-500">
              <Compass className="w-3.5 h-3.5" />
              <span>AETHER Spatial Copilot</span>
              {result.dominantSource && (
                <span className="px-2 py-0.5 rounded-full bg-orange-500/12 border border-orange-500/25 text-[10px] text-orange-700 dark:text-orange-300">
                  {result.dominantSource}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setResult(null)}
              aria-label="Dismiss copilot response"
              className="text-text-muted hover:text-text-primary p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs text-text-primary leading-relaxed">{result.answer}</p>

          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {result.actionsTaken.map((act) => (
              <span
                key={act}
                className="px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-[10px] font-mono text-emerald-700 dark:text-emerald-300"
              >
                ✓ {act}
              </span>
            ))}
            {result.matchedWard && onOpenCommittee && (
              <button
                type="button"
                onClick={onOpenCommittee}
                className="ml-auto inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/30 text-[10px] font-bold text-orange-700 dark:text-orange-300 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Convene Committee
              </button>
            )}
            <button
              type="button"
              onClick={() => onJumpTimeline(24)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-[10px] font-medium text-text-secondary cursor-pointer"
            >
              <Clock className="w-3 h-3" />
              +24h
            </button>
            <button
              type="button"
              onClick={onOpenCommuteModal}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-[10px] font-medium text-text-secondary cursor-pointer"
            >
              <Navigation className="w-3 h-3" />
              Clean Route
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
