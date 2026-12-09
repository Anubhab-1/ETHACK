import { apiFetch } from "./client";
import type {
  AttributionResponse,
  EnforcementAction,
  EnforcementStats,
  NotificationAuditItem,
} from "./types";

export const enforcementApi = {
  attribution: (wardId: number) =>
    apiFetch<AttributionResponse>(`/api/attribution/${wardId}`),

  getPMFAttribution: (wardId: number) =>
    apiFetch<{
      ward_id: number;
      breakdown_with_ci: Record<string, { mean: number; ci_lower: number; ci_upper: number }>;
      method: string;
      primary_source: string;
    }>(`/api/attribution/${wardId}/pmf`),

  enforcement: (city = "Kolkata", limit = 20, status = "open") =>
    apiFetch<EnforcementAction[]>(
      `/api/enforcement?city=${encodeURIComponent(city)}&limit=${limit}&status=${status}`
    ),

  updateEnforcementStatus: (
    actionId: number,
    status: string,
    evidence?: { notes?: string; photo_url?: string; severity?: string }
  ) =>
    apiFetch(`/api/enforcement/${actionId}/action`, {
      method: "POST",
      body: JSON.stringify({ status, ...evidence }),
    }),

  escalateEnforcement: (
    actionId: number,
    reason?: string,
    reassignTo?: string
  ) =>
    apiFetch<{ status: string; id: number; priority_score: number; reassign_to?: string | null }>(
      `/api/enforcement/${actionId}/escalate`,
      {
        method: "POST",
        body: JSON.stringify({ reason, reassign_to: reassignTo }),
      }
    ),

  approveDecree: (data: {
    ward_id: number;
    city: string;
    action_text: string;
    target_type: string;
    priority_score: number;
  }) =>
    apiFetch<EnforcementAction>("/api/enforcement/approve-decree", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  enforcementStats: (city = "Kolkata") =>
    apiFetch<EnforcementStats>(`/api/enforcement/stats?city=${encodeURIComponent(city)}`),

  recomputeEnforcement: (city = "Kolkata") =>
    apiFetch(`/api/enforcement/recompute?city=${encodeURIComponent(city)}`, {
      method: "POST",
    }),

  broadcastAlerts: (actionId: number) =>
    apiFetch<{
      id: number;
      status: string;
      alerts_sent: number;
      alerts_confirmed: number;
      updated: boolean;
    }>(`/api/enforcement/${actionId}/broadcast`, { method: "POST" }),

  confirmAlertReceipt: (actionId: number) =>
    apiFetch<{
      id: number;
      alerts_sent: number;
      alerts_confirmed: number;
      ratio: number;
    }>(`/api/enforcement/${actionId}/alert/confirm`, { method: "POST" }),

  listNotifications: (city = "Kolkata") =>
    apiFetch<NotificationAuditItem[]>(
      `/api/enforcement/notifications?city=${encodeURIComponent(city)}`
    ),

  simulationEvaluate: (
    wardId: number,
    trafficReduction: number,
    constructionHalt: boolean,
    industrialRestriction: number,
    windSpeed?: number,
    windDir?: number
  ) =>
    apiFetch<{
      target_ward_id: number;
      city: string;
      wind_speed: number;
      wind_dir: number;
      results: {
        ward_id: number;
        ward_name: string;
        original_aqi: number;
        simulated_aqi: number;
        is_downwind: boolean;
        distance_km: number;
      }[];
    }>("/api/simulation/evaluate", {
      method: "POST",
      body: JSON.stringify({
        ward_id: wardId,
        traffic_reduction: trafficReduction,
        construction_halt: constructionHalt,
        industrial_restriction: industrialRestriction,
        wind_speed: windSpeed,
        wind_dir: windDir,
      }),
    }),

  simulationCalibrate: (city = "Kolkata") =>
    apiFetch<{
      r_squared: number;
      pearson_r: number;
      slope: number;
      intercept: number;
      points: { ward_name: string; ground_aqi: number; satellite_no2: number }[];
    }>(`/api/simulation/calibrate?city=${encodeURIComponent(city)}`),

  auditEvents: (city?: string, limit = 50) =>
    apiFetch<{
      count: number;
      chain_verified: boolean;
      events: Array<{
        id: number;
        actor_username: string;
        actor_role: string;
        action: string;
        entity_type: string;
        entity_id: string | null;
        city: string | null;
        details: Record<string, unknown> | null;
        prev_hash: string | null;
        event_hash: string;
        created_at: string;
      }>;
    }>(`/api/audit?limit=${limit}${city ? `&city=${encodeURIComponent(city)}` : ""}`),
};
