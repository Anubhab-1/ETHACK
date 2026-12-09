"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAether, SUPPORTED_CITIES } from "@/lib/AetherContext";
import { api, ForecastPoint, HeatmapPoint, ModelRegistryEntry } from "@/lib/api";
import { ForecastChart } from "@/components/ForecastChart";
import CausalImpactPanel from "@/components/CausalImpactPanel";
import { SensorDiagnostics } from "@/components/SensorDiagnostics";
import { WardScorecardPanel } from "@/components/WardScorecardPanel";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";
import { AnimatedNumber, StaggerContainer, StaggerItem } from "@/components/MotionPrimitives";
import { TrendingUp, BarChart2, Activity, Radio, RefreshCw, ArrowUpRight, ArrowDownRight, Scale, Award } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";

type AnalyticsTab = "forecast" | "scorecard" | "compare" | "causal" | "sensors";

interface CitySummary {
  city: string;
  avgAqi: number;
  maxAqi: number;
  topWard: string;
  severeCount: number;
  wardCount: number;
}

export default function AnalyticsPage() {
  const { city, setCity, selectedWardId, selectedWardName, isOfficerOrAbove } = useAether();
  const [tab, setTab] = useState<AnalyticsTab>("forecast");

  useEffect(() => {
    if (!isOfficerOrAbove && (tab === "causal" || tab === "sensors")) {
      setTab("forecast");
    }
  }, [isOfficerOrAbove, tab]);

  // Forecast state
  const [wards, setWards] = useState<HeatmapPoint[]>([]);
  const [activeWardId, setActiveWardId] = useState<number>(selectedWardId || 1);
  const [forecasts, setForecasts] = useState<ForecastPoint[]>([]);
  const [fcCompleteness, setFcCompleteness] = useState<number | null>(null);
  const [fcMethod, setFcMethod] = useState<string | undefined>(undefined);
  const [fcVersion, setFcVersion] = useState<string | null>(null);
  const [fcUpdatedAt, setFcUpdatedAt] = useState<string | null>(null);
  const [fcMetrics, setFcMetrics] = useState<{ horizon: string; xgboost_rmse?: number | null; persistence_rmse?: number | null }[]>([]);
  const [registryModels, setRegistryModels] = useState<ModelRegistryEntry[]>([]);
  const [currentAqi, setCurrentAqi] = useState<number>(150);
  const [fcLoading, setFcLoading] = useState(true);

  // Multi-city compare state
  const [citySummaries, setCitySummaries] = useState<CitySummary[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.forecastRegistry(city)
      .then((res) => {
        if (active) setRegistryModels(res.models || []);
      })
      .catch(() => {
        if (active) setRegistryModels([]);
      });
    return () => { active = false; };
  }, [city]);

  useEffect(() => {
    let active = true;
    setWards([]);
    setForecasts([]);
    api.heatmap(city)
      .then((pts) => {
        if (!active) return;
        setWards(pts);
        if (selectedWardId && pts.some((p) => p.ward_id === selectedWardId)) {
          setActiveWardId(selectedWardId);
        } else if (pts.length > 0) {
          setActiveWardId(pts[0].ward_id);
        }
      })
      .catch((err) => {
        if (active) setAnalyticsError(err instanceof Error ? err.message : "Failed to load ward heatmap.");
      });
    return () => { active = false; };
  }, [city, selectedWardId]);

  useEffect(() => {
    if (tab !== "forecast") return;
    const ward = wards.find((w) => w.ward_id === activeWardId) || wards[0];
    if (!ward) return;
    let active = true;
    setFcLoading(true);
    setCurrentAqi(ward.aqi ?? 0);
    api.getBestForecast(ward.lat, ward.lon, city, 72)
      .then((res) => {
        if (!active) return;
        setForecasts(res.forecasts || []);
        setFcCompleteness(res.provenance?.data_completeness ?? res.data_completeness ?? res.forecasts?.[0]?.data_completeness ?? null);
        setFcMethod(res.provenance?.source_label ?? res.forecasts?.[0]?.method);
        setFcVersion(res.model_version ?? res.provenance?.model_version ?? res.forecasts?.[0]?.model_version ?? null);
        setFcUpdatedAt(res.updated_at ?? res.provenance?.updated_at ?? res.forecasts?.[0]?.updated_at ?? null);
        setFcMetrics(res.validation_metrics ?? []);
      })
      .catch((err) => {
        if (active) setAnalyticsError(err instanceof Error ? err.message : "Failed to load forecast.");
      })
      .finally(() => {
        if (active) setFcLoading(false);
      });
    return () => { active = false; };
  }, [tab, city, wards, activeWardId]);

  const loadCompare = async () => {
    setCompareLoading(true);
    try {
      const res = await Promise.all(
        SUPPORTED_CITIES.map(async (c) => {
          const pts = await api.heatmap(c);
          const valid = pts.filter((p): p is typeof p & { aqi: number } => typeof p.aqi === "number" && p.aqi > 0);
          const avg = valid.length ? Math.round(valid.reduce((s, p) => s + p.aqi, 0) / valid.length) : 0;
          const peak = valid.reduce((best, p) => (p.aqi > best.aqi ? p : best), valid[0] || { aqi: 0, ward_name: "—" });
          const severeCount = valid.filter((p) => p.aqi > 300).length;
          return {
            city: c,
            avgAqi: avg,
            maxAqi: Math.round(peak?.aqi || 0),
            topWard: peak?.ward_name || "—",
            severeCount,
            wardCount: pts.length,
          };
        })
      );
      setCitySummaries(res);
    } catch (err) {
      setAnalyticsError(err instanceof Error ? err.message : "Failed to load multi-city comparison.");
    } finally {
      setCompareLoading(false);
    }
  };

  useEffect(() => {
    if (tab !== "compare" || citySummaries.length > 0) return;
    loadCompare();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const activeWardObj = wards.find((w) => w.ward_id === activeWardId);

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
          <div>
            <h1 className="text-xl font-bold text-text-primary tracking-tight">Analytics & Forecast</h1>
            <p className="text-xs text-text-muted mt-0.5">
              {city} Intelligence - {selectedWardName ? `Focused on ${selectedWardName}` : "Select any ward for hyperlocal diagnostics"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "forecast", label: "72h Forecast", icon: TrendingUp },
                { id: "scorecard", label: "Ward Scorecard", icon: Award },
                { id: "compare", label: "Multi-City", icon: BarChart2 },
                ...(isOfficerOrAbove
                  ? [
                      { id: "causal" as const, label: "Causal Impact", icon: Activity },
                      { id: "sensors" as const, label: "Sensor Health", icon: Radio },
                    ]
                  : []),
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border active:scale-[0.98] ${
                    tab === item.id
                      ? "bg-orange-500/15 border-orange-500/40 text-orange-800 dark:text-orange-400"
                      : "bg-surface-elevated border-border-subtle text-text-muted hover:text-text-primary"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {analyticsError && (
          <div role="alert" className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-500">
            {analyticsError}
          </div>
        )}

        {/* TAB 1: 72h FORECAST */}
        {tab === "forecast" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-text-muted">Ward:</span>
                <select
                  aria-label="Select ward for forecast"
                  value={activeWardId}
                  onChange={(e) => setActiveWardId(Number(e.target.value))}
                  className="bg-surface-elevated border border-border-subtle rounded-lg px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:border-orange-500"
                >
                  {wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                      {w.ward_name} ({w.aqi !== null ? `AQI ${Math.round(w.aqi)}` : "Unavailable"})
                    </option>
                  ))}
                </select>
              </div>
              {activeWardObj && (
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-text-muted">
                  <ProvenanceBadge
                    sourceType="modelled"
                    label={`${fcMethod || "Persistence+Weather"} (Indicative)`}
                    completeness={fcCompleteness}
                  />
                  {fcVersion && (
                    <span className="px-2 py-0.5 rounded bg-surface-elevated border border-border-subtle text-[11px]">
                      {fcVersion}
                    </span>
                  )}
                  {fcUpdatedAt && (
                    <span className="text-[11px] text-text-muted">
                      Updated {new Date(fcUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </span>
                  )}
                  {fcMetrics.length > 0 && fcMetrics[0]?.xgboost_rmse != null && (
                    <span className="text-[11px] text-text-muted">
                      {fcMetrics[0].horizon} RMSE {fcMetrics[0].xgboost_rmse} (base {fcMetrics[0].persistence_rmse ?? "—"})
                    </span>
                  )}
                  <span>
                    Live Baseline:{" "}
                    {activeWardObj.aqi !== null ? (
                      <span className="font-bold" style={{ color: getAQITextColor(activeWardObj.aqi) }}>
                        {Math.round(activeWardObj.aqi)} ({getAQILevel(activeWardObj.aqi).label})
                      </span>
                    ) : (
                      <span className="font-bold text-text-muted">Unavailable</span>
                    )}
                  </span>
                </div>
              )}
            </div>

            {fcLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-[88px] rounded-xl skeleton" />
                ))}
              </div>
            ) : forecasts.length > 0 && (() => {
              const values = forecasts.map((f) => f.predicted_aqi);
              const peakAqi = Math.max(...values);
              const minAqi = Math.min(...values);
              const grapStage =
                peakAqi <= 200 ? "Stage 0 (Normal)" :
                peakAqi <= 300 ? "Stage I — GRAP" :
                peakAqi <= 400 ? "Stage II — GRAP" :
                peakAqi <= 450 ? "Stage III — GRAP" : "Stage IV — Emergency";
              return (
                <StaggerContainer className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <StaggerItem className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Peak 72h AQI</p>
                      <p className="text-xl font-black font-mono mt-0.5" style={{ color: getAQITextColor(peakAqi) }}>
                        <AnimatedNumber value={Math.round(peakAqi)} />
                      </p>
                      <p className="text-[11px] text-text-secondary">{getAQILevel(peakAqi).label}</p>
                    </div>
                    <ArrowUpRight className="w-5 h-5 text-orange-500 shrink-0" aria-hidden="true" />
                  </StaggerItem>
                  <StaggerItem className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Min 72h AQI</p>
                      <p className="text-xl font-black font-mono mt-0.5" style={{ color: getAQITextColor(minAqi) }}>
                        <AnimatedNumber value={Math.round(minAqi)} />
                      </p>
                      <p className="text-[11px] text-text-secondary">{getAQILevel(minAqi).label}</p>
                    </div>
                    <ArrowDownRight className="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
                  </StaggerItem>
                  <StaggerItem className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Peak GRAP Stage</p>
                      <p className="text-sm font-bold text-text-primary mt-1">{grapStage}</p>
                      <p className="text-[11px] text-text-muted">MoEFCC Threshold</p>
                    </div>
                    <Scale className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
                  </StaggerItem>
                </StaggerContainer>
              );
            })()}

            <div className="p-4 rounded-2xl surface-card">
              {fcLoading ? (
                <div className="h-[250px] rounded-xl skeleton" />
              ) : forecasts.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-sm font-semibold text-text-primary">Forecast telemetry unavailable</p>
                  <p className="text-xs text-text-muted">Unable to compute 72h ML trajectory for this ward right now.</p>
                </div>
              ) : (
                <ForecastChart forecasts={forecasts} currentAQI={currentAqi} />
              )}
            </div>

            <div className="p-4 rounded-2xl surface-card space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-text-muted">
                Model Registry ({city})
              </h2>
              {registryModels.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-border-subtle text-text-muted">
                        <th className="py-1.5 pr-3">Horizon</th>
                        <th className="py-1.5 pr-3">Version</th>
                        <th className="py-1.5 pr-3">RMSE vs Baseline</th>
                        <th className="py-1.5 pr-3">Completeness</th>
                        <th className="py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {registryModels.slice(0, 6).map((m) => (
                        <tr key={m.id}>
                          <td className="py-1.5 pr-3 font-mono">{m.horizon_hours}h</td>
                          <td className="py-1.5 pr-3 font-mono text-[11px]">{m.version}</td>
                          <td className="py-1.5 pr-3 font-mono">
                            {m.rmse_model ?? "—"} / {m.rmse_baseline ?? "—"}
                          </td>
                          <td className="py-1.5 pr-3 font-mono">{Math.round(m.data_completeness * 100)}%</td>
                          <td className="py-1.5">
                            <span className={m.promoted ? "text-emerald-500 font-semibold" : "text-amber-500"}>
                              {m.promoted ? "Promoted" : `Rejected (${m.rejection_reason || "regression"})`}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-text-muted">
                  No promoted ML models yet for {city} — using Persistence+Weather (Indicative) until sufficient hourly station history is collected.
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: MULTI-CITY COMPARE */}
        {tab === "compare" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-text-muted">Click any city card to switch active workspace city.</p>
              <button
                onClick={loadCompare}
                disabled={compareLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-xs text-text-secondary cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${compareLoading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
            {citySummaries.length > 0 && (
              <div className="p-4 rounded-2xl surface-card">
                <div className="text-xs font-semibold text-text-secondary mb-3">Avg vs Peak AQI Across Cities</div>
                <div className="h-56 w-full min-w-0">
                  <ResponsiveContainer width="100%" height={224} minWidth={0} minHeight={224}>
                    <BarChart data={citySummaries} margin={{ top: 5, right: 16, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="city" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ background: "#090d16", border: "1px solid #1e293b", borderRadius: "8px", fontSize: "12px" }}
                      />
                      <Legend wrapperStyle={{ fontSize: "11px" }} />
                      <Bar dataKey="avgAqi" name="Avg AQI" fill="#f97316" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="maxAqi" name="Peak AQI" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {compareLoading && citySummaries.length === 0 ? (
                <div className="col-span-3 py-12 text-center text-xs text-slate-500">Comparing national airsheds...</div>
              ) : (
                citySummaries.map((cs) => {
                  const lvl = getAQILevel(cs.avgAqi);
                  const isCurrent = cs.city === city;
                  return (
                    <button
                      key={cs.city}
                      type="button"
                      onClick={() => setCity(cs.city)}
                      className={`text-left p-5 rounded-2xl border space-y-3 transition-colors cursor-pointer surface-card ${
                        isCurrent
                          ? "!border-orange-500/50 bg-orange-500/10"
                          : ""
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-text-primary">{cs.city}</h3>
                        <span
                          className="px-2 py-0.5 rounded text-xs font-mono font-bold border"
                          style={{ color: lvl.color, borderColor: `${lvl.color}44`, background: `${lvl.color}15` }}
                        >
                          Avg {cs.avgAqi}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-border-subtle">
                        <div>
                          <div className="text-text-muted">Peak AQI</div>
                          <div className="font-mono font-bold text-rose-500">{cs.maxAqi}</div>
                        </div>
                        <div>
                          <div className="text-text-muted">Severe Wards</div>
                          <div className="font-mono font-bold text-amber-500">{cs.severeCount} / {cs.wardCount}</div>
                        </div>
                      </div>
                      <div className="text-[11px] text-text-muted truncate">
                        Hotspot: <span className="text-text-primary">{cs.topWard}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* TAB 3: CAUSAL IMPACT */}
        {tab === "causal" && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-muted">Target Ward:</span>
              <select
                value={activeWardId}
                onChange={(e) => setActiveWardId(Number(e.target.value))}
                className="bg-surface-elevated border border-border-subtle rounded-lg px-3 py-1.5 text-xs text-text-primary focus:outline-none focus:border-orange-500"
              >
                {wards.map((w) => (
                  <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                    {w.ward_name} ({w.aqi !== null ? `AQI ${Math.round(w.aqi)}` : "Unavailable"})
                  </option>
                ))}
              </select>
            </div>
            {forecasts.length > 0 && (() => {
              const values = forecasts.map((f) => f.predicted_aqi);
              const peakAqi = Math.max(...values);
              const minAqi = Math.min(...values);
              const grapStage =
                peakAqi <= 200 ? "Stage 0 (Normal)" :
                peakAqi <= 300 ? "Stage I — GRAP" :
                peakAqi <= 400 ? "Stage II — GRAP" :
                peakAqi <= 450 ? "Stage III — GRAP" : "Stage IV — Emergency";
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Peak 72h AQI</p>
                      <p className="text-xl font-black font-mono mt-0.5" style={{ color: getAQITextColor(peakAqi) }}>
                        {Math.round(peakAqi)}
                      </p>
                      <p className="text-[11px] text-text-secondary">{getAQILevel(peakAqi).label}</p>
                    </div>
                    <ArrowUpRight className="w-5 h-5 text-orange-500 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Min 72h AQI</p>
                      <p className="text-xl font-black font-mono mt-0.5" style={{ color: getAQITextColor(minAqi) }}>
                        {Math.round(minAqi)}
                      </p>
                      <p className="text-[11px] text-text-secondary">{getAQILevel(minAqi).label}</p>
                    </div>
                    <ArrowDownRight className="w-5 h-5 text-emerald-500 shrink-0" aria-hidden="true" />
                  </div>
                  <div className="p-3.5 rounded-xl surface-card flex items-center justify-between">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Peak GRAP Stage</p>
                      <p className="text-sm font-bold text-text-primary mt-1">{grapStage}</p>
                      <p className="text-[11px] text-text-muted">MoEFCC Threshold</p>
                    </div>
                    <Scale className="w-5 h-5 text-amber-500 shrink-0" aria-hidden="true" />
                  </div>
                </div>
              );
            })()}

            <div className="p-4 rounded-2xl surface-card">
              <CausalImpactPanel wardId={activeWardId} />
            </div>
          </div>
        )}

        {/* TAB 4: SENSOR HEALTH */}
        {tab === "sensors" && (
          <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
            <SensorDiagnostics city={city} />
          </div>
        )}

        {/* TAB 5: WARD ACCOUNTABILITY SCORECARD & CLEAN-UP PROOF */}
        {tab === "scorecard" && (
          <WardScorecardPanel city={city} wards={wards} />
        )}
      </div>
    </AppShell>
  );
}
