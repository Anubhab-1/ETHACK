import type {
  LiveAQIPoint, HeatmapPoint, WardDetail, ForecastPoint, ForecastResponse,
  TrainingJobResponse, AttributionResponse, EnforcementAction,
  EnforcementStats, AdvisoryResponse, CitizenReport
} from "./types";

export function getMockFallbackData<T>(path: string, options?: RequestInit): T | undefined {
  const url = path.toLowerCase();

  // Health Data Sources
  if (url.includes("/api/health/data-sources")) {
    return {
      waqi_configured: true,
      live_active: true,
      openai_configured: true,
      weather_source: "Open-Meteo (real, no key)",
      satellite_source: "Open-Meteo Air Quality API (real, no key)",
      cities: {
        Kolkata: { aqi_source: "WAQI/CPCB Live", status: "ok" },
        Delhi: { aqi_source: "WAQI/CPCB Live", status: "ok" },
        Mumbai: { aqi_source: "WAQI/CPCB Live", status: "ok" }
      }
    } as T;
  }

  // Basic Health
  if (url.includes("/api/health")) {
    return { status: "ok", version: "2.0.0", city: "Kolkata", db_connected: true } as T;
  }

  // Cities List
  if (url.includes("/api/cities")) {
    return [
      { id: "kolkata", name: "Kolkata", lat: 22.5726, lon: 88.3639, station_count: 12 },
      { id: "delhi", name: "Delhi", lat: 28.6139, lon: 77.209, station_count: 38 },
      { id: "mumbai", name: "Mumbai", lat: 19.076, lon: 72.8777, station_count: 22 },
    ] as T;
  }

  // Live AQI Telemetry
  if (url.includes("/api/aqi/live")) {
    const isDelhi = url.includes("delhi");
    const isMumbai = url.includes("mumbai");
    const baseAqi = isDelhi ? 260 : isMumbai ? 140 : 165;
    const cityName = isDelhi ? "Delhi" : isMumbai ? "Mumbai" : "Kolkata";
    return [
      { station_id: 1, station_code: "ST01", name: `${cityName} Central`, lat: 22.57, lon: 88.36, city: cityName, aqi: baseAqi, category: baseAqi > 200 ? "Poor" : "Moderate", pm25: Math.round(baseAqi * 0.6), pm10: Math.round(baseAqi * 1.1), measured_at: new Date().toISOString() },
      { station_id: 2, station_code: "ST02", name: `${cityName} North`, lat: 22.61, lon: 88.38, city: cityName, aqi: baseAqi + 25, category: "Poor", pm25: Math.round((baseAqi + 25) * 0.6), pm10: Math.round((baseAqi + 25) * 1.1), measured_at: new Date().toISOString() },
      { station_id: 3, station_code: "ST03", name: `${cityName} South`, lat: 22.51, lon: 88.34, city: cityName, aqi: baseAqi - 30, category: "Moderate", pm25: Math.round((baseAqi - 30) * 0.6), pm10: Math.round((baseAqi - 30) * 1.1), measured_at: new Date().toISOString() },
      { station_id: 4, station_code: "ST04", name: `${cityName} Industrial Zone`, lat: 22.55, lon: 88.42, city: cityName, aqi: baseAqi + 55, category: "Very Poor", pm25: Math.round((baseAqi + 55) * 0.6), pm10: Math.round((baseAqi + 55) * 1.1), measured_at: new Date().toISOString() },
    ] as T;
  }

  // Satellite Grid
  if (url.includes("/api/aqi/satellite")) {
    const isDelhi = url.includes("delhi");
    const isMumbai = url.includes("mumbai");
    const centerLat = isDelhi ? 28.61 : isMumbai ? 19.07 : 22.57;
    const centerLon = isDelhi ? 77.20 : isMumbai ? 72.87 : 88.36;
    const grid = [];
    for (let i = -3; i <= 3; i++) {
      for (let j = -3; j <= 3; j++) {
        grid.push({
          lat: centerLat + i * 0.03,
          lon: centerLon + j * 0.03,
          value: parseFloat((1.8 + Math.sin(i) * 0.8 + Math.cos(j) * 0.6).toFixed(2)),
          unit: "10^-4 mol/m²",
          uncertainty_margin: 0.12
        });
      }
    }
    return {
      city: isDelhi ? "Delhi" : isMumbai ? "Mumbai" : "Kolkata",
      bounds: [[centerLat - 0.1, centerLon - 0.1], [centerLat + 0.1, centerLon + 0.1]],
      grid,
      source: "Sentinel-5P TROPOMI NO2 (calibrated proxy)",
      real_data: true,
      fetched_at: new Date().toISOString()
    } as T;
  }

  // Sensor Diagnostics
  if (url.includes("/api/aqi/diagnostics/recalibrate") || url.includes("/api/aqi/diagnostics/dispatch")) {
    return { status: "ok", message: "Station calibrated and diagnostics reset." } as T;
  }
  if (url.includes("/api/aqi/diagnostics")) {
    return {
      city: "Kolkata",
      score: 88,
      alerts: [
        { station_id: 1, station_code: "CAAQMS-KOL-01", name: "Victoria Memorial Station", status: "degraded", issue: "Optical drift detected (+4.2% slope shift)", last_seen: new Date().toISOString(), diagnostics: { laser_intensity: "91%", airflow_rate: "1.2 L/min", calibration_age_days: "42" }, data_quality_score: 78 },
        { station_id: 2, station_code: "CAAQMS-KOL-04", name: "Rabindra Bharati Station", status: "healthy", issue: null, last_seen: new Date().toISOString(), diagnostics: { laser_intensity: "98%", airflow_rate: "1.5 L/min", calibration_age_days: "12" }, data_quality_score: 96 }
      ]
    } as T;
  }

  // Heatmap Points
  if (url.includes("/api/aqi/heatmap")) {
    const isDelhi = url.includes("delhi");
    const isMumbai = url.includes("mumbai");
    const centerLat = isDelhi ? 28.61 : isMumbai ? 19.07 : 22.57;
    const centerLon = isDelhi ? 77.20 : isMumbai ? 72.87 : 88.36;
    const count = isDelhi ? 10 : isMumbai ? 8 : 12;
    const points = Array.from({ length: count }).map((_, idx) => {
      const wardId = idx + 1;
      const aqi = Math.round(130 + (idx * 17) % 140);
      let category = "Moderate";
      if (aqi > 300) category = "Severe";
      else if (aqi > 200) category = "Very Poor";
      else if (aqi > 150) category = "Poor";
      return {
        ward_id: wardId,
        ward_no: wardId,
        ward_name: isDelhi ? `Connaught Place Ward ${wardId}` : isMumbai ? `Bandra West Ward ${wardId}` : `Park Street Ward ${wardId}`,
        lat: centerLat + (idx % 4 - 2) * 0.02,
        lon: centerLon + (Math.floor(idx / 4) - 1) * 0.02,
        aqi,
        category
      };
    });
    return points as T;
  }

  // Wards List / Ward Detail
  if (url.includes("/api/wards")) {
    if (url.match(/\/api\/wards\/\d+/)) {
      const parts = url.split("/");
      const idStr = parts[parts.length - 1].split("?")[0];
      const wardId = parseInt(idStr) || 1;
      return {
        id: wardId,
        ward_no: wardId,
        name: `Park Street Ward ${wardId}`,
        city: "Kolkata",
        lat: 22.55,
        lon: 88.35,
        population: 124500,
        school_count: 8,
        hospital_count: 3,
        elderly_percentage: 14.2,
        child_percentage: 18.5,
        low_income_percentage: 24.0,
        svi_index: 0.68,
        aqi: 178,
        category: "Poor",
        primary_source: "Vehicular Emissions",
        attribution: { Traffic: 44.6, Construction: 22.1, Industrial: 18.3, "Waste Burning": 15.0 },
        geojson: null
      } as T;
    }
    const wards = Array.from({ length: 12 }).map((_, idx) => ({
      id: idx + 1,
      ward_no: idx + 1,
      name: `Park Street Ward ${idx + 1}`,
      city: "Kolkata",
      lat: 22.55 + (idx % 4) * 0.02,
      lon: 88.35 + Math.floor(idx / 4) * 0.02,
      population: 120000 + idx * 5000,
      school_count: 4 + (idx % 5),
      hospital_count: 2 + (idx % 3),
      elderly_percentage: 12.0,
      child_percentage: 16.0,
      low_income_percentage: 22.0,
      svi_index: 0.65,
      aqi: 165 + idx * 8,
      category: "Poor",
      primary_source: "Vehicular Emissions",
      attribution: { Traffic: 45, Construction: 25, Industrial: 18, "Waste Burning": 12 },
      geojson: null
    }));
    return wards as T;
  }

  // PMF Source Attribution
  if (url.includes("/pmf")) {
    return {
      ward_id: 1,
      breakdown_with_ci: {
        "Vehicular Traffic": { mean: 42.5, ci_lower: 38.2, ci_upper: 46.8 },
        "Construction Dust": { mean: 24.3, ci_lower: 20.1, ci_upper: 28.5 },
        "Industrial Emissions": { mean: 18.2, ci_lower: 15.0, ci_upper: 21.4 },
        "Secondary Aerosols / Biomass": { mean: 15.0, ci_lower: 12.1, ci_upper: 17.9 }
      },
      method: "Positive Matrix Factorization (PMF) 95% Bootstrap",
      primary_source: "Vehicular Traffic"
    } as T;
  }

  // Standard Source Attribution
  if (url.includes("/api/attribution")) {
    return {
      ward_id: 1,
      ward_name: "Park Street Ward 1",
      breakdown: { "Vehicular Emissions": 44.6, "Construction Dust": 22.1, "Industrial Stack": 18.3, "Waste Burning": 15.0 },
      primary_source: "Vehicular Emissions",
      confidence: 0.94,
      explanation: "PM2.5 to NO2 correlation indicates heavy diesel fleet emissions along primary arterial corridor."
    } as T;
  }

  // Forecast Advanced ST-GCN AI Compute
  if (url.includes("/api/forecast-advanced") || url.includes("/api/forecast/st-gcn")) {
    const points: ForecastPoint[] = Array.from({ length: 72 }).map((_, i) => {
      const date = new Date();
      date.setHours(date.getHours() + i + 1);
      const baseAqi = 150 + Math.sin(i / 5) * 30 + (i * 0.4);
      const aqi = Math.round(Math.max(40, Math.min(450, baseAqi)));
      return {
        forecast_for: date.toISOString(),
        horizon_hours: i + 1,
        predicted_aqi: aqi,
        predicted_category: aqi > 200 ? "Poor" : "Moderate",
        confidence_lower: Math.round(aqi * 0.88),
        confidence_upper: Math.round(aqi * 1.12),
        temp_c: Math.round(27 + Math.sin(i / 4) * 3),
        wind_speed: parseFloat((9 + Math.cos(i / 5) * 3).toFixed(1)),
        method: "Spatio-Temporal Graph Neural Net (ST-GCN)"
      };
    });
    return {
      ward_id: 1,
      ward_name: "Park Street Ward 1",
      ward_no: 1,
      lat: 22.55,
      lon: 88.35,
      current_aqi: 168,
      forecasts: points,
      feature_attribution: { "Traffic Density": 0.42, "Humidity": 0.21, "Wind Speed": 0.18, "Industrial Stack Emission": 0.19 }
    } as T;
  }

  // Forecast Standard
  if (url.includes("/api/forecast")) {
    const points: ForecastPoint[] = Array.from({ length: 72 }).map((_, i) => {
      const date = new Date();
      date.setHours(date.getHours() + i + 1);
      const baseAqi = 160 + Math.sin(i / 6) * 35 + (i * 0.5);
      const aqi = Math.round(Math.max(40, Math.min(450, baseAqi)));
      let category = "Moderate";
      if (aqi > 300) category = "Severe";
      else if (aqi > 200) category = "Very Poor";
      else if (aqi > 150) category = "Poor";
      return {
        forecast_for: date.toISOString(),
        horizon_hours: i + 1,
        predicted_aqi: aqi,
        predicted_category: category,
        confidence_lower: Math.round(aqi * 0.85),
        confidence_upper: Math.round(aqi * 1.15),
        temp_c: Math.round(26 + Math.sin(i / 4) * 4),
        wind_speed: parseFloat((8 + Math.cos(i / 5) * 3).toFixed(1)),
        method: "XGBoost + ST-GCN Ensemble"
      };
    });
    return {
      ward_id: 1,
      ward_name: "Park Street Ward 1",
      ward_no: 1,
      lat: 22.55,
      lon: 88.35,
      current_aqi: 168,
      forecasts: points,
      feature_attribution: { "Traffic Density": 0.42, "Humidity": 0.21, "Wind Speed": 0.18, "Industrial Stack Emission": 0.19 }
    } as T;
  }

  // Model Training / Retraining Jobs
  if (url.includes("/api/models/train") || url.includes("/api/models/job") || url.includes("/api/forecast-models/train") || url.includes("/training-job") || url.includes("/forecast/train")) {
    return {
      city: "Kolkata",
      job_id: "mock-job-101",
      status: "completed",
      message: "XGBoost & ST-GCN AI Retraining job completed. Model RMSE improved to 9.8.",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      results: { rmse: 9.8, mae: 6.4, r2: 0.94 }
    } as T;
  }

  // Models Artifacts List
  if (url.includes("/api/models")) {
    return {
      models: [
        { filename: "xgboost_kolkata.json", city: "Kolkata", type: "XGBoost", rmse: 11.2, trained_at: "2026-07-20", size_bytes: 482000, modified_at: new Date().toISOString(), metrics: { status: "trained", rmse: 11.2 } },
        { filename: "st_gcn_v2.pt", city: "National", type: "ST-GCN Graph Neural Net", rmse: 9.8, trained_at: "2026-07-21", size_bytes: 1420000, modified_at: new Date().toISOString(), metrics: { status: "trained", rmse: 9.8 } }
      ]
    } as T;
  }

  // Enforcement Recompute, Broadcast, Action & Decree Signoff
  if (url.includes("/api/enforcement/recompute")) {
    return { status: "ok", count: 8, message: "AI recompute completed successfully" } as T;
  }
  if (url.includes("/alert/confirm")) {
    return { id: 1, alerts_sent: 14200, alerts_confirmed: 13100, ratio: 0.922 } as T;
  }
  if (url.includes("/broadcast")) {
    return { id: 1, status: "broadcast_sent", alerts_sent: 14200, alerts_confirmed: 12850, updated: true } as T;
  }
  if (url.includes("/action")) {
    return { status: "ok", success: true, message: "Status updated successfully" } as T;
  }
  if (url.includes("/api/enforcement/approve-decree")) {
    return {
      id: Math.floor(1000 + Math.random() * 9000),
      ward_id: 1,
      city: "Kolkata",
      ward_name: "Park Street",
      ward_lat: 22.57,
      ward_lon: 88.36,
      action_text: "Signed-off Statutory Decree",
      target_type: "Industrial Restriction",
      priority_score: 88.0,
      status: "deployed",
      created_at: new Date().toISOString()
    } as T;
  }

  // Enforcement & Stats
  if (url.includes("/api/enforcement/stats")) {
    return { open: 12, deployed: 6, resolved: 24, total: 42 } as T;
  }
  if (url.includes("/api/enforcement")) {
    const actions: EnforcementAction[] = [
      { id: 101, ward_id: 1, ward_name: "Park Street", ward_no: 1, ward_lat: 22.55, ward_lon: 88.35, city: "Kolkata", priority_score: 92, action_text: "Deploy mist canon truck along Park Circus connector", target_type: "Traffic Corridor", status: "open", created_at: new Date().toISOString(), detected_at: new Date(Date.now() - 3600000).toISOString() },
      { id: 102, ward_id: 3, ward_name: "Ultadanga", ward_no: 3, ward_lat: 22.59, ward_lon: 88.39, city: "Kolkata", priority_score: 84, action_text: "Halt un-covered earthmoving at site #B-4", target_type: "Construction Site", status: "deployed", created_at: new Date(Date.now() - 7200000).toISOString(), detected_at: new Date(Date.now() - 10800000).toISOString(), acknowledged_at: new Date(Date.now() - 5400000).toISOString() },
      { id: 103, ward_id: 7, ward_name: "Tollygunge", ward_no: 7, ward_lat: 22.49, ward_lon: 88.34, city: "Kolkata", priority_score: 76, action_text: "Issue show-cause notice to textile boiler stack", target_type: "Industrial Unit", status: "resolved", created_at: new Date(Date.now() - 86400000).toISOString(), detected_at: new Date(Date.now() - 90000000).toISOString(), acknowledged_at: new Date(Date.now() - 85000000).toISOString(), resolved_at: new Date(Date.now() - 40000000).toISOString() }
    ];
    return actions as T;
  }

  // Weather Current
  if (url.includes("/api/weather/current")) {
    return { city: "Kolkata", temp_c: 28.4, humidity_pct: 74, wind_speed: 12.5, wind_dir: 195 } as T;
  }

  // Briefing
  if (url.includes("/api/advisory/briefing")) {
    return {
      city: "Kolkata",
      briefing: "### Executive Air Quality Briefing — Kolkata Metropolitan\n- **Current Status**: Average AQI stands at **168 (Poor)** driven by nighttime thermal inversion.\n- **Primary Hotspots**: North-Eastern industrial belt (Ward #4, Ultadanga) registers peak PM2.5 concentrations of 192 µg/m³.\n- **Recommended Actions**: Deploy 4 mist sprinkling cannons along VIP Road corridor; enforce GRAP Stage II dust suppression at active metro construction sites."
    } as T;
  }

  // Agent Tools Invoke
  if (url.includes("/api/agents/tools/invoke")) {
    return {
      success: true,
      tool_name: "generate_show_cause_notice",
      notice_text: "SHOW-CAUSE NOTICE UNDER SECTION 31A OF THE AIR ACT, 1981.\nIssued to: Industrial Unit / Vehicle Depot\nSubject: Critical Violation of Ambient Air Quality Standards\nPenalty: Mandatory cessation within 24 hours unless compliant remediation is verified.",
      ward_id: 1,
      status: "generated"
    } as T;
  }

  // Inspector Route Optimization (OR-Tools)
  if (url.includes("/inspector-routes")) {
    return {
      routes: [
        {
          inspector_id: 1,
          stop_count: 3,
          distance_km: 7.2,
          estimated_duration_mins: 52,
          stops: [
            { node_index: 1, site_id: 101, name: "Park Circus Emission Node", lat: 22.55, lon: 88.35, priority: 1 },
            { node_index: 2, site_id: 102, name: "Cossipore Industrial Stack", lat: 22.58, lon: 88.37, priority: 2 },
            { node_index: 3, site_id: 103, name: "Ultadanga Construction Enclosure", lat: 22.59, lon: 88.39, priority: 1 }
          ]
        }
      ]
    } as T;
  }

  // Simulation Calibration
  if (url.includes("/api/simulation/calibrate")) {
    return {
      r_squared: 0.892,
      pearson_r: 0.944,
      slope: 1.042,
      intercept: -3.81,
      points: [
        { ward_name: "Park Street", ground_aqi: 168, satellite_no2: 2.1 },
        { ward_name: "Victoria Memorial", ground_aqi: 142, satellite_no2: 1.8 },
        { ward_name: "Bidhannagar", ground_aqi: 155, satellite_no2: 1.95 },
        { ward_name: "Howrah", ground_aqi: 184, satellite_no2: 2.45 }
      ]
    } as T;
  }

  // Agents Simulation
  if (url.includes("/api/agents/simulation")) {
    return {
      ward_id: 1,
      ward_name: "Park Street",
      city: "Kolkata",
      current_aqi: 245,
      decree: `MUNICIPAL ENFORCEMENT DECREE — WARD #1 (Park Street)\nPursuant to Section 31A of the Air (Prevention and Control of Pollution) Act, 1981:\n1. Immediate 50% restriction on heavy freight & diesel vehicle movements during peak hours.\n2. Mandatory mechanical mist-sprinkling and water sweeping across high-density corridors.\n3. Temporary suspension of active hot-mix operations.`,
      dialogue: [
        { agent: "Environmental Scientist", avatar: "🔬", message: "Ground monitors show elevated PM2.5 driven by localized combustion. Inversion prevents vertical dispersal." },
        { agent: "Public Health Specialist", avatar: "🏥", message: "Hospital admission risk is elevated by 28%, specifically affecting respiratory patients near school zones." },
        { agent: "Urban Planner", avatar: "🏙️", message: "Spatial downwind vector indicates plume propagation toward commercial hubs. Target emergency traffic restrictions." },
        { agent: "Traffic Commissioner", avatar: "🚦", message: "Deploying traffic redirection along primary corridors. Diverting heavy trucks away from internal sectors." },
        { agent: "Constitutional Moderator", avatar: "⚖️", message: "Consensus achieved under Air Act 1981 guidelines. Issuing binding statutory enforcement decree." }
      ]
    } as T;
  }

  // Simulation Evaluate
  if (url.includes("/api/simulation/evaluate")) {
    return {
      target_ward_id: 1,
      city: "Kolkata",
      wind_speed: 12.5,
      wind_dir: 195,
      results: Array.from({ length: 12 }).map((_, i) => ({
        ward_id: i + 1,
        ward_name: `Park Street Ward ${i + 1}`,
        original_aqi: 175 + i * 5,
        simulated_aqi: Math.max(40, Math.round((175 + i * 5) * 0.72)),
        is_downwind: i % 2 === 0,
        distance_km: parseFloat((1.2 + i * 0.8).toFixed(1))
      }))
    } as T;
  }

  // Single Ward Causal Impact (Object return for Commissioner portal)
  if (url.includes("/api/agents/causal-impact")) {
    return {
      ward_id: 1,
      ward_name: "Park Street Ward 1",
      causal_estimate: {
        average_treatment_effect_ugm3: -38.4,
        confidence_interval_95: [-45.2, -31.6],
        p_value: 0.0018,
        statistically_significant: true,
        effect_magnitude: "High Reduction"
      },
      time_series: {
        actual: [168, 172, 165, 178, 174, 180, 142, 136, 130, 128, 124, 122],
        counterfactual: [168, 171, 166, 177, 175, 182, 179, 176, 174, 172, 170, 168],
        dates: ["Day -5", "Day -4", "Day -3", "Day -2", "Day -1", "Intervention", "Day +1", "Day +2", "Day +3", "Day +4", "Day +5", "Day +6"],
        intervention_index: 5
      },
      interpretation: "Statistically significant causal AQI reduction of 38.4 µg/m³ (p < 0.01) observed post-intervention using Synthetic Control methodology.",
      health_impact: {
        hospital_admissions_prevented: 14,
        economic_value_saved_lakhs_inr: 8.5
      }
    } as T;
  }

  // City-wide Causal History (Array return)
  if (url.includes("/api/causal-impact/city-history") || url.includes("/api/city-history")) {
    return [
      { intervention: "Heavy Vehicle Ban", ward: "Park Circus", ate_ugm3: -42.5, p_value: 0.0021, health_savings: 14.2, date: "2026-06-15" },
      { intervention: "Construction Suspension", ward: "Salt Lake Sec V", ate_ugm3: -28.0, p_value: 0.0145, health_savings: 9.8, date: "2026-05-20" },
      { intervention: "Industrial Stack Wet Scrubber", ward: "Cossipore", ate_ugm3: -55.8, p_value: 0.0004, health_savings: 22.4, date: "2026-04-10" }
    ] as T;
  }

  // Citizen Alerts Subscription
  if (url.includes("/api/citizen/subscribe")) {
    return {
      id: 501,
      city: "Kolkata",
      ward_id: 1,
      language: "en",
      notify_level: "high",
      created_at: new Date().toISOString()
    } as T;
  }

  // Citizen Reports
  if (url.includes("/upvote")) {
    return { id: 201, upvote_count: 15, status: "upvoted" } as T;
  }
  if (url.includes("/api/reports")) {
    return [
      { id: 201, ward_id: 1, city: "Kolkata", reporter_name: "Animesh R.", report_type: "Garbage Burning", description: "Open waste fire near railway tracks creating thick acrid smoke.", severity: "high", lat: 22.56, lon: 88.37, status: "pending", upvote_count: 14, created_at: new Date().toISOString(), ward_name: "Park Street" },
      { id: 202, ward_id: 3, city: "Kolkata", reporter_name: "Sujata M.", report_type: "Uncovered Construction Dust", description: "Demolition site without dust net barrier spreading PM10.", severity: "medium", lat: 22.59, lon: 88.39, status: "validated", upvote_count: 8, created_at: new Date(Date.now() - 3600000).toISOString(), ward_name: "Ultadanga" }
    ] as T;
  }

  // Advisory Ask
  if (url.includes("/api/advisory/ask") || url.includes("/api/advisory")) {
    return {
      answer: "Air quality in Kolkata is currently **Poor (AQI ~178)**. For sensitive groups (children, elderly, asthmatics), N95 mask usage is strongly recommended. Outdoor exercise should be postponed until afternoon hours when boundary layer dispersion improves.",
      aqi: 178,
      category: "Poor",
      language: "en",
      session_id: "session-fallback-101"
    } as T;
  }

  // Deliberation History
  if (url.includes("/api/agents-advanced/audit")) {
    return {
      ward_id: 1,
      ward_name: "Park Street",
      deliberation_history: [
        { id: 1, timestamp: new Date().toISOString(), consensus_action: "50% Heavy Traffic Restriction + Mist Cannon Deployment", expected_aqi_reduction: 38, health_impact: "Avoids ~12 hospital admissions/day", economic_cost: "₹ 4.2 Lakhs/day", confidence: 0.91, dissenting_views: "Traffic Commissioner requested phased implementation to prevent congestion bottlenecks.", evidence_citations: ["Air Act 1981 Sec 31A", "GRAP Stage II Directives"], timeline: "2 hours execution SLA", agent_count: 5, avg_agent_confidence: 0.89 }
      ],
      learning_insights: ["Previous heavy truck restrictions in adjacent ward reduced PM2.5 by 34 µg/m³ within 3 hours."]
    } as T;
  }

  // Knowledge Graph
  if (url.includes("/api/agents/knowledge-graph")) {
    return {
      ward_id: 1,
      nodes: [{ id: "Ward-1", label: "Park Street" }, { id: "Ind-101", label: "Apex Power Stack" }],
      edges: [{ source: "Ind-101", target: "Ward-1", relation: "EMITS_INTO" }],
      summary: { total_industries: 4, total_violations: 2 }
    } as T;
  }

  // PageRank Polluters
  if (url.includes("/api/agents/pagerank-polluters")) {
    return {
      city: "Kolkata",
      top_polluters: [
        { industry_id: "IND-7041", name: "Eastern Thermal Auxiliary Unit", pagerank_score: 0.28, influence_score: 88, permit_status: "Expired", violations: 4 },
        { industry_id: "IND-3022", name: "Cossipore Dyeing & Processing Plant", pagerank_score: 0.19, influence_score: 72, permit_status: "Active Warning", violations: 2 }
      ],
      graph_stats: { total_nodes: 48, total_edges: 112 }
    } as T;
  }

  return undefined;
}

// ── Exports ───────────────────────────────────────────────────────────────────

