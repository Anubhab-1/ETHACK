"use client";
/**
 * AETHER — Forecast Chart Component
 * Recharts area chart with 72h AQI forecast + ±1σ confidence band + GRAP stage badge.
 * Now shows 72 hourly points (not 3 aggregated) with Open-Meteo weather overlay.
 */

import { useId } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, Brush,
  ResponsiveContainer, ReferenceLine, Line, ComposedChart,
} from "recharts";
import { ForecastPoint } from "@/lib/api";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";
import { format, parseISO } from "date-fns";
import { Cpu, Zap, BarChart2, Scale, Thermometer } from "lucide-react";

interface ForecastChartProps {
  forecasts: ForecastPoint[];
  currentAQI?: number;
}

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const aqiPayload = payload.find((p: any) => p.dataKey === "aqi");
    const simulatedPayload = payload.find((p: any) => p.dataKey === "simulated");
    const upperPayload = payload.find((p: any) => p.dataKey === "upper");
    const lowerPayload = payload.find((p: any) => p.dataKey === "lower");
    const tempPayload  = payload.find((p: any) => p.dataKey === "temp_c");

    const aqi = aqiPayload ? aqiPayload.value : null;
    const simulated = simulatedPayload ? simulatedPayload.value : null;
    const upper = upperPayload ? upperPayload.value : null;
    const lower = lowerPayload ? lowerPayload.value : null;

    const level = getAQILevel(aqi);
    const aqiText = getAQITextColor(aqi);
    const simLevel = simulated !== null ? getAQILevel(simulated) : null;

    return (
      <div className="bg-surface-2 border border-border-subtle rounded-xl p-3 shadow-2xl">
        <p className="text-text-muted text-xs mb-1.5">{label}</p>
        <div className="flex justify-between items-start gap-4">
          <div>
            <p className="text-[9px] text-text-muted font-semibold uppercase tracking-wider mb-0.5">Predicted</p>
            <p className="font-bold text-base" style={{ color: aqiText }}>
              AQI {aqi !== null ? Math.round(aqi) : "—"}
            </p>
            <p className="text-[10px] font-semibold" style={{ color: aqiText }}>
              {level.label}
            </p>
          </div>
          {simulated !== null && simulated !== aqi && simLevel && (
            <div className="border-l border-white/10 pl-4">
              <p className="text-[9px] text-emerald-500 font-semibold uppercase tracking-wider mb-0.5">Simulated</p>
              <p className="font-bold text-base text-emerald-400">
                AQI {Math.round(simulated)}
              </p>
              <p className="text-[10px] font-semibold text-emerald-400">
                {simLevel.label}
              </p>
            </div>
          )}
        </div>
        {upper !== null && lower !== null && (
          <p className="text-xs text-gray-500 mt-2">
            Residual Band: {Math.round(lower)} – {Math.round(upper)}
          </p>
        )}
        {tempPayload && (
          <p className="text-xs text-blue-500 dark:text-blue-400 mt-1 flex items-center gap-1">
            <Thermometer className="w-3 h-3" />
            <span>{tempPayload.value}°C</span>
          </p>
        )}
      </div>
    );
  }
  return null;
};

// GRAP Stage indicator — Graded Response Action Plan (India MoEFCC)
function GRAPBadge({ aqi }: { aqi: number | undefined }) {
  if (aqi === null || aqi === undefined) return null;
  let stage: string;
  let color: string;
  let bg: string;
  let actions: string;
  if (aqi <= 200) {
    stage = "Stage 0 (Normal)";
    color = "var(--aqi-good-text)";
    bg = "rgba(34,197,94,0.08)";
    actions = "No mandatory restrictions. Public advisory issued.";
  } else if (aqi <= 300) {
    stage = "Stage I — GRAP";
    color = "var(--aqi-moderate-text)";
    bg = "rgba(250,204,21,0.08)";
    actions = "Hot-mix plants & stone crushers off. Mechanised sweeping daily.";
  } else if (aqi <= 400) {
    stage = "Stage II — GRAP";
    color = "var(--aqi-poor-text)";
    bg = "rgba(249,115,22,0.08)";
    actions = "+ Ban on diesel generators. Strict dust suppression measures.";
  } else if (aqi <= 450) {
    stage = "Stage III — GRAP";
    color = "var(--aqi-very-poor-text)";
    bg = "rgba(239,68,68,0.08)";
    actions = "+ BS-III petrol & BS-IV diesel cars banned. Remote work recommended.";
  } else {
    stage = "Stage IV — GRAP (EMERGENCY)";
    color = "var(--aqi-severe-text)";
    bg = "rgba(220,38,38,0.12)";
    actions = "+ Truck entry ban. Schools closed. Construction halted city-wide.";
  }

  return (
    <div
      style={{
        background: bg,
        borderLeft: `3px solid ${color}`,
        padding: "8px 12px",
        borderRadius: "0 8px 8px 0",
        marginTop: 12,
      }}
    >
      <p className="flex items-center gap-1.5" style={{ color, fontWeight: 700, fontSize: 11, letterSpacing: "0.05em", marginBottom: 2 }}>
        <Scale className="w-3.5 h-3.5" />
        <span>{stage}</span>
      </p>
      <p className="text-text-muted text-[10px]">{actions}</p>
    </div>
  );
}

export function ForecastChart({ forecasts, currentAQI }: ForecastChartProps) {
  const uid = useId().replace(/:/g, "");
  const prefersReduced = useReducedMotion();
  const aqiGradId = `aqiGradient-${uid}`;
  const bandGradId = `upperBandGradient-${uid}`;

  if (!forecasts || forecasts.length === 0) {
    return (
      <div className="flex items-center justify-center h-32 text-gray-500 text-sm">
        No forecast data available
      </div>
    );
  }

  // Detect forecast method from first data point (all share same method)
  const method = (forecasts[0] as any)?.method || "Persistence+Weather";
  const lowerMethod = method.toLowerCase();
  const isXGB = lowerMethod.startsWith("xgboost") || lowerMethod.includes("xgboost");

  const data = forecasts.map((f) => ({
    time: format(parseISO(f.forecast_for), "dd MMM h a"),
    aqi: f.predicted_aqi,
    simulated: (f as any).simulated_aqi !== undefined ? (f as any).simulated_aqi : null,
    lower: f.confidence_lower ?? null,
    upper: f.confidence_upper ?? null,
    category: f.predicted_category,
    temp_c: (f as any).temp_c ?? null,
  }));

  const hasSimulated = data.some((d) => d.simulated !== null && d.simulated !== d.aqi);

  const thresholds = [
    { value: 50,  color: "#00e400" },
    { value: 100, color: "#92d050" },
    { value: 200, color: "#ffff00" },
    { value: 300, color: "#ff7e00" },
    { value: 400, color: "#ff0000" },
  ];

  const peakForecastAQI = data.length > 0 ? Math.max(...data.map((d) => d.aqi)) : currentAQI;
  const hasTemp = data.some((d) => d.temp_c !== null);

  return (
    <motion.div
      initial={prefersReduced ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: prefersReduced ? 0 : 0.22, ease: "easeOut" }}
    >
      <div className="flex items-center gap-2 mb-2">
        <span className={`inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider ${
          isXGB
            ? "bg-blue-500/15 text-blue-700 dark:text-blue-400 border border-blue-500/30"
            : "bg-surface-elevated text-text-secondary border border-border-subtle"
        }`}>
          {isXGB ? <Zap className="w-3 h-3" /> : <BarChart2 className="w-3 h-3" />}
          <span>{isXGB ? "XGBoost+Weather (Indicative)" : "Persistence+Weather (Indicative)"}</span>
        </span>
        <span className="text-[9px] text-text-muted">
          {forecasts.length}h - {isXGB ? "XGBoost+Weather" : "Persistence+Weather"}
        </span>
      </div>

      <div className="h-[190px] sm:h-[220px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart data={data} margin={{ top: 5, right: hasTemp ? 30 : 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id={aqiGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f97316" stopOpacity={0.35} />
                <stop offset="95%" stopColor="#f97316" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id={bandGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f97316" stopOpacity={0.16} />
                <stop offset="95%" stopColor="#f97316" stopOpacity={0.03} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-subtle)" strokeOpacity={0.65} vertical={false} />
            <XAxis
              dataKey="time"
              tick={{ fill: "var(--text-muted)", fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: "var(--border-subtle)" }}
              interval="preserveStartEnd"
              minTickGap={44}
            />
            <YAxis
              domain={[0, "auto"]}
              allowDecimals={false}
              tickCount={5}
              tick={{ fill: "var(--text-muted)", fontSize: 10 }}
              tickLine={false}
              axisLine={false}
            />
            {hasTemp && (
              <YAxis
                yAxisId="temp"
                orientation="right"
                domain={["auto", "auto"]}
                tick={{ fill: "#3b82f6", fontSize: 9 }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) => `${v}°`}
              />
            )}
            <Tooltip content={<CustomTooltip />} />

            {thresholds.map((t) => (
              <ReferenceLine
                key={t.value}
                y={t.value}
                stroke={t.color}
                strokeDasharray="4 4"
                strokeOpacity={0.3}
                strokeWidth={1}
              />
            ))}

            {/* Upper CI band */}
            <Area
              type="monotone"
              dataKey="upper"
              stroke="none"
              fill={`url(#${bandGradId})`}
              fillOpacity={1}
              legendType="none"
              isAnimationActive={false}
              name="Upper σ"
            />

            {/* Lower CI mask */}
            <Area
              type="monotone"
              dataKey="lower"
              stroke="none"
              fill="transparent"
              fillOpacity={0}
              legendType="none"
              isAnimationActive={false}
              name="Lower σ"
            />

            {/* Main AQI line */}
            <Area
              type="monotone"
              dataKey="aqi"
              stroke="#f97316"
              strokeWidth={2.5}
              fill={`url(#${aqiGradId})`}
              dot={false}
              activeDot={{ r: 5, fill: "#f97316", strokeWidth: 2, stroke: "#fff" }}
              isAnimationActive={false}
              name="Predicted AQI"
            />
            <Legend wrapperStyle={{ fontSize: "10px", paddingTop: "6px" }} />

            {/* Simulated AQI line */}
            {hasSimulated && (
              <Line
                type="monotone"
                dataKey="simulated"
                stroke="#10b981"
                strokeWidth={2.5}
                strokeDasharray="5 5"
                dot={false}
                activeDot={{ r: 5, fill: "#10b981", strokeWidth: 2, stroke: "#fff" }}
                isAnimationActive={false}
                name="Simulated AQI"
              />
            )}

            {/* Temperature overlay */}
            {hasTemp && (
              <Line
                yAxisId="temp"
                type="monotone"
                dataKey="temp_c"
                stroke="#3b82f6"
                strokeWidth={1.5}
                dot={false}
                strokeDasharray="4 2"
                isAnimationActive={false}
                name="Temp °C"
              />
            )}

            {data.length > 12 && (
              <Brush dataKey="time" height={20} stroke="var(--aether-accent)" fill="var(--surface-elevated)" travellerWidth={8} />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <GRAPBadge aqi={peakForecastAQI} />
    </motion.div>
  );
}
