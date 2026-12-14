import { apiFetch } from "./client";
import type {
  CitizenReport,
  CitizenReportInput,
  CityInfo,
  SubscriptionInput,
  SubscriptionResponse,
} from "./types";

export const reportsApi = {
  cities: () => apiFetch<CityInfo[]>("/api/cities"),

  citizenReports: (city = "Kolkata", mine = false) =>
    apiFetch<CitizenReport[]>(
      `/api/reports?city=${encodeURIComponent(city)}${mine ? "&mine=true" : ""}`
    ),

  createCitizenReport: (data: CitizenReportInput) =>
    apiFetch<CitizenReport>("/api/reports", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteCitizenReport: (reportId: number) =>
    apiFetch<{ status: string; id: number }>(`/api/reports/${reportId}`, {
      method: "DELETE",
    }),

  upvoteCitizenReport: (reportId: number) =>
    apiFetch<CitizenReport>(`/api/reports/${reportId}/upvote`, {
      method: "POST",
    }),

  updateCitizenReportStatus: (reportId: number, status: "pending" | "verified" | "resolved") =>
    apiFetch<CitizenReport>(`/api/reports/${reportId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  getReportDetails: (reportId: number) =>
    apiFetch<CitizenReport>(`/api/reports/${reportId}`),

  optimizeRoutes: (data: {
    locations: { id: number; name?: string; lat: number; lon: number; priority?: number }[];
    n_inspectors?: number;
    time_budget_hours?: number;
  }) =>
    apiFetch<{
      routes: {
        inspector_id: number;
        stops: {
          node_index: number;
          site_id: number;
          name: string;
          lat: number;
          lon: number;
          priority: number;
        }[];
        stop_count: number;
        distance_km: number;
        estimated_duration_mins: number;
      }[];
    }>("/api/reports/inspector-routes", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  subscribeAlerts: (data: SubscriptionInput) =>
    apiFetch<SubscriptionResponse>("/api/citizen/subscribe", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  sendTestDigest: (wardId: number, email?: string) => {
    const qs = new URLSearchParams({ ward_id: String(wardId) });
    if (email?.trim()) qs.set("email", email.trim());
    return apiFetch<{
      status: string;
      ward_name: string;
      city: string;
      aqi: number;
      category: string;
      subject: string;
    }>(`/api/citizen/alerts/test-digest?${qs.toString()}`, {
      method: "POST",
    });
  },
};
