export type ProvenanceType = "measured" | "interpolated" | "modelled" | "stale" | "unavailable";

export interface LandingWardSummary {
  ward_id: number;
  ward_no: number;
  ward_name: string;
  aqi: number;
  lat?: number;
  lon?: number;
}

export interface LandingForecastPoint {
  horizon_hours: number;
  avg_aqi: number;
  source: string;
}

export interface LandingCitySummary {
  city: string;
  avg_aqi: number | null;
  category: string;
  dominant_pollutant: string | null;
  active_station_count: number;
  measured_station_count: number;
  stale_station_count: number;
  peak_ward: LandingWardSummary | null;
  cleanest_ward: LandingWardSummary | null;
  search_wards: LandingWardSummary[];
  wind_speed: number | null;
  wind_dir: number | null;
  weather_source: string;
  measured_at: string | null;
  provenance: "measured" | "stale" | "unavailable";
  forecast_outlook: LandingForecastPoint[];
  cleanest_window: LandingForecastPoint | null;
}

export interface LandingSummaryResponse {
  cities: Record<string, LandingCitySummary>;
  generated_at: string;
}

export interface LiveAQIPoint {
  station_id: number;
  station_code: string;
  name: string;
  lat: number;
  lon: number;
  city: string;
  aqi: number | null;
  category: string | null;
  pm25: number | null;
  pm10: number | null;
  measured_at: string | null;
  source?: string;
  source_type?: ProvenanceType;
  quality?: string;
  freshness_minutes?: number | null;
  delayed?: boolean;
  stale?: boolean;
  refresh_status?: string;
}

export interface HeatmapPoint {
  ward_id: number;
  ward_no: number;
  ward_name: string;
  lat: number;
  lon: number;
  aqi: number | null;
  category: string;
  population?: number | null;
  svi_index?: number | null;
  measured_at?: string | null;
  source?: string;
  source_type?: ProvenanceType;
  quality?: string;
  refresh_status?: string;
}

export interface WardDetail {
  id: number;
  ward_no: number;
  name: string;
  city: string;
  lat: number;
  lon: number;
  population: number | null;
  school_count: number;
  hospital_count: number;
  elderly_percentage: number;
  child_percentage: number;
  low_income_percentage: number;
  svi_index: number;
  aqi: number | null;
  category: string | null;
  primary_source: string | null;
  attribution: Record<string, number> | null;
  geojson: string | null;
}

export interface AnywhereAqiResponse {
  query: string | null;
  location_name: string;
  lat: number;
  lon: number;
  aqi: number | null;
  category: string;
  dominant_pollutant: string | null;
  pollutants: {
    pm25: number | null;
    pm10: number | null;
    no2: number | null;
    o3: number | null;
    so2: number | null;
    co: number | null;
  };
  weather: {
    temp_c: number | null;
    humidity: number | null;
    wind_speed: number | null;
    wind_dir: number | null;
  } | null;
  forecast_outlook: {
    time: string;
    aqi: number;
    pm25: number | null;
  }[];
  source: string;
  source_type: "modelled";
  fetched_at: string;
}

export interface ForecastPoint {
  forecast_for: string;
  horizon_hours: number;
  predicted_aqi: number;
  predicted_category: string;
  confidence_lower: number | null;
  confidence_upper: number | null;
  temp_c?: number | null;
  wind_speed?: number | null;
  method?: string;
  model_version?: string;
  updated_at?: string;
  indicative?: boolean;
  data_completeness?: number;
}

export interface ForecastValidationMetric {
  horizon: string;
  xgboost_rmse?: number | null;
  persistence_rmse?: number | null;
  mae?: number | null;
  r2?: number | null;
  improvement_pct?: number | null;
  n_test?: number | null;
}

export interface ForecastResponse {
  ward_id: number;
  ward_name: string;
  ward_no: number;
  lat: number;
  lon: number;
  current_aqi: number;
  data_completeness?: number;
  model_version?: string;
  updated_at?: string;
  indicative?: boolean;
  validation_metrics?: ForecastValidationMetric[];
  provenance?: {
    source_type: "measured" | "interpolated" | "modelled" | "unavailable";
    source_label: string;
    model_version?: string;
    updated_at?: string;
    indicative?: boolean;
    data_completeness: number;
    low_confidence: boolean;
  };
  forecasts: ForecastPoint[];
  feature_attribution?: Record<string, number> | null;
}

export interface TrainingJobResponse {
  city: string;
  job_id: string;
  status: string;
  message: string;
  created_at?: string;
  updated_at?: string;
  results?: Record<string, any> | null;
}

export interface AttributionResponse {
  ward_id: number;
  ward_name: string;
  breakdown: Record<string, number>;
  primary_source: string;
  confidence: number;
  explanation: string;
}

export interface EnforcementAction {
  id: number;
  ward_id: number;
  ward_name: string;
  ward_no: number;
  ward_lat: number;
  ward_lon: number;
  city: string;
  priority_score: number;
  action_text: string;
  target_type: string;
  status: string;
  created_at: string;
  detected_at?: string;
  acknowledged_at?: string;
  resolved_at?: string;
  evidence_notes?: string;
  evidence_photo_url?: string;
  evidence_severity?: string;
  before_aqi?: number | null;
  after_aqi?: number | null;
  aqi_delta?: number | null;
  age_hours?: number;
  sla_breached?: boolean;
}

export interface EnforcementStats {
  open: number;
  deployed: number;
  resolved: number;
  total: number;
}

export interface AdvisoryResponse {
  answer: string;
  aqi: number | null;
  category: string | null;
  language: string;
  session_id: string;
}

export interface CityInfo {
  id: string;
  name: string;
  lat: number;
  lon: number;
  station_count: number;
}

export interface CitizenReport {
  id: number;
  ward_id: number;
  city: string;
  reporter_name: string;
  report_type: string;
  description: string;
  severity: string;
  lat: number;
  lon: number;
  status: string;
  upvote_count: number;
  photo_url?: string;
  user_id?: number | null;
  user_has_upvoted?: boolean;
  created_at: string;
  ward_name?: string;
  linked_action_id?: number | null;
  linked_action_status?: string | null;
  linked_action_text?: string | null;
  resolved_at?: string | null;
  is_verified?: boolean;
}

export interface CitizenReportInput {
  ward_id: number;
  city: string;
  reporter_name?: string;
  report_type: string;
  description: string;
  severity?: string;
  lat: number;
  lon: number;
  photo_url?: string;
}

export interface SubscriptionInput {
  city: string;
  ward_id: number;
  phone_number?: string;
  email?: string;
  language?: string;
  notify_level?: string;
}

export interface SubscriptionResponse {
  id: number;
  city: string;
  ward_id: number;
  phone_number?: string;
  email?: string;
  language: string;
  notify_level: string;
  created_at: string;
}


export interface TimelineResponse {
  city: string;
  offset_hours: number;
  source: string;
  target_time: string;
  wards: HeatmapPoint[];
}

export interface FirmsHotspot {
  id: string;
  lat: number;
  lon: number;
  brightnessK: number;
  frpMw: number;
  confidence: number;
  location: string;
  type: string;
  detected_at?: string;
}

export interface FirmsHotspotsResponse {
  city: string;
  source: string;
  count: number;
  hotspots: FirmsHotspot[];
}

export interface CleanRouteLeg {
  durationMins: number;
  distanceKm: number;
  avgAqi: number;
  inhaledDoseUg: number;
  via: string;
  waypoints: Array<[number, number]>;
}

export interface CleanRouteResponse {
  city: string;
  source: string;
  fastest_route: CleanRouteLeg | null;
  clean_route: CleanRouteLeg | null;
}

export interface NotificationAuditItem {
  id: number;
  action_id: number | null;
  ward_id: number;
  ward_name: string;
  channel: string;
  recipient_count: number;
  confirmed_count: number;
  delivery_status: string;
  message_preview: string;
  provider_ref: string | null;
  sent_at: string | null;
}

export interface AuthUser {
  id?: number;
  email: string;
  role: string;
  name: string;
  email_verified?: boolean;
  phone_number?: string | null;
  phone_verified?: boolean;
  mfa_enabled?: boolean;
}

export interface UserSessionItem {
  id: number;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string | null;
  last_seen_at: string | null;
}

export interface ModelRegistryEntry {
  id: number;
  city: string;
  scope: string;
  scope_id: number | null;
  horizon_hours: number;
  version: string;
  model_name: string;
  n_train: number;
  n_val: number;
  n_test: number;
  rmse_model: number | null;
  rmse_baseline: number | null;
  mae: number | null;
  r2: number | null;
  improvement_pct: number | null;
  data_completeness: number;
  promoted: boolean;
  rejection_reason: string | null;
  created_at: string | null;
}

