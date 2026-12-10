"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { useAether } from "@/lib/AetherContext";
import { api } from "@/lib/api";
import { Activity, Download, Play, ShieldAlert, Trash2, UserPlus } from "lucide-react";

const CANONICAL_ROLES = [
  "citizen",
  "field_officer",
  "technician",
  "ward_official",
  "commissioner",
  "admin",
] as const;

export default function AdminPage() {
  const { city, isCommissioner, authUser } = useAether();
  const [obs, setObs] = useState<Awaited<ReturnType<typeof api.observabilitySummary>> | null>(null);
  const [audit, setAudit] = useState<Awaited<ReturnType<typeof api.listAuditEvents>> | null>(null);
  const [retention, setRetention] = useState<{ retention_days: number; total_events: number; expired_events: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [targetEmail, setTargetEmail] = useState("");
  const [targetRole, setTargetRole] = useState<string>("field_officer");
  const [orgSlug, setOrgSlug] = useState("municipal-air-cell");
  const [wardIdInput, setWardIdInput] = useState("");
  const [memberStatus, setMemberStatus] = useState<string | null>(null);
  const [pruneDays, setPruneDays] = useState(365);
  const [synthBusy, setSynthBusy] = useState(false);
  const [pruneBusy, setPruneBusy] = useState(false);

  const loadAdminData = useCallback(async () => {
    if (!isCommissioner) return;
    setLoading(true);
    setError(null);
    try {
      const [obsRes, auditRes, retRes] = await Promise.all([
        api.observabilitySummary(),
        api.listAuditEvents(50),
        api.getAuditRetention(),
      ]);
      setObs(obsRes);
      setAudit(auditRes);
      setRetention(retRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load admin telemetry.");
    } finally {
      setLoading(false);
    }
  }, [isCommissioner]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        <div className="rounded-2xl border border-border-subtle bg-surface-2/85 backdrop-blur-xl p-4 sm:p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-text-primary tracking-tight">
                Administration &amp; Observability
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                {city} Governance
              </span>
            </div>
            <p className="text-xs text-text-muted mt-0.5">
              Role memberships, system health thresholds, ingestion freshness, model drift, and tamper-evident audit logs.
            </p>
          </div>
          {isCommissioner && (
            <button
              type="button"
              disabled={synthBusy}
              onClick={async () => {
                setSynthBusy(true);
                setError(null);
                try {
                  await api.triggerSyntheticCheck();
                  await loadAdminData();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Failed to run synthetic check.");
                } finally {
                  setSynthBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-orange-500/20 border border-orange-500/45 text-xs font-semibold text-orange-800 dark:text-orange-300 hover:bg-orange-500/30 transition-colors cursor-pointer disabled:opacity-50"
            >
              <Play size={12} />
              <span>{synthBusy ? "Running..." : "Run Synthetic Check"}</span>
            </button>
          )}
        </div>

        {!isCommissioner ? (
          <div className="glass-card p-6 space-y-3">
            <div className="flex items-center gap-2 text-amber-500">
              <ShieldAlert size={18} />
              <h2 className="text-sm font-bold text-text-primary">Commissioner or Admin Role Required</h2>
            </div>
            <p className="text-xs text-text-muted">
              Sign in with a commissioner or administrator account to access role provisioning, observability alerts, and audit exports.
            </p>
            <Link
              href="/login?next=/admin"
              className="inline-block px-4 py-2 rounded-lg bg-orange-500 text-white text-xs font-semibold"
            >
              Sign in
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div role="alert" className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-500">
                {error}
              </div>
            )}

            {/* User Role & Ward Membership Management */}
            <section aria-labelledby="membership-heading" className="glass-card p-5 space-y-4">
              <div className="flex items-center gap-2">
                <UserPlus size={16} className="text-orange-500" />
                <h2 id="membership-heading" className="text-sm font-bold text-text-primary">
                  Assign User Role & Ward Membership
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  type="email"
                  value={targetEmail}
                  onChange={(e) => setTargetEmail(e.target.value)}
                  placeholder="user@city.gov.in"
                  aria-label="User email"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
                <select
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  aria-label="Role"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                >
                  {CANONICAL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={orgSlug}
                  onChange={(e) => setOrgSlug(e.target.value)}
                  placeholder="organization slug"
                  aria-label="Organization slug"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
                <input
                  type="number"
                  value={wardIdInput}
                  onChange={(e) => setWardIdInput(e.target.value)}
                  placeholder="Ward ID (optional)"
                  aria-label="Ward ID"
                  className="px-3 py-2 rounded-lg border border-border-subtle bg-surface-2 text-xs text-text-primary"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    setMemberStatus(null);
                    try {
                      const res = await api.assignMembership({
                        user_email: targetEmail.trim().toLowerCase(),
                        role: targetRole,
                        organization_slug: orgSlug.trim() || null,
                        ward_id: wardIdInput.trim() ? Number(wardIdInput) : null,
                        city,
                      });
                      setMemberStatus(`Assigned ${res.role} to ${res.user_email}.`);
                    } catch (e) {
                      setMemberStatus(e instanceof Error ? e.message : "Assignment failed");
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-orange-500 text-white text-xs font-semibold cursor-pointer"
                >
                  Assign membership
                </button>
                {memberStatus && <span className="text-xs text-text-secondary">{memberStatus}</span>}
              </div>
            </section>

            {/* Infrastructure Alerts & Ingestion Completeness */}
            <section aria-labelledby="obs-heading" className="glass-card p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-emerald-500" />
                  <h2 id="obs-heading" className="text-sm font-bold text-text-primary">
                    Infrastructure Alert Thresholds & Data Completeness
                  </h2>
                </div>
                {loading && <span className="text-xs text-text-muted">Refreshing...</span>}
              </div>

              {obs && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                    {obs.alerts.map((al) => (
                      <div
                        key={al.component}
                        className={`p-3 rounded-xl border text-xs ${
                          al.status === "critical"
                            ? "border-rose-500/40 bg-rose-500/10"
                            : al.status === "warning"
                              ? "border-amber-500/40 bg-amber-500/10"
                              : "border-emerald-500/35 bg-emerald-500/10"
                        }`}
                      >
                        <p className="font-bold uppercase tracking-wider text-text-primary">{al.component}</p>
                        <p className="font-mono text-[11px] text-text-secondary mt-0.5">{al.status}</p>
                        {typeof al.value === "number" && (
                          <p className="text-[10px] text-text-muted mt-0.5">
                            {al.value} {al.unit || ""}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                    {Object.entries(obs.data_completeness).map(([cName, comp]) => {
                      const fresh = obs.ingestion_freshness[cName];
                      const drift = obs.model_drift[cName];
                      return (
                        <div key={cName} className="p-3.5 rounded-xl border border-border-subtle bg-surface-elevated space-y-1 text-xs">
                          <div className="flex items-center justify-between font-bold text-text-primary">
                            <span>{cName}</span>
                            <span className="font-mono">{comp.completeness_pct}% 24h</span>
                          </div>
                          <p className="text-[11px] text-text-muted">
                            Stations: {comp.active_stations} | Readings 24h: {comp.readings_24h}
                          </p>
                          <p className="text-[11px] text-text-muted">
                            Freshness: {fresh?.age_minutes != null ? `${fresh.age_minutes} min` : "No readings"} {fresh?.stale ? "(Stale)" : "(OK)"}
                          </p>
                          <p className="text-[11px] text-text-muted">
                            Model Drift: {drift?.drift_status || "unknown"} {drift?.version ? `(${drift.version})` : ""}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </section>

            {/* Audit Log & Export */}
            <section aria-labelledby="audit-heading" className="glass-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 id="audit-heading" className="text-sm font-bold text-text-primary">
                    Tamper-Evident Audit Log
                  </h2>
                  {audit && (
                    <p className="text-xs text-text-muted">
                      Hash Chain: {audit.chain_verified ? "Verified" : "Verification warning"} | {audit.count} entries shown
                      {retention ? ` | Retention: ${retention.retention_days}d (${retention.total_events} total)` : ""}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={api.exportAuditUrl("json")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle text-xs font-medium text-text-primary hover:border-orange-500/40"
                  >
                    <Download size={12} />
                    <span>Export JSON</span>
                  </a>
                  <a
                    href={api.exportAuditUrl("csv")}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border-subtle text-xs font-medium text-text-primary hover:border-orange-500/40"
                  >
                    <Download size={12} />
                    <span>Export CSV</span>
                  </a>
                  {authUser?.role === "admin" && (
                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="number"
                        min={30}
                        max={3650}
                        value={pruneDays}
                        onChange={(e) => {
                          const parsed = Number.parseInt(e.target.value, 10);
                          setPruneDays(Number.isFinite(parsed) ? parsed : 365);
                        }}
                        aria-label="Retention days"
                        className="w-20 px-2 py-1 rounded border border-border-subtle bg-surface-2 text-xs text-text-primary"
                      />
                      <button
                        type="button"
                        disabled={pruneBusy}
                        onClick={async () => {
                          const validDays = Math.min(3650, Math.max(30, Number.isFinite(pruneDays) ? pruneDays : 365));
                          if (!window.confirm(`Prune audit events older than ${validDays} days?`)) return;
                          setPruneBusy(true);
                          setError(null);
                          try {
                            await api.pruneAuditEvents(validDays);
                            await loadAdminData();
                          } catch (e) {
                            setError(e instanceof Error ? e.message : "Failed to prune audit events.");
                          } finally {
                            setPruneBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-500/40 text-xs font-semibold text-rose-500 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 size={12} />
                        <span>{pruneBusy ? "Pruning..." : "Prune"}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {audit && audit.events.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-border-subtle text-text-muted">
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2 pr-3">Actor</th>
                        <th className="py-2 pr-3">Action</th>
                        <th className="py-2 pr-3">Entity</th>
                        <th className="py-2">Hash</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {audit.events.slice(0, 20).map((ev) => (
                        <tr key={ev.id}>
                          <td className="py-2 pr-3 font-mono text-[11px] text-text-muted whitespace-nowrap">
                            {new Date(ev.created_at).toLocaleString("en-IN", { hour12: false })}
                          </td>
                          <td className="py-2 pr-3 text-text-primary">{ev.actor_username} ({ev.actor_role})</td>
                          <td className="py-2 pr-3 font-mono text-text-primary">{ev.action}</td>
                          <td className="py-2 pr-3 text-text-muted">{ev.entity_type} {ev.entity_id || ""}</td>
                          <td className="py-2 font-mono text-[10px] text-text-muted">{ev.event_hash.slice(0, 12)}...</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-text-muted">No audit events recorded yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
