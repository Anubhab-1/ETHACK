"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  ArrowLeftRight,
  BarChart2,
  Cpu,
  GraduationCap,
  Hospital,
  MapPin,
  Sliders,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import {
  AttributionResponse,
  ForecastPoint,
  HeatmapPoint,
  LiveAQIPoint,
  WardDetail,
} from "@/lib/api";
import { AQIBadge } from "@/components/AQIBadge";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { SourceBreakdown } from "@/components/SourceBreakdown";
import { getAQITextColor } from "@/lib/aqi-colors";
import type { PolicyCostBenefits } from "./PolicySimulatorDrawer";

const ForecastChart = dynamic(
  () => import("@/components/ForecastChart").then((m) => m.ForecastChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[190px] sm:h-[220px] rounded-xl bg-surface-elevated animate-pulse" />
    ),
  }
);

interface WardIntelligenceDrawerProps {
  open: boolean;
  onClose: () => void;
  city: string;
  wardLoading: boolean;
  wardError: string | null;
  selectedWard: WardDetail | null;
  heatmapData?: HeatmapPoint[];
  liveData: LiveAQIPoint[];
  onSelectWard?: (wardId: number) => void;
  dataSources: { waqi_configured: boolean; live_active?: boolean; status?: string } | null;
  attribution: AttributionResponse | null;
  forecast: ForecastPoint[];
  forecastAttribution: Record<string, number> | null;
  forecastMetadata: {
    model: string;
    rmse_24h: number | null;
    rmse_72h: number | null;
    nodes?: number;
    edges?: number;
  } | null;
  hasActiveSimulation: boolean;
  timelineOffset?: number;
  displayedWardAqi?: number | null;
  costBenefits: PolicyCostBenefits | null;
  interventionSummary: {
    actions: string[];
    recommendedAction: string;
    outcomeTone: string;
    projectedAQI: number | null;
  } | null;
  onOpenPolicySimulator: () => void;
  onOpenCommittee: () => void;
}

export function WardIntelligenceDrawer({
  open,
  onClose,
  city,
  wardLoading,
  wardError,
  selectedWard,
  heatmapData = [],
  liveData,
  onSelectWard,
  dataSources,
  attribution,
  forecast,
  forecastAttribution,
  forecastMetadata,
  hasActiveSimulation,
  timelineOffset = 0,
  displayedWardAqi = null,
  costBenefits,
  interventionSummary,
  onOpenPolicySimulator,
  onOpenCommittee,
}: WardIntelligenceDrawerProps) {
  const [compareWardId, setCompareWardId] = useState<number | "">("");

  useEffect(() => {
    setCompareWardId("");
  }, [city, selectedWard?.id]);

  const wardMetrics = useMemo(() => {
    if (!selectedWard) return null;
    const valid = heatmapData.filter((w) => typeof w.aqi === "number" && Number.isFinite(w.aqi));
    const sorted = [...valid].sort((a, b) => (b.aqi ?? 0) - (a.aqi ?? 0));
    const rankIdx = sorted.findIndex((w) => w.ward_id === selectedWard.id);
    const cityMean =
      valid.length > 0 ? Math.round(valid.reduce((s, w) => s + (w.aqi ?? 0), 0) / valid.length) : null;
    const activeAqi = displayedWardAqi ?? selectedWard.aqi;
    const deltaMean =
      cityMean !== null && activeAqi !== null ? Math.round(activeAqi - cityMean) : null;

    // Nearest CPCB/WAQI station distance (Haversine km)
    let nearestStation: { name: string; distKm: number } | null = null;
    for (const st of liveData) {
      if (!Number.isFinite(st.lat) || !Number.isFinite(st.lon)) continue;
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const dLat = toRad(st.lat - selectedWard.lat);
      const dLon = toRad(st.lon - selectedWard.lon);
      const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(toRad(selectedWard.lat)) * Math.cos(toRad(st.lat)) * Math.sin(dLon / 2) ** 2;
      const distKm = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      if (!nearestStation || distKm < nearestStation.distKm) {
        nearestStation = { name: st.name, distKm };
      }
    }

    return {
      rank: rankIdx >= 0 ? rankIdx + 1 : null,
      totalWards: sorted.length,
      cityMean,
      deltaMean,
      nearestStation,
    };
  }, [selectedWard, heatmapData, liveData, displayedWardAqi]);

  const compareWard = useMemo(() => {
    if (!compareWardId) return null;
    return heatmapData.find((w) => w.ward_id === compareWardId) ?? null;
  }, [heatmapData, compareWardId]);

  const comparableOptions = useMemo(() => {
    return [...heatmapData]
      .filter((w) => w.ward_id !== selectedWard?.id)
      .sort((a, b) => (b.aqi ?? 0) - (a.aqi ?? 0));
  }, [heatmapData, selectedWard?.id]);

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[985] md:hidden"
          onClick={onClose}
        />
      )}
      <div
        className={`fixed md:relative inset-x-0 md:inset-auto bottom-0 md:bottom-auto md:right-0 md:top-0 transition-all duration-300 ease-in-out bg-white/95 dark:bg-[#080e1c]/95 backdrop-blur-2xl overflow-y-auto ${
          open
            ? "max-h-[72dvh] md:max-h-none md:h-full w-full md:w-80 xl:w-96 rounded-t-2xl md:rounded-none border-t md:border-t-0 md:border-l border-slate-900/12 dark:border-white/12 shadow-2xl md:shadow-none opacity-100 z-[1200] md:z-[990] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0"
            : "h-0 md:h-full w-full md:w-0 opacity-0 pointer-events-none z-[-1] overflow-hidden"
        }`}
      >
        {open && (
          <div className="p-4 animate-slide-up space-y-4">
            <div className="flex justify-center -mt-1 pb-1 md:hidden">
              <div className="w-10 h-1 rounded-full bg-border-hover" />
            </div>

            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-text-primary">Ward Intelligence</h2>
              <button
                onClick={onClose}
                aria-label="Close Ward Intelligence"
                className="text-text-muted hover:text-text-primary p-1 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {wardLoading ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-8 skeleton rounded-lg w-3/4" />
                <div className="h-4 skeleton rounded w-1/2" />
                <div className="h-24 skeleton rounded-xl" />
                <div className="h-32 skeleton rounded-xl" />
              </div>
            ) : wardError ? (
              <div className="rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-xs text-red-200 space-y-2">
                <p className="font-semibold">⚠️ {wardError}</p>
                <button
                  onClick={onClose}
                  className="px-2.5 py-1 rounded bg-red-500/20 hover:bg-red-500/30 text-red-100 text-[11px] font-medium"
                >
                  Dismiss
                </button>
              </div>
            ) : selectedWard ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-bold text-text-primary truncate">{selectedWard.name}</h3>
                      <p className="text-xs text-text-muted">
                        Ward #{selectedWard.ward_no} · {selectedWard.city}
                      </p>
                      {timelineOffset > 0 && displayedWardAqi !== null && selectedWard.aqi !== null && (
                        <p className="text-[11px] font-mono font-semibold text-orange-500 mt-0.5">
                          +{timelineOffset}h Forecast ({Math.round(displayedWardAqi - selectedWard.aqi) >= 0 ? `+${Math.round(displayedWardAqi - selectedWard.aqi)}` : Math.round(displayedWardAqi - selectedWard.aqi)} vs Live {Math.round(selectedWard.aqi)})
                        </p>
                      )}
                    </div>
                    <AQIBadge aqi={displayedWardAqi ?? selectedWard.aqi} size="lg" />
                  </div>

                  {(() => {
                    const isLive = dataSources
                      ? dataSources.waqi_configured !== false || dataSources.live_active
                      : true;
                    const freshnessList = liveData
                      .map((s) => s.freshness_minutes)
                      .filter((m): m is number => typeof m === "number");
                    const minFreshness =
                      freshnessList.length > 0 ? Math.min(...freshnessList) : null;
                    const staleCount = liveData.filter((s) => s.stale).length;
                    return (
                      <ProvenanceBadge
                        sourceType={isLive ? "measured" : "interpolated"}
                        label={
                          !isLive
                            ? "Fallback Mode"
                            : staleCount > 0
                            ? `WAQI Live (${staleCount} stale)`
                            : "WAQI/CPCB Live"
                        }
                        freshnessMinutes={minFreshness}
                        stale={staleCount > 0}
                      />
                    );
                  })()}

                  <div className="flex flex-wrap gap-1.5">
                    {selectedWard.hospital_count > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/12 border border-red-500/30 text-red-700 dark:text-red-300 text-[10px] font-medium">
                        <Hospital className="w-3 h-3" />
                        {selectedWard.hospital_count} hospital
                        {selectedWard.hospital_count > 1 ? "s" : ""}
                      </span>
                    )}
                    {selectedWard.school_count > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/12 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-[10px] font-medium">
                        <GraduationCap className="w-3 h-3" />
                        {selectedWard.school_count} school
                        {selectedWard.school_count > 1 ? "s" : ""}
                      </span>
                    )}
                      {selectedWard.population && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-surface-elevated border border-border-subtle text-text-secondary text-[10px] font-medium">
                          <Users className="w-3 h-3" />
                          {(selectedWard.population / 1000).toFixed(0)}K residents
                        </span>
                      )}
                    </div>

                    {wardMetrics && (wardMetrics.rank || wardMetrics.nearestStation) && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {wardMetrics.rank !== null && (
                          <div className="rounded-xl border border-border-subtle bg-surface-elevated px-2.5 py-2 text-[10px]">
                            <span className="block text-text-muted uppercase tracking-wider text-[8px]">City Rank</span>
                            <span className="font-mono font-bold text-text-primary text-xs">
                              #{wardMetrics.rank} <span className="text-text-muted font-normal">of {wardMetrics.totalWards}</span>
                            </span>
                            {wardMetrics.deltaMean !== null && (
                              <span
                                className={`block text-[10px] font-mono font-semibold mt-0.5 ${
                                  wardMetrics.deltaMean > 0
                                    ? "text-orange-500"
                                    : "text-emerald-600 dark:text-emerald-400"
                                }`}
                              >
                                {wardMetrics.deltaMean > 0 ? `+${wardMetrics.deltaMean}` : wardMetrics.deltaMean} vs {city} avg
                              </span>
                            )}
                          </div>
                        )}
                        {wardMetrics.nearestStation && (
                          <div className="rounded-xl border border-border-subtle bg-surface-elevated px-2.5 py-2 text-[10px] min-w-0">
                            <span className="text-text-muted uppercase tracking-wider text-[8px] flex items-center gap-1">
                              <MapPin className="w-2.5 h-2.5 text-sky-400" /> Nearest Monitor
                            </span>
                            <span className="block truncate font-semibold text-text-primary text-[11px] mt-0.5" title={wardMetrics.nearestStation.name}>
                              {wardMetrics.nearestStation.name}
                            </span>
                            <span className="font-mono text-text-muted text-[10px]">
                              {wardMetrics.nearestStation.distKm.toFixed(1)} km away
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                  {selectedWard.svi_index !== undefined && (
                    <div className="bg-orange-500/10 border border-orange-500/25 rounded-xl p-3 space-y-2 mt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-orange-700 dark:text-orange-400">
                          Social Vulnerability Index (SVI):
                        </span>
                        <span className="font-mono font-black text-orange-700 dark:text-orange-300">
                          {(selectedWard.svi_index * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[9px] text-text-muted">
                        <div className="bg-surface-elevated p-1.5 rounded text-center border border-border-subtle">
                          <span className="block text-[11px] font-bold text-text-primary">
                            {selectedWard.elderly_percentage}%
                          </span>
                          Elderly (&gt;65)
                        </div>
                        <div className="bg-surface-elevated p-1.5 rounded text-center border border-border-subtle">
                          <span className="block text-[11px] font-bold text-text-primary">
                            {selectedWard.child_percentage}%
                          </span>
                          Children (&lt;5)
                        </div>
                        <div className="bg-surface-elevated p-1.5 rounded text-center border border-border-subtle">
                          <span className="block text-[11px] font-bold text-text-primary">
                            {selectedWard.low_income_percentage}%
                          </span>
                          Low Income
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-border-subtle" />

                {attribution ? (
                  <SourceBreakdown
                    breakdown={attribution.breakdown}
                    primarySource={attribution.primary_source}
                    confidence={attribution.confidence}
                    explanation={attribution.explanation}
                  />
                ) : (
                  <div className="flex items-center gap-2 text-text-muted text-sm">
                    <div className="w-4 h-4 border border-orange-500 border-t-transparent rounded-full animate-spin" />
                    Computing attribution...
                  </div>
                )}

                <div className="border-t border-border-subtle" />

                <div>
                  <h4 className="text-xs font-semibold text-text-muted uppercase tracking-wider mb-3">
                    72-Hour Forecast
                  </h4>
                  {forecast.length > 0 ? (
                    <>
                      <ForecastChart
                        forecasts={forecast}
                        currentAQI={selectedWard.aqi ?? undefined}
                      />
                      <div className="grid grid-cols-3 gap-2 mt-3">
                        {forecast
                          .filter((f) => [24, 48, 72].includes(f.horizon_hours))
                          .map((f) => (
                            <div
                              key={f.horizon_hours}
                              className={`text-center p-2 rounded-lg border transition-colors ${
                                timelineOffset === f.horizon_hours
                                  ? "bg-orange-500/15 border-orange-500/50"
                                  : "bg-surface-elevated border-border-subtle"
                              }`}
                            >
                              <p className="text-[10px] text-text-muted">+{f.horizon_hours}h</p>
                              <p
                                className="font-bold text-sm font-mono"
                                style={{ color: getAQITextColor(f.predicted_aqi) }}
                              >
                                {Math.round(f.predicted_aqi)}
                              </p>
                              <p className="text-[9px] text-text-muted">{f.predicted_category}</p>
                            </div>
                          ))}
                      </div>

                      <div className="space-y-3.5 mt-4">
                        {forecastAttribution && (
                          <div className="rounded-xl p-3.5 bg-surface-elevated border border-border-subtle space-y-3">
                            <h5 className="text-[10px] font-bold text-orange-600 dark:text-orange-400 uppercase tracking-widest flex items-center gap-1.5">
                              <BarChart2 className="w-3.5 h-3.5" />
                              Forecast Feature Attribution (SHAP)
                            </h5>
                            <div className="space-y-2">
                              {Object.entries(forecastAttribution).map(([feature, percentage]) => (
                                <div key={feature} className="space-y-1">
                                  <div className="flex justify-between text-[11px]">
                                    <span className="text-text-secondary truncate">{feature}</span>
                                    <span className="font-mono text-orange-600 dark:text-orange-300 font-semibold">
                                      {percentage}%
                                    </span>
                                  </div>
                                  <div className="h-1.5 bg-surface rounded-full overflow-hidden">
                                    <div
                                      className="h-full bg-gradient-to-r from-orange-600 to-amber-500 rounded-full"
                                      style={{ width: `${percentage}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {forecastMetadata && (
                          <div className="rounded-xl p-3 bg-surface-elevated border border-border-subtle space-y-2.5">
                            <h5 className="text-[10px] font-bold text-text-muted uppercase tracking-widest flex items-center gap-1.5">
                              <Cpu className="w-3.5 h-3.5" />
                              Model Architecture &amp; Reliability
                            </h5>
                            <div className="grid grid-cols-2 gap-2 text-[10px] text-text-muted">
                              <div className="bg-surface p-2 rounded-lg border border-border-subtle">
                                <span className="block uppercase text-[8px] tracking-wider mb-0.5">
                                  Model Engine
                                </span>
                                <span className="text-text-primary font-semibold">
                                  {forecastMetadata.model}
                                </span>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-border-subtle">
                                <span className="block uppercase text-[8px] tracking-wider mb-0.5">
                                  Forecast Basis
                                </span>
                                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                                  Indicative
                                </span>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-border-subtle">
                                <span className="block uppercase text-[8px] tracking-wider mb-0.5">
                                  24h Forecast RMSE
                                </span>
                                <span className="text-text-primary font-mono font-bold">
                                  {forecastMetadata.rmse_24h !== null
                                    ? `${forecastMetadata.rmse_24h.toFixed(1)} AQI`
                                    : "—"}
                                </span>
                              </div>
                              <div className="bg-surface p-2 rounded-lg border border-border-subtle">
                                <span className="block uppercase text-[8px] tracking-wider mb-0.5">
                                  72h Forecast RMSE
                                </span>
                                <span className="text-text-primary font-mono font-bold">
                                  {forecastMetadata.rmse_72h !== null
                                    ? `${forecastMetadata.rmse_72h.toFixed(1)} AQI`
                                    : "—"}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 text-text-muted text-sm">
                      <div className="w-4 h-4 border border-orange-500 border-t-transparent rounded-full animate-spin" />
                      Generating forecast...
                    </div>
                  )}
                </div>

                <div className="border-t border-border-subtle" />

                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
                      Intervention ROI
                    </h4>
                    <button
                      type="button"
                      onClick={onOpenPolicySimulator}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-500 hover:underline cursor-pointer"
                    >
                      <Sliders className="w-3 h-3" />
                      <span>Open Simulator</span>
                    </button>
                  </div>
                  {!hasActiveSimulation ? (
                    <button
                      type="button"
                      onClick={onOpenPolicySimulator}
                      className="w-full text-left rounded-xl border border-dashed border-orange-500/35 bg-orange-500/5 hover:bg-orange-500/10 p-3 text-[11px] text-text-secondary transition-colors cursor-pointer"
                    >
                      Open the <span className="font-bold text-orange-500">Live Policy Simulator</span> to model traffic, construction, &amp; industrial curbs on the map.
                    </button>
                  ) : costBenefits && interventionSummary ? (
                    <div className="space-y-3">
                      <div className="rounded-xl border border-orange-500/25 bg-orange-500/10 p-3">
                        <p className="text-[10px] uppercase tracking-wider text-orange-600 dark:text-orange-400 font-bold mb-1">
                          Recommended Action
                        </p>
                        <p className={`text-sm font-semibold ${interventionSummary.outcomeTone}`}>
                          {interventionSummary.recommendedAction}
                        </p>
                        <p className="mt-2 text-[10px] text-text-muted">
                          Scenario: {interventionSummary.actions.join(" + ")}
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-lg border border-border-subtle bg-surface-elevated p-2">
                          <p className="text-[9px] uppercase tracking-wider text-text-muted">
                            Projected AQI
                          </p>
                          <p
                            className="text-lg font-black font-mono"
                            style={{ color: getAQITextColor(interventionSummary.projectedAQI) }}
                          >
                            {interventionSummary.projectedAQI !== null
                              ? Math.round(interventionSummary.projectedAQI)
                              : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-surface-elevated p-2">
                          <p className="text-[9px] uppercase tracking-wider text-text-muted">
                            AQI Reduction
                          </p>
                          <p
                            className={`text-lg font-black font-mono ${
                              costBenefits.aqiDrop > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-text-muted"
                            }`}
                          >
                            -{costBenefits.aqiDrop.toFixed(1)}
                          </p>
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-surface-elevated p-2">
                          <p className="text-[9px] uppercase tracking-wider text-text-muted">
                            Health Savings
                          </p>
                          <p className="text-lg font-black text-emerald-600 dark:text-emerald-400">
                            ₹ {costBenefits.healthSavings}L
                          </p>
                        </div>
                        <div className="rounded-lg border border-border-subtle bg-surface-elevated p-2">
                          <p className="text-[9px] uppercase tracking-wider text-text-muted">
                            ROI Index
                          </p>
                          <p className={`text-lg font-black ${costBenefits.roiColor}`}>
                            {costBenefits.roi}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-lg border border-border-subtle bg-surface-elevated p-3 text-[11px] text-text-secondary">
                        Estimated avoided hospital burden:{" "}
                        <span className="font-bold text-text-primary">
                          {costBenefits.hospitalAvoided} patients/day
                        </span>
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="border-t border-border-subtle" />

                {/* Ward vs Ward Side-by-Side Comparison */}
                {comparableOptions.length > 0 && (
                  <div className="rounded-xl border border-border-subtle bg-surface-elevated p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="compare-ward-select" className="text-[10px] font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
                        <ArrowLeftRight className="w-3 h-3 text-amber-500" />
                        Compare With Ward
                      </label>
                    </div>
                    <select
                      id="compare-ward-select"
                      value={compareWardId}
                      onChange={(e) => setCompareWardId(e.target.value ? Number(e.target.value) : "")}
                      className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-text-primary focus:outline-none focus:border-amber-400"
                    >
                      <option value="">Select another ward in {city}…</option>
                      {comparableOptions.map((w) => (
                        <option key={w.ward_id} value={w.ward_id}>
                          {w.ward_name} (AQI {w.aqi !== null ? Math.round(w.aqi) : "—"})
                        </option>
                      ))}
                    </select>

                    {compareWard && (() => {
                      const baseAqi = displayedWardAqi ?? selectedWard.aqi;
                      const diff =
                        baseAqi !== null && compareWard.aqi !== null
                          ? Math.round(baseAqi - compareWard.aqi)
                          : null;
                      return (
                        <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                          <div className="rounded-lg bg-surface p-2 border border-border-subtle">
                            <p className="font-semibold text-text-primary truncate">{selectedWard.name}</p>
                            <p className="font-mono font-black text-base mt-0.5" style={{ color: getAQITextColor(baseAqi) }}>
                              {baseAqi !== null ? Math.round(baseAqi) : "—"}
                            </p>
                            <p className="text-[9px] text-text-muted">SVI {(selectedWard.svi_index * 100).toFixed(0)}%</p>
                          </div>
                          <div className="rounded-lg bg-surface p-2 border border-border-subtle">
                            <p className="font-semibold text-text-primary truncate">{compareWard.ward_name}</p>
                            <p className="font-mono font-black text-base mt-0.5" style={{ color: getAQITextColor(compareWard.aqi) }}>
                              {compareWard.aqi !== null ? Math.round(compareWard.aqi) : "—"}
                            </p>
                            <p className="text-[9px] text-text-muted">
                              {typeof compareWard.svi_index === "number" ? `SVI ${(compareWard.svi_index * 100).toFixed(0)}%` : compareWard.category}
                            </p>
                          </div>
                          <div className="col-span-2 flex items-center justify-between text-[10px] pt-1 border-t border-border-subtle">
                            <span className="text-text-secondary font-mono">
                              {diff !== null
                                ? diff === 0
                                  ? "Identical AQI level"
                                  : `${selectedWard.name.split(" ")[0]} is ${Math.abs(diff)} AQI ${diff > 0 ? "higher" : "lower"}`
                                : "AQI diff unavailable"}
                            </span>
                            {onSelectWard && (
                              <button
                                type="button"
                                onClick={() => onSelectWard(compareWard.ward_id)}
                                className="text-orange-500 hover:underline font-semibold cursor-pointer"
                              >
                                Inspect →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div className="space-y-2">
                  <button
                    onClick={onOpenCommittee}
                    className="w-full py-2 bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold rounded-lg shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-[0.98]"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Convene AI Committee</span>
                  </button>
                  <div className="flex gap-2">
                    <Link
                      href={`/analytics?city=${encodeURIComponent(city)}`}
                      className="flex-1 text-center py-2 rounded-lg border border-orange-500/40 text-orange-800 dark:text-orange-400 text-xs font-medium hover:bg-orange-500/10 transition-colors"
                    >
                      Full Forecast →
                    </Link>
                    <Link
                      href="/operations"
                      className="flex-1 text-center py-2 rounded-lg border border-border-subtle text-text-secondary text-xs font-medium hover:bg-surface-elevated transition-colors"
                    >
                      Enforcement →
                    </Link>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center gap-2 text-text-muted text-sm py-4">
                <div className="w-4 h-4 border border-orange-500 border-t-transparent rounded-full animate-spin" />
                Loading ward intelligence...
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
