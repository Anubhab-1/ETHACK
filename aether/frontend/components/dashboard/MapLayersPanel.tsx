"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Compass,
  Flame,
  Layers,
  Minus,
  Navigation,
  Plus,
  Radar,
  Route,
  Satellite,
  Search,
  Sparkles,
  Users,
  Wind,
} from "lucide-react";
import type { HeatmapPoint } from "@/lib/api";
import type { WardViewMode } from "@/components/AetherMap";
import { getAQIColor, getAQITextColor } from "@/lib/aqi-colors";

interface MapLayersPanelProps {
  city?: string;
  minimized: boolean;
  onToggleMinimize: () => void;
  wardViewMode?: WardViewMode;
  onChangeWardViewMode?: (mode: WardViewMode) => void;
  showWind: boolean;
  onToggleWind: (val: boolean) => void;
  windDir: number;
  onChangeWindDir: (val: number) => void;
  windSpeed: number;
  onChangeWindSpeed: (val: number) => void;
  isWindOverridden: boolean;
  onResetWind: () => void;
  showCitizenReports: boolean;
  onToggleCitizenReports: (val: boolean) => void;
  showSatellite: boolean;
  onToggleSatellite: (val: boolean) => void;
  scanning: boolean;
  onRunTelemetryScan: () => void;
  showRoute: boolean;
  onToggleRoute: (val: boolean) => void;
  hasSelectedWard: boolean;
  showHotspots: boolean;
  onToggleHotspots: (val: boolean) => void;
  onOpenCommuteModal: () => void;
  hasCommuteRoute: boolean;
  onClearCommuteRoute: () => void;
  onToggleCalibration: () => void;
  isOfficerOrAbove?: boolean;
  heatmapData?: HeatmapPoint[];
  selectedWardId?: number | null;
  onSelectWard?: (ward: HeatmapPoint) => void;
  showLegend?: boolean;
}

function LayerSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  accentClass = "bg-orange-500",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
  accentClass?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all duration-200 ${
        disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer"
      } ${
        checked
          ? `${accentClass} border-transparent shadow-[0_0_12px_rgba(249,115,22,0.35)]`
          : "bg-slate-900/15 dark:bg-white/10 border-slate-900/15 dark:border-white/15"
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
          checked ? "translate-x-[18px]" : "translate-x-[3px]"
        }`}
      />
    </button>
  );
}

const CPCB_BANDS = [
  { color: "#22c55e", label: "0–50 Good" },
  { color: "#84cc16", label: "51–100 Satis." },
  { color: "#eab308", label: "101–200 Mod." },
  { color: "#f97316", label: "201–300 Poor" },
  { color: "#ef4444", label: "301–400 V.Poor" },
  { color: "#991b1b", label: "401+ Severe" },
];

export function MapLayersPanel({
  city = "Kolkata",
  minimized,
  onToggleMinimize,
  wardViewMode = "field",
  onChangeWardViewMode,
  showWind,
  onToggleWind,
  windDir,
  onChangeWindDir,
  windSpeed,
  onChangeWindSpeed,
  isWindOverridden,
  onResetWind,
  showCitizenReports,
  onToggleCitizenReports,
  showSatellite,
  onToggleSatellite,
  scanning,
  onRunTelemetryScan,
  showRoute,
  onToggleRoute,
  hasSelectedWard,
  showHotspots,
  onToggleHotspots,
  onOpenCommuteModal,
  hasCommuteRoute,
  onClearCommuteRoute,
  onToggleCalibration,
  isOfficerOrAbove = false,
  heatmapData = [],
  selectedWardId = null,
  onSelectWard,
  showLegend = true,
}: MapLayersPanelProps) {
  const [tab, setTab] = useState<"layers" | "wards">("layers");
  const [wardQuery, setWardQuery] = useState("");
  const [wardSort, setWardSort] = useState<"peak" | "cleanest" | "svi">("peak");

  useEffect(() => {
    setWardQuery("");
  }, [city]);

  const filteredWards = useMemo(() => {
    const q = wardQuery.trim().toLowerCase();
    const list = heatmapData.filter((w) => {
      if (!q) return true;
      return (
        w.ward_name.toLowerCase().includes(q) ||
        `#${w.ward_no}`.includes(q) ||
        String(w.ward_no) === q
      );
    });
    const sorted = [...list].sort((a, b) => {
      if (wardSort === "cleanest") return (a.aqi ?? 999) - (b.aqi ?? 999);
      if (wardSort === "svi") return (b.svi_index ?? 0) - (a.svi_index ?? 0);
      return (b.aqi ?? -1) - (a.aqi ?? -1);
    });
    return sorted.slice(0, q ? 24 : 14);
  }, [heatmapData, wardQuery, wardSort]);

  return (
    <div className="rounded-2xl p-3 w-full md:w-60 text-xs space-y-2 border border-slate-900/12 dark:border-white/[0.14] shadow-[0_20px_50px_rgba(0,0,0,0.22)] dark:shadow-[0_24px_60px_rgba(0,0,0,0.58)] bg-white/88 dark:bg-[#091020]/82 backdrop-blur-2xl text-slate-900 dark:text-white relative overflow-hidden">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[1px]"
        style={{
          background: "linear-gradient(90deg, transparent 0%, rgba(251,191,36,0.55) 50%, transparent 100%)",
        }}
      />

      {/* Dock Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onToggleMinimize}
          className="flex items-center gap-1.5 font-bold text-[10px] uppercase tracking-[0.14em] text-amber-600 dark:text-amber-300 cursor-pointer"
          aria-expanded={!minimized}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Tactical Deck</span>
        </button>

        <div className="flex items-center gap-1">
          {!minimized && heatmapData.length > 0 && onSelectWard && (
            <div className="inline-flex p-0.5 rounded-lg bg-slate-900/5 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/10">
              <button
                type="button"
                onClick={() => setTab("layers")}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                  tab === "layers"
                    ? "bg-slate-900 text-white dark:bg-amber-400 dark:text-[#1A0F00]"
                    : "text-slate-600 dark:text-[#9AA6B8] hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Layers
              </button>
              <button
                type="button"
                onClick={() => setTab("wards")}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors cursor-pointer ${
                  tab === "wards"
                    ? "bg-slate-900 text-white dark:bg-amber-400 dark:text-[#1A0F00]"
                    : "text-slate-600 dark:text-[#9AA6B8] hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                Wards
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onToggleMinimize}
            aria-label={minimized ? "Expand layer controls" : "Minimize layer controls"}
            className="p-1 rounded-lg text-slate-500 dark:text-[#9AA6B8] hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            {minimized ? <Plus className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!minimized && tab === "layers" && (
        <>
          {/* Ward Visualization Mode Switcher */}
          {onChangeWardViewMode && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8]">
                Ward Overlay Mode
              </p>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-slate-900/5 dark:bg-black/30 border border-slate-900/10 dark:border-white/10">
                {(
                  [
                    { id: "field", label: "Thermal" },
                    { id: "hubs", label: "Hubs" },
                    { id: "zones", label: "Zones" },
                  ] as const
                ).map((item) => {
                  const active = wardViewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeWardViewMode(item.id)}
                      aria-pressed={active}
                      className={`py-1 rounded-lg text-[10px] font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-slate-900 text-white dark:bg-white/15 dark:text-amber-300 shadow-sm"
                          : "text-slate-600 dark:text-[#9AA6B8] hover:text-slate-950 dark:hover:text-white"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-slate-900/8 dark:border-white/8 pt-2">
            {/* Wind Flow */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 text-[11px] font-medium">
                  <Wind className="w-3.5 h-3.5 text-sky-400" />
                  <span>Wind Streamlines</span>
                </span>
                <LayerSwitch
                  checked={showWind}
                  onChange={onToggleWind}
                  ariaLabel="Toggle Wind Flow Layer"
                  accentClass="bg-sky-500"
                />
              </div>

              {showWind && (
                <div className="space-y-2 pl-2.5 ml-1.5 border-l border-slate-900/10 dark:border-white/10 pt-0.5">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-[#9AA6B8] font-mono">
                      <span className="flex items-center gap-1">
                        <Compass className="w-3 h-3" /> Bearing
                      </span>
                      <span className="text-amber-600 dark:text-amber-300 font-bold">{Math.round(windDir)}°</span>
                    </div>
                    <input
                      type="range"
                      aria-label="Wind direction degrees"
                      min="0"
                      max="360"
                      step="5"
                      value={windDir}
                      onChange={(e) => onChangeWindDir(Number(e.target.value))}
                      className="w-full h-1 bg-slate-900/15 dark:bg-white/15 rounded appearance-none cursor-pointer accent-amber-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-[#9AA6B8] font-mono">
                      <span>Velocity</span>
                      <span className="text-amber-600 dark:text-amber-300 font-bold">
                        {windSpeed.toFixed(1)} km/h
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Wind speed km/h"
                      min="0.5"
                      max="40"
                      step="0.5"
                      value={windSpeed}
                      onChange={(e) => onChangeWindSpeed(Number(e.target.value))}
                      className="w-full h-1 bg-slate-900/15 dark:bg-white/15 rounded appearance-none cursor-pointer accent-amber-400"
                    />
                  </div>
                  {isWindOverridden && (
                    <button
                      type="button"
                      onClick={onResetWind}
                      className="text-[10px] text-rose-500 dark:text-rose-400 hover:underline block text-right w-full font-semibold cursor-pointer"
                    >
                      Reset to live weather
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Citizen Reports */}
            <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 text-[11px] font-medium">
                <Users className="w-3.5 h-3.5 text-amber-400" />
                <span>Citizen Reports</span>
              </span>
              <LayerSwitch
                checked={showCitizenReports}
                onChange={onToggleCitizenReports}
                ariaLabel="Toggle Citizen Reports Layer"
              />
            </div>

            {/* Sentinel-5P Satellite */}
            <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 text-[11px] font-medium min-w-0">
                  <Satellite className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <span className="truncate">
                    Sentinel-5P NO₂{" "}
                    <span className="text-[9px] text-amber-600 dark:text-amber-300/75">(proxy)</span>
                  </span>
                </span>
                <LayerSwitch
                  checked={showSatellite}
                  onChange={onToggleSatellite}
                  ariaLabel="Toggle Sentinel-5P NO2 Layer"
                  accentClass="bg-purple-500"
                />
              </div>

              {showSatellite && (
                <button
                  type="button"
                  onClick={onRunTelemetryScan}
                  disabled={scanning}
                  className="w-full py-1.5 px-2 text-[10px] bg-orange-500/15 hover:bg-orange-500/25 text-orange-700 dark:text-amber-300 border border-orange-500/35 rounded-xl font-semibold transition-all cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Radar className={`w-3 h-3 ${scanning ? "animate-spin" : ""}`} />
                  <span>{scanning ? "Downlink sweep active…" : "Run telemetry scan"}</span>
                </button>
              )}
            </div>

            {/* Mitigation Route */}
            <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 flex items-center justify-between gap-2">
              <span
                className="flex items-center gap-2 text-slate-700 dark:text-slate-200 text-[11px] font-medium"
                title={!hasSelectedWard ? "Select a ward first to project dispatch routing" : ""}
              >
                <Route className="w-3.5 h-3.5 text-emerald-400" />
                <span>Mitigation Route</span>
              </span>
              <LayerSwitch
                checked={showRoute}
                onChange={onToggleRoute}
                disabled={!hasSelectedWard}
                ariaLabel="Toggle Mitigation Route Layer"
                accentClass="bg-emerald-500"
              />
            </div>

            {/* NASA FIRMS Hotspots */}
            <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-200 text-[11px] font-medium">
                <Flame className="w-3.5 h-3.5 text-rose-500" />
                <span>
                  NASA Hotspots{" "}
                  <span className="text-[9px] text-rose-600 dark:text-rose-400/80">(FIRMS)</span>
                </span>
              </span>
              <LayerSwitch
                checked={showHotspots}
                onChange={onToggleHotspots}
                ariaLabel="Toggle NASA Hotspots Layer"
                accentClass="bg-rose-500"
              />
            </div>
          </div>

          {/* Action Buttons */}
          <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 space-y-1.5">
            <button
              type="button"
              onClick={onOpenCommuteModal}
              className="w-full py-1.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 border border-emerald-500/35 font-bold text-[11px] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Clean-Air Commute</span>
            </button>
            {hasCommuteRoute && (
              <button
                type="button"
                onClick={onClearCommuteRoute}
                className="text-[10px] text-slate-500 dark:text-[#9AA6B8] hover:text-rose-500 block text-center w-full underline cursor-pointer"
              >
                Clear route overlay
              </button>
            )}
            {isOfficerOrAbove && (
              <button
                type="button"
                onClick={onToggleCalibration}
                className="w-full py-1.5 px-3 text-[10px] bg-slate-900/5 dark:bg-white/[0.05] hover:bg-slate-900/10 dark:hover:bg-white/10 border border-slate-900/10 dark:border-white/10 text-amber-700 dark:text-amber-300 rounded-xl font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-3 h-3" />
                <span>Satellite Calibration Curve</span>
              </button>
            )}
          </div>
        </>
      )}

      {!minimized && tab === "wards" && (
        <div className="space-y-2.5">
          {/* Ward Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={wardQuery}
              onChange={(e) => setWardQuery(e.target.value)}
              placeholder={`Search ${heatmapData.length} wards...`}
              aria-label="Search wards"
              className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-slate-900/5 dark:bg-black/30 border border-slate-900/10 dark:border-white/12 text-[11px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400/60"
            />
          </div>

          {/* Sort Pills */}
          <div className="grid grid-cols-3 gap-1 text-[10px]">
            {(
              [
                { id: "peak", label: "Peak AQI" },
                { id: "cleanest", label: "Cleanest" },
                { id: "svi", label: "SVI Risk" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setWardSort(s.id)}
                className={`py-1 rounded-lg border font-semibold transition-colors cursor-pointer ${
                  wardSort === s.id
                    ? "bg-amber-500/20 border-amber-400/50 text-amber-800 dark:text-amber-300"
                    : "bg-slate-900/[0.03] dark:bg-white/[0.04] border-slate-900/8 dark:border-white/8 text-slate-600 dark:text-[#9AA6B8]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Ward Directory Results */}
          <div className="space-y-1 max-h-56 overflow-y-auto pr-0.5">
            {filteredWards.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-[#9AA6B8] text-center py-4">
                No matching wards found.
              </p>
            ) : (
              filteredWards.map((w) => {
                const selected = w.ward_id === selectedWardId;
                return (
                  <button
                    key={w.ward_id}
                    type="button"
                    onClick={() => onSelectWard?.(w)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-left transition-all cursor-pointer ${
                      selected
                        ? "border-amber-400/60 bg-amber-500/15"
                        : "border-slate-900/8 dark:border-white/8 bg-slate-900/[0.03] dark:bg-white/[0.04] hover:border-amber-400/35"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-slate-800 dark:text-white">
                        {w.ward_name}
                      </p>
                      <p className="text-[9px] text-slate-500 dark:text-[#9AA6B8] font-mono">
                        #{w.ward_no}
                        {typeof w.svi_index === "number" ? ` · SVI ${(w.svi_index * 100).toFixed(0)}%` : ""}
                      </p>
                    </div>
                    <span
                      className="font-mono font-extrabold text-[11px] shrink-0 px-1.5 py-0.5 rounded bg-black/5 dark:bg-black/35"
                      style={{ color: getAQITextColor(w.aqi) }}
                    >
                      {w.aqi !== null ? Math.round(w.aqi) : "—"}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Integrated Compact CPCB Legend (1-line spectrum so dock stays compact above timeline) */}
      {!minimized && showLegend && (
        <div className="border-t border-slate-900/8 dark:border-white/8 pt-2 space-y-1">
          <div className="grid grid-cols-6 gap-0.5 h-1.5 rounded-full overflow-hidden" aria-label="CPCB AQI 6-band legend">
            {CPCB_BANDS.map((b) => (
              <div
                key={b.label}
                title={b.label}
                style={{
                  backgroundColor: getAQIColor(
                    b.label.startsWith("0")
                      ? 25
                      : b.label.startsWith("51")
                        ? 75
                        : b.label.startsWith("101")
                          ? 150
                          : b.label.startsWith("201")
                            ? 250
                            : b.label.startsWith("301")
                              ? 350
                              : 450
                  ),
                }}
              />
            ))}
          </div>
          <div className="flex items-center justify-between text-[9px] text-slate-600 dark:text-[#9AA6B8] font-mono">
            <span>0 Good</span>
            <span>150 Mod</span>
            <span>401+ Severe</span>
          </div>
        </div>
      )}
    </div>
  );
}
