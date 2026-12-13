"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { AppShell } from "@/components/AppShell";
import { useAether } from "@/lib/AetherContext";
import { api, EnforcementAction, EnforcementStats } from "@/lib/api";
import { API_BASE, getCsrfToken, isSourceMock, MockSource } from "@/lib/api/client";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";

const AgentCommitteeModal = dynamic(
  () => import("@/components/AgentCommitteeModal").then((m) => m.AgentCommitteeModal),
  { ssr: false }
);
const BroadcastModal = dynamic(
  () => import("@/components/BroadcastModal").then((m) => m.BroadcastModal),
  { ssr: false }
);
import {
  Shield,
  Truck,
  Bot,
  RefreshCw,
  CheckCircle2,
  Send,
  MapPin,
  Clock,
  Sparkles,
  FileText,
  Lock,
  Camera,
  X,
  Navigation,
} from "lucide-react";

type OpsTab = "queue" | "dispatch" | "committee" | "audit";

const DispatchRouteMap = dynamic(
  () => import("@/components/DispatchRouteMap").then((m) => m.DispatchRouteMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[300px] rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-card)] flex items-center justify-center text-xs text-[var(--text-muted)]">
        Loading Dispatch Route Map...
      </div>
    ),
  }
);

export default function OperationsPage() {
  const { city, selectedWardId, selectedWardName, authUser, isCommissioner, isOfficerOrAbove } = useAether();
  const [tab, setTab] = useState<OpsTab>("queue");
  const [statusFilter, setStatusFilter] = useState<string>("open");
  const [actions, setActions] = useState<EnforcementAction[]>([]);
  const [stats, setStats] = useState<EnforcementStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [enforcementMock, setEnforcementMock] = useState(false);

  useEffect(() => {
    setEnforcementMock(isSourceMock("enforcement"));
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean; sources?: MockSource[] }>).detail;
      if (detail?.sources) {
        setEnforcementMock(detail.sources.includes("enforcement"));
      } else {
        setEnforcementMock(isSourceMock("enforcement"));
      }
    };
    window.addEventListener("aether:data-mode", onMode);
    return () => window.removeEventListener("aether:data-mode", onMode);
  }, []);

  // Field dispatch state
  const [nInspectors, setNInspectors] = useState<number>(2);
  const [timeBudgetHours, setTimeBudgetHours] = useState<number>(4);
  const [routes, setRoutes] = useState<
    Array<{
      inspector_id: number;
      stops: Array<{ site_id: number; name: string; lat: number; lon: number; priority: number }>;
      stop_count: number;
      distance_km: number;
      estimated_duration_mins: number;
    }>
  >([]);
  const [routingLoading, setRoutingLoading] = useState(false);

  // Modals
  const [committeeOpen, setCommitteeOpen] = useState(false);
  const [broadcastAction, setBroadcastAction] = useState<EnforcementAction | null>(null);
  const [evidenceAction, setEvidenceAction] = useState<EnforcementAction | null>(null);
  const [evNotes, setEvNotes] = useState("");
  const [evSeverity, setEvSeverity] = useState("high");
  const [evPhotoUrl, setEvPhotoUrl] = useState<string | undefined>(undefined);
  const [evUploading, setEvUploading] = useState(false);
  const [evSubmitting, setEvSubmitting] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  // Audit log state
  const [auditData, setAuditData] = useState<{
    chain_verified: boolean;
    events: Array<{
      id: number;
      actor_username: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string | null;
      city: string | null;
      event_hash: string;
      created_at: string;
    }>;
  } | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);

  const loadAudit = useCallback(async () => {
    if (!isCommissioner) return;
    setAuditLoading(true);
    try {
      const data = await api.auditEvents(city, 50);
      setAuditData(data);
    } catch {
      showToast("Failed to load audit trail");
    } finally {
      setAuditLoading(false);
    }
  }, [city, isCommissioner]);

  useEffect(() => {
    if (tab === "audit") {
      loadAudit();
    }
  }, [tab, loadAudit]);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const [q, s] = await Promise.all([
        api.enforcement(city, 30, statusFilter),
        api.enforcementStats(city),
      ]);
      setActions(q);
      setStats(s);
    } catch {
      showToast("Failed to load enforcement queue.");
    } finally {
      setLoading(false);
    }
  }, [city, statusFilter]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleActionStatus = async (actionId: number, nextStatus: string) => {
    setBusyId(actionId);
    try {
      await api.updateEnforcementStatus(actionId, nextStatus, {
        notes: `Updated to ${nextStatus} via Operations Workspace`,
      });
      showToast(`Action #${actionId} marked ${nextStatus}.`);
      await loadQueue();
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Authorization required (Sign in as Officer/Commissioner).");
    } finally {
      setBusyId(null);
    }
  };

  const handleRecompute = async () => {
    setLoading(true);
    try {
      await api.recomputeEnforcement(city);
      showToast(`Recomputed priority queue for ${city}.`);
      await loadQueue();
    } catch {
      showToast("Could not recompute queue.");
    } finally {
      setLoading(false);
    }
  };

  const handleEvidencePhoto = async (file: File) => {
    setEvUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const csrf = getCsrfToken();
      const res = await fetch(`${API_BASE}/api/reports/upload-photo`, {
        method: "POST",
        credentials: "include",
        headers: csrf ? { "X-CSRF-Token": csrf } : {},
        body: fd,
      });
      if (!res.ok) throw new Error("Upload failed");
      const data = await res.json();
      setEvPhotoUrl(data.photo_url);
      showToast("Field evidence photo uploaded.");
    } catch {
      showToast("Photo upload failed (JPEG/PNG/WebP under 5MB).");
    } finally {
      setEvUploading(false);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation unavailable in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const tag = `[GPS Check-in: ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}]`;
        setEvNotes((prev) => (prev.includes("GPS Check-in:") ? prev : `${tag} ${prev}`.trim()));
        showToast("GPS coordinates stamped.");
      },
      () => showToast("Could not retrieve GPS location.")
    );
  };

  const handleSubmitEvidence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidenceAction) return;
    setEvSubmitting(true);
    try {
      await api.updateEnforcementStatus(evidenceAction.id, "evidence_collected", {
        notes: evNotes.trim() || "Field inspection evidence submitted",
        photo_url: evPhotoUrl,
        severity: evSeverity,
      });
      showToast(`Evidence recorded for Action #${evidenceAction.id}.`);
      setEvidenceAction(null);
      setEvNotes("");
      setEvPhotoUrl(undefined);
      await loadQueue();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Failed to submit field evidence.");
    } finally {
      setEvSubmitting(false);
    }
  };

  const handleOptimizeRoutes = async (inspectorsCount = nInspectors, budgetHours = timeBudgetHours) => {
    setRoutingLoading(true);
    try {
      const heatmap = await api.heatmap(city);
      const topWards = [...heatmap]
        .sort((a, b) => (b.aqi || 0) - (a.aqi || 0))
        .slice(0, 8);
      if (topWards.length < 2) {
        setRoutes([]);
        showToast("Not enough ward coordinates to optimize routes.");
        return;
      }
      const res = await api.optimizeRoutes({
        locations: topWards.map((w) => ({
          id: w.ward_id,
          name: `${w.ward_name} (${w.aqi !== null ? `AQI ${Math.round(w.aqi)}` : "Unavailable"})`,
          lat: w.lat,
          lon: w.lon,
          priority: Math.max(1, Math.round((w.aqi || 100) / 10)),
        })),
        n_inspectors: inspectorsCount,
        time_budget_hours: budgetHours,
      });
      setRoutes(res.routes || []);
    } catch {
      showToast("Route optimization failed.");
    } finally {
      setRoutingLoading(false);
    }
  };

  useEffect(() => {
    setRoutes([]);
  }, [city]);

  useEffect(() => {
    if (tab === "dispatch") {
      handleOptimizeRoutes();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, city]);

  const targetWardId = selectedWardId ?? actions[0]?.ward_id ?? null;
  const targetWardLabel = selectedWardName || actions[0]?.ward_name || `${city} Priority Ward`;

  if (!authUser) {
    return (
      <AppShell>
        <div className="p-6 max-w-xl mx-auto mt-16">
          <div className="p-6 rounded-2xl surface-card text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-500 mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">401 · Sign in required</p>
              <h1 className="text-lg font-bold text-text-primary">Sign in to access Operations</h1>
              <p className="text-xs text-text-muted leading-relaxed">
                Enforcement dispatch, field routing, and statutory decrees require an authenticated Field Officer or Commissioner account.
              </p>
            </div>
            <a
              href="/login?next=/operations"
              style={{ backgroundColor: "var(--accent-solid)", color: "var(--on-accent)" }}
              className="inline-flex items-center justify-center px-5 py-2 rounded-xl bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold active:scale-[0.98]"
            >
              Sign in
            </a>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!isOfficerOrAbove) {
    return (
      <AppShell>
        <div className="p-6 max-w-xl mx-auto mt-16">
          <div className="p-6 rounded-2xl surface-card text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">403 · Forbidden</p>
              <h1 className="text-lg font-bold text-text-primary">You don&apos;t have access to Operations</h1>
              <p className="text-xs text-text-muted leading-relaxed">
                Your account ({authUser.email}) has role <span className="font-semibold text-text-primary">{authUser.role}</span>. Municipal Operations requires Field Officer or Commissioner permissions.
              </p>
            </div>
            <div className="flex items-center justify-center gap-3">
              <a
                href="/citizen"
                className="px-4 py-2 rounded-xl border border-border-subtle bg-surface-elevated text-xs font-semibold text-text-primary hover:border-border-hover"
              >
                Go to Citizen Hub
              </a>
              <a
                href="/dashboard"
                className="px-4 py-2 rounded-xl border border-border-subtle bg-surface-elevated text-xs font-semibold text-text-secondary hover:text-text-primary"
              >
                Open Map
              </a>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="rounded-2xl border border-border-subtle bg-surface-2/85 backdrop-blur-xl p-4 sm:p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-text-primary tracking-tight">Operations &amp; Dispatch</h1>
              <ProvenanceBadge sourceType="measured" label="Municipal Statutory Queue" />
            </div>
            <p className="text-xs text-text-muted mt-0.5">
              {city} Municipal Loop · {authUser ? `${authUser.name} (${authUser.role})` : "Read-only — Sign in for decree & dispatch actions"}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {(
              [
                { id: "queue", label: "Action Queue", icon: Shield },
                { id: "dispatch", label: "Field Dispatch", icon: Truck },
                ...(isCommissioner ? [{ id: "committee" as const, label: "AI Committee", icon: Bot }] : []),
                ...(isCommissioner ? [{ id: "audit" as const, label: "Audit Trail", icon: Lock }] : []),
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border active:scale-[0.98] ${
                    tab === item.id
                      ? "bg-orange-500/20 border-orange-500/50 text-orange-800 dark:text-orange-300 shadow-sm"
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

        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {/* Stats Strip */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl surface-card border-t-2 border-t-rose-500/60">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-text-muted">Open Actions</div>
              <div className="text-2xl font-bold text-text-primary font-mono mt-1">{stats.open}</div>
            </div>
            <div className="p-4 rounded-2xl surface-card border-t-2 border-t-amber-500/60">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-text-muted">Deployed</div>
              <div className="text-2xl font-bold text-amber-500 font-mono mt-1">{stats.deployed}</div>
            </div>
            <div className="p-4 rounded-2xl surface-card border-t-2 border-t-emerald-500/60">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-text-muted">Resolved</div>
              <div className="text-2xl font-bold text-emerald-500 font-mono mt-1">{stats.resolved}</div>
            </div>
            <div className="p-4 rounded-2xl surface-card border-t-2 border-t-orange-500/60">
              <div className="text-[11px] uppercase tracking-wider font-semibold text-text-muted">Total Logged</div>
              <div className="text-2xl font-bold text-orange-500 font-mono mt-1">{stats.total}</div>
            </div>
          </div>
        )}

        {/* TAB 1: ACTION QUEUE */}
        {tab === "queue" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                {["open", "dispatched", "resolved"].map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1 rounded-lg text-xs capitalize cursor-pointer border ${
                      statusFilter === st
                        ? "bg-surface-elevated border-border-hover text-text-primary font-semibold"
                        : "bg-transparent border-border-subtle text-text-muted hover:text-text-primary"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              {enforcementMock && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-amber-500/15 border border-amber-500/35 text-amber-300">
                  Demo data — live enforcement feed unavailable
                </span>
              )}
              {isCommissioner && (
                <button
                  onClick={handleRecompute}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-xs text-text-secondary cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  <span>Recompute Queue</span>
                </button>
              )}
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-text-muted">Loading {city} enforcement queue...</div>
            ) : actions.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-muted border border-border-subtle rounded-xl">
                No {statusFilter} actions in {city}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {actions.map((act) => (
                  <div
                    key={act.id}
                    className="p-4 rounded-xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-text-primary">{act.ward_name}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-orange-500/15 text-orange-500 border border-orange-500/30">
                          P{Math.round(act.priority_score)}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-text-muted">
                          {act.target_type}
                        </span>
                      </div>
                      <p className="text-xs text-text-secondary">{act.action_text}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {act.status === "open" && (
                        <button
                          onClick={() => handleActionStatus(act.id, "dispatched")}
                          disabled={busyId === act.id}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-medium cursor-pointer"
                        >
                          Dispatch Crew
                        </button>
                      )}
                      {(act.status === "dispatched" || act.status === "deployed") && (
                        <button
                          onClick={() => {
                            setEvidenceAction(act);
                            setEvNotes("");
                            setEvPhotoUrl(undefined);
                            setEvSeverity("high");
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-medium cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>Submit Evidence</span>
                        </button>
                      )}
                      {act.status !== "resolved" && (
                        <>
                          <button
                            onClick={() => handleActionStatus(act.id, "resolved")}
                            disabled={busyId === act.id}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Resolve</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const assignee =
                                typeof window !== "undefined"
                                  ? window.prompt("Reassign to inspector / unit (optional):", "Ward Rapid Response Unit")
                                  : "Ward Rapid Response Unit";
                              if (assignee === null) return;
                              setBusyId(act.id);
                              try {
                                await api.escalateEnforcement(
                                  act.id,
                                  act.sla_breached ? `SLA overdue (${act.age_hours}h)` : "Manual priority escalation",
                                  assignee.trim() || undefined
                                );
                                showToast(`Escalated directive #${act.id}${assignee.trim() ? ` → ${assignee.trim()}` : ""}`);
                                await loadQueue();
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : "Escalation failed");
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            disabled={busyId === act.id}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                              act.sla_breached
                                ? "bg-rose-500/15 hover:bg-rose-500/25 border-rose-500/40 text-rose-300"
                                : "bg-amber-500/12 hover:bg-amber-500/20 border-amber-500/30 text-amber-300"
                            }`}
                          >
                            <span>{act.sla_breached ? `SLA ${act.age_hours}h · Escalate` : "Escalate / Reassign"}</span>
                          </button>
                        </>
                      )}
              {isCommissioner && (
                        <button
                          onClick={() => setBroadcastAction(act)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs cursor-pointer"
                          title="Broadcast advisory to citizens"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Broadcast</span>
                        </button>
                      )}
                      <a
                        href={`${API_BASE}/api/enforcement/${act.id}/notice/export`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs cursor-pointer"
                        title="Open printable Section 31A Show-Cause Notice"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Notice</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: FIELD DISPATCH */}
        {tab === "dispatch" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-text-muted">
                OR-Tools Vehicle Routing across highest-AQI priority wards in {city}.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1.5 text-xs text-text-muted">
                  <span>Units:</span>
                  <select
                    value={nInspectors}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setNInspectors(val);
                      handleOptimizeRoutes(val, timeBudgetHours);
                    }}
                    className="px-2 py-1 rounded-lg bg-surface-elevated border border-border-subtle text-xs text-text-primary"
                  >
                    {[1, 2, 3, 4].map((n) => (
                      <option key={n} value={n} className="bg-surface-2 text-text-primary">{n}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-text-muted">
                  <span>Shift:</span>
                  <select
                    value={timeBudgetHours}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setTimeBudgetHours(val);
                      handleOptimizeRoutes(nInspectors, val);
                    }}
                    className="px-2 py-1 rounded-lg bg-surface-elevated border border-border-subtle text-xs text-text-primary"
                  >
                    {[2, 4, 6, 8].map((h) => (
                      <option key={h} value={h} className="bg-surface-2 text-text-primary">{h}h</option>
                    ))}
                  </select>
                </label>
                <button
                  onClick={() => handleOptimizeRoutes()}
                  disabled={routingLoading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${routingLoading ? "animate-spin" : ""}`} />
                  <span>Optimize Routes</span>
                </button>
              </div>
            </div>

            <DispatchRouteMap routes={routes} city={city} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {routes.map((r) => {
                const mapsUrl =
                  r.stops.length > 0
                    ? `https://www.google.com/maps/dir/?api=1&destination=${r.stops[r.stops.length - 1].lat},${r.stops[r.stops.length - 1].lon}${
                        r.stops.length > 1
                          ? `&waypoints=${r.stops
                              .slice(0, -1)
                              .map((s) => `${s.lat},${s.lon}`)
                              .join("|")}`
                          : ""
                      }`
                    : null;
                return (
                <div key={r.inspector_id} className="p-4 rounded-xl surface-card space-y-3">
                  <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                    <span className="text-sm font-bold text-text-primary">Inspector Unit #{r.inspector_id}</span>
                    <div className="flex items-center gap-3 text-xs text-text-muted font-mono">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-orange-500" />
                        {r.distance_km.toFixed(1)} km
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-emerald-500" />
                        {r.estimated_duration_mins}m
                      </span>
                      {mapsUrl && (
                        <a
                          href={mapsUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-500 hover:bg-sky-500/25 font-sans text-[11px]"
                          title="Open multi-stop route in Google Maps"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Navigate</span>
                        </a>
                      )}
                    </div>
                  </div>
                  {r.stops.length === 0 ? (
                    <p className="text-xs text-text-muted py-2">Standby — no additional stops needed within shift budget.</p>
                  ) : (
                  <ol className="space-y-1.5">
                    {r.stops.map((st, idx) => (
                      <li key={`${st.site_id}-${idx}`} className="flex items-center justify-between text-xs">
                        <span className="text-text-secondary">
                          <span className="text-text-muted font-mono mr-2">{idx + 1}.</span>
                          {st.name}
                        </span>
                        <span className="text-[10px] font-mono text-orange-500">P{st.priority}</span>
                      </li>
                    ))}
                  </ol>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: AI COMMITTEE */}
        {tab === "committee" && (
          <div className="p-6 rounded-2xl surface-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-text-primary">5-Agent Constitutional Deliberation</h2>
                <p className="text-xs text-text-muted mt-1">
                  Target Ward: <span className="text-orange-500 font-semibold">{targetWardLabel}</span> (ID #{targetWardId})
                </p>
              </div>
              <button
                onClick={() => setCommitteeOpen(true)}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Convene Committee</span>
              </button>
            </div>
            <p className="text-xs text-text-muted leading-relaxed">
              Convenes the Traffic, Industrial, Dust, Health, and Legal agents to synthesize a statutory enforcement decree under the Air (Prevention and Control of Pollution) Act, 1981.
            </p>
          </div>
        )}

        {/* TAB 4: IMMUTABLE AUDIT TRAIL */}
        {tab === "audit" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-text-primary">Tamper-Evident Audit Trail</h2>
                {auditData && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                      auditData.chain_verified
                        ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                        : "bg-red-500/15 text-red-500 border-red-500/30"
                    }`}
                  >
                    {auditData.chain_verified ? "SHA-256 Chain Verified" : "Chain Mismatch"}
                  </span>
                )}
              </div>
              <button
                onClick={loadAudit}
                disabled={auditLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-xs text-text-secondary cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${auditLoading ? "animate-spin" : ""}`} />
                <span>Refresh</span>
              </button>
            </div>

            {auditLoading ? (
              <div className="space-y-2.5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-[64px] rounded-xl skeleton" />
                ))}
              </div>
            ) : !auditData || auditData.events.length === 0 ? (
              <div className="py-12 text-center text-xs text-text-muted border border-border-subtle rounded-xl">
                No audit events recorded yet for {city}.
              </div>
            ) : (
              <>
                <div className="md:hidden space-y-2.5">
                  {auditData.events.map((ev) => (
                    <div key={`card-${ev.id}`} className="p-3.5 rounded-xl surface-card space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-text-muted">
                          {ev.created_at.slice(0, 19).replace("T", " ")}
                        </span>
                        <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                          {ev.event_hash.slice(0, 10)}…
                        </span>
                      </div>
                      <div className="font-semibold text-text-primary">
                        {ev.actor_username}{" "}
                        <span className="text-[10px] text-orange-500 uppercase">({ev.actor_role})</span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-text-secondary">{ev.action}</span>
                        <span className="font-mono text-text-muted">
                          {ev.entity_type}{ev.entity_id ? ` #${ev.entity_id}` : ""}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto rounded-xl border border-border-subtle bg-surface-2">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-elevated text-text-muted border-b border-border-subtle">
                      <tr>
                        <th className="px-3 py-2.5">Time (UTC)</th>
                        <th className="px-3 py-2.5">Actor</th>
                        <th className="px-3 py-2.5">Action</th>
                        <th className="px-3 py-2.5">Entity</th>
                        <th className="px-3 py-2.5">Digest</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {auditData.events.map((ev) => (
                        <tr key={ev.id} className="hover:bg-surface-elevated/60">
                          <td className="px-3 py-2 font-mono text-[11px] text-text-muted whitespace-nowrap">
                            {ev.created_at.slice(0, 19).replace("T", " ")}
                          </td>
                          <td className="px-3 py-2 text-text-primary">
                            {ev.actor_username}{" "}
                            <span className="text-[10px] text-orange-500 uppercase">({ev.actor_role})</span>
                          </td>
                          <td className="px-3 py-2 font-mono text-text-secondary">{ev.action}</td>
                          <td className="px-3 py-2 font-mono text-text-muted">
                            {ev.entity_type}
                            {ev.entity_id ? ` #${ev.entity_id}` : ""}
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-emerald-500">
                            {ev.event_hash.slice(0, 12)}…
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {targetWardId !== null && (
        <AgentCommitteeModal
          isOpen={committeeOpen}
          onClose={() => setCommitteeOpen(false)}
          wardId={targetWardId}
          wardName={targetWardLabel}
          city={city}
          onDecreeApproved={(actionId) => {
            showToast(`Decree approved & deployed as Action #${actionId}.`);
            loadQueue();
          }}
        />
      )}

      {broadcastAction && (
        <BroadcastModal
          isOpen={!!broadcastAction}
          onClose={() => setBroadcastAction(null)}
          actionId={broadcastAction.id}
          wardName={broadcastAction.ward_name}
          wardNo={broadcastAction.ward_no}
          aqi={(broadcastAction as { aqi?: number }).aqi ?? 0}
          targetType={broadcastAction.target_type}
          onStatusUpdate={() => {
            showToast(`Alert broadcast sent for ${broadcastAction.ward_name}.`);
            loadQueue();
          }}
        />
      )}
      {evidenceAction && (
        <div className="fixed inset-0 z-[10002] flex items-center justify-center bg-slate-950/60 dark:bg-black/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitEvidence}
            className="w-full max-w-md rounded-2xl bg-[var(--surface-2)] border border-[var(--border-subtle)] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">Field Inspector Evidence Capture</h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {evidenceAction.ward_name} · Action #{evidenceAction.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvidenceAction(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="text-xs text-[var(--text-secondary)] font-medium">Observed Severity</label>
              <select
                value={evSeverity}
                onChange={(e) => setEvSeverity(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs text-[var(--text-secondary)] font-medium">Inspection Notes</label>
                <button
                  type="button"
                  onClick={handleCaptureGps}
                  className="flex items-center gap-1 text-[11px] text-orange-600 dark:text-orange-400 hover:text-orange-500 dark:hover:text-orange-300 cursor-pointer"
                >
                  <MapPin className="w-3 h-3" />
                  <span>GPS Check-in</span>
                </button>
              </div>
              <textarea
                rows={3}
                value={evNotes}
                onChange={(e) => setEvNotes(e.target.value)}
                placeholder="Record site observations, stack smoke, dust control status..."
                className="w-full rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-[var(--text-secondary)] font-medium block">Site Photo Evidence</label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleEvidencePhoto(file);
                }}
                className="block w-full text-xs text-[var(--text-muted)] file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border file:border-[var(--border-subtle)] file:bg-[var(--surface-elevated)] file:text-xs file:text-[var(--text-primary)] hover:file:bg-slate-900/10 dark:hover:file:bg-white/10"
              />
              {evUploading && <p className="text-[11px] text-amber-600 dark:text-amber-400">Uploading photo...</p>}
              {evPhotoUrl && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">Photo attached: {evPhotoUrl}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setEvidenceAction(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 text-xs text-[var(--text-secondary)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={evSubmitting || evUploading}
                className="px-4 py-1.5 rounded-lg bg-sky-600 dark:bg-sky-500 hover:bg-sky-500 dark:hover:bg-sky-400 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {evSubmitting ? "Submitting..." : "Submit Field Evidence"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
