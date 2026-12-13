import { apiFetch } from "./client";
import type {
  CleanRouteResponse,
  FirmsHotspotsResponse,
  HeatmapPoint,
  LiveAQIPoint,
  TimelineResponse,
  WardDetail,
} from "./types";

export const aqiApi = {
  health: () => apiFetch<{ status: string; version: string; city: string }>("/api/health"),

  dataSourcesStatus: () =>
    apiFetch<{ waqi_configured: boolean; live_active?: boolean; status?: string }>(
      "/api/health/data-sources"
    ),

  liveAQI: (city = "Kolkata") =>
    apiFetch<LiveAQIPoint[]>(`/api/aqi/live?city=${encodeURIComponent(city)}`),

  landingSummary: () =>
    apiFetch<import("./types").LandingSummaryResponse>("/api/aqi/landing-summary"),

  anywhereAqi: (params: { q?: string; lat?: number; lon?: number; label?: string }) => {
    const qs = new URLSearchParams();
    if (params.q) qs.set("q", params.q);
    if (params.lat !== undefined) qs.set("lat", String(params.lat));
    if (params.lon !== undefined) qs.set("lon", String(params.lon));
    if (params.label) qs.set("label", params.label);
    return apiFetch<import("./types").AnywhereAqiResponse>(`/api/aqi/anywhere?${qs.toString()}`);
  },

  heatmap: (city = "Kolkata") =>
    apiFetch<HeatmapPoint[]>(`/api/aqi/heatmap?city=${encodeURIComponent(city)}`),

  wards: (city = "Kolkata") =>
    apiFetch<WardDetail[]>(`/api/wards?city=${encodeURIComponent(city)}`),

  wardDetail: (wardId: number) => apiFetch<WardDetail>(`/api/wards/${wardId}`),

  currentWeather: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      temp_c: number | null;
      humidity_pct: number | null;
      wind_speed: number | null;
      wind_dir: number | null;
      status?: string;
      source_classification?: string;
      recorded_at?: string | null;
    }>(
      `/api/weather/current?city=${encodeURIComponent(city)}`
    ),

  diagnostics: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      score: number;
      alerts: {
        station_id: number;
        station_code: string;
        name: string;
        status: string;
        issue: string | null;
        last_seen: string | null;
        diagnostics: Record<string, string>;
        data_quality_score: number;
      }[];
    }>(`/api/aqi/diagnostics?city=${encodeURIComponent(city)}`),

  recalibrateStation: (stationId: number) =>
    apiFetch<{ status: string; message: string }>("/api/aqi/diagnostics/recalibrate", {
      method: "POST",
      body: JSON.stringify({ station_id: stationId }),
    }),

  dispatchTechCrew: (stationId: number) =>
    apiFetch<{ status: string; message: string }>("/api/aqi/diagnostics/dispatch", {
      method: "POST",
      body: JSON.stringify({ station_id: stationId }),
    }),

  calibrateStationLifecycle: (stationId: number) =>
    apiFetch<{ id: number; station_code: string; last_calibrated_at: string }>(
      `/api/stations/${stationId}/calibrate`,
      { method: "POST" }
    ),

  activateStation: (stationId: number) =>
    apiFetch<{ id: number; station_code: string; active: boolean }>(
      `/api/stations/${stationId}/activate`,
      { method: "POST" }
    ),

  deactivateStation: (stationId: number) =>
    apiFetch<{ id: number; station_code: string; active: boolean }>(
      `/api/stations/${stationId}/deactivate`,
      { method: "POST" }
    ),

  satelliteGrid: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      bounds: [[number, number], [number, number]];
      grid: {
        lat: number;
        lon: number;
        value: number;
        pm25?: number | null;
        no2?: number | null;
        aod_550nm?: number | null;
        dust_ug_m3?: number | null;
        uncertainty_margin?: number;
        summary?: string;
        unit: string;
      }[];
      source?: string;
      source_classification?: "real_measurement" | "open_meteo_proxy" | "simulated_satellite_grid" | "fallback_value" | "unavailable";
      source_type?: string;
      real_measurement?: boolean;
      orbit_metadata_live?: boolean;
      surface_proxy_live?: boolean;
      calibration_status?: string;
      fetched_at?: string;
    }>(`/api/aqi/satellite?city=${encodeURIComponent(city)}`),

  getTimeline: (city = "Kolkata", offsetHours = 0) =>
    apiFetch<TimelineResponse>(
      `/api/aqi/timeline?city=${encodeURIComponent(city)}&offset_hours=${offsetHours}`
    ),

  getFirmsHotspots: (city = "Kolkata") =>
    apiFetch<FirmsHotspotsResponse>(
      `/api/aqi/firms-hotspots?city=${encodeURIComponent(city)}`
    ),

  getCleanRoute: (
    city: string,
    originLat: number,
    originLon: number,
    destLat: number,
    destLon: number
  ) =>
    apiFetch<CleanRouteResponse>(
      `/api/aqi/clean-route?city=${encodeURIComponent(city)}&origin_lat=${originLat}&origin_lon=${originLon}&dest_lat=${destLat}&dest_lon=${destLon}`
    ),
};
