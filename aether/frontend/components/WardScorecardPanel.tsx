"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ShieldCheck,
  TrendingDown,
  AlertCircle,
  ArrowRight,
  MapPin,
} from "lucide-react";
import { api, CitizenReport, EnforcementAction, HeatmapPoint } from "@/lib/api";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";

interface WardScorecardPanelProps {
  city: string;
  wards: HeatmapPoint[];
}

export function WardScorecardPanel({ city, wards }: WardScorecardPanelProps) {
  const [reports, setReports] = useState<CitizenReport[]>([]);
  const [openActions, setOpenActions] = useState<EnforcementAction[]>([]);
  const [resolvedActions, setResolvedActions] = useState<EnforcementAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<"aqi" | "reports" | "resolution">("aqi");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.citizenReports(city).catch(() => [] as CitizenReport[]),
      api.enforcement(city, 40, "open").catch(() => [] as EnforcementAction[]),
      api.enforcement(city, 40, "resolved").catch(() => [] as EnforcementAction[]),
    ])
      .then(([rep, openA, resA]) => {
        if (!active) return;
        setReports(Array.isArray(rep) ? rep : []);
        setOpenActions(Array.isArray(openA) ? openA : []);
        setResolvedActions(Array.isArray(resA) ? resA : []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load accountability data.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [city]);

  const cityMeanAqi = useMemo(() => {
    if (!wards.length) return 0;
    return Math.round(wards.reduce((s, w) => s + (w.aqi ?? 0), 0) / wards.length);
  }, [wards]);

  const summary = useMemo(() => {
    const resolvedReports = reports.filter(
      (r) => r.status === "resolved" || r.status === "verified"
    ).length;
    const totalReports = reports.length;
    const resolutionRate = totalReports > 0 ? Math.round((resolvedReports / totalReports) * 100) : null;
    const sortedByAqi = [...wards].sort((a, b) => (a.aqi ?? 999) - (b.aqi ?? 999));
    return {
      totalReports,
      resolvedReports,
      resolutionRate,
      totalResolvedActions: resolvedActions.length,
      totalOpenActions: openActions.length,
      cleanestWard: sortedByAqi[0] ?? null,
      worstWard: sortedByAqi[sortedByAqi.length - 1] ?? null,
    };
  }, [wards, reports, resolvedActions, openActions]);

  const wardRows = useMemo(() => {
    const rows = wards.map((w) => {
      const wReports = reports.filter((r) => r.ward_id === w.ward_id);
      const wResolvedReports = wReports.filter(
        (r) => r.status === "resolved" || r.status === "verified"
      ).length;
      const wOpen = openActions.filter((a) => a.ward_id === w.ward_id).length;
      const wResolved = resolvedActions.filter((a) => a.ward_id === w.ward_id).length;
      const totalItems = wReports.length + wOpen + wResolved;
      const resolvedItems = wResolvedReports + wResolved;
      const resolutionPct = totalItems > 0 ? Math.round((resolvedItems / totalItems) * 100) : null;
      const deltaFromMean = Math.round((w.aqi ?? 0) - cityMeanAqi);

      let grade = "—";
      if (resolutionPct !== null) {
        if (resolutionPct >= 80) grade = "A";
        else if (resolutionPct >= 60) grade = "B";
        else if (resolutionPct >= 40) grade = "C";
        else grade = "D";
      }

      return {
        ward: w,
        reportsTotal: wReports.length,
        reportsResolved: wResolvedReports,
        actionsOpen: wOpen,
        actionsResolved: wResolved,
        resolutionPct,
        deltaFromMean,
        grade,
      };
    });

    if (sortBy === "reports") {
      return rows.sort((a, b) => b.reportsTotal - a.reportsTotal);
    }
    if (sortBy === "resolution") {
      return rows.sort((a, b) => (b.resolutionPct ?? -1) - (a.resolutionPct ?? -1));
    }
    return rows.sort((a, b) => (b.ward.aqi ?? 0) - (a.ward.aqi ?? 0));
  }, [wards, reports, openActions, resolvedActions, cityMeanAqi, sortBy]);

  const cleanupProofFeed = useMemo(() => {
    const items: Array<{
      id: string;
      kind: "enforcement" | "citizen";
      wardName: string;
      title: string;
      detail: string;
      impactLabel?: string;
      timestamp?: string;
    }> = [];

    resolvedActions.forEach((a) => {
      const hasDelta =
        typeof a.before_aqi === "number" &&
        typeof a.after_aqi === "number" &&
        typeof a.aqi_delta === "number";
      const deltaLabel = hasDelta
        ? `${Math.round(a.before_aqi!)} → ${Math.round(a.after_aqi!)} (${a.aqi_delta! > 0 ? `+${Math.round(a.aqi_delta!)}` : Math.round(a.aqi_delta!)} AQI)`
        : a.priority_score
        ? `Priority ${Math.round(a.priority_score)}`
        : undefined;
      items.push({
        id: `enf-${a.id}`,
        kind: "enforcement",
        wardName: a.ward_name || `Ward #${a.ward_id}`,
        title: a.action_text || "Enforcement Action Resolved",
        detail: a.evidence_notes || `Target: ${a.target_type || "Compliance Directive"}`,
        impactLabel: deltaLabel,
        timestamp: a.resolved_at || a.created_at,
      });
    });

    reports
      .filter((r) => r.status === "resolved" || r.status === "verified")
      .forEach((r) => {
        items.push({
          id: `rep-${r.id}`,
          kind: "citizen",
          wardName: r.ward_name || `Ward #${r.ward_id}`,
          title: `Citizen Report ${r.status === "resolved" ? "Resolved" : "Verified"}: ${r.report_type.replaceAll("_", " ")}`,
          detail: r.description,
          timestamp: r.created_at,
        });
      });

    return items
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
      .slice(0, 8);
  }, [resolvedActions, reports]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl skeleton" />
          ))}
        </div>
        <div className="h-64 rounded-2xl skeleton" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Top Civic SLA Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-subtle bg-surface-2 p-4 space-y-1">
          <p className="text-[11px] font-medium text-text-muted flex items-center gap-1.5">
            <ClipboardCheck className="w-3.5 h-3.5 text-emerald-500" />
            Citizen Report Resolution
          </p>
          <p className="text-2xl font-black font-mono text-text-primary">
            {summary.resolutionRate !== null ? `${summary.resolutionRate}%` : "No reports"}
          </p>
          <p className="text-[11px] text-text-muted">
            {summary.resolvedReports} of {summary.totalReports} reports verified/resolved
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface-2 p-4 space-y-1">
          <p className="text-[11px] font-medium text-text-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-sky-500" />
            Enforcement Closed-Loop
          </p>
          <p className="text-2xl font-black font-mono text-text-primary">
            {summary.totalResolvedActions}{" "}
            <span className="text-xs font-normal text-text-muted">resolved</span>
          </p>
          <p className="text-[11px] text-text-muted">
            {summary.totalOpenActions} open enforcement directives
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface-2 p-4 space-y-1">
          <p className="text-[11px] font-medium text-text-muted flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-emerald-500" />
            Cleanest Ward Right Now
          </p>
          <p className="text-base font-bold text-text-primary truncate">
            {summary.cleanestWard?.ward_name ?? "—"}
          </p>
          <p className="text-[11px] font-mono font-bold text-emerald-500">
            {summary.cleanestWard ? `AQI ${Math.round(summary.cleanestWard.aqi ?? 0)}` : "—"}
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface-2 p-4 space-y-1">
          <p className="text-[11px] font-medium text-text-muted flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-red-500" />
            Highest-Priority Ward
          </p>
          <p className="text-base font-bold text-text-primary truncate">
            {summary.worstWard?.ward_name ?? "—"}
          </p>
          <p className="text-[11px] font-mono font-bold text-red-500">
            {summary.worstWard ? `AQI ${Math.round(summary.worstWard.aqi ?? 0)}` : "—"}
          </p>
        </div>
      </div>

      {/* Ward Scorecard + Proof of Clean-Up Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Ward Accountability Scorecard */}
        <div className="lg:col-span-7 rounded-2xl border border-border-subtle bg-surface-2 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-text-primary">
                {city} Ward Accountability Scorecard
              </h2>
              <p className="text-[11px] text-text-muted">
                Live AQI vs. city baseline ({cityMeanAqi}) paired with incident resolution SLA
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: "aqi", label: "By AQI" },
                  { id: "reports", label: "By Reports" },
                  { id: "resolution", label: "By SLA" },
                ] as const
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSortBy(s.id)}
                  className={`px-2.5 py-1 rounded-lg border font-medium cursor-pointer transition-colors ${
                    sortBy === s.id
                      ? "bg-orange-500/15 border-orange-500/40 text-orange-700 dark:text-orange-300"
                      : "bg-surface-elevated border-border-subtle text-text-muted hover:text-text-primary"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-[10px] uppercase tracking-wider text-text-muted">
                  <th className="py-2 pr-3">Ward</th>
                  <th className="py-2 px-2">Live AQI</th>
                  <th className="py-2 px-2">vs Mean</th>
                  <th className="py-2 px-2">Reports</th>
                  <th className="py-2 px-2">Enforcement</th>
                  <th className="py-2 pl-2 text-right">SLA Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {wardRows.map((row) => (
                  <tr key={row.ward.ward_id} className="hover:bg-surface-elevated/50 transition-colors group">
                    <td className="py-2.5 pr-3 font-medium text-text-primary">
                      <Link
                        href={`/dashboard?city=${encodeURIComponent(city)}&ward_id=${row.ward.ward_id}`}
                        className="inline-flex items-center gap-1.5 hover:text-orange-500 transition-colors"
                        title={`Open ${row.ward.ward_name} on live map`}
                      >
                        <MapPin className="w-3 h-3 text-orange-500/70 group-hover:text-orange-500 shrink-0" />
                        <span>{row.ward.ward_name}</span>
                        <span className="text-[10px] text-text-muted">#{row.ward.ward_no}</span>
                      </Link>
                    </td>
                    <td className="py-2.5 px-2 font-mono font-bold" style={{ color: getAQITextColor(row.ward.aqi ?? 0) }}>
                      {Math.round(row.ward.aqi ?? 0)}
                      <span className="ml-1 text-[10px] font-normal text-text-muted">
                        ({getAQILevel(row.ward.aqi ?? 0).label})
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono">
                      <span className={row.deltaFromMean > 0 ? "text-red-500" : "text-emerald-500"}>
                        {row.deltaFromMean > 0 ? `+${row.deltaFromMean}` : row.deltaFromMean}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-text-secondary">
                      {row.reportsResolved}/{row.reportsTotal}
                    </td>
                    <td className="py-2.5 px-2 text-text-secondary">
                      {row.actionsResolved} done · {row.actionsOpen} open
                    </td>
                    <td className="py-2.5 pl-2 text-right">
                      <span
                        className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-black border ${
                          row.grade === "A"
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-600 dark:text-emerald-300"
                            : row.grade === "B"
                            ? "bg-sky-500/15 border-sky-500/30 text-sky-600 dark:text-sky-300"
                            : row.grade === "C"
                            ? "bg-amber-500/15 border-amber-500/30 text-amber-600 dark:text-amber-300"
                            : row.grade === "D"
                            ? "bg-red-500/15 border-red-500/30 text-red-600 dark:text-red-300"
                            : "bg-surface-elevated border-border-subtle text-text-muted"
                        }`}
                      >
                        {row.grade}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Closed-Loop Proof of Clean-Up Feed */}
        <div className="lg:col-span-5 rounded-2xl border border-border-subtle bg-surface-2 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-text-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                Proof of Clean-Up Feed
              </h2>
              <p className="text-[11px] text-text-muted">
                Verified citizen reports &amp; resolved enforcement actions
              </p>
            </div>
            <Link
              href="/citizen"
              className="text-[11px] font-semibold text-orange-500 hover:underline inline-flex items-center gap-0.5"
            >
              Report <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          {cleanupProofFeed.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted space-y-2">
              <Clock className="w-5 h-5 mx-auto text-text-muted" />
              <p>No resolved clean-up actions recorded for {city} yet.</p>
              <Link
                href="/citizen"
                className="inline-block px-3 py-1.5 rounded-lg bg-surface-elevated border border-border-subtle text-text-primary font-medium"
              >
                Submit a Citizen Report
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {cleanupProofFeed.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-border-subtle bg-surface-elevated p-3.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      {item.wardName}
                    </span>
                    {item.impactLabel && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-300">
                        <TrendingDown className="w-3 h-3" />
                        {item.impactLabel}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-bold text-text-primary">{item.title}</p>
                  <p className="text-[11px] text-text-secondary line-clamp-2">{item.detail}</p>
                  {item.timestamp && (
                    <p className="text-[10px] text-text-muted font-mono">
                      {new Date(item.timestamp).toLocaleString()}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
