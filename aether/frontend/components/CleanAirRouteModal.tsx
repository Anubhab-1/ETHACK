"use client";

import { useState, useEffect, useMemo } from "react";
import { X, Navigation, ShieldCheck, Clock, ArrowRight, HeartPulse, Sparkles, CheckCircle2, MapPin, ArrowLeftRight, LocateFixed } from "lucide-react";
import { api, CleanRouteLeg, HeatmapPoint } from "@/lib/api";

interface CleanAirRouteModalProps {
  isOpen: boolean;
  onClose: () => void;
  city: string;
  onApplyRouteToMap?: (waypoints: Array<[number, number]>, color: string) => void;
}

interface CommutePreset {
  id: string;
  name: string;
  origin: string;
  destination: string;
  fastestRoute: {
    durationMins: number;
    distanceKm: number;
    avgAqi: number;
    inhaledDoseUg: number;
    via: string;
    waypoints?: Array<[number, number]>;
  };
  cleanRoute: {
    durationMins: number;
    distanceKm: number;
    avgAqi: number;
    inhaledDoseUg: number;
    via: string;
    waypoints: Array<[number, number]>;
  };
}

const PRESETS: Record<string, CommutePreset[]> = {
  Kolkata: [
    {
      id: "kol-1",
      name: "Commuter Pulse: Howrah to Salt Lake Sec V",
      origin: "Howrah Railway Terminus",
      destination: "Salt Lake Sector V (IT Hub)",
      fastestRoute: {
        durationMins: 32,
        distanceKm: 14.2,
        avgAqi: 238,
        inhaledDoseUg: 92.4,
        via: "Maa Flyover & EM Bypass (High Congestion / Diesel Exhaust)",
      },
      cleanRoute: {
        durationMins: 39,
        distanceKm: 15.6,
        avgAqi: 134,
        inhaledDoseUg: 51.2,
        via: "Belgachia Green Belt & Salt Lake Ring (Tree-buffered Corridor)",
        waypoints: [
          [22.5839, 88.3426],
          [22.6012, 88.3754],
          [22.5867, 88.4123],
          [22.5726, 88.4319],
        ],
      },
    },
    {
      id: "kol-2",
      name: "South-North Transit: Jadavpur to Airport",
      origin: "Jadavpur University Central Gate",
      destination: "Netaji Subhash Chandra Bose Int'l Airport",
      fastestRoute: {
        durationMins: 45,
        distanceKm: 22.8,
        avgAqi: 265,
        inhaledDoseUg: 118.5,
        via: "EM Bypass Major Arterial (Heavy Construction Dust Corridor)",
      },
      cleanRoute: {
        durationMins: 52,
        distanceKm: 24.1,
        avgAqi: 158,
        inhaledDoseUg: 72.8,
        via: "East Kolkata Wetlands Peripheral Highway (Wetland Air Buffer)",
        waypoints: [
          [22.4988, 88.3718],
          [22.5350, 88.4200],
          [22.5950, 88.4450],
          [22.6547, 88.4467],
        ],
      },
    },
  ],
  Delhi: [
    {
      id: "del-1",
      name: "Capital Cross: Connaught Place to Noida Sec 62",
      origin: "Connaught Place (Inner Circle)",
      destination: "Noida Electronic City",
      fastestRoute: {
        durationMins: 38,
        distanceKm: 18.5,
        avgAqi: 342,
        inhaledDoseUg: 164.2,
        via: "Vikas Marg & Delhi-Meerut Expressway (Severe Truck Exhaust)",
      },
      cleanRoute: {
        durationMins: 46,
        distanceKm: 20.2,
        avgAqi: 198,
        inhaledDoseUg: 96.0,
        via: "Yamuna Biodiversity Park Buffer & DND Green Corridor",
        waypoints: [
          [28.6315, 77.2167],
          [28.6010, 77.2650],
          [28.6180, 77.3400],
          [28.6280, 77.3750],
        ],
      },
    },
  ],
  Mumbai: [
    {
      id: "mum-1",
      name: "Western Corridor: Andheri to BKC",
      origin: "Andheri West Station",
      destination: "Bandra Kurla Complex",
      fastestRoute: {
        durationMins: 28,
        distanceKm: 11.4,
        avgAqi: 195,
        inhaledDoseUg: 68.0,
        via: "Western Express Highway (High Density Traffic Exhaust)",
      },
      cleanRoute: {
        durationMins: 34,
        distanceKm: 12.8,
        avgAqi: 118,
        inhaledDoseUg: 41.5,
        via: "Sea Breeze Coastal Link & Bandra Reclamation Buffer",
        waypoints: [
          [19.1197, 72.8468],
          [19.0850, 72.8310],
          [19.0550, 72.8390],
          [19.0688, 72.8704],
        ],
      },
    },
  ],
};

export function CleanAirRouteModal({
  isOpen,
  onClose,
  city,
  onApplyRouteToMap,
}: CleanAirRouteModalProps) {
  const cityPresets = PRESETS[city] || PRESETS.Kolkata;
  const [routeInputMode, setRouteInputMode] = useState<"custom" | "presets">("custom");
  const [selectedPreset, setSelectedPreset] = useState<CommutePreset>(cityPresets[0]);
  const [activeMode, setActiveMode] = useState<"clean" | "fastest">("clean");

  // Custom Origin -> Destination state
  const [cityWards, setCityWards] = useState<HeatmapPoint[]>([]);
  const [originWardId, setOriginWardId] = useState<number | "gps" | "">("");
  const [destWardId, setDestWardId] = useState<number | "">("");
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);

  const [liveRouteData, setLiveRouteData] = useState<{
    source: string;
    fastest: CleanRouteLeg;
    clean: CleanRouteLeg;
  } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPreset((PRESETS[city] || PRESETS.Kolkata)[0]);
    setOriginWardId("");
    setDestWardId("");
    setGpsCoords(null);
    setGpsStatus(null);
    setLiveRouteData(null);
    setRouteError(null);
  }, [city]);

  // Load city wards for Origin -> Destination picker
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    api.heatmap(city)
      .then((wards) => {
        if (!active) return;
        const sorted = [...wards].sort((a, b) => a.ward_name.localeCompare(b.ward_name));
        setCityWards(sorted);
        if (sorted.length >= 2) {
          setOriginWardId((prev) => (prev === "" ? sorted[0].ward_id : prev));
          setDestWardId((prev) => (prev === "" ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length / 2))].ward_id : prev));
        }
      })
      .catch(() => {
        if (active) setCityWards([]);
      });
    return () => { active = false; };
  }, [isOpen, city]);

  const resolvedEndpoints = useMemo(() => {
    if (routeInputMode === "presets") {
      const pts = selectedPreset.cleanRoute.waypoints;
      if (!pts || pts.length < 2) return null;
      return {
        oLat: pts[0][0],
        oLon: pts[0][1],
        dLat: pts[pts.length - 1][0],
        dLon: pts[pts.length - 1][1],
      };
    }
    let oLat: number | null = null;
    let oLon: number | null = null;
    if (originWardId === "gps" && gpsCoords) {
      oLat = gpsCoords.lat;
      oLon = gpsCoords.lon;
    } else if (typeof originWardId === "number") {
      const ow = cityWards.find((w) => w.ward_id === originWardId);
      if (ow) {
        oLat = ow.lat;
        oLon = ow.lon;
      }
    }
    const dw = typeof destWardId === "number" ? cityWards.find((w) => w.ward_id === destWardId) : null;
    if (oLat === null || oLon === null || !dw) return null;
    if (Math.abs(oLat - dw.lat) < 0.0005 && Math.abs(oLon - dw.lon) < 0.0005) return null;
    return { oLat, oLon, dLat: dw.lat, dLon: dw.lon };
  }, [routeInputMode, selectedPreset, originWardId, destWardId, gpsCoords, cityWards]);

  useEffect(() => {
    if (!isOpen || !resolvedEndpoints) return;
    const { oLat, oLon, dLat, dLon } = resolvedEndpoints;
    let active = true;
    setRouteLoading(true);
    setLiveRouteData(null);
    setRouteError(null);
    api.getCleanRoute(city, oLat, oLon, dLat, dLon)
      .then((res) => {
        if (!active) return;
        if (res.source === "osrm_live" && res.fastest_route && res.clean_route) {
          setLiveRouteData({
            source: res.source,
            fastest: res.fastest_route,
            clean: res.clean_route,
          });
        } else {
          setRouteError("Live OSRM street routing unavailable — showing baseline corridor estimate.");
        }
      })
      .catch(() => {
        if (active) setRouteError("Live OSRM street routing failed — showing baseline corridor estimate.");
      })
      .finally(() => {
        if (active) setRouteLoading(false);
      });
    return () => { active = false; };
  }, [isOpen, city, resolvedEndpoints]);

  const handleUseMyLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("Geolocation unavailable in this browser.");
      return;
    }
    setGpsStatus("Locating...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({ lat: pos.coords.latitude, lon: pos.coords.longitude });
        setOriginWardId("gps");
        setGpsStatus("Using your GPS location");
      },
      () => {
        setGpsStatus("Location permission denied.");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleSwapEndpoints = () => {
    if (originWardId === "gps" || originWardId === "" || destWardId === "") return;
    const prevOrigin = originWardId;
    setOriginWardId(destWardId);
    setDestWardId(prevOrigin);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeClean = liveRouteData?.clean || selectedPreset.cleanRoute;
  const activeFastest = liveRouteData?.fastest || selectedPreset.fastestRoute;

  const reductionPct = activeFastest.inhaledDoseUg > 0
    ? Math.max(0, Math.round(((activeFastest.inhaledDoseUg - activeClean.inhaledDoseUg) / activeFastest.inhaledDoseUg) * 100))
    : 0;

  const extraMinutes = Math.max(0, activeClean.durationMins - activeFastest.durationMins);

  return (
    <div
      className="fixed inset-0 z-[1200] bg-slate-950/60 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="bg-[var(--surface-2)] border border-[var(--border-subtle)] rounded-2xl w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[88vh] animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[var(--border-subtle)] flex items-start sm:items-center justify-between gap-3 bg-gradient-to-r from-emerald-500/10 via-transparent to-orange-500/10">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
              <Navigation className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight">Clean-Air Commute Navigator</h2>
                <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold border border-emerald-500/30 whitespace-nowrap">
                  AI Exposure Routing
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Minimizes particulate inhalation dose (PM2.5 & NO₂) using real-time micro-climate dispersion
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Mode Tabs: Custom Origin->Destination vs Popular Corridors */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex p-1 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] text-xs">
              <button
                type="button"
                onClick={() => setRouteInputMode("custom")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  routeInputMode === "custom"
                    ? "bg-emerald-500 text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Custom Origin → Destination
              </button>
              <button
                type="button"
                onClick={() => setRouteInputMode("presets")}
                className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                  routeInputMode === "presets"
                    ? "bg-emerald-500 text-white shadow-sm"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Popular Corridors ({city})
              </button>
            </div>
            {routeLoading && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono animate-pulse">
                Calculating OSRM street routes...
              </span>
            )}
          </div>

          {routeInputMode === "custom" ? (
            <div className="p-3.5 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-subtle)] space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-2.5 items-end">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="clean-route-origin" className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1">
                      <MapPin className="w-3 h-3 text-emerald-500" /> Origin
                    </label>
                    <button
                      type="button"
                      onClick={handleUseMyLocation}
                      className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <LocateFixed className="w-3 h-3" /> Use GPS
                    </button>
                  </div>
                  <select
                    id="clean-route-origin"
                    value={originWardId}
                    onChange={(e) => {
                      const v = e.target.value;
                      setOriginWardId(v === "gps" ? "gps" : v ? Number(v) : "");
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs text-[var(--text-primary)]"
                  >
                    {gpsCoords && <option value="gps">My Current GPS Location</option>}
                    {cityWards.map((w) => (
                      <option key={w.ward_id} value={w.ward_id}>
                        {w.ward_name} {w.aqi != null ? `(AQI ${Math.round(w.aqi)})` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleSwapEndpoints}
                  disabled={originWardId === "gps" || !originWardId || !destWardId}
                  title="Swap origin and destination"
                  aria-label="Swap origin and destination"
                  className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40 cursor-pointer self-center md:self-end"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>

                <div>
                  <label htmlFor="clean-route-dest" className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1 mb-1">
                    <Navigation className="w-3 h-3 text-orange-500" /> Destination
                  </label>
                  <select
                    id="clean-route-dest"
                    value={destWardId}
                    onChange={(e) => setDestWardId(e.target.value ? Number(e.target.value) : "")}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-2)] text-xs text-[var(--text-primary)]"
                  >
                    {cityWards.map((w) => (
                      <option key={w.ward_id} value={w.ward_id}>
                        {w.ward_name} {w.aqi != null ? `(AQI ${Math.round(w.aqi)})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {gpsStatus && (
                <p className="text-[10px] text-[var(--text-muted)]">{gpsStatus}</p>
              )}
            </div>
          ) : (
            <div>
              <label className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider block mb-2">
                Select City Transit Corridor ({city})
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {cityPresets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => setSelectedPreset(preset)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      selectedPreset.id === preset.id
                        ? "bg-orange-500/10 border-orange-500/40 text-[var(--text-primary)] shadow-lg"
                        : "bg-[var(--surface-elevated)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-hover)]"
                    }`}
                  >
                    <p className="text-xs font-semibold text-[var(--text-primary)] mb-1">{preset.name}</p>
                    <p className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 truncate">
                      <span>{preset.origin}</span>
                      <ArrowRight className="w-3 h-3 text-orange-500 dark:text-orange-400 shrink-0" />
                      <span>{preset.destination}</span>
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Comparison Cards */}
          {routeError && (
            <div role="status" className="p-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300">
              {routeError}
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Clean Air Route */}
            <div
              onClick={() => setActiveMode("clean")}
              className={`p-4 rounded-xl border relative cursor-pointer transition-all ${
                activeMode === "clean"
                  ? "bg-emerald-500/10 dark:bg-emerald-950/20 border-emerald-500/50 shadow-xl shadow-emerald-500/10 ring-1 ring-emerald-500/40"
                  : "bg-[var(--surface-elevated)] border-[var(--border-subtle)] opacity-75 hover:opacity-100"
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
                    Recommended: Green Corridor
                  </span>
                </div>
                {activeMode === "clean" && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
              </div>

              <div className="space-y-3">
                <div>
                  <div className="text-2xl font-black text-[var(--text-primary)] flex items-baseline gap-2 font-mono">
                    {activeClean.durationMins} <span className="text-xs font-sans text-[var(--text-muted)]">mins</span>
                    <span className="text-xs text-amber-600 dark:text-amber-400 font-mono font-normal">
                      (+{extraMinutes} mins trade-off)
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{activeClean.via}</p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="bg-slate-900/5 dark:bg-white/5 p-2 rounded-lg">
                    <p className="text-[10px] text-[var(--text-muted)] uppercase">Avg Exposure AQI</p>
                    <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                      {activeClean.avgAqi} AQI
                    </p>
                  </div>
                  <div className="bg-slate-900/5 dark:bg-white/5 p-2 rounded-lg">
                    <p className="text-[10px] text-[var(--text-muted)] uppercase">Inhaled PM2.5</p>
                    <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 font-mono">
                      {activeClean.inhaledDoseUg} µg
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Fastest Route */}
            <div
              onClick={() => setActiveMode("fastest")}
              className={`p-4 rounded-xl border relative cursor-pointer transition-all ${
                activeMode === "fastest"
                  ? "bg-rose-500/10 dark:bg-rose-950/20 border-rose-500/50 shadow-xl shadow-rose-500/10 ring-1 ring-rose-500/40"
                  : "bg-[var(--surface-elevated)] border-[var(--border-subtle)] opacity-75 hover:opacity-100"
              }`}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span className="text-xs font-bold text-rose-700 dark:text-rose-400 uppercase tracking-wider">
                    Fastest Arterial Highway
                  </span>
                </div>
                {activeMode === "fastest" && <CheckCircle2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
              </div>

              <div className="space-y-3">
                <div>
                  <div className="text-2xl font-black text-[var(--text-primary)] flex items-baseline gap-2 font-mono">
                    {activeFastest.durationMins} <span className="text-xs font-sans text-[var(--text-muted)]">mins</span>
                    <span className="text-xs text-rose-600 dark:text-rose-400 font-mono font-normal">
                      High Pollution Corridor
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{activeFastest.via}</p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <div className="bg-slate-900/5 dark:bg-white/5 p-2 rounded-lg">
                    <p className="text-[10px] text-[var(--text-muted)] uppercase">Avg Exposure AQI</p>
                    <p className="text-sm font-bold text-rose-700 dark:text-rose-400 font-mono">
                      {activeFastest.avgAqi} AQI
                    </p>
                  </div>
                  <div className="bg-slate-900/5 dark:bg-white/5 p-2 rounded-lg">
                    <p className="text-[10px] text-[var(--text-muted)] uppercase">Inhaled PM2.5</p>
                    <p className="text-sm font-bold text-rose-700 dark:text-rose-400 font-mono">
                      {activeFastest.inhaledDoseUg} µg
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Biological & Pulmonary Health Impact Banner */}
          <div className="p-4 rounded-xl bg-gradient-to-r from-emerald-500/10 to-transparent border border-emerald-500/25 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                <HeartPulse className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Lung Protection Dividend: -{reductionPct}% Inhaled Fine Particulates
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Choosing the green corridor avoids {Math.max(0, activeFastest.inhaledDoseUg - activeClean.inhaledDoseUg).toFixed(1)} µg of alveolar toxic deposition for just {extraMinutes} extra minutes of travel time.
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-block px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-mono text-xs font-bold shrink-0">
              {routeLoading ? "OSRM Syncing..." : liveRouteData ? "OSRM Live Route" : "Health Optimal"}
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-muted)] font-mono">
            Mode: <span className="text-[var(--text-primary)] font-bold">{activeMode === "clean" ? "Green Corridor" : "Fastest Route"}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-slate-900/5 dark:bg-white/5 hover:bg-slate-900/10 dark:hover:bg-white/10 text-[var(--text-secondary)] text-xs font-medium transition-colors cursor-pointer"
            >
              Dismiss
            </button>
            <button
              onClick={() => {
                if (onApplyRouteToMap) {
                  const chosenWaypoints =
                    activeMode === "clean"
                      ? activeClean.waypoints
                      : activeFastest.waypoints || activeClean.waypoints;
                  onApplyRouteToMap(
                    chosenWaypoints,
                    activeMode === "clean" ? "#10b981" : "#f43f5e"
                  );
                }
                onClose();
              }}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-lg shadow-emerald-500/20 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Project Route on Live Map</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
