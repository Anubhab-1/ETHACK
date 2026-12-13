"use client";
/**
 * AETHER — Sentinel-5P Satellite Calibration panel
 * Computes and displays ground-to-satellite telemetry calibration regression.
 */

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import {
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Line,
  ComposedChart,
  BarChart,
  Bar,
  Cell,
  ReferenceLine,
} from "recharts";

interface SatelliteCalibrationProps {
  city: string;
}

interface CalibrationPoint {
  ward_name: string;
  ground_aqi: number;
  satellite_no2: number;
}

export function SatelliteCalibration({ city }: SatelliteCalibrationProps) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    r_squared: number;
    pearson_r: number;
    slope: number;
    intercept: number;
    points: CalibrationPoint[];
  } | null>(null);
  const [auditing, setAuditing] = useState(false);
  const [auditSummary, setAuditSummary] = useState<{
    sourceClassification: string;
    orbitLive: boolean;
    proxyLive: boolean;
    error?: string;
  } | null>(null);

  const loadCalibration = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.simulationCalibrate(city);
      setData(res);
    } catch (e) {
      console.error("Failed to load calibration metrics:", e);
    } finally {
      setLoading(false);
    }
  }, [city]);

  useEffect(() => {
    loadCalibration();
  }, [loadCalibration]);

  const runAudit = async () => {
    setAuditing(true);
    setAuditSummary(null);
    try {
      const [cal, sat] = await Promise.all([
        api.simulationCalibrate(city),
        api.satelliteGrid(city),
      ]);
      setData(cal);
      setAuditSummary({
        sourceClassification: sat.source_classification || sat.source_type || "unavailable",
        orbitLive: Boolean(sat.orbit_metadata_live),
        proxyLive: Boolean(sat.surface_proxy_live),
      });
    } catch (e) {
      setAuditSummary({
        sourceClassification: "error",
        orbitLive: false,
        proxyLive: false,
        error: e instanceof Error ? e.message : "Backend unavailable",
      });
    } finally {
      setAuditing(false);
    }
  };

  // Generate trendline & residual drift points for charts
  const chartPoints = data
    ? data.points.map((p) => {
        const trendVal = data.slope * p.ground_aqi + data.intercept;
        const residual = parseFloat((p.satellite_no2 - trendVal).toFixed(3));
        return {
          ...p,
          trend: parseFloat(trendVal.toFixed(3)),
          residual,
        };
      })
    : [];

  return (
    <div className="glass-card p-4 space-y-4 text-[var(--text-primary)]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <div>
          <h3 className="font-bold text-xs text-orange-600 dark:text-orange-400 uppercase tracking-wider">
            🛰️ Satellite Ground Calibration
          </h3>
          <p className="text-[10px] text-[var(--text-muted)]">Sentinel-5P Column vs. Ground Monitors ({city})</p>
        </div>
        <button
          onClick={loadCalibration}
          disabled={loading}
          className="p-1 rounded bg-[var(--surface-elevated)] border border-[var(--border-subtle)] hover:border-orange-500 text-[10px] text-[var(--text-muted)]"
        >
          {loading ? "..." : "⟳"}
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-[var(--text-muted)]">
          <div className="w-5 h-5 border border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          Fitting calibration curves...
        </div>
      ) : data ? (
        <div className="space-y-4">
          {/* Key Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-[var(--surface-elevated)] p-2 rounded-lg border border-[var(--border-subtle)] text-center">
              <span className="text-[9px] text-[var(--text-muted)] uppercase font-bold block">R² Index</span>
              <span className="text-sm font-black text-orange-600 dark:text-orange-400 font-mono">{data.r_squared}</span>
            </div>
            <div className="bg-[var(--surface-elevated)] p-2 rounded-lg border border-[var(--border-subtle)] text-center">
              <span className="text-[9px] text-[var(--text-muted)] uppercase font-bold block">Pearson R</span>
              <span className="text-sm font-black text-emerald-700 dark:text-emerald-400 font-mono">{data.pearson_r}</span>
            </div>
            <div className="bg-[var(--surface-elevated)] p-2 rounded-lg border border-[var(--border-subtle)] text-center">
              <span className="text-[9px] text-[var(--text-muted)] uppercase font-bold block">Slope Offset</span>
              <span className="text-sm font-black text-[var(--text-secondary)] font-mono">{data.slope}</span>
            </div>
          </div>

          {/* Scatter Chart with Trendline */}
          <div className="h-44 text-[10px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartPoints} margin={{ top: 10, right: 10, bottom: -10, left: -25 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" />
                <XAxis
                  dataKey="ground_aqi"
                  name="Ground AQI"
                  type="number"
                  domain={["dataMin - 10", "dataMax + 10"]}
                  tick={{ fill: "#64748b", fontSize: 9 }}
                />
                <YAxis
                  dataKey="satellite_no2"
                  name="Sentinel NO2 Column"
                  type="number"
                  domain={[0, 10]}
                  tick={{ fill: "#64748b", fontSize: 9 }}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "var(--surface-2)", borderColor: "var(--border-subtle)", borderRadius: "8px", color: "var(--text-primary)" }}
                  labelStyle={{ fontSize: "10px", fontWeight: "bold", color: "var(--text-primary)" }}
                  itemStyle={{ fontSize: "10px", color: "var(--text-primary)" }}
                />
                <Scatter name="Wards" dataKey="satellite_no2" fill="#f97316" shape="circle" />
                <Line
                  name="Regression"
                  dataKey="trend"
                  stroke="#10b981"
                  strokeWidth={1.5}
                  dot={false}
                  activeDot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Residual Drift Sparkline */}
          {chartPoints.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                  Ward Calibration Drift (Residual NO₂)
                </span>
                <span className="text-[var(--text-muted)] font-mono">{chartPoints.length} wards</span>
              </div>
              <div className="h-20 bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-lg p-1.5">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartPoints} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <ReferenceLine y={0} stroke="var(--border-subtle)" />
                    <Tooltip
                      contentStyle={{ backgroundColor: "var(--surface-2)", borderColor: "var(--border-subtle)", borderRadius: "8px", fontSize: "10px", color: "var(--text-primary)" }}
                      labelStyle={{ fontSize: "10px", fontWeight: "bold", color: "var(--text-primary)" }}
                      itemStyle={{ fontSize: "10px", color: "var(--text-primary)" }}
                      formatter={(value: unknown) => [`${value}`, "Drift Residual"]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.ward_name || "Ward"}
                    />
                    <Bar dataKey="residual" radius={[2, 2, 0, 0]}>
                      {chartPoints.map((pt, idx) => (
                        <Cell
                          key={idx}
                          fill={Math.abs(pt.residual) > 0.8 ? "#f97316" : pt.residual >= 0 ? "#10b981" : "#38bdf8"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Calibrate Audit */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              onClick={runAudit}
              disabled={auditing}
              className="w-full py-1.5 bg-[var(--surface-elevated)] border border-[var(--border-subtle)] hover:border-orange-500 rounded text-[10px] font-bold text-[var(--text-secondary)] transition-colors cursor-pointer"
            >
              {auditing ? "⚡ Auditing Alignment..." : "🔍 Run Remote Sensing Audit"}
            </button>

            {auditSummary && (
              auditSummary.error ? (
                <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 text-[10px] text-rose-700 dark:text-rose-300">
                  Audit failed: {auditSummary.error}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  <div className="p-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-center">
                    <span className="block text-[8px] uppercase text-[var(--text-muted)]">Source</span>
                    <span className="font-semibold text-[var(--text-primary)] truncate block">{auditSummary.sourceClassification}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-center">
                    <span className="block text-[8px] uppercase text-[var(--text-muted)]">Orbit Feed</span>
                    <span className={`font-bold ${auditSummary.orbitLive ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                      {auditSummary.orbitLive ? "LIVE" : "PROXY"}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-center">
                    <span className="block text-[8px] uppercase text-[var(--text-muted)]">Surface Grid</span>
                    <span className={`font-bold ${auditSummary.proxyLive ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}`}>
                      {auditSummary.proxyLive ? "LIVE" : "CACHED"}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="text-center text-xs text-[var(--text-muted)]">Failed to load statistics</div>
      )}
    </div>
  );
}
