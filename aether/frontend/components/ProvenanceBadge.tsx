"use client";

import React from "react";

interface ProvenanceBadgeProps {
  sourceType: "measured" | "interpolated" | "modelled" | "unavailable";
  label?: string;
  freshnessMinutes?: number | null;
  completeness?: number | null;
  stale?: boolean;
}

export function ProvenanceBadge({
  sourceType,
  label,
  freshnessMinutes,
  completeness,
  stale = false,
}: ProvenanceBadgeProps) {
  const styles: Record<string, string> = {
    measured: stale
      ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
      : "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    interpolated: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    modelled:
      completeness !== undefined && completeness !== null && completeness < 0.7
        ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
        : "bg-indigo-500/15 text-indigo-400 border-indigo-500/30",
    unavailable: "bg-slate-500/15 text-slate-400 border-slate-500/30",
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

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${styles[sourceType]}`}
      title="Data provenance & freshness indicator"
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span>{label || defaultLabels[sourceType]}</span>
      {typeof freshnessMinutes === "number" && (
        <span className="opacity-75">
          • {freshnessMinutes < 60 ? `${freshnessMinutes}m ago` : `${Math.round(freshnessMinutes / 60)}h ago`}
        </span>
      )}
      {typeof completeness === "number" && (
        <span className="opacity-75">• {Math.round(completeness * 100)}% data</span>
      )}
    </span>
  );
}
