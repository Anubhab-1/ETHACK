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

  heatmap: (city = "Kolkata") =>
    apiFetch<HeatmapPoint[]>(`/api/aqi/heatmap?city=${encodeURIComponent(city)}`),

  wards: (city = "Kolkata") =>
    apiFetch<WardDetail[]>(`/api/wards?city=${encodeURIComponent(city)}`),

  wardDetail: (wardId: number) => apiFetch<WardDetail>(`/api/wards/${wardId}`),

  currentWeather: (city = "Kolkata") =>
    apiFetch<{ city: string; temp_c: number; humidity_pct: number; wind_speed: number; wind_dir: number }>(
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

  satelliteGrid: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      bounds: [[number, number], [number, number]];
      grid: { lat: number; lon: number; value: number; unit: string }[];
      source?: string;
      real_data?: boolean;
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
