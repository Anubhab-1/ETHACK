import { API_BASE, apiFetch } from "./client";

export const adminApi = {
  observabilitySummary: () =>
    apiFetch<{
      checked_at: string;
      api_metrics: {
        route: string;
        count: number;
        errors: number;
        error_rate: number;
        p50_ms: number;
        p95_ms: number;
      }[];
      ingestion_freshness: Record<
        string,
        { latest_reading_at: string | null; age_minutes: number | null; stale: boolean; dead_letter_jobs: number }
      >;
      data_completeness: Record<
        string,
        { active_stations: number; readings_24h: number; completeness_pct: number }
      >;
      model_drift: Record<
        string,
        {
          version: string | null;
          horizon_hours?: number;
          rmse_model?: number | null;
          rmse_baseline?: number | null;
          data_completeness?: number;
          drift_status: string;
        }
      >;
      synthetic_transactions: {
        checked_at: string;
        overall_ok: boolean;
        checks: { name: string; ok?: boolean; latency_ms?: number; status?: string; error?: string }[];
      }[];
      alerts: {
        component: string;
        status: string;
        value?: number;
        unit?: string;
        threshold?: number;
        message?: string;
        error?: string;
      }[];
    }>("/api/observability/summary"),

  triggerSyntheticCheck: () =>
    apiFetch<{ checked_at: string; overall_ok: boolean; checks: any[] }>(
      "/api/observability/synthetic-check",
      { method: "POST" }
    ),

  listAuditEvents: (limit = 50) =>
    apiFetch<{
      count: number;
      chain_verified: boolean;
      events: {
        id: number;
        actor_username: string;
        actor_role: string;
        action: string;
        entity_type: string;
        entity_id: string | null;
        city: string | null;
        details: any;
        event_hash: string;
        created_at: string;
      }[];
    }>(`/api/audit?limit=${limit}`),

  exportAuditUrl: (format: "json" | "csv") => `${API_BASE}/api/audit/export?format=${format}`,

  getAuditRetention: () =>
    apiFetch<{ retention_days: number; total_events: number; expired_events: number }>(
      "/api/audit/retention"
    ),

  pruneAuditEvents: (retentionDays = 365) =>
    apiFetch<{ status: string; retention_days: number; deleted_count: number }>(
      `/api/audit/retention/prune?retention_days=${retentionDays}`,
      { method: "POST" }
    ),
};
