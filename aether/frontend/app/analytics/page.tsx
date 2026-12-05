"use client";

import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAether, SUPPORTED_CITIES } from "@/lib/AetherContext";
import { api, ForecastPoint, HeatmapPoint } from "@/lib/api";
import { ForecastChart } from "@/components/ForecastChart";
import CausalImpactPanel from "@/components/CausalImpactPanel";
import { SensorDiagnostics } from "@/components/SensorDiagnostics";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { getAQILevel } from "@/lib/aqi-colors";
import { TrendingUp, BarChart2, Activity, Radio, RefreshCw } from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";

type AnalyticsTab = "forecast" | "compare" | "causal" | "sensors";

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
  const [currentAqi, setCurrentAqi] = useState<number>(150);
  const [fcLoading, setFcLoading] = useState(true);

  // Multi-city compare state
  const [citySummaries, setCitySummaries] = useState<CitySummary[]>([]);
  const [compareLoading, setCompareLoading] = useState(false);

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
      .catch(() => {});
    return () => { active = false; };
  }, [city, selectedWardId]);

  useEffect(() => {
    if (tab !== "forecast") return;
    const ward = wards.find((w) => w.ward_id === activeWardId) || wards[0];
    if (!ward) return;
    let active = true;
    setFcLoading(true);
    setCurrentAqi(ward.aqi);
    api.getBestForecast(ward.lat, ward.lon, city, 72)
      .then((res) => {
        if (!active) return;
        setForecasts(res.forecasts || []);
        setFcCompleteness(res.provenance?.data_completeness ?? res.data_completeness ?? res.forecasts?.[0]?.data_completeness ?? null);
        setFcMethod(res.provenance?.source_label ?? res.forecasts?.[0]?.method);
      })
      .catch(() => {})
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
          const valid = pts.filter((p) => p.aqi > 0);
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
    } catch {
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Analytics & Forecast</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {city} Intelligence · {selectedWardName ? `Focused on ${selectedWardName}` : "Select any ward for hyperlocal diagnostics"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "forecast", label: "72h Forecast", icon: TrendingUp },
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
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                    tab === item.id
                      ? "bg-orange-500/15 border-orange-500/40 text-orange-400"
                      : "bg-white/[0.03] border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB 1: 72h FORECAST */}
        {tab === "forecast" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Ward:</span>
                <select
                  value={activeWardId}
                  onChange={(e) => setActiveWardId(Number(e.target.value))}
                  className="bg-gray-900 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
                >
                  {wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id}>
                      {w.ward_name} (AQI {Math.round(w.aqi)})
                    </option>
                  ))}
                </select>
              </div>
              {activeWardObj && (
                <div className="flex flex-wrap items-center gap-2.5 text-xs font-mono text-slate-400">
                  <ProvenanceBadge
                    sourceType="modelled"
                    label={fcMethod || "XGBoost Forecast"}
                    completeness={fcCompleteness}
                  />
                  <span>
                    Live Baseline:{" "}
                    <span className="font-bold" style={{ color: getAQILevel(activeWardObj.aqi).color }}>
                      {Math.round(activeWardObj.aqi)} ({getAQILevel(activeWardObj.aqi).label})
                    </span>
                  </span>
                </div>
              )}
            </div>

            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
              {fcLoading ? (
                <div className="py-16 text-center text-xs text-slate-500">Generating 72-hour ML trajectory...</div>
              ) : (
                <ForecastChart forecasts={forecasts} currentAQI={currentAqi} />
              )}
            </div>
          </div>
        )}

        {/* TAB 2: MULTI-CITY COMPARE */}
        {tab === "compare" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">Click any city card to switch active workspace city.</p>
              <button
                onClick={loadCompare}
                disabled={compareLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${compareLoading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>
            {citySummaries.length > 0 && (
              <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
                <div className="text-xs font-semibold text-slate-300 mb-3">Avg vs Peak AQI Across Cities</div>
                <div className="h-56 w-full min-w-0">
                  <ResponsiveContainer width="100%" height={224}>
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
                      className={`text-left p-5 rounded-2xl border space-y-3 transition-colors cursor-pointer ${
                        isCurrent
                          ? "bg-orange-500/10 border-orange-500/40"
                          : "bg-white/[0.02] border-white/10 hover:border-white/25"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <h3 className="text-base font-bold text-white">{cs.city}</h3>
                        <span
                          className="px-2 py-0.5 rounded text-xs font-mono font-bold border"
                          style={{ color: lvl.color, borderColor: `${lvl.color}44`, background: `${lvl.color}15` }}
                        >
                          Avg {cs.avgAqi}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-white/5">
                        <div>
                          <div className="text-slate-500">Peak AQI</div>
                          <div className="font-mono font-bold text-rose-400">{cs.maxAqi}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">Severe Wards</div>
                          <div className="font-mono font-bold text-amber-400">{cs.severeCount} / {cs.wardCount}</div>
                        </div>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Hotspot: <span className="text-slate-200">{cs.topWard}</span>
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
              <span className="text-xs text-slate-400">Target Ward:</span>
              <select
                value={activeWardId}
                onChange={(e) => setActiveWardId(Number(e.target.value))}
                className="bg-gray-900 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-orange-500"
              >
                {wards.map((w) => (
                  <option key={w.ward_id} value={w.ward_id}>
                    {w.ward_name} (AQI {Math.round(w.aqi)})
                  </option>
                ))}
              </select>
            </div>
            <div className="p-4 rounded-2xl bg-white/[0.02] border border-white/10">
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
      </div>
    </AppShell>
  );
}
