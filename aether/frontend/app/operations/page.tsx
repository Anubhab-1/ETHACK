"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useAether } from "@/lib/AetherContext";
import { api, EnforcementAction, EnforcementStats } from "@/lib/api";
import { AgentCommitteeModal } from "@/components/AgentCommitteeModal";
import { BroadcastModal } from "@/components/BroadcastModal";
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
} from "lucide-react";

type OpsTab = "queue" | "dispatch" | "committee";

export default function OperationsPage() {
  const { city, selectedWardId, selectedWardName, authUser, isCommissioner, isOfficerOrAbove, openAuthModal } = useAether();
  const [tab, setTab] = useState<OpsTab>("queue");
  const [statusFilter, setStatusFilter] = useState<string>("open");
  const [actions, setActions] = useState<EnforcementAction[]>([]);
  const [stats, setStats] = useState<EnforcementStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Field dispatch state
  const [routes, setRoutes] = useState<
    Array<{
      inspector_id: number;
      stops: Array<{ site_id: number; name: string; priority: number }>;
      stop_count: number;
      distance_km: number;
      estimated_duration_mins: number;
    }>
  >([]);
  const [routingLoading, setRoutingLoading] = useState(false);

  // Modals
  const [committeeOpen, setCommitteeOpen] = useState(false);
  const [broadcastAction, setBroadcastAction] = useState<EnforcementAction | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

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
      setLoading(false);
    }
  };

  const handleOptimizeRoutes = async () => {
    setRoutingLoading(true);
    try {
      const wards = await api.wards(city);
      const topWards = wards.slice(0, 8);
      const res = await api.optimizeRoutes({
        locations: topWards.map((w, idx) => ({
          id: w.id,
          lat: w.lat,
          lon: w.lon,
          priority: Math.max(1, 10 - idx),
        })),
        n_inspectors: 2,
        time_budget_hours: 4,
      });
      setRoutes(res.routes || []);
    } catch {
      showToast("Route optimization failed.");
    } finally {
      setRoutingLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "dispatch" && routes.length === 0) {
      handleOptimizeRoutes();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, city]);

  const targetWardId = selectedWardId || actions[0]?.ward_id || 1;
  const targetWardLabel = selectedWardName || actions[0]?.ward_name || `${city} Priority Ward`;

  if (!isOfficerOrAbove) {
    return (
      <AppShell>
        <div className="p-6 max-w-xl mx-auto mt-16">
          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400 mx-auto">
              <Shield className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-white">Authorized Operations Only</h1>
              <p className="text-xs text-slate-400 leading-relaxed">
                Enforcement dispatch, field routing, and statutory decrees require{" "}
                <span className="text-slate-200 font-medium">Field Officer</span> or{" "}
                <span className="text-slate-200 font-medium">Commissioner</span> credentials.
              </p>
            </div>
            <button
              onClick={openAuthModal}
              className="px-5 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
            >
              Sign In with Role Credentials
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">Operations & Dispatch</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {city} Municipal Loop · {authUser ? `${authUser.name} (${authUser.role})` : "Read-only — Sign in for decree & dispatch actions"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {(
              [
                { id: "queue", label: "Action Queue", icon: Shield },
                { id: "dispatch", label: "Field Dispatch", icon: Truck },
                ...(isCommissioner ? [{ id: "committee" as const, label: "AI Committee", icon: Bot }] : []),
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

        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {/* Stats Strip */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10">
              <div className="text-[11px] text-slate-400">Open Actions</div>
              <div className="text-2xl font-bold text-white font-mono mt-0.5">{stats.open}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10">
              <div className="text-[11px] text-slate-400">Deployed</div>
              <div className="text-2xl font-bold text-amber-400 font-mono mt-0.5">{stats.deployed}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10">
              <div className="text-[11px] text-slate-400">Resolved</div>
              <div className="text-2xl font-bold text-emerald-400 font-mono mt-0.5">{stats.resolved}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10">
              <div className="text-[11px] text-slate-400">Total Logged</div>
              <div className="text-2xl font-bold text-orange-400 font-mono mt-0.5">{stats.total}</div>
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
                        ? "bg-white/10 border-white/20 text-white font-semibold"
                        : "bg-transparent border-white/5 text-slate-400 hover:text-white"
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              {isCommissioner && (
                <button
                  onClick={handleRecompute}
                  disabled={loading}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  <span>Recompute Queue</span>
                </button>
              )}
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-500">Loading {city} enforcement queue...</div>
            ) : actions.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 border border-white/5 rounded-xl">
                No {statusFilter} actions in {city}.
              </div>
            ) : (
              <div className="space-y-2.5">
                {actions.map((act) => (
                  <div
                    key={act.id}
                    className="p-4 rounded-xl bg-white/[0.02] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{act.ward_name}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-orange-500/15 text-orange-400 border border-orange-500/30">
                          P{Math.round(act.priority_score)}
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">
                          {act.target_type}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300">{act.action_text}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {act.status === "open" && (
                        <button
                          onClick={() => handleActionStatus(act.id, "dispatched")}
                          disabled={busyId === act.id}
                          className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs font-medium cursor-pointer"
                        >
                          Dispatch Crew
                        </button>
                      )}
                      {act.status !== "resolved" && (
                        <button
                          onClick={() => handleActionStatus(act.id, "resolved")}
                          disabled={busyId === act.id}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Resolve</span>
                        </button>
                      )}
                      {isCommissioner && (
                        <button
                          onClick={() => setBroadcastAction(act)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 text-xs cursor-pointer"
                          title="Broadcast advisory to citizens"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>Broadcast</span>
                        </button>
                      )}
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
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">
                OR-Tools Vehicle Routing across priority wards in {city}.
              </p>
              <button
                onClick={handleOptimizeRoutes}
                disabled={routingLoading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${routingLoading ? "animate-spin" : ""}`} />
                <span>Optimize Routes</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {routes.map((r) => (
                <div key={r.inspector_id} className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/5 pb-2">
                    <span className="text-sm font-bold text-white">Inspector Unit #{r.inspector_id}</span>
                    <div className="flex items-center gap-3 text-xs text-slate-400 font-mono">
                      <span className="flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-orange-400" />
                        {r.distance_km.toFixed(1)} km
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-emerald-400" />
                        {r.estimated_duration_mins}m
                      </span>
                    </div>
                  </div>
                  <ol className="space-y-1.5">
                    {r.stops.map((st, idx) => (
                      <li key={`${st.site_id}-${idx}`} className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">
                          <span className="text-slate-500 font-mono mr-2">{idx + 1}.</span>
                          {st.name}
                        </span>
                        <span className="text-[10px] font-mono text-orange-400">P{st.priority}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: AI COMMITTEE */}
        {tab === "committee" && (
          <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-white">5-Agent Constitutional Deliberation</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Target Ward: <span className="text-orange-400 font-semibold">{targetWardLabel}</span> (ID #{targetWardId})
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
            <p className="text-xs text-slate-400 leading-relaxed">
              Convenes the Traffic, Industrial, Dust, Health, and Legal agents to synthesize a statutory enforcement decree under the Air (Prevention and Control of Pollution) Act, 1981.
            </p>
          </div>
        )}
      </div>

      <AgentCommitteeModal
        isOpen={committeeOpen}
        onClose={() => setCommitteeOpen(false)}
        wardId={targetWardId}
        wardName={targetWardLabel}
        city={city}
      />

      {broadcastAction && (
        <BroadcastModal
          isOpen={!!broadcastAction}
          onClose={() => setBroadcastAction(null)}
          actionId={broadcastAction.id}
          wardName={broadcastAction.ward_name}
          wardNo={broadcastAction.ward_no}
          aqi={Math.max(120, Math.round(broadcastAction.priority_score * 3))}
          targetType={broadcastAction.target_type}
          onStatusUpdate={() => {
            showToast(`Alert broadcast sent for ${broadcastAction.ward_name}.`);
            loadQueue();
          }}
        />
      )}
    </AppShell>
  );
}
