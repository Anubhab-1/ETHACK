"use client";
/**
 * AETHER — Live Situation Room Dashboard
 * Full-screen dark map + collapsible intelligence side panel.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { api, API_BASE, BACKEND_WS_BASE, isSourceMock, MockSource, LiveAQIPoint, HeatmapPoint, WardDetail, ForecastPoint, AttributionResponse } from "@/lib/api";
import { useAether } from "@/lib/AetherContext";
import { getAQILevel } from "@/lib/aqi-colors";
import { AlertNotificationSystem } from "@/components/AlertNotificationSystem";
import { AppShell } from "@/components/AppShell";
import { TimelineScrubber } from "@/components/TimelineScrubber";
import { SpatialCopilotBar } from "@/components/SpatialCopilotBar";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { MapLayersPanel } from "@/components/dashboard/MapLayersPanel";
import type { WardViewMode } from "@/components/AetherMap";
import { PolicySimulatorDrawer, POLICY_SCENARIOS, PolicyScenarioPreset } from "@/components/dashboard/PolicySimulatorDrawer";
import { WardIntelligenceDrawer } from "@/components/dashboard/WardIntelligenceDrawer";
import { BottomSheet } from "@/components/BottomSheet";

const AgentCommitteeModal = dynamic(
  () => import("@/components/AgentCommitteeModal").then((m) => m.AgentCommitteeModal),
  { ssr: false }
);
const SensorDiagnostics = dynamic(
  () => import("@/components/SensorDiagnostics").then((m) => m.SensorDiagnostics),
  { ssr: false }
);
const SatelliteCalibration = dynamic(
  () => import("@/components/SatelliteCalibration").then((m) => m.SatelliteCalibration),
  { ssr: false }
);
const CleanAirRouteModal = dynamic(
  () => import("@/components/CleanAirRouteModal").then((m) => m.CleanAirRouteModal),
  { ssr: false }
);
const BriefingModal = dynamic(
  () => import("@/components/dashboard/BriefingModal").then((m) => m.BriefingModal),
  { ssr: false }
);
import {
  Layers,
  Sparkles,
  Activity,
  RefreshCw,
  Sliders,
} from "lucide-react";


// Dynamic import for map (client-side only — Leaflet has no SSR)
const AetherMap = dynamic(() => import("@/components/AetherMap").then((m) => m.AetherMap), {
  ssr: false,
  loading: () => (
    <div className="flex items-center justify-center h-full bg-[var(--surface)]">
      <div className="text-center">
        <div className="w-12 h-12 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
        <p className="text-[var(--text-muted)] text-sm">Loading AETHER Map...</p>
      </div>
    </div>
  ),
});

const CITIES = ["Kolkata", "Delhi", "Mumbai"];



export default function DashboardPage() {
  const { city, setCity, setSelectedWardId, setSelectedWardName, authUser, isOfficerOrAbove } = useAether();

  const pendingWardIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const param = params.get("city");
      if (param && CITIES.includes(param) && param !== city) {
        setCity(param);
      }
      const wardParam = params.get("ward_id");
      if (wardParam) {
        const parsed = Number.parseInt(wardParam, 10);
        if (Number.isFinite(parsed) && parsed > 0) {
          pendingWardIdRef.current = parsed;
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [wardError, setWardError] = useState<string | null>(null);
  const [liveData, setLiveData] = useState<LiveAQIPoint[]>([]);
  const [heatmapData, setHeatmapData] = useState<HeatmapPoint[]>([]);
  const [selectedWard, setSelectedWard] = useState<WardDetail | null>(null);
  const [wards, setWards] = useState<{ id: number; name: string }[]>([]);
  const [forecast, setForecast] = useState<ForecastPoint[]>([]);
  const [cityForecast, setCityForecast] = useState<ForecastPoint[]>([]);
  const [attribution, setAttribution] = useState<AttributionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [wardLoading, setWardLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mobileLayersOpen, setMobileLayersOpen] = useState(false);
  const [cleanCanvas, setCleanCanvas] = useState(false);
  const [flyToTarget, setFlyToTarget] = useState<{ lat: number; lon: number; zoom?: number; key: number } | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);
  const [cityAvgAQI, setCityAvgAQI] = useState<number | null>(null);
  const [tickerItems, setTickerItems] = useState<string[]>([]);
  const [citizenReports, setCitizenReports] = useState<import("@/lib/api").CitizenReport[]>([]);
  const [showCitizenReports, setShowCitizenReports] = useState(true);
  const [dataSources, setDataSources] = useState<{ waqi_configured: boolean; live_active?: boolean; status?: string } | null>(null);
  const [wsAlerts, setWsAlerts] = useState<any[]>([]);
  const [forecastAttribution, setForecastAttribution] = useState<Record<string, number> | null>(null);
  const [forecastMetadata, setForecastMetadata] = useState<{
    model: string;
    rmse_24h: number | null;
    rmse_72h: number | null;
    nodes?: number;
    edges?: number;
  } | null>(null);

  // Weather and wind overlays
  const [showWind, setShowWind] = useState(true);
  const [windSpeed, setWindSpeed] = useState(6.5);
  const [windDir, setWindDir] = useState(180);
  const [isWindOverridden, setIsWindOverridden] = useState(false);
  const [weatherData, setWeatherData] = useState<{ temp_c: number; humidity_pct: number; wind_speed: number; wind_dir: number } | null>(null);
  const [showSatellite, setShowSatellite] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [showDownlinkHUD, setShowDownlinkHUD] = useState(false);
  const [committeeOpen, setCommitteeOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [satelliteGrid, setSatelliteGrid] = useState<
    Awaited<ReturnType<typeof api.satelliteGrid>>["grid"]
  >([]);
  const [satelliteSource, setSatelliteSource] = useState<{
    source: string;
    source_classification: string;
    orbit_metadata_live?: boolean;
    surface_proxy_live?: boolean;
    orbit?: string;
    product_name?: string;
  } | null>(null);

  // Timeline Scrubber & Clean Commute States
  const [timelineOffset, setTimelineOffset] = useState(0);
  const [timelineWards, setTimelineWards] = useState<HeatmapPoint[] | null>(null);
  const [commuteModalOpen, setCommuteModalOpen] = useState(false);
  const [activeCommuteRoute, setActiveCommuteRoute] = useState<{ waypoints: Array<[number, number]>; color: string } | null>(null);
  const [showHotspots, setShowHotspots] = useState(false);
  const [wardViewMode, setWardViewMode] = useState<WardViewMode>("field");

  // AI Strategic Executive Briefing
  const [briefingText, setBriefingText] = useState("");
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  // Digital Twin policy simulation settings
  const [trafficReduction, setTrafficReduction] = useState(0);
  const [constructionHalt, setConstructionHalt] = useState(false);
  const [industrialRestriction, setIndustrialRestriction] = useState(0);
  const [simulatedWards, setSimulatedWards] = useState<Record<number, number> | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [policyDrawerOpen, setPolicyDrawerOpen] = useState(false);
  const [controlsMinimized, setControlsMinimized] = useState(false);
  const [usingMock, setUsingMock] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);

  useEffect(() => {
    setUsingMock(isSourceMock("heatmap") || isSourceMock("liveAQI"));
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean; sources?: MockSource[] }>).detail;
      if (detail) {
        setUsingMock(
          detail.sources
            ? detail.sources.includes("heatmap") || detail.sources.includes("liveAQI")
            : detail.isMock
        );
      }
    };
    window.addEventListener("aether:data-mode", onMode);
    return () => window.removeEventListener("aether:data-mode", onMode);
  }, []);

  useEffect(() => {
    if (!loading) {
      setSlowLoad(false);
      return;
    }
    const timer = setTimeout(() => setSlowLoad(true), 4000);
    return () => clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setControlsMinimized(true);
    }
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [live, heatmap, weather, reports] = await Promise.all([
        api.liveAQI(city),
        api.heatmap(city),
        api.currentWeather(city),
        api.citizenReports(city),
      ]);
      setLiveData(live);
      setHeatmapData(heatmap);
      setCitizenReports(reports);
      setLastUpdated(new Date());
      setWards(heatmap.map((w) => ({ id: w.ward_id, name: w.ward_name })));

      if (
        weather &&
        weather.temp_c !== null &&
        weather.humidity_pct !== null &&
        weather.wind_speed !== null &&
        weather.wind_dir !== null
      ) {
        setWeatherData({
          temp_c: weather.temp_c,
          humidity_pct: weather.humidity_pct,
          wind_speed: weather.wind_speed,
          wind_dir: weather.wind_dir,
        });
        if (!isWindOverridden) {
          setWindSpeed(weather.wind_speed);
          setWindDir(weather.wind_dir);
        }
      } else {
        setWeatherData(null);
      }

      // Compute city average AQI
      const aqis = live.filter((s) => s.aqi !== null).map((s) => s.aqi as number);
      if (aqis.length > 0) {
        setCityAvgAQI(Math.round(aqis.reduce((a, b) => a + b, 0) / aqis.length));
      }

      // Update ticker
      const tickerData = live
        .filter((s) => s.aqi !== null)
        .slice(0, 8)
        .map((s) => `${s.name}: AQI ${Math.round(s.aqi!)} (${s.category})`);
      setTickerItems(tickerData);
    } catch (e) {
      console.error("Failed to load AQI data:", e);
      setError("Couldn't reach the AETHER backend. Note: Render free tier takes ~50s to wake up on initial load. Please wait a moment and click Retry.");
    } finally {
      setLoading(false);
    }
  }, [city, isWindOverridden]);

  useEffect(() => {
    const onRecovered = () => {
      void loadData();
    };
    window.addEventListener("aether:backend-recovered", onRecovered);
    return () => window.removeEventListener("aether:backend-recovered", onRecovered);
  }, [loadData]);

  // Fetch data source status for the provenance badge
  useEffect(() => {
    api.dataSourcesStatus()
      .then((d) => setDataSources(d))
      .catch(() => setDataSources({ waqi_configured: false, live_active: false }));
  }, []);

  // Helper: format exact local & UTC timestamp
  const formatExactTimestamp = (date: Date | null): string => {
    if (!date) return "Unavailable";
    return date.toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  };

  useEffect(() => {
    setSelectedWard(null);
    setSidebarOpen(false);
    setTimelineOffset(0);
    setSimulatedWards([]);
    setActiveCommuteRoute(null);
  }, [city]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5 * 60 * 1000); // refresh every 5 min
    return () => clearInterval(interval);
  }, [loadData]);

  // Real-time WebSocket synchronization
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Build WebSocket URL from NEXT_PUBLIC_API_URL / AETHER_BACKEND_URL, aligning loopback hostname for session cookies
    let resolvedWsBase = BACKEND_WS_BASE;
    try {
      const parsed = new URL(BACKEND_WS_BASE);
      const isLoopback = (h: string) => h === "localhost" || h === "127.0.0.1";
      if (isLoopback(parsed.hostname) && isLoopback(window.location.hostname)) {
        parsed.hostname = window.location.hostname;
        resolvedWsBase = parsed.toString().replace(/\/$/, "");
      }
    } catch {
      // keep BACKEND_WS_BASE as-is
    }
    const wsUrl = `${resolvedWsBase}/api/ws/live?city=${encodeURIComponent(city)}`;
    console.log(`[AETHER WS] Connecting to: ${wsUrl}`);

    let socket: WebSocket | null = null;
    let reconnectTimeout: NodeJS.Timeout;
    let pollInterval: NodeJS.Timeout | null = null;
    let retries = 0;
    let isCancelled = false;

    const startPollingFallback = () => {
      if (pollInterval || isCancelled) return;
      pollInterval = setInterval(async () => {
        if (isCancelled) return;
        try {
          const fresh = await api.liveAQI(city);
          if (fresh && fresh.length > 0) {
            setLiveData(fresh);
            const aqis = fresh.filter((s) => s.aqi !== null).map((s) => s.aqi as number);
            if (aqis.length > 0) {
              setCityAvgAQI(Math.round(aqis.reduce((a, b) => a + b, 0) / aqis.length));
            }
          }
        } catch {
          // ignore transient poll errors
        }
      }, 30000);
    };

    const connect = () => {
      if (isCancelled) return;
      if (!authUser) {
        // Unauthenticated citizens use 30s REST polling fallback without triggering WS 1008
        startPollingFallback();
        return;
      }
      try {
        socket = new WebSocket(wsUrl);

        socket.onopen = () => {
          if (isCancelled) {
            socket?.close();
            return;
          }
          retries = 0;
          console.log(`[AETHER WS] Subscribed to live telemetry for ${city}`);
        };

        socket.onmessage = (event) => {
          if (isCancelled) return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === "telemetry_update" && data.readings) {
              console.log(`[AETHER WS] Received live telemetry tick: ${data.readings.length} stations`);
              setLiveData(data.readings);

              // Recompute average AQI
              const aqis = data.readings.filter((s: any) => s.aqi !== null).map((s: any) => s.aqi as number);
              if (aqis.length > 0) {
                setCityAvgAQI(Math.round(aqis.reduce((a: number, b: number) => a + b, 0) / aqis.length));
              }
            } else if (data.type === "alert") {
              console.log(`[AETHER WS] Received live alert:`, data);
              setWsAlerts((prev) => {
                const alertId = data.action_id ? `action-${data.action_id}-${data.alert_type}` : `alert-${Date.now()}-${data.alert_type || ""}`;
                if (prev.some((a) => a.id === alertId)) return prev;

                const newAlert = {
                  id: alertId,
                  city: data.city || city,
                  stationName: data.station_name || (data.alert_type === "sla_breach" ? `SLA Breach Alert` : `Station Spike`),
                  aqi: data.aqi || 300,
                  category: data.severity || "warning",
                  level: data.severity === "critical" ? "critical" : "danger",
                  message: data.message,
                  timestamp: new Date(),
                  read: false,
                };
                return [newAlert, ...prev].slice(0, 50);
              });
            }
          } catch (err) {
            console.error("[AETHER WS] Error parsing message:", err);
          }
        };

        socket.onclose = (ev) => {
          if (isCancelled) return;
          // Stop WS reconnects on auth rejection (1008) or after 3 failed attempts; fall back to HTTP polling
          if (ev.code === 1008 || retries >= 3) {
            startPollingFallback();
            return;
          }
          retries++;
          reconnectTimeout = setTimeout(connect, 10000);
        };

        socket.onerror = () => {
          try {
            if (socket && socket.readyState === WebSocket.OPEN) socket.close();
          } catch (_) { }
        };
      } catch (_) {
        startPollingFallback();
      }
    };

    connect();

    return () => {
      isCancelled = true;
      clearTimeout(reconnectTimeout);
      if (pollInterval) clearInterval(pollInterval);
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close();
      }
    };
  }, [city, authUser]);

  // Reset wind override logic
  const handleResetWind = useCallback(() => {
    setIsWindOverridden(false);
    // Fetch live weather parameters
    api.currentWeather(city).then((w) => {
      if (w && w.wind_speed !== null && w.wind_dir !== null) {
        setWindSpeed(w.wind_speed ?? 0);
        setWindDir(w.wind_dir ?? 0);
      }
    }).catch((err) => console.error(err));
  }, [city]);

  const handleUpvoteReport = useCallback(async (id: number) => {
    try {
      const updated = await api.upvoteCitizenReport(id);
      setCitizenReports((prev) =>
        prev.map((r) => (r.id === id ? { ...r, upvote_count: updated.upvote_count, status: updated.status } : r))
      );
    } catch (e) {
      console.error("Failed to upvote report:", e);
    }
  }, []);

  const applyDemoScenario = useCallback(
    (scenario: PolicyScenarioPreset) => {
      setTrafficReduction(scenario.trafficReduction);
      setConstructionHalt(scenario.constructionHalt);
      setIndustrialRestriction(scenario.industrialRestriction);
    },
    []
  );

  const resetPolicySimulation = useCallback(() => {
    setTrafficReduction(0);
    setConstructionHalt(false);
    setIndustrialRestriction(0);
  }, []);

  // Satellite Swath Sweep Scan trigger
  // Satellite Swath Sweep Scan trigger
  useEffect(() => {
    if (showSatellite) {
      setScanning(true);
      setShowDownlinkHUD(false);
      const timer = setTimeout(() => {
        setScanning(false);
        setShowDownlinkHUD(true);
      }, 2500);
      return () => clearTimeout(timer);
    } else {
      setScanning(false);
      setShowDownlinkHUD(false);
    }
  }, [showSatellite]);

  useEffect(() => {
    if (showSatellite && city) {
      api.satelliteGrid(city)
        .then((res) => {
          if (res && res.grid) {
            setSatelliteGrid(res.grid);
            setSatelliteSource({
              source: res.source || "Unknown",
              source_classification: res.source_classification || res.source_type || "unavailable",
              orbit_metadata_live: res.orbit_metadata_live ?? false,
              surface_proxy_live: res.surface_proxy_live ?? false,
              orbit: (res as any).orbit,
              product_name: (res as any).product_name,
            });
          }
        })
        .catch((err) => console.error("Failed to load satellite grid:", err));
    }
  }, [showSatellite, city]);

  // Text to Speech logic
  const handleSpeak = (text: string) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;

    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }

    const cleanText = text.replace(/[#*`_-]/g, ""); // strip markdown formatting
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);

    const voices = window.speechSynthesis.getVoices();
    const englishVoice = voices.find((v) => v.lang.startsWith("en"));
    if (englishVoice) utterance.voice = englishVoice;

    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  const loadBriefing = async () => {
    setBriefingLoading(true);
    setBriefingOpen(true);
    setDiagnosticsOpen(false);
    setCalibrationOpen(false);
    try {
      const res = await api.briefing(city);
      setBriefingText(res.briefing);
    } catch (e) {
      console.error("Failed to load briefing:", e);
      setBriefingText("Unable to compile briefing data. Please verify backend state.");
    } finally {
      setBriefingLoading(false);
    }
  };

  // Digital Twin simulated mapping logic
  useEffect(() => {
    if (!selectedWard) {
      setSimulatedWards(null);
      return;
    }

    // Run simulation if overrides are active or if wind parameters are manually changed
    if (trafficReduction === 0 && !constructionHalt && industrialRestriction === 0 && !isWindOverridden) {
      setSimulatedWards(null);
      return;
    }

    const runSimulation = async () => {
      setSimulating(true);
      try {
        const res = await api.simulationEvaluate(
          selectedWard.id,
          trafficReduction,
          constructionHalt,
          industrialRestriction,
          windSpeed,
          windDir
        );
        const mapping: Record<number, number> = {};
        res.results.forEach((r) => {
          mapping[r.ward_id] = r.simulated_aqi;
        });
        setSimulatedWards(mapping);
      } catch (e) {
        console.error("Failed to evaluate digital twin:", e);
      } finally {
        setSimulating(false);
      }
    };

    // Debounce simulation calls slightly to avoid spamming slider changes
    const delay = setTimeout(runSimulation, 250);
    return () => clearTimeout(delay);
  }, [selectedWard, trafficReduction, constructionHalt, industrialRestriction, windSpeed, windDir, isWindOverridden]);

  useEffect(() => {
    if (timelineOffset === 0) {
      setTimelineWards(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      api.getTimeline(city, timelineOffset)
        .then((res) => {
          if (active && res.wards?.length) {
            setTimelineWards(res.wards);
          }
        })
        .catch(() => { });
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [city, timelineOffset]);

  useEffect(() => {
    if (!heatmapData.length) {
      setCityForecast([]);
      return;
    }
    let active = true;
    const anchor = heatmapData[0];
    api
      .forecast(anchor.lat, anchor.lon, city, 72)
      .then((res) => {
        if (active) setCityForecast(res.forecasts || []);
      })
      .catch(() => {
        if (active) setCityForecast([]);
      });
    return () => {
      active = false;
    };
  }, [city, heatmapData]);

  const activeForecastPoints = forecast.length > 0 ? forecast : cityForecast;

  const simulatedHeatmapData = useMemo<HeatmapPoint[]>(() => {
    let sourceData = timelineOffset !== 0 && timelineWards?.length ? timelineWards : heatmapData;
    if (timelineOffset > 0 && !timelineWards?.length && activeForecastPoints.length > 0 && cityAvgAQI && cityAvgAQI > 0) {
      const targetPt = activeForecastPoints.find((p) => p.horizon_hours === timelineOffset);
      if (targetPt) {
        const ratio = Math.max(0.35, Math.min(2.2, targetPt.predicted_aqi / cityAvgAQI));
        sourceData = heatmapData.map((w) => {
          if (w.aqi === null) return w;
          const est = Math.max(15, Math.round(w.aqi * ratio));
          return { ...w, aqi: est, category: getAQILevel(est).label };
        });
      }
    }
    if (!simulatedWards) return sourceData;
    return sourceData.map((w) => {
      const simAqi = simulatedWards[w.ward_id];
      if (simAqi !== undefined && heatmapData.length && w.aqi !== null) {
        const liveMatch = heatmapData.find((lw) => lw.ward_id === w.ward_id);
        const ratio = liveMatch && liveMatch.aqi && liveMatch.aqi > 0 ? simAqi / liveMatch.aqi : 1;
        const adjusted = Math.max(15, Math.round(w.aqi * ratio));
        return {
          ...w,
          aqi: adjusted,
          category: getAQILevel(adjusted).label,
        };
      }
      return w;
    });
  }, [heatmapData, timelineWards, simulatedWards, timelineOffset, activeForecastPoints, cityAvgAQI]);

  const wardReqIdRef = useRef(0);
  const handleWardClick = useCallback(async (wardId: number) => {
    const reqId = ++wardReqIdRef.current;
    setSidebarOpen(true);
    setSelectedWard(null);
    setForecast([]);
    setForecastAttribution(null);
    setForecastMetadata(null);
    setAttribution(null);
    setWardLoading(true);

    try {
      const [wardDetail, attr] = await Promise.all([
        api.wardDetail(wardId),
        api.attribution(wardId),
      ]);
      if (reqId !== wardReqIdRef.current) return;
      const matchingHeatmap = heatmapData.find((w) => w.ward_id === wardId);
      if (matchingHeatmap && matchingHeatmap.aqi !== null) {
        wardDetail.aqi = matchingHeatmap.aqi;
      }
      setSelectedWard(wardDetail);
      setSelectedWardId(wardDetail.id);
      setSelectedWardName(wardDetail.name);
      setAttribution(attr);

      const mode = (typeof window !== "undefined" && (window as any).__AETHER_FORECAST_MODE) || "auto";
      const fcResponse = await api.getBestForecast(
        wardDetail.lat,
        wardDetail.lon,
        city,
        72,
        mode === "fallback",
        mode === "advanced"
      );
      if (reqId !== wardReqIdRef.current) return;
      setForecast(fcResponse.forecasts);
      setForecastAttribution(fcResponse.feature_attribution || null);
      setForecastMetadata({
        model: fcResponse.forecasts[0]?.method || "Persistence+Weather",
        rmse_24h: typeof (fcResponse as any).rmse_24h === "number" ? (fcResponse as any).rmse_24h : null,
        rmse_72h: typeof (fcResponse as any).rmse_72h === "number" ? (fcResponse as any).rmse_72h : null,
        nodes: (fcResponse as any).graph_nodes,
        edges: (fcResponse as any).graph_edges,
      });
    } catch (e) {
      if (reqId !== wardReqIdRef.current) return;
      if (e instanceof Error && e.name === "AbortError") return;
      console.error("Failed to load ward details:", e);
      setSelectedWard(null);
      setWardError("Could not load ward intelligence. Please try again.");
    } finally {
      if (reqId === wardReqIdRef.current) {
        setWardLoading(false);
      }
    }
  }, [city, heatmapData, setSelectedWardId, setSelectedWardName]);

  useEffect(() => {
    if (!pendingWardIdRef.current || heatmapData.length === 0) return;
    const target = heatmapData.find((w) => w.ward_id === pendingWardIdRef.current);
    pendingWardIdRef.current = null;
    if (target) {
      setFlyToTarget({ lat: target.lat, lon: target.lon, zoom: 14, key: Date.now() });
      void handleWardClick(target.ward_id);
    }
  }, [heatmapData, handleWardClick]);



  // Heuristic Cost-Benefit calculations for the sandbox
  const costBenefits = useMemo(() => {
    if (!selectedWard) return null;
    const pop = selectedWard.population || 120000;

    // Economic costs (INR in Lakhs per day)
    const trafficCost = parseFloat((trafficReduction * 0.12).toFixed(2));
    const constructionCost = constructionHalt ? 6.5 : 0.0;
    const industrialCost = parseFloat((industrialRestriction * 0.28).toFixed(2));
    const totalCost = parseFloat((trafficCost + constructionCost + industrialCost).toFixed(2));

    // Health benefits based on simulated AQI drop
    const originalAqi = selectedWard.aqi || 150;
    const simulatedAqi = simulatedWards ? (simulatedWards[selectedWard.id] || originalAqi) : originalAqi;
    const aqiDrop = Math.max(0, originalAqi - simulatedAqi);

    // Estimate hospitalizations avoided: 1 hospitalization per day per 100K people per 20 AQI points drop
    const hospitalAvoided = parseFloat(((aqiDrop / 20) * (pop / 100000) * 1.25).toFixed(2));
    // Economic health savings: ₹1.8 Lakhs per hospitalization avoided (in hospital beds, loss of wages, drugs)
    const healthSavings = parseFloat((hospitalAvoided * 1.8).toFixed(2));

    // Net efficiency index (ROI)
    let roi = "0.0x";
    let roiColor = "text-gray-400";
    if (totalCost > 0) {
      const ratio = healthSavings / totalCost;
      roi = `${ratio.toFixed(1)}x`;
      if (ratio > 1.2) {
        roiColor = "text-emerald-400";
      } else if (ratio > 0.7) {
        roiColor = "text-yellow-400";
      } else {
        roiColor = "text-red-400";
      }
    }

    return {
      trafficCost,
      constructionCost,
      industrialCost,
      totalCost,
      hospitalAvoided,
      healthSavings,
      roi,
      roiColor,
      aqiDrop
    };
  }, [selectedWard, trafficReduction, constructionHalt, industrialRestriction, simulatedWards]);

  const hasActiveSimulation = trafficReduction > 0 || constructionHalt || industrialRestriction > 0 || isWindOverridden;

  const interventionSummary = useMemo(() => {
    if (!selectedWard || !costBenefits) return null;

    const actions: string[] = [];
    if (trafficReduction > 0) actions.push(`${trafficReduction}% traffic controls`);
    if (constructionHalt) actions.push("construction halt");
    if (industrialRestriction > 0) actions.push(`${industrialRestriction}% industrial restriction`);
    if (isWindOverridden) actions.push("wind-adjusted scenario");

    const recommendedAction =
      costBenefits.roi === "0.0x"
        ? "No action modeled"
        : costBenefits.aqiDrop >= 25
          ? "Activate emergency intervention package"
          : costBenefits.aqiDrop >= 10
            ? "Deploy targeted mitigation package"
            : "Use light-touch monitoring and enforcement";

    const outcomeTone =
      costBenefits.aqiDrop >= 25
        ? "text-emerald-400"
        : costBenefits.aqiDrop >= 10
          ? "text-yellow-400"
          : "text-gray-400";

    return {
      actions,
      recommendedAction,
      outcomeTone,
      projectedAQI: simulatedWards?.[selectedWard.id] ?? selectedWard.aqi ?? null,
    };
  }, [
    selectedWard,
    costBenefits,
    trafficReduction,
    constructionHalt,
    industrialRestriction,
    isWindOverridden,
    simulatedWards,
  ]);

  const activeScenarioId = useMemo(() => {
    const match = POLICY_SCENARIOS.find(
      (scenario) =>
        scenario.trafficReduction === trafficReduction &&
        scenario.constructionHalt === constructionHalt &&
        scenario.industrialRestriction === industrialRestriction
    );
    return match?.id ?? null;
  }, [trafficReduction, constructionHalt, industrialRestriction]);

  const committeeObjective = useMemo(() => {
    if (!hasActiveSimulation || !interventionSummary || !costBenefits) return "";
    return `Evaluate and formalize simulated policy package (${interventionSummary.actions.join(
      " + "
    )}) projected to cut AQI by ${costBenefits.aqiDrop.toFixed(1)} points and avoid ${
      costBenefits.hospitalAvoided
    } hospitalizations/day (ROI ${costBenefits.roi}).`;
  }, [hasActiveSimulation, interventionSummary, costBenefits]);

  const committeeTargetType = useMemo(() => {
    if (industrialRestriction >= trafficReduction && industrialRestriction > 0) {
      return "Industrial Restriction";
    }
    if (trafficReduction > 0) return "Traffic Restriction";
    if (constructionHalt) return "Construction Halt";
    return "Industrial Restriction";
  }, [industrialRestriction, trafficReduction, constructionHalt]);

  const cityLevel = getAQILevel(cityAvgAQI);

  const headerActions = (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <button
        onClick={loadBriefing}
        style={{ backgroundColor: "var(--accent-solid)", color: "var(--on-accent)" }}
        className="flex text-[11px] bg-accent-solid hover:bg-orange-400 text-on-accent font-semibold py-1 px-2.5 rounded-lg items-center gap-1 transition-all cursor-pointer shrink-0"
        title="AI Briefing"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">Briefing</span>
      </button>
      <button
        onClick={() => {
          setDiagnosticsOpen(!diagnosticsOpen);
          setBriefingOpen(false);
          setCalibrationOpen(false);
        }}
        title="Sensor Health"
        aria-label="Sensor Health"
        className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${diagnosticsOpen
          ? "bg-orange-500/15 border-orange-500/40 text-orange-500"
          : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-orange-500 hover:border-orange-500/40"
          }`}
      >
        <Activity className="w-3.5 h-3.5" />
      </button>
      <AlertNotificationSystem liveAQI={liveData} city={city} wsAlerts={wsAlerts} />
      <button
        onClick={loadData}
        className="p-1.5 rounded-lg bg-surface-elevated border border-border-subtle text-text-secondary hover:text-orange-500 hover:border-orange-500/40 transition-colors cursor-pointer shrink-0"
        title="Refresh data"
        aria-label="Refresh data"
      >
        <RefreshCw className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  return (
    <AppShell city={city} liveAQI={cityAvgAQI} headerActions={headerActions}>
      <div className="flex flex-col h-full bg-surface text-text-primary overflow-hidden">



        {/* ── Main Content ──────────────────────────────────────────────── */}
        <div className="flex flex-1 overflow-hidden relative">

          {/* ── Map (full width behind sidebar) ───────────────────────── */}
          <div className="flex-1 relative">
            {/* Scanning sweep animation overlay */}
            {scanning && (
              <div className="absolute inset-0 z-[500] pointer-events-none overflow-hidden rounded-none">
                <div className="w-full h-1 bg-gradient-to-r from-transparent via-orange-500 to-transparent shadow-[0_0_15px_#f97316] animate-scan" />
                <div className="absolute inset-0 bg-orange-500/5 animate-pulse" />
              </div>
            )}
            {error ? (
              <div className="flex items-center justify-center h-full w-full bg-surface/90 absolute inset-0 z-50 p-4">
                <div className="text-center p-6 border border-red-500/30 bg-surface-2 max-w-md rounded-2xl shadow-xl space-y-3">
                  <div className="w-10 h-10 rounded-full bg-red-500/15 text-red-500 flex items-center justify-center mx-auto">
                    <Activity className="w-5 h-5" />
                  </div>
                  <p className="text-text-primary font-semibold text-sm">{error}</p>
                  <p className="text-text-muted text-xs">Check your connection or retry fetching live station telemetry.</p>
                  <button
                    onClick={() => {
                      setError(null);
                      loadData();
                    }}
                    className="px-5 py-2 bg-accent-solid hover:bg-orange-400 text-on-accent font-bold text-xs rounded-lg transition-all cursor-pointer active:scale-[0.98]"
                  >
                    Retry
                  </button>
                </div>
              </div>
            ) : (
              <>
                <AetherMap
                  liveData={liveData}
                  heatmapData={simulatedHeatmapData}
                  onWardClick={handleWardClick}
                  selectedWardId={selectedWard?.id}
                  wardViewMode={wardViewMode}
                  city={city}
                  showWind={showWind}
                  windSpeed={windSpeed}
                  windDir={windDir}
                  showSatellite={showSatellite}
                  satelliteGrid={satelliteGrid}
                  showRoute={showRoute}
                  wardDetail={selectedWard}
                  citizenReports={citizenReports}
                  showCitizenReports={showCitizenReports}
                  onUpvoteReport={handleUpvoteReport}
                  commuteRoute={activeCommuteRoute}
                  showHotspots={showHotspots}
                  flyToTarget={flyToTarget}
                />
                {loading && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="absolute top-3 left-1/2 -translate-x-1/2 z-[800] flex items-center gap-2 rounded-full px-3.5 py-1.5 bg-surface-2/95 backdrop-blur-md border border-border-subtle shadow-md text-xs font-medium text-text-primary pointer-events-none"
                  >
                    <span className="w-3 h-3 border-2 border-orange-500 border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>{slowLoad ? "Waking up the server, this can take a few seconds…" : `Syncing ${city} telemetry…`}</span>
                  </div>
                )}
              </>
            )}

            {/* Unified Non-Overlapping Desktop HUD Row + Timeline Scrubber */}
            {!loading && (
              <>
                <div className="hidden md:flex absolute top-3 inset-x-3 z-[820] items-start justify-between gap-2 xl:gap-3 pointer-events-none">
                  {/* Left: Tactical Deck */}
                  <div className={`shrink-0 max-h-[calc(100vh-14.5rem)] overflow-y-auto pr-1 pointer-events-auto ${selectedWard ? "hidden xl:block" : ""}`}>
                    {!cleanCanvas && (
                      <MapLayersPanel
                        city={city}
                        minimized={controlsMinimized}
                        onToggleMinimize={() => setControlsMinimized(!controlsMinimized)}
                        wardViewMode={wardViewMode}
                        onChangeWardViewMode={setWardViewMode}
                        showWind={showWind}
                        onToggleWind={setShowWind}
                        windDir={windDir}
                        onChangeWindDir={(val) => {
                          setWindDir(val);
                          setIsWindOverridden(true);
                        }}
                        windSpeed={windSpeed}
                        onChangeWindSpeed={(val) => {
                          setWindSpeed(val);
                          setIsWindOverridden(true);
                        }}
                        isWindOverridden={isWindOverridden}
                        onResetWind={handleResetWind}
                        showCitizenReports={showCitizenReports}
                        onToggleCitizenReports={setShowCitizenReports}
                        showSatellite={showSatellite}
                        onToggleSatellite={setShowSatellite}
                        scanning={scanning}
                        onRunTelemetryScan={() => {
                          setScanning(true);
                          setShowDownlinkHUD(false);
                          setTimeout(() => {
                            setScanning(false);
                            setShowDownlinkHUD(true);
                          }, 2500);
                        }}
                        showRoute={showRoute}
                        onToggleRoute={setShowRoute}
                        hasSelectedWard={!!selectedWard}
                        showHotspots={showHotspots}
                        onToggleHotspots={setShowHotspots}
                        onOpenCommuteModal={() => setCommuteModalOpen(true)}
                        hasCommuteRoute={!!activeCommuteRoute}
                        onClearCommuteRoute={() => setActiveCommuteRoute(null)}
                        onToggleCalibration={() => {
                          setCalibrationOpen(!calibrationOpen);
                          setBriefingOpen(false);
                          setDiagnosticsOpen(false);
                        }}
                        isOfficerOrAbove={isOfficerOrAbove}
                        heatmapData={simulatedHeatmapData}
                        selectedWardId={selectedWard?.id ?? null}
                        onSelectWard={(ward) => {
                          setFlyToTarget({ lat: ward.lat, lon: ward.lon, zoom: 14, key: Date.now() });
                          void handleWardClick(ward.ward_id);
                        }}
                      />
                    )}
                  </div>

                  {/* Center: Spatial Copilot */}
                  <div className="flex-1 min-w-0 flex justify-center">
                    <SpatialCopilotBar
                      inline
                      city={city}
                      heatmapData={simulatedHeatmapData}
                      cityAvgAQI={
                        timelineOffset !== 0 || hasActiveSimulation
                          ? Math.round(
                              simulatedHeatmapData.reduce((s, w) => s + (w.aqi ?? 0), 0) /
                                Math.max(1, simulatedHeatmapData.length)
                            )
                          : cityAvgAQI
                      }
                      windSpeed={windSpeed}
                      windDir={windDir}
                      cleanCanvas={cleanCanvas}
                      onToggleCleanCanvas={() => {
                        setCleanCanvas((prev) => {
                          const next = !prev;
                          if (next) setSidebarOpen(false);
                          return next;
                        });
                      }}
                      onFlyToWard={(ward) => {
                        setFlyToTarget({ lat: ward.lat, lon: ward.lon, zoom: 14, key: Date.now() });
                        void handleWardClick(ward.ward_id);
                      }}
                      onToggleLayers={(patch) => {
                        if (typeof patch.showWind === "boolean") setShowWind(patch.showWind);
                        if (typeof patch.showHotspots === "boolean") setShowHotspots(patch.showHotspots);
                        if (typeof patch.showSatellite === "boolean") setShowSatellite(patch.showSatellite);
                        if (typeof patch.showCitizenReports === "boolean") setShowCitizenReports(patch.showCitizenReports);
                        if (typeof patch.showRoute === "boolean") setShowRoute(patch.showRoute);
                      }}
                      onJumpTimeline={(offsetHours) => setTimelineOffset(offsetHours)}
                      onOpenCommuteModal={() => setCommuteModalOpen(true)}
                      onOpenCommittee={selectedWard ? () => setCommitteeOpen(true) : undefined}
                    />
                  </div>

                  {/* Right: Telemetry Status + Policy Simulator */}
                  <div className="shrink-0 flex flex-col items-end gap-2">
                    <div className={`${selectedWard ? "hidden xl:flex" : "flex"} items-center gap-2 rounded-full px-3.5 py-1.5 bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border border-slate-900/12 dark:border-white/[0.14] shadow-xl text-[11px] font-mono text-slate-700 dark:text-[#CBD5E1] pointer-events-auto`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${usingMock ? "bg-amber-500" : "bg-emerald-500 animate-pulse"}`} />
                      {usingMock && (
                        <span className="text-amber-700 dark:text-amber-300 font-semibold">Demo data ·</span>
                      )}
                      <span>{liveData.length} stations · {heatmapData.length} wards</span>
                      {weatherData && (
                        <>
                          <span className="opacity-40">·</span>
                          <span>{weatherData.temp_c}°C</span>
                        </>
                      )}
                      {lastUpdated && (
                        <>
                          <span className="opacity-40">·</span>
                          <span className="text-slate-500 dark:text-[#9AA6B8]">
                            {lastUpdated.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </>
                      )}
                      {showDownlinkHUD && (
                        <>
                          <span className="opacity-40">·</span>
                          <span className="text-amber-500 font-semibold">S5P Downlink</span>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPolicyDrawerOpen((v) => !v)}
                      className={`pointer-events-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border shadow-xl text-xs font-bold transition-all cursor-pointer ${
                        policyDrawerOpen || hasActiveSimulation
                          ? "bg-gradient-to-r from-amber-400 to-orange-500 text-[#1A0F00] border-amber-300"
                          : "bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border-slate-900/12 dark:border-white/[0.14] text-slate-900 dark:text-white hover:border-amber-400/50"
                      }`}
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      <span>Policy Simulator</span>
                      {hasActiveSimulation && costBenefits && (
                        <span className="px-1.5 py-0.5 rounded-full bg-black/20 text-[10px] font-mono">
                          -{costBenefits.aqiDrop.toFixed(0)} AQI
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Mobile Policy Simulator Pill */}
                <button
                  type="button"
                  onClick={() => setPolicyDrawerOpen((v) => !v)}
                  className={`md:hidden absolute top-3 right-3 z-[820] flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-xl text-xs font-bold transition-all cursor-pointer pointer-events-auto ${
                    policyDrawerOpen || hasActiveSimulation
                      ? "bg-gradient-to-r from-amber-400 to-orange-500 text-[#1A0F00] border-amber-300"
                      : "bg-white/88 dark:bg-[#091020]/84 backdrop-blur-2xl border-slate-900/12 dark:border-white/[0.14] text-slate-900 dark:text-white"
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Policy Simulator</span>
                </button>

                <TimelineScrubber
                  currentOffset={timelineOffset}
                  onChangeOffset={setTimelineOffset}
                  city={city}
                  isMock={usingMock}
                  cityAvgAQI={cityAvgAQI}
                  forecastPoints={activeForecastPoints}
                />
              </>
            )}


            {/* AI Strategic Executive Briefing Modal */}
            <BriefingModal
              isOpen={briefingOpen}
              onClose={() => {
                setBriefingOpen(false);
                if (typeof window !== "undefined" && window.speechSynthesis) {
                  window.speechSynthesis.cancel();
                  setSpeaking(false);
                }
              }}
              briefingLoading={briefingLoading}
              briefingText={briefingText}
              speaking={speaking}
              onToggleSpeak={handleSpeak}
            />

            {/* Sensor Diagnostics Modal */}
            {diagnosticsOpen && (
              <div className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="relative bg-[var(--surface-2)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl p-4 w-full max-w-2xl max-h-[85vh] overflow-y-auto animate-slide-up">
                  <button
                    onClick={() => setDiagnosticsOpen(false)}
                    className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm z-50 cursor-pointer p-1"
                  >
                    ✕ Close
                  </button>
                  <SensorDiagnostics city={city} />
                </div>
              </div>
            )}

            {/* Multi-Agent Consensus Room Modal */}
            {selectedWard && (
              <AgentCommitteeModal
                isOpen={committeeOpen}
                onClose={() => setCommitteeOpen(false)}
                wardId={selectedWard.id}
                wardName={selectedWard.name}
                city={city}
                initialObjective={committeeObjective}
                initialTargetType={committeeTargetType}
              />
            )}

            {/* Satellite Calibration Modal */}
            {calibrationOpen && (
              <div className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="relative bg-[var(--surface-2)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl p-4 w-full max-w-2xl max-h-[85vh] overflow-y-auto animate-slide-up">
                  <button
                    onClick={() => setCalibrationOpen(false)}
                    className="absolute top-4 right-4 text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm z-50 cursor-pointer p-1"
                  >
                    ✕ Close
                  </button>
                  <SatelliteCalibration city={city} />
                </div>
              </div>
            )}


            {/* Live Policy Simulator Floating Drawer */}
            {!loading && (
              <PolicySimulatorDrawer
                  open={policyDrawerOpen}
                  onClose={() => setPolicyDrawerOpen(false)}
                  wardName={selectedWard?.name}
                  city={city}
                  trafficReduction={trafficReduction}
                  onChangeTrafficReduction={setTrafficReduction}
                  constructionHalt={constructionHalt}
                  onChangeConstructionHalt={setConstructionHalt}
                  industrialRestriction={industrialRestriction}
                  onChangeIndustrialRestriction={setIndustrialRestriction}
                  activeScenarioId={activeScenarioId}
                  onApplyScenario={applyDemoScenario}
                  onReset={resetPolicySimulation}
                  costBenefits={costBenefits}
                  projectedAQI={interventionSummary?.projectedAQI ?? null}
                  hasActiveSimulation={hasActiveSimulation}
                  simulating={simulating}
                  onConveneCommittee={() => {
                    if (selectedWard) {
                      setCommitteeOpen(true);
                    } else if (simulatedHeatmapData[0]) {
                      void handleWardClick(simulatedHeatmapData[0].ward_id);
                      setCommitteeOpen(true);
                    }
                  }}
                />
            )}

            {/* Mobile Layers Floating Pill (< 768px, anchored to map container) */}
            <button
              onClick={() => setMobileLayersOpen(true)}
              className="md:hidden absolute top-3 left-3 z-[850] flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface-2/95 backdrop-blur-md border border-border-subtle shadow-lg text-xs font-semibold text-text-primary cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5 text-orange-500" />
              <span>Layers</span>
            </button>

            {/* Mobile Layers Bottom Sheet */}
            <BottomSheet
              open={mobileLayersOpen}
              onClose={() => setMobileLayersOpen(false)}
              title="Map Layers & AQI Legend"
            >
              <div className="space-y-3">
                <MapLayersPanel
                  city={city}
                  minimized={false}
                  onToggleMinimize={() => { }}
                  wardViewMode={wardViewMode}
                  onChangeWardViewMode={setWardViewMode}
                  showWind={showWind}
                  onToggleWind={setShowWind}
                  windDir={windDir}
                  onChangeWindDir={(val) => {
                    setWindDir(val);
                    setIsWindOverridden(true);
                  }}
                  windSpeed={windSpeed}
                  onChangeWindSpeed={(val) => {
                    setWindSpeed(val);
                    setIsWindOverridden(true);
                  }}
                  isWindOverridden={isWindOverridden}
                  onResetWind={handleResetWind}
                  showCitizenReports={showCitizenReports}
                  onToggleCitizenReports={setShowCitizenReports}
                  showSatellite={showSatellite}
                  onToggleSatellite={setShowSatellite}
                  scanning={scanning}
                  onRunTelemetryScan={() => {
                    setMobileLayersOpen(false);
                    setScanning(true);
                    setShowDownlinkHUD(false);
                    setTimeout(() => {
                      setScanning(false);
                      setShowDownlinkHUD(true);
                    }, 2500);
                  }}
                  showRoute={showRoute}
                  onToggleRoute={setShowRoute}
                  hasSelectedWard={!!selectedWard}
                  showHotspots={showHotspots}
                  onToggleHotspots={setShowHotspots}
                  onOpenCommuteModal={() => {
                    setMobileLayersOpen(false);
                    setCommuteModalOpen(true);
                  }}
                  hasCommuteRoute={!!activeCommuteRoute}
                  onClearCommuteRoute={() => setActiveCommuteRoute(null)}
                  onToggleCalibration={() => {
                    setMobileLayersOpen(false);
                    setCalibrationOpen(!calibrationOpen);
                    setBriefingOpen(false);
                    setDiagnosticsOpen(false);
                  }}
                  heatmapData={simulatedHeatmapData}
                  selectedWardId={selectedWard?.id ?? null}
                  onSelectWard={(ward) => {
                    setMobileLayersOpen(false);
                    setFlyToTarget({ lat: ward.lat, lon: ward.lon, zoom: 14, key: Date.now() });
                    void handleWardClick(ward.ward_id);
                  }}
                  showLegend={false}
                />
                <div className="rounded-xl p-3 border border-border-subtle bg-surface-elevated text-[10px] text-text-secondary space-y-2">
                  <p className="font-bold text-[9px] uppercase tracking-wider text-orange-500">CPCB AQI Scale</p>
                  <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#00e400] flex-none" />0–50 Good</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#92d050] flex-none" />51–100 Satis.</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#ffff00] flex-none" />101–200 Mod.</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#ff7e00] flex-none" />201–300 Poor</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#ff0000] flex-none" />301–400 V.Poor</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#7e0023] flex-none" />401+ Severe</span>
                  </div>
                </div>
              </div>
            </BottomSheet>

            {/* Desktop Left Side Info Column handled cleanly inside top HUD flex row */}
          </div>

          {/* ── Intelligence Side Panel (Docked Desktop / Bottom Sheet Mobile) ── */}
          <WardIntelligenceDrawer
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            city={city}
            wardLoading={wardLoading}
            wardError={wardError}
            selectedWard={selectedWard}
            heatmapData={simulatedHeatmapData}
            liveData={liveData}
            onSelectWard={(wardId) => {
              const target = simulatedHeatmapData.find((w) => w.ward_id === wardId);
              if (target) {
                setFlyToTarget({ lat: target.lat, lon: target.lon, zoom: 14, key: Date.now() });
              }
              void handleWardClick(wardId);
            }}
            dataSources={dataSources}
            attribution={attribution}
            forecast={forecast}
            forecastAttribution={forecastAttribution}
            forecastMetadata={forecastMetadata}
            hasActiveSimulation={hasActiveSimulation}
            timelineOffset={timelineOffset}
            displayedWardAqi={
              selectedWard
                ? (simulatedHeatmapData.find((w) => w.ward_id === selectedWard.id)?.aqi ??
                  selectedWard.aqi)
                : null
            }
            costBenefits={costBenefits}
            interventionSummary={interventionSummary}
            onOpenPolicySimulator={() => setPolicyDrawerOpen(true)}
            onOpenCommittee={() => setCommitteeOpen(true)}
          />
        </div>

        {/* ── Bottom Ticker ─────────────────────────────────────────────── */}
        {tickerItems.length > 0 && (
          <div className="flex-none h-8 bg-surface-2/95 border-t border-border-subtle flex items-center overflow-hidden z-50">
            <div className="flex-none px-3 text-[10px] font-bold text-orange-500 uppercase tracking-wider border-r border-border-subtle mr-3 whitespace-nowrap">
              LIVE
            </div>
            <div className="ticker-container flex-1">
              <div className="ticker-content text-xs text-text-muted">
                {tickerItems.join("  ·  ")}  ·
                {tickerItems.join("  ·  ")}
              </div>
            </div>
          </div>
        )}

        {/* ── Emergency AQI Alert Banner ────────────────────────────────── */}
        {cityAvgAQI !== null && cityAvgAQI > 300 && (
          <div className="flex-none bg-red-900/90 border-t border-red-700/60 px-4 py-2 flex items-center gap-3 z-50 animate-slide-up">
            <span className="w-2.5 h-2.5 bg-red-400 rounded-full animate-ping flex-none" />
            <span className="text-red-200 text-xs font-bold uppercase tracking-wide flex-none">🚨 EMERGENCY ALERT</span>
            <span className="text-red-300 text-xs">
              {city} AQI has reached <span className="font-black text-red-100">{cityAvgAQI}</span> — {cityLevel.label}.
              Vulnerable populations at severe health risk. Activate emergency protocols immediately.
            </span>
            <Link href="/enforcement" className="ml-auto flex-none px-3 py-1 bg-red-600 hover:bg-red-500 text-white text-xs font-bold rounded-lg transition-colors">
              Deploy Response →
            </Link>
          </div>
        )}
        {/* Clean-Air Commute Navigator Modal */}
        <CleanAirRouteModal
          isOpen={commuteModalOpen}
          onClose={() => setCommuteModalOpen(false)}
          city={city}
          onApplyRouteToMap={(waypoints, color) => {
            setActiveCommuteRoute({ waypoints, color });
          }}
        />
      </div>
    </AppShell>
  );
}

