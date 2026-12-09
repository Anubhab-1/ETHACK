"use client";

import React from "react";

interface ProvenanceBadgeProps {
  sourceType: "measured" | "interpolated" | "modelled" | "unavailable";
  label?: string;
  freshnessMinutes?: number | null;
  measuredAt?: string | null;
  completeness?: number | null;
  stale?: boolean;
}

function formatPreciseTimestamp(iso?: string | null, freshnessMinutes?: number | null): string | null {
  let dt: Date | null = null;
  if (iso) {
    const parsed = new Date(iso);
    if (!Number.isNaN(parsed.getTime())) dt = parsed;
  } else if (typeof freshnessMinutes === "number") {
    dt = new Date(Date.now() - freshnessMinutes * 60_000);
  }
  if (!dt) return null;
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function ProvenanceBadge({
  sourceType,
  label,
  freshnessMinutes,
  measuredAt,
  completeness,
  stale = false,
}: ProvenanceBadgeProps) {
  const styles: Record<string, string> = {
    measured: stale
      ? "bg-amber-500/15 text-amber-900 dark:text-amber-300 border-amber-500/35"
      : "bg-emerald-500/15 text-emerald-900 dark:text-emerald-300 border-emerald-500/35",
    interpolated: "bg-sky-500/15 text-sky-900 dark:text-sky-300 border-sky-500/35",
    modelled:
      completeness !== undefined && completeness !== null && completeness < 0.7
        ? "bg-amber-500/15 text-amber-900 dark:text-amber-300 border-amber-500/35"
        : "bg-indigo-500/15 text-indigo-900 dark:text-indigo-300 border-indigo-500/35",
    unavailable: "bg-slate-500/15 text-slate-800 dark:text-slate-300 border-slate-500/35",
  };

  const defaultLabels: Record<string, string> = {
    measured: stale ? "Measured (Stale)" : "Measured Live",
    interpolated: "IDW Interpolated",
    modelled: "Modelled Forecast",
    unavailable: "Sensor Offline",
  };

  const dotColor =
    sourceType === "measured" && !stale
      ? "bg-emerald-400"
      : sourceType === "interpolated"
        ? "bg-sky-400"
        : sourceType === "modelled" && (completeness === undefined || completeness === null || completeness >= 0.7)
          ? "bg-indigo-400"
          : "bg-amber-400";

  const formattedTime = formatPreciseTimestamp(measuredAt, freshnessMinutes);

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${styles[sourceType]}`}
      title={measuredAt ? `Measured at ${measuredAt}` : "Data provenance & timestamp indicator"}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      <span>{label || defaultLabels[sourceType]}</span>
      {formattedTime && <span>• {formattedTime}</span>}
      {typeof completeness === "number" && (
        <span>• {Math.round(completeness * 100)}% data</span>
      )}
    </span>
  );
}
