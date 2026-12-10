"use client";

import { useMemo } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  Compass,
  Flame,
  MapPin,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wind,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";
import { getCityScene } from "@/components/AtmosphericBackdrop";
import type { LandingCitySummary } from "@/lib/api";

export interface MultiCityMetric {
  city: string;
  avgAqi: number;
  minAqi: number;
  maxAqi: number;
  topWard: string;
  topWardId?: number;
  cleanestWard: string;
  cleanestWardId?: number;
  severeCount: number;
  wardCount: number;
  bandCounts: {
    good: number;
    satisfactory: number;
    moderate: number;
    poor: number;
    veryPoor: number;
    severe: number;
  };
  summary: LandingCitySummary | null;
}

interface MultiCityComparePanelProps {
  activeCity: string;
  onSelectCity: (city: string) => void;
  cities: MultiCityMetric[];
  loading: boolean;
  onRefresh: () => void;
}

export function MultiCityComparePanel({
  activeCity,
  onSelectCity,
  cities,
  loading,
  onRefresh,
}: MultiCityComparePanelProps) {
  const nationalStats = useMemo(() => {
    if (cities.length === 0) return null;
    const sorted = [...cities].sort((a, b) => a.avgAqi - b.avgAqi);
    const totalWards = cities.reduce((s, c) => s + c.wardCount, 0);
    const totalStations = cities.reduce((s, c) => s + (c.summary?.measured_station_count ?? 0), 0);
    const nationalAvg = Math.round(cities.reduce((s, c) => s + c.avgAqi, 0) / cities.length);
    return {
      cleanest: sorted[0],
      highest: sorted[sorted.length - 1],
      nationalAvg,
      totalWards,
      totalStations,
    };
  }, [cities]);

  const trajectoryData = useMemo(() => {
    if (cities.length === 0) return [];
    const horizons = [
      { key: "Now", offset: 0 },
      { key: "+6h", offset: 6 },
      { key: "+12h", offset: 12 },
      { key: "+24h", offset: 24 },
    ];
    return horizons.map((h) => {
      const row: Record<string, string | number> = { horizon: h.key };
      for (const c of cities) {
        if (h.offset === 0) {
          row[c.city] = c.avgAqi;
        } else {
          const pt = c.summary?.forecast_outlook?.find((f) => f.horizon_hours === h.offset);
          if (pt) row[c.city] = Math.round(pt.avg_aqi);
        }
      }
      return row;
    });
  }, [cities]);

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-text-primary">National Airshed Intelligence</h2>
          <p className="text-xs text-text-muted">
            Side-by-side telemetry, ward exposure spread, wind dispersion, and 24-hour outlook across Kolkata, Delhi, and Mumbai.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface-elevated hover:border-amber-400/50 border border-border-subtle text-xs font-semibold text-text-secondary hover:text-text-primary transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Refresh Airsheds</span>
        </button>
      </div>

      {/* National Summary KPI Strip */}
      {nationalStats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl surface-card space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">National Mean AQI</p>
            <p className="text-2xl font-mono font-black" style={{ color: getAQITextColor(nationalStats.nationalAvg) }}>
              {nationalStats.nationalAvg}
            </p>
            <p className="text-[11px] text-text-secondary">{getAQILevel(nationalStats.nationalAvg).label}</p>
          </div>

          <div className="p-3.5 rounded-2xl surface-card space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-500 flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" /> Cleanest Airshed
            </p>
            <p className="text-lg font-bold text-text-primary">{nationalStats.cleanest.city}</p>
            <p className="text-[11px] font-mono text-emerald-500 font-semibold">
              AQI {nationalStats.cleanest.avgAqi} · {getAQILevel(nationalStats.cleanest.avgAqi).label}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl surface-card space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-500 flex items-center gap-1">
              <Flame className="w-3 h-3" /> Highest Concern
            </p>
            <p className="text-lg font-bold text-text-primary">{nationalStats.highest.city}</p>
            <p className="text-[11px] font-mono text-rose-500 font-semibold">
              Avg {nationalStats.highest.avgAqi} · Peak {nationalStats.highest.maxAqi}
            </p>
          </div>

          <div className="p-3.5 rounded-2xl surface-card space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">Active Grid Coverage</p>
            <p className="text-2xl font-mono font-black text-text-primary">{nationalStats.totalWards}</p>
            <p className="text-[11px] text-text-secondary">
              wards · {nationalStats.totalStations} live stations
            </p>
          </div>
        </div>
      )}

      {/* Scenic City Intelligence Cards */}
      {loading && cities.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-80 rounded-2xl skeleton" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {cities.map((cs) => {
            const scene = getCityScene(cs.city);
            const isCurrent = cs.city === activeCity;
            const totalW = Math.max(1, cs.wardCount);
            const bands = [
              { count: cs.bandCounts.good, color: "#22c55e", label: "Good" },
              { count: cs.bandCounts.satisfactory, color: "#84cc16", label: "Satisfactory" },
              { count: cs.bandCounts.moderate, color: "#eab308", label: "Moderate" },
              { count: cs.bandCounts.poor, color: "#f97316", label: "Poor" },
              { count: cs.bandCounts.veryPoor, color: "#ef4444", label: "Very Poor" },
              { count: cs.bandCounts.severe, color: "#991b1b", label: "Severe" },
            ];
            const windSpeed = cs.summary?.wind_speed;
            const windDir = cs.summary?.wind_dir;
            const cleanestWindow = cs.summary?.cleanest_window;

            return (
              <div
                key={cs.city}
                className={`rounded-2xl border overflow-hidden flex flex-col transition-all surface-card ${
                  isCurrent ? "!border-amber-400/70 shadow-[0_0_28px_rgba(251,191,36,0.12)]" : ""
                }`}
              >
                {/* Scenic Header Banner */}
                <div className="relative h-28 w-full overflow-hidden">
                  <Image
                    src={scene.image}
                    alt={`${cs.city} skyline`}
                    fill
                    sizes="(max-width: 1024px) 100vw, 33vw"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070B14] via-[#070B14]/45 to-transparent" />

                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[10px] font-semibold text-white">
                      {cs.summary?.measured_station_count ?? 0}/{cs.summary?.active_station_count ?? 0} stations
                    </span>
                    {isCurrent && (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-400 text-[#1A0F00] text-[10px] font-bold">
                        Active Workspace
                      </span>
                    )}
                  </div>

                  <div className="absolute bottom-2.5 left-3.5 right-3.5 flex items-end justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-white leading-tight">{cs.city}</h3>
                      <p className="text-[11px] text-slate-300">{scene.subtitle}</p>
                    </div>
                    <div className="text-right">
                      <span
                        className="text-2xl font-mono font-black leading-none"
                        style={{ color: getAQITextColor(cs.avgAqi) }}
                      >
                        {cs.avgAqi}
                      </span>
                      <span className="block text-[10px] font-semibold text-slate-200">
                        {getAQILevel(cs.avgAqi).label}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-4 space-y-3.5 flex-1 flex flex-col justify-between">
                  {/* Dispersion & Spread Stats */}
                  <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="rounded-xl bg-surface-elevated border border-border-subtle p-2">
                      <span className="block text-[9px] uppercase text-text-muted">Cleanest</span>
                      <span className="font-mono font-bold text-emerald-500">{cs.minAqi}</span>
                    </div>
                    <div className="rounded-xl bg-surface-elevated border border-border-subtle p-2">
                      <span className="block text-[9px] uppercase text-text-muted">Peak</span>
                      <span className="font-mono font-bold text-rose-500">{cs.maxAqi}</span>
                    </div>
                    <div className="rounded-xl bg-surface-elevated border border-border-subtle p-2">
                      <span className="text-[9px] uppercase text-text-muted flex items-center justify-center gap-0.5">
                        <Wind className="w-2.5 h-2.5 text-sky-400" /> Wind
                      </span>
                      <span className="font-mono font-bold text-text-primary">
                        {windSpeed !== null && windSpeed !== undefined ? `${windSpeed.toFixed(1)}` : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Ward AQI Distribution Bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] text-text-muted">
                      <span>Ward AQI Spread ({cs.wardCount} wards)</span>
                      {windDir !== null && windDir !== undefined && (
                        <span className="font-mono flex items-center gap-1">
                          <Compass className="w-3 h-3 text-sky-400" /> {Math.round(windDir)}°
                        </span>
                      )}
                    </div>
                    <div className="flex h-2 w-full rounded-full overflow-hidden bg-surface-elevated">
                      {bands.map(
                        (b) =>
                          b.count > 0 && (
                            <div
                              key={b.label}
                              title={`${b.label}: ${b.count} wards (${Math.round((b.count / totalW) * 100)}%)`}
                              style={{
                                width: `${(b.count / totalW) * 100}%`,
                                backgroundColor: b.color,
                              }}
                            />
                          )
                      )}
                    </div>
                  </div>

                  {/* Hotspot vs Cleanest Ward Links */}
                  <div className="space-y-1.5 text-[11px] border-t border-border-subtle pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-muted shrink-0">Peak ward:</span>
                      <Link
                        href={`/dashboard?city=${encodeURIComponent(cs.city)}${cs.topWardId ? `&ward_id=${cs.topWardId}` : ""}`}
                        className="truncate font-semibold text-text-primary hover:text-amber-500 transition-colors"
                      >
                        {cs.topWard}
                      </Link>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-text-muted shrink-0">Cleanest:</span>
                      <Link
                        href={`/dashboard?city=${encodeURIComponent(cs.city)}${cs.cleanestWardId ? `&ward_id=${cs.cleanestWardId}` : ""}`}
                        className="truncate font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        {cs.cleanestWard}
                      </Link>
                    </div>
                    {cleanestWindow && (
                      <div className="flex items-center justify-between gap-2 text-[10px] text-text-muted">
                        <span>Best 24h window:</span>
                        <span className="font-mono text-amber-600 dark:text-amber-300 font-semibold">
                          +{cleanestWindow.horizon_hours}h (AQI {cleanestWindow.avg_aqi})
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onSelectCity(cs.city)}
                      className={`flex-1 py-1.5 px-3 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                        isCurrent
                          ? "bg-amber-500/20 border-amber-400/50 text-amber-800 dark:text-amber-300"
                          : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {isCurrent ? "Active City" : `Focus ${cs.city}`}
                    </button>
                    <Link
                      href={`/dashboard?city=${encodeURIComponent(cs.city)}`}
                      className="inline-flex items-center gap-1 py-1.5 px-3 rounded-xl bg-accent-solid hover:bg-orange-400 text-on-accent text-[11px] font-bold transition-colors shrink-0"
                    >
                      <MapPin className="w-3 h-3" />
                      <span>Map</span>
                      <ArrowRight className="w-3 h-3" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Dual Comparative Charts */}
      {cities.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* 24h Predicted Trajectory Comparison */}
          <div className="p-4 rounded-2xl surface-card space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
                <TrendingUp className="w-4 h-4 text-amber-500" />
                <span>24-Hour Airshed Trajectory</span>
              </div>
              <span className="text-[10px] text-text-muted font-mono">Now → +24h</span>
            </div>
            <div className="h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height={224} minWidth={0} minHeight={224}>
                <LineChart data={trajectoryData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="horizon" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      background: "#091020",
                      border: "1px solid rgba(255,255,255,0.14)",
                      borderRadius: "10px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Line type="monotone" dataKey="Kolkata" stroke="#38bdf8" strokeWidth={2.5} dot={{ r: 3.5 }} />
                  <Line type="monotone" dataKey="Delhi" stroke="#f43f5e" strokeWidth={2.5} dot={{ r: 3.5 }} />
                  <Line type="monotone" dataKey="Mumbai" stroke="#f59e0b" strokeWidth={2.5} dot={{ r: 3.5 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Avg vs Peak AQI Bar Comparison */}
          <div className="p-4 rounded-2xl surface-card space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-text-primary">Mean vs Peak AQI Spread</span>
              <span className="text-[10px] text-text-muted font-mono">Ward-level range</span>
            </div>
            <div className="h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height={224} minWidth={0} minHeight={224}>
                <BarChart data={cities} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="city" stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <YAxis stroke="#94a3b8" tick={{ fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{
                      background: "#091020",
                      border: "1px solid rgba(255,255,255,0.14)",
                      borderRadius: "10px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="avgAqi" name="Mean AQI" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="maxAqi" name="Peak Ward AQI" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
