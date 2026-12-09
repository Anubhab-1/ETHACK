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
    <div className="glass-card p-4 space-y-4 text-gray-200">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/5 pb-2">
        <div>
          <h3 className="font-bold text-xs text-orange-400 uppercase tracking-wider">
            🛰️ Satellite Ground Calibration
          </h3>
          <p className="text-[10px] text-gray-500">Sentinel-5P Column vs. Ground Monitors ({city})</p>
        </div>
        <button
          onClick={loadCalibration}
          disabled={loading}
          className="p-1 rounded bg-gray-900 border border-gray-800 hover:border-orange-500 text-[10px] text-gray-400"
        >
          {loading ? "..." : "⟳"}
        </button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-gray-500">
          <div className="w-5 h-5 border border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
          Fitting calibration curves...
        </div>
      ) : data ? (
        <div className="space-y-4">
          {/* Key Metrics */}
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-gray-950/60 p-2 rounded-lg border border-white/5 text-center">
              <span className="text-[9px] text-gray-500 uppercase font-bold block">R² Index</span>
              <span className="text-sm font-black text-orange-400 font-mono">{data.r_squared}</span>
            </div>
            <div className="bg-gray-950/60 p-2 rounded-lg border border-white/5 text-center">
              <span className="text-[9px] text-gray-500 uppercase font-bold block">Pearson R</span>
              <span className="text-sm font-black text-emerald-400 font-mono">{data.pearson_r}</span>
            </div>
            <div className="bg-gray-950/60 p-2 rounded-lg border border-white/5 text-center">
              <span className="text-[9px] text-gray-500 uppercase font-bold block">Slope Offset</span>
              <span className="text-sm font-black text-gray-300 font-mono">{data.slope}</span>
            </div>
          </div>

          {/* Scatter Chart with Trendline */}
          <div className="h-44 text-[10px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartPoints} margin={{ top: 10, right: 10, bottom: -10, left: -25 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1f2937" />
                <XAxis
                  dataKey="ground_aqi"
                  name="Ground AQI"
                  type="number"
                  domain={["dataMin - 10", "dataMax + 10"]}
                  tick={{ fill: "#9ca3af", fontSize: 9 }}
                />
                <YAxis
                  dataKey="satellite_no2"
                  name="Sentinel NO2 Column"
                  type="number"
                  domain={[0, 10]}
                  tick={{ fill: "#9ca3af", fontSize: 9 }}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "#111827", borderColor: "#374151", borderRadius: "8px" }}
                  labelStyle={{ fontSize: "10px", fontWeight: "bold" }}
                  itemStyle={{ fontSize: "10px" }}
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
                <span className="font-semibold text-gray-400 uppercase tracking-wider">
                  Ward Calibration Drift (Residual NO₂)
                </span>
                <span className="text-gray-500 font-mono">{chartPoints.length} wards</span>
              </div>
              <div className="h-20 bg-gray-950/60 border border-white/5 rounded-lg p-1.5">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartPoints} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                    <ReferenceLine y={0} stroke="#374151" />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#111827", borderColor: "#374151", borderRadius: "8px", fontSize: "10px" }}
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
          <div className="space-y-2 pt-2 border-t border-white/5">
            <button
              onClick={runAudit}
              disabled={auditing}
              className="w-full py-1.5 bg-gray-900 border border-gray-800 hover:border-orange-500 rounded text-[10px] font-bold text-gray-300 transition-colors cursor-pointer"
            >
              {auditing ? "⚡ Auditing Alignment..." : "🔍 Run Remote Sensing Audit"}
            </button>

            {auditSummary && (
              auditSummary.error ? (
                <div className="p-2 rounded-lg border border-rose-500/30 bg-rose-950/20 text-[10px] text-rose-300">
                  Audit failed: {auditSummary.error}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                  <div className="p-2 rounded-lg bg-gray-950/70 border border-white/5 text-center">
                    <span className="block text-[8px] uppercase text-gray-500">Source</span>
                    <span className="font-semibold text-gray-200 truncate block">{auditSummary.sourceClassification}</span>
                  </div>
                  <div className="p-2 rounded-lg bg-gray-950/70 border border-white/5 text-center">
                    <span className="block text-[8px] uppercase text-gray-500">Orbit Feed</span>
                    <span className={`font-bold ${auditSummary.orbitLive ? "text-emerald-400" : "text-amber-400"}`}>
                      {auditSummary.orbitLive ? "LIVE" : "PROXY"}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-gray-950/70 border border-white/5 text-center">
                    <span className="block text-[8px] uppercase text-gray-500">Surface Grid</span>
                    <span className={`font-bold ${auditSummary.proxyLive ? "text-emerald-400" : "text-amber-400"}`}>
                      {auditSummary.proxyLive ? "LIVE" : "CACHED"}
                    </span>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="text-center text-xs text-gray-500">Failed to load statistics</div>
      )}
    </div>
  );
}
