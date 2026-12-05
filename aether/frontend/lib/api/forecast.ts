import { apiFetch } from "./client";
import type { ForecastResponse, TrainingJobResponse } from "./types";

export const forecastApi = {
  forecast: (lat: number, lon: number, city = "Kolkata", hours = 72) =>
    apiFetch<ForecastResponse>(
      `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=${hours}`
    ),

  getBestForecast: async (
    lat: number,
    lon: number,
    city = "Kolkata",
    hours = 72,
    forceFallback = false,
    forceAdvanced = false
  ) => {
    if (forceFallback) {
      return apiFetch<ForecastResponse>(
        `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=${hours}`
      );
    }
    try {
      const modelsResp = await apiFetch<{ models: any[] }>("/api/models");
      const hasStgcn =
        forceAdvanced ||
        modelsResp.models.some((m) => {
          const f = (m.filename || "").toLowerCase();
          return f.includes("st_gcn") || f.endsWith(".pt") || f.endsWith(".pth");
        });
      if (!hasStgcn) {
        return apiFetch<ForecastResponse>(
          `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=${hours}`
        );
      }

      const base = await apiFetch<ForecastResponse>(
        `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=1`
      );
      try {
        const adv = await apiFetch<any>(
          `/api/forecast-advanced/${base.ward_id}?hours=${hours}`,
          undefined,
          15000
        );
        return {
          ward_id: base.ward_id,
          ward_name: base.ward_name,
          ward_no: base.ward_no,
          lat: base.lat,
          lon: base.lon,
          current_aqi: base.current_aqi,
          forecasts: (adv.predictions || []).map((p: any) => ({
            forecast_for: p.forecast_for,
            horizon_hours: p.hour,
            predicted_aqi: p.aqi_predicted,
            predicted_category: p.predicted_category || "",
            confidence_lower: p.confidence_interval?.lower ?? null,
            confidence_upper: p.confidence_interval?.upper ?? null,
            temp_c: p.temp_c ?? null,
            wind_speed: p.wind_speed ?? null,
            method: adv.model || "ST-GCN",
          })),
          feature_attribution: adv.feature_attribution || null,
          rmse_24h: adv.rmse_24h,
          rmse_72h: adv.rmse_72h,
          graph_nodes: adv.graph_nodes,
          graph_edges: adv.graph_edges,
        } as ForecastResponse & {
          rmse_24h?: number;
          rmse_72h?: number;
          graph_nodes?: number;
          graph_edges?: number;
        };
      } catch {
        return apiFetch<ForecastResponse>(
          `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=${hours}`
        );
      }
    } catch {
      return apiFetch<ForecastResponse>(
        `/api/forecast?lat=${lat}&lon=${lon}&city=${encodeURIComponent(city)}&hours=${hours}`
      );
    }
  },

  models: () => apiFetch<{ models: any[] }>("/api/models"),

  trainModels: (city = "Kolkata") =>
    apiFetch<TrainingJobResponse>(
      `/api/forecast/train?city=${encodeURIComponent(city)}`,
      { method: "POST" }
    ),

  trainingJob: (jobId: string) =>
    apiFetch<TrainingJobResponse>(`/api/forecast/train/${jobId}`),

  forecastMetrics: (city = "Kolkata") =>
    apiFetch<{
      city: string;
      horizons: {
        horizon: string;
        xgboost_rmse: number;
        xgboost_mae: number;
        persistence_rmse: number;
        improvement_pct: number;
        num_trees: number;
        best_iteration: number;
        n_features: number;
        status: string;
      }[];
    }>(`/api/forecast/metrics?city=${encodeURIComponent(city)}`),

  forecastBacktest: (city = "Kolkata", hours = 24) =>
    apiFetch<{
      city: string;
      hours: number;
      rmse: number;
      mae: number;
      points: {
        label: string;
        actual_aqi: number;
        predicted_aqi: number;
        abs_error: number;
      }[];
    }>(`/api/forecast/backtest?city=${encodeURIComponent(city)}&hours=${hours}`),
};
