"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowRight, Compass, Globe, MapPin, Search, Sparkles, Wind, X } from "lucide-react";
import { api, AnywhereAqiResponse, LandingForecastPoint, LandingSummaryResponse } from "@/lib/api";
import { AnimatedNumber } from "@/components/MotionPrimitives";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicFooter } from "@/components/PublicFooter";
import { AtmosphericBackdrop, getCityScene } from "@/components/AtmosphericBackdrop";
import { ActivitySafetyStrip } from "@/components/ActivitySafetyStrip";

const CITIES = ["Kolkata", "Delhi", "Mumbai"] as const;

interface BandStyle {
  label: string;
  glow: string;
  lightText: string;
  darkText: string;
}

function getBandStyle(aqi: number | null): BandStyle {
  if (aqi === null) {
    return { label: "Calibrating", glow: "#9AA6B8", lightText: "#475569", darkText: "#B6C0D0" };
  }
  if (aqi <= 50) {
    return { label: "Good", glow: "#22C55E", lightText: "#15803D", darkText: "#4ADE80" };
  }
  if (aqi <= 100) {
    return { label: "Satisfactory", glow: "#84CC16", lightText: "#3F6212", darkText: "#A3E635" };
  }
  if (aqi <= 200) {
    return { label: "Moderate", glow: "#FBBF24", lightText: "#92400E", darkText: "#FACC15" };
  }
  if (aqi <= 300) {
    return { label: "Poor", glow: "#F97316", lightText: "#C2410C", darkText: "#FB923C" };
  }
  if (aqi <= 400) {
    return { label: "Very Poor", glow: "#EF4444", lightText: "#B91C1C", darkText: "#F87171" };
  }
  return { label: "Severe", glow: "#9F1239", lightText: "#9F1239", darkText: "#FB7185" };
}

function formatUpdatedStatus(iso?: string): { text: string; delayed: boolean } {
  if (!iso) return { text: "Timestamp unavailable", delayed: true };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return { text: "Timestamp unavailable", delayed: true };
  const diffMin = Math.max(0, Math.round((Date.now() - dt.getTime()) / 60000));
  const delayed = diffMin > 120;
  const formatted = dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
  return {
    text: `Updated ${formatted}`,
    delayed,
  };
}

function buildSplinePath(points: Array<{ x: number; y: number }>): { line: string; area: string } {
  if (points.length === 0) return { line: "", area: "" };
  if (points.length === 1) {
    const p = points[0];
    return {
      line: `M ${p.x} ${p.y}`,
      area: `M ${p.x} ${p.y} L ${p.x} 84 Z`,
    };
  }
  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  const first = points[0];
  const area = `${line} L ${last.x.toFixed(1)} 88 L ${first.x.toFixed(1)} 88 Z`;
  return { line, area };
}

const CPCB_SEGMENTS = [
  { label: "0–50", color: "#22C55E" },
  { label: "51–100", color: "#84CC16" },
  { label: "101–200", color: "#FBBF24" },
  { label: "201–300", color: "#F97316" },
  { label: "301–400", color: "#EF4444" },
  { label: "401–500", color: "#9F1239" },
];

export function LandingClient({ initialSummary = null }: { initialSummary?: LandingSummaryResponse | null }) {
  const router = useRouter();
  const [activeCity, setActiveCity] = useState<string>("Kolkata");
  const [summary, setSummary] = useState<LandingSummaryResponse | null>(initialSummary);
  const [loading, setLoading] = useState(initialSummary === null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [recentSearches, setRecentSearches] = useState<Array<{ city: string; ward_id: number; ward_name: string }>>([]);
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [anywhereResult, setAnywhereResult] = useState<AnywhereAqiResponse | null>(null);
  const [anywhereLoading, setAnywhereLoading] = useState(false);
  const [anywhereError, setAnywhereError] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const syncTheme = () => {
      const attr = document.documentElement.getAttribute("data-theme");
      const hasDarkClass = document.documentElement.classList.contains("dark");
      setIsDark(attr === "dark" || (attr !== "light" && hasDarkClass));
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("aether_recent_wards_v1");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setRecentSearches(parsed.slice(0, 4));
      }
    } catch {}
  }, []);

  const saveRecentWard = (city: string, ward: { ward_id: number; ward_name: string }) => {
    try {
      const next = [
        { city, ward_id: ward.ward_id, ward_name: ward.ward_name },
        ...recentSearches.filter((r) => !(r.city === city && r.ward_id === ward.ward_id)),
      ].slice(0, 4);
      setRecentSearches(next);
      window.localStorage.setItem("aether_recent_wards_v1", JSON.stringify(next));
    } catch {}
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!initialSummary) setLoading(true);
      try {
        const data = await api.landingSummary();
        if (active) setSummary(data);
      } catch {
        // Initial summary remains visible when a refresh fails.
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    const interval = window.setInterval(load, 60000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [initialSummary]);

  const activeSummary = summary?.cities[activeCity] ?? null;
  const activeScene = getCityScene(activeCity);
  const usingMock =
    activeSummary?.provenance === "unavailable" ||
    Boolean(activeSummary?.forecast_outlook?.some((f) => f.source === "fallback"));
  const activeWards = useMemo(() => activeSummary?.search_wards ?? [], [activeSummary]);
  const activeAvg = activeSummary?.avg_aqi ?? null;
  const band = getBandStyle(activeAvg);
  const bandTextColor = isDark ? band.darkText : band.lightText;

  const adviceText = useMemo(() => {
    if (activeAvg === null) return "Checking live air quality readings for your city.";
    if (activeAvg <= 50) return "General population: normal outdoor activity is usually suitable. Sensitive groups may continue regular activity with normal precautions.";
    if (activeAvg <= 100) return "Sensitive groups may consider shorter or lighter outdoor activity. The general population can normally continue activities as usual.";
    if (activeAvg <= 200) return "Sensitive groups should reduce prolonged or strenuous outdoor activity. Others may continue, with awareness of local conditions.";
    if (activeAvg <= 300) return "Avoid prolonged outdoor exertion when possible. Children, older adults, and people with heart or lung conditions should remain cautious.";
    if (activeAvg <= 400) return "Limit outdoor activity and consider a well-fitting respirator when exposure is unavoidable. Sensitive and vulnerable groups should remain indoors.";
    return "Avoid outdoor exertion and keep vulnerable people indoors with filtered air where possible.";
  }, [activeAvg]);

  const latestMeasuredAt = activeSummary?.measured_at ?? undefined;
  const updatedMeta = formatUpdatedStatus(latestMeasuredAt);

  const topWard = activeSummary?.peak_ward ?? null;
  const cleanestWard = activeSummary?.cleanest_ward ?? null;

  const stationRange = useMemo(() => {
    if (!activeSummary) return null;
    const spread = activeWards.map((ward) => ward.aqi).filter((aqi) => Number.isFinite(aqi));
    if (spread.length === 0) return null;
    return {
      count: activeSummary.measured_station_count,
      min: Math.min(...spread),
      max: Math.max(...spread),
    };
  }, [activeSummary, activeWards]);

  const cityCards = useMemo(() => {
    return CITIES.map((city) => ({
      city,
      aqi: summary?.cities[city]?.avg_aqi ?? null,
      stations: summary?.cities[city]?.measured_station_count ?? 0,
      scene: getCityScene(city),
    }));
  }, [summary]);

  const matchingWards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const primary = activeWards
      .filter((w) => w.ward_name.toLowerCase().includes(q) || String(w.ward_no) === q || `#${w.ward_no}` === q)
      .map((w) => ({ city: activeCity, ward: w }));
    if (primary.length >= 5) return primary.slice(0, 6);

    const others = CITIES.filter((c) => c !== activeCity).flatMap((c) =>
      (summary?.cities[c]?.search_wards ?? [])
        .filter((w) => w.ward_name.toLowerCase().includes(q) || String(w.ward_no) === q)
        .map((w) => ({ city: c, ward: w }))
    );
    return [...primary, ...others].slice(0, 6);
  }, [searchQuery, activeWards, activeCity, summary]);

  const markerPct = useMemo(() => {
    if (activeAvg === null) return 0;
    const v = Math.min(500, Math.max(0, activeAvg));
    if (v <= 50) return Math.max(2, (v / 50) * (100 / 6));
    if (v <= 100) return 100 / 6 + ((v - 50) / 50) * (100 / 6);
    if (v <= 200) return 200 / 6 + ((v - 100) / 100) * (100 / 6);
    if (v <= 300) return 300 / 6 + ((v - 200) / 100) * (100 / 6);
    if (v <= 400) return 400 / 6 + ((v - 300) / 100) * (100 / 6);
    return Math.min(98, 500 / 6 + ((v - 400) / 100) * (100 / 6));
  }, [activeAvg]);

  const splineData = useMemo(() => {
    const outlook = activeSummary?.forecast_outlook ?? [];
    const series: Array<{ label: string; aqi: number; horizon: number }> = [];
    if (activeAvg !== null) {
      series.push({ label: "Now", aqi: activeAvg, horizon: 0 });
    }
    for (const point of outlook) {
      series.push({ label: `+${point.horizon_hours}h`, aqi: point.avg_aqi, horizon: point.horizon_hours });
    }
    if (series.length < 2) return null;

    const values = series.map((s) => s.aqi);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = Math.max(25, max - min);

    const coords = series.map((item, idx) => {
      const x = series.length === 1 ? 150 : 12 + (idx / (series.length - 1)) * 276;
      const normalized = (item.aqi - min) / span;
      const y = 70 - normalized * 52;
      return { ...item, x, y };
    });

    const paths = buildSplinePath(coords);
    return { coords, ...paths };
  }, [activeAvg, activeSummary]);

  const horizonTiles = useMemo(() => {
    const items: Array<{ key: string; label: string; aqi: number; isCurrent?: boolean; isCleanest?: boolean }> = [];
    if (activeAvg !== null) {
      items.push({ key: "now", label: "Now", aqi: activeAvg, isCurrent: true });
    }
    const cleanestHorizon = activeSummary?.cleanest_window?.horizon_hours ?? null;
    for (const pt of (activeSummary?.forecast_outlook ?? []) as LandingForecastPoint[]) {
      items.push({
        key: `h-${pt.horizon_hours}`,
        label: `+${pt.horizon_hours}h`,
        aqi: pt.avg_aqi,
        isCleanest: cleanestHorizon !== null && pt.horizon_hours === cleanestHorizon,
      });
    }
    return items.slice(0, 7);
  }, [activeAvg, activeSummary]);

  const lookupAnywhere = async (params: { q?: string; lat?: number; lon?: number; label?: string }) => {
    setAnywhereLoading(true);
    setAnywhereError(null);
    setShowSuggestions(false);
    try {
      const res = await api.anywhereAqi(params);
      setAnywhereResult(res);
    } catch (err) {
      setAnywhereResult(null);
      setAnywhereError(
        err instanceof Error ? err.message : "Could not load live air quality for that location."
      );
    } finally {
      setAnywhereLoading(false);
    }
  };

  const handleUseLocation = () => {
    setLocationStatus("Requesting your location to match the nearest ward...");
    if (!navigator.geolocation) {
      setLocationStatus("Location is not supported by this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const allCandidates = CITIES.flatMap((c) =>
          (summary?.cities[c]?.search_wards ?? []).map((ward) => ({ city: c, ward }))
        );
        const nearest = allCandidates.reduce((best, entry) => {
          if (entry.ward.lat === undefined || entry.ward.lon === undefined) return best;
          const dLatKm = (entry.ward.lat - position.coords.latitude) * 111;
          const dLonKm =
            (entry.ward.lon - position.coords.longitude) *
            111 *
            Math.cos((position.coords.latitude * Math.PI) / 180);
          const distKm = Math.hypot(dLatKm, dLonKm);
          return !best || distKm < best.distKm ? { ...entry, distKm } : best;
        }, null as null | { city: string; ward: typeof allCandidates[number]["ward"]; distKm: number });
        if (!nearest || nearest.distKm > 80) {
          setLocationStatus("Outside local ward grid — fetching global Copernicus CAMS air quality for your GPS...");
          void lookupAnywhere({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            label: "Your GPS location",
          });
          return;
        }
        setActiveCity(nearest.city);
        saveRecentWard(nearest.city, nearest.ward);
        setLocationStatus(`Nearest ward: ${nearest.ward.ward_name} (${nearest.city})`);
        router.push(`/dashboard?city=${encodeURIComponent(nearest.city)}&ward_id=${nearest.ward.ward_id}`);
      },
      (error) => {
        setLocationStatus(
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied."
            : "Your location could not be determined."
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  const smokedCardClass = isDark
    ? "rounded-[24px] border border-white/[0.13] bg-[#091020]/68 backdrop-blur-2xl shadow-[0_24px_64px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.08)]"
    : "rounded-[24px] border border-slate-900/10 bg-white/80 backdrop-blur-2xl shadow-[0_20px_54px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.8)]";

  return (
    <div
      className={`relative min-h-screen overflow-hidden font-sans flex flex-col transition-colors duration-500 ${
        isDark ? "bg-[#050914] text-white" : "bg-[#EBF1F8] text-slate-900"
      }`}
    >
      <AtmosphericBackdrop
        city={activeCity}
        aqi={activeAvg}
        windSpeed={activeSummary?.wind_speed ?? null}
        color={band.glow}
        isDark={isDark}
        variant="hero"
      />
      <PublicHeader />

      <main className="relative z-10 flex-1">
        {/* ── Scenic 3D Hero Section ───────────────────────────────── */}
        <section className="relative max-w-[1240px] mx-auto px-4 sm:px-8 pt-6 pb-8 md:pt-12 md:pb-12">
          {/* Desktop Floating Scene Switcher on Far Right Edge (Inspired by scenic UI) */}
          <div className="hidden xl:flex flex-col gap-2.5 absolute right-2 top-16 z-20" aria-label="Atmospheric city horizon selector">
            {cityCards.map((item) => {
              const selected = item.city === activeCity;
              const cBand = getBandStyle(item.aqi);
              return (
                <button
                  key={item.city}
                  type="button"
                  onClick={() => {
                    setActiveCity(item.city);
                    setSearchQuery("");
                  }}
                  aria-label={`Switch horizon scene to ${item.city}`}
                  className={`group relative w-16 h-16 rounded-2xl overflow-hidden border transition-all duration-300 cursor-pointer ${
                    selected
                      ? "scale-105 border-amber-400/80 shadow-[0_0_24px_rgba(251,191,36,0.35)]"
                      : "border-white/20 opacity-70 hover:opacity-100 hover:scale-105"
                  }`}
                >
                  <Image
                    src={item.scene.image}
                    alt=""
                    aria-hidden="true"
                    fill
                    sizes="64px"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent flex flex-col justify-end p-1.5 text-left">
                    <span className="text-[10px] font-semibold text-white leading-tight truncate">{item.city}</span>
                    <span className="text-[9px] font-mono font-bold leading-none" style={{ color: cBand.darkText }}>
                      {item.aqi ?? "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center xl:pr-16">
            {/* LEFT COLUMN: Editorial Hero + AQI + Search + Actions */}
            <div className="lg:col-span-7 space-y-5 min-w-0">
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-[#0B1224]/70 backdrop-blur-md text-[12px] font-medium tracking-wide text-slate-700 dark:text-[#E2E8F0]">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: band.glow, boxShadow: `0 0 10px ${band.glow}` }}
                  aria-hidden="true"
                />
                <span className="uppercase tracking-[0.14em] text-[11px] font-semibold">
                  {activeCity} · {activeScene.subtitle}
                </span>
              </div>

              <h1 className="font-editorial text-[38px] sm:text-[54px] lg:text-[62px] font-semibold tracking-tight leading-[1.03] text-slate-950 dark:text-white">
                Know the air{" "}
                <span
                  className="italic font-normal bg-clip-text text-transparent"
                  style={{
                    backgroundImage: isDark
                      ? "linear-gradient(120deg, #FDE68A 0%, #F59E0B 48%, #38BDF8 100%)"
                      : "linear-gradient(120deg, #B45309 0%, #EA580C 52%, #0284C7 100%)",
                  }}
                >
                  before you step outside.
                </span>
              </h1>

              {/* City Segmented Control */}
              <div
                role="group"
                aria-label="Select city"
                className="inline-flex flex-wrap items-center p-1 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/75 dark:bg-[#091020]/70 backdrop-blur-xl shadow-sm"
              >
                {CITIES.map((city) => {
                  const isActive = activeCity === city;
                  return (
                    <button
                      key={city}
                      type="button"
                      onClick={() => {
                        setActiveCity(city);
                        setSearchQuery("");
                      }}
                      className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-all duration-200 cursor-pointer ${
                        isActive
                          ? "bg-slate-900 text-white dark:bg-gradient-to-r dark:from-amber-400 dark:to-orange-500 dark:text-[#140B00] shadow-sm"
                          : "text-slate-700 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white"
                      }`}
                    >
                      {city}
                    </button>
                  );
                })}
              </div>

              {/* Hero AQI Readout */}
              <div className="flex flex-wrap items-end gap-4 pt-1">
                <div>
                  <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-slate-600 dark:text-[#9AA6B8]">
                    Live {activeCity} AQI
                  </p>
                  <div
                    className="font-mono font-extrabold tracking-tight leading-none tabular-nums"
                    style={{
                      fontSize: "clamp(84px, 12vw, 138px)",
                      color: bandTextColor,
                      textShadow: isDark ? `0 0 46px ${band.glow}66` : "none",
                    }}
                  >
                    {loading && activeAvg === null ? (
                      <span className="opacity-40">—</span>
                    ) : activeAvg !== null ? (
                      <AnimatedNumber value={activeAvg} />
                    ) : (
                      <span>—</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pb-3">
                  <span
                    className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[14px] font-semibold border border-slate-900/12 dark:border-white/15 bg-white/80 dark:bg-[#091020]/75 backdrop-blur-md shadow-sm"
                    style={{ color: bandTextColor }}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: band.glow, boxShadow: `0 0 12px ${band.glow}` }}
                      aria-hidden="true"
                    />
                    {loading && activeAvg === null ? "Loading" : band.label}
                  </span>

                  {usingMock && (
                    <span className="inline-flex items-center px-3.5 py-1.5 rounded-full text-[12px] font-medium border border-amber-600/30 dark:border-amber-400/35 bg-amber-500/15 text-amber-900 dark:text-amber-200 backdrop-blur-md">
                      Demo data
                    </span>
                  )}
                </div>
              </div>

              <p className="text-[15px] sm:text-[17px] text-slate-800 dark:text-slate-100/95 leading-relaxed max-w-xl">
                {adviceText}
              </p>

              {/* Glowing Glass Search Pill + Actions */}
              <div className="space-y-3 max-w-xl pt-1">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const target = activeSuggestion >= 0 ? matchingWards[activeSuggestion] : matchingWards[0];
                    if (target) {
                      saveRecentWard(target.city, target.ward);
                      router.push(`/dashboard?city=${encodeURIComponent(target.city)}&ward_id=${target.ward.ward_id}`);
                    } else if (!searchQuery.trim()) {
                      router.push(`/dashboard?city=${encodeURIComponent(activeCity)}`);
                    } else {
                      void lookupAnywhere({ q: searchQuery.trim() });
                    }
                  }}
                  className="relative"
                  role="search"
                >
                  <label htmlFor="landing-ward-search" className="sr-only">
                    Search your ward or area
                  </label>
                  <Search className="w-4 h-4 text-slate-500 dark:text-[#9AA6B8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="landing-ward-search"
                    type="text"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={showSuggestions && matchingWards.length > 0}
                    aria-controls="landing-ward-list"
                    aria-activedescendant={activeSuggestion >= 0 ? `landing-ward-${matchingWards[activeSuggestion]?.ward.ward_id}` : undefined}
                    value={searchQuery}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 180)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setActiveSuggestion(-1);
                      setShowSuggestions(true);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        setShowSuggestions(true);
                        setActiveSuggestion((index) => Math.min(index + 1, matchingWards.length - 1));
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        setActiveSuggestion((index) => Math.max(index - 1, -1));
                      } else if (event.key === "Escape") {
                        setShowSuggestions(false);
                        setActiveSuggestion(-1);
                      }
                    }}
                    placeholder={`Search a ward or locality in ${activeCity}...`}
                    className="w-full pl-11 pr-14 py-3.5 rounded-full border border-slate-900/12 dark:border-white/18 bg-white/85 dark:bg-[#091020]/75 backdrop-blur-xl text-[15px] text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#9AA6B8] shadow-[0_12px_32px_rgba(0,0,0,0.12)] focus:outline-none focus:border-amber-500/60"
                  />
                  <button
                    type="submit"
                    aria-label="Search ward"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-[#1A0F00] shadow-md hover:scale-105 transition-transform cursor-pointer"
                    style={{ background: "linear-gradient(135deg, #FDE68A 0%, #F59E0B 55%, #F97316 100%)" }}
                  >
                    <Search className="w-4 h-4" />
                  </button>

                  {showSuggestions && matchingWards.length > 0 && (
                    <ul
                      id="landing-ward-list"
                      role="listbox"
                      onMouseDown={(e) => e.preventDefault()}
                      className="absolute left-0 right-0 mt-2 rounded-2xl border border-slate-900/12 dark:border-white/15 bg-white/95 dark:bg-[#0B1325]/95 backdrop-blur-xl shadow-2xl z-30 overflow-hidden"
                    >
                      {matchingWards.map((entry, index) => (
                        <li id={`landing-ward-${entry.ward.ward_id}`} key={`${entry.city}-${entry.ward.ward_id}`} role="option" aria-selected={activeSuggestion === index}>
                          <Link
                            href={`/dashboard?city=${encodeURIComponent(entry.city)}&ward_id=${entry.ward.ward_id}`}
                            onClick={() => saveRecentWard(entry.city, entry.ward)}
                            className={`flex items-center justify-between px-4 py-2.5 text-[15px] text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 ${
                              activeSuggestion === index ? "bg-slate-900/5 dark:bg-white/10" : ""
                            }`}
                          >
                            <span className="truncate">
                              {entry.ward.ward_name}
                              {entry.city !== activeCity && (
                                <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-300">
                                  {entry.city}
                                </span>
                              )}
                            </span>
                            <span className="text-[14px] font-mono font-semibold text-slate-600 dark:text-amber-300 shrink-0">
                              {entry.ward.aqi !== null ? `AQI ${Math.round(entry.ward.aqi)}` : "Unavailable"}
                            </span>
                          </Link>
                        </li>
                      ))}
                      {searchQuery.trim().length >= 2 && (
                        <li className="border-t border-slate-900/10 dark:border-white/10">
                          <button
                            type="button"
                            onClick={() => void lookupAnywhere({ q: searchQuery.trim() })}
                            className="w-full flex items-center justify-between px-4 py-2.5 text-[13px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/10 cursor-pointer text-left"
                          >
                            <span className="inline-flex items-center gap-2 truncate">
                              <Globe className="w-3.5 h-3.5 shrink-0" />
                              Check live global air for &ldquo;{searchQuery.trim()}&rdquo;
                            </span>
                            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </li>
                      )}
                    </ul>
                  )}

                  {showSuggestions && searchQuery.trim() && matchingWards.length === 0 && (
                    <div
                      onMouseDown={(e) => e.preventDefault()}
                      className="absolute left-0 right-0 mt-2 rounded-2xl border border-slate-900/12 dark:border-white/15 bg-white/95 dark:bg-[#0B1325]/95 backdrop-blur-xl shadow-2xl z-30 p-3 space-y-2"
                    >
                      <p className="px-1 text-[12px] text-slate-600 dark:text-[#9AA6B8]">
                        No local ward matched &ldquo;{searchQuery.trim()}&rdquo; in Kolkata, Delhi, or Mumbai.
                      </p>
                      <button
                        type="button"
                        onClick={() => void lookupAnywhere({ q: searchQuery.trim() })}
                        className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-[13px] font-semibold text-sky-800 dark:text-sky-200 cursor-pointer text-left transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 truncate">
                          <Globe className="w-4 h-4 shrink-0" />
                          Check live global air in &ldquo;{searchQuery.trim()}&rdquo;
                        </span>
                        <ArrowRight className="w-4 h-4 shrink-0" />
                      </button>
                    </div>
                  )}

                  {showSuggestions && !searchQuery.trim() && recentSearches.length > 0 && (
                    <ul
                      onMouseDown={(e) => e.preventDefault()}
                      className="absolute left-0 right-0 mt-2 rounded-2xl border border-slate-900/12 dark:border-white/15 bg-white/95 dark:bg-[#0B1325]/95 backdrop-blur-xl shadow-2xl z-30 overflow-hidden"
                    >
                      <li className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8] border-b border-slate-900/5 dark:border-white/5">
                        Recent wards
                      </li>
                      {recentSearches.map((item) => (
                        <li key={`${item.city}-${item.ward_id}`}>
                          <Link
                            href={`/dashboard?city=${encodeURIComponent(item.city)}&ward_id=${item.ward_id}`}
                            className="flex items-center justify-between px-4 py-2 text-[14px] text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/10"
                          >
                            <span>{item.ward_name}</span>
                            <span className="text-[12px] text-slate-500 dark:text-[#9AA6B8]">{item.city}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </form>

                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={handleUseLocation}
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 dark:text-amber-200/90 hover:text-slate-950 dark:hover:text-amber-100 cursor-pointer"
                  >
                    <MapPin className="w-4 h-4" />
                    Use my location
                  </button>
                  {locationStatus && (
                    <p role="status" className="text-[12px] text-slate-600 dark:text-[#9AA6B8]">
                      {locationStatus}
                    </p>
                  )}
                </div>

                {(anywhereLoading || anywhereError || anywhereResult) && (
                  <div
                    role="region"
                    aria-label="Global city air quality lookup result"
                    className="rounded-2xl border border-sky-500/25 bg-white/85 dark:bg-[#091224]/85 backdrop-blur-xl p-4 shadow-lg space-y-2.5"
                  >
                    {anywhereLoading && (
                      <p className="text-[13px] text-slate-600 dark:text-slate-300 flex items-center gap-2">
                        <Globe className="w-4 h-4 text-sky-400 animate-spin" />
                        Resolving global coordinates &amp; Copernicus CAMS live air quality...
                      </p>
                    )}
                    {anywhereError && (
                      <div className="flex items-center justify-between gap-2 text-[13px] text-rose-600 dark:text-rose-300">
                        <span>{anywhereError}</span>
                        <button
                          type="button"
                          onClick={() => setAnywhereError(null)}
                          aria-label="Dismiss error"
                          className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                    {anywhereResult && !anywhereLoading && (() => {
                      const awBand = getBandStyle(anywhereResult.aqi);
                      return (
                        <>
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-[11px] uppercase tracking-wider font-semibold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                                <Globe className="w-3.5 h-3.5" />
                                Global Live Air · {anywhereResult.source_type}
                              </p>
                              <p className="text-[15px] font-bold text-slate-900 dark:text-white mt-0.5">
                                {anywhereResult.location_name}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <span
                                className="px-2.5 py-1 rounded-full text-[13px] font-mono font-bold border border-black/10 dark:border-white/15 bg-white/70 dark:bg-black/30"
                                style={{ color: isDark ? awBand.darkText : awBand.lightText }}
                              >
                                AQI {anywhereResult.aqi ?? "—"} · {anywhereResult.category}
                              </span>
                              <button
                                type="button"
                                onClick={() => setAnywhereResult(null)}
                                aria-label="Close global air result"
                                className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 text-[12px]">
                            <div className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Dominant</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {anywhereResult.dominant_pollutant ?? "—"}
                              </span>
                            </div>
                            <div className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-slate-500 dark:text-slate-400 block text-[10px]">PM2.5</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {anywhereResult.pollutants.pm25 !== null ? `${anywhereResult.pollutants.pm25} µg/m³` : "—"}
                              </span>
                            </div>
                            <div className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-slate-500 dark:text-slate-400 block text-[10px]">PM10</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {anywhereResult.pollutants.pm10 !== null ? `${anywhereResult.pollutants.pm10} µg/m³` : "—"}
                              </span>
                            </div>
                            <div className="rounded-xl bg-black/[0.04] dark:bg-white/[0.05] px-2.5 py-1.5">
                              <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Weather</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {anywhereResult.weather?.temp_c !== null && anywhereResult.weather?.temp_c !== undefined
                                  ? `${Math.round(anywhereResult.weather.temp_c)}°C`
                                  : "—"}
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            Source: {anywhereResult.source}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href={`/dashboard?city=${encodeURIComponent(activeCity)}`}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-[15px] font-semibold text-[#1A0F00] shadow-[0_12px_30px_rgba(249,115,22,0.34)] hover:brightness-105 transition-all duration-200"
                    style={{
                      background: "linear-gradient(135deg, #FDE68A 0%, #FBBF24 45%, #F97316 100%)",
                    }}
                  >
                    <span>Open live map</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <Link
                    href={`/citizen?city=${encodeURIComponent(activeCity)}`}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full border border-slate-900/15 dark:border-white/18 bg-white/75 dark:bg-white/[0.08] backdrop-blur-xl text-[15px] font-medium text-slate-800 dark:text-white hover:bg-white dark:hover:bg-white/14 transition-colors duration-200"
                  >
                    <span>Check daily exposure</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Honest Timestamp & Provenance */}
              <p className="text-[13px] text-slate-600 dark:text-[#9AA6B8]">
                {updatedMeta.text} · {usingMock ? "Demo fallback feed" : "CPCB / WAQI live telemetry"}
                {updatedMeta.delayed && !usingMock ? " · Data delayed" : ""}
              </p>
            </div>

            {/* RIGHT COLUMN: Smoked-Glass Live Atmospheric Intelligence Card */}
            <div className="lg:col-span-5 min-w-0">
              <div className={`${smokedCardClass} p-6 sm:p-7 space-y-5 relative overflow-hidden`}>
                {/* Subtle luminous top rim */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-0 h-[1px]"
                  style={{
                    background: `linear-gradient(90deg, transparent 0%, ${band.glow}88 50%, transparent 100%)`,
                  }}
                />

                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[12px] uppercase tracking-[0.14em] font-semibold text-slate-500 dark:text-[#9AA6B8]">
                      Atmospheric Index
                    </p>
                    <p className="text-[17px] font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Compass className="w-4 h-4 text-amber-500 dark:text-amber-300" />
                      {activeCity} · {activeScene.landmark}
                    </p>
                  </div>
                  <span
                    className="px-3 py-1 rounded-full text-[12px] font-semibold border border-slate-900/10 dark:border-white/15 bg-white/60 dark:bg-white/[0.06]"
                    style={{ color: bandTextColor }}
                  >
                    {band.label}
                  </span>
                </div>

                {/* Telemetry Tiles */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-3.5 bg-white/60 dark:bg-black/25">
                    <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8]">
                      {activeSummary?.dominant_pollutant ? "Dominant pollutant" : "Index basis"}
                    </p>
                    <p className="mt-1 text-[18px] font-mono font-bold text-slate-900 dark:text-white">
                      {activeSummary?.dominant_pollutant || (activeAvg !== null ? "Composite AQI" : "Calibrating")}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-900/10 dark:border-white/10 p-3.5 bg-white/60 dark:bg-black/25">
                    <p className="text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8] flex items-center gap-1">
                      <Wind className="w-3.5 h-3.5 text-sky-400" />
                      Surface wind
                    </p>
                    <p className="mt-1 text-[19px] font-mono font-bold text-slate-900 dark:text-white">
                      {activeSummary?.wind_speed !== null && activeSummary?.wind_speed !== undefined
                        ? `${activeSummary.wind_speed.toFixed(1)} km/h`
                        : "Unavailable"}
                    </p>
                  </div>
                </div>

                {/* 6-Segment CPCB Spectrum Bar */}
                <div className="space-y-2">
                  <div className="relative pt-2">
                    <div
                      role="img"
                      className="grid grid-cols-6 gap-1 h-2.5 rounded-full overflow-hidden"
                      aria-label="CPCB AQI 6-band scale"
                    >
                      {CPCB_SEGMENTS.map((seg) => (
                        <div key={seg.label} style={{ backgroundColor: seg.color }} />
                      ))}
                    </div>
                    {activeAvg !== null && (
                      <div
                        className="absolute top-0.5 -translate-x-1/2 w-3.5 h-5 rounded-full border-2 border-white dark:border-[#050914] shadow-md"
                        style={{ left: `${markerPct}%`, backgroundColor: band.glow }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-[#9AA6B8]">
                    <span>Good (0–50)</span>
                    <span>Moderate</span>
                    <span>Severe (401+)</span>
                  </div>
                </div>

                {/* Ward Extremes */}
                <div className="pt-3 border-t border-slate-900/10 dark:border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                  {topWard && (
                    <Link
                      href={`/dashboard?city=${encodeURIComponent(activeCity)}&ward_id=${topWard.ward_id}`}
                      className="min-w-0 rounded-xl p-2 -m-2 hover:bg-slate-900/5 dark:hover:bg-white/[0.05] transition-colors"
                    >
                      <span className="block text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8]">Peak ward</span>
                      <span className="block truncate font-semibold text-slate-900 dark:text-white">
                        {topWard.ward_name} · <span className="font-mono">{topWard.aqi}</span>
                      </span>
                    </Link>
                  )}
                  {cleanestWard && (
                    <Link
                      href={`/dashboard?city=${encodeURIComponent(activeCity)}&ward_id=${cleanestWard.ward_id}`}
                      className="min-w-0 rounded-xl p-2 -m-2 hover:bg-slate-900/5 dark:hover:bg-white/[0.05] transition-colors"
                    >
                      <span className="block text-[11px] uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8]">Cleanest ward</span>
                      <span className="block truncate font-semibold text-slate-900 dark:text-white">
                        {cleanestWard.ward_name} · <span className="font-mono">{cleanestWard.aqi}</span>
                      </span>
                    </Link>
                  )}
                </div>

                {/* Glowing Curved Forecast Spline Chart (Inspired by Skyview Trend Card) */}
                {splineData && (
                  <div className="pt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium text-slate-600 dark:text-[#CBD5E1] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                        Forecast Trajectory
                      </span>
                      <span className="text-slate-500 dark:text-amber-300/90 font-medium">
                        {activeSummary?.cleanest_window
                          ? `Best near +${activeSummary.cleanest_window.horizon_hours}h`
                          : "24–72h outlook"}
                      </span>
                    </div>

                    <div className="rounded-2xl border border-slate-900/8 dark:border-white/8 bg-slate-900/[0.03] dark:bg-black/25 p-2.5">
                      <svg
                        viewBox="0 0 300 92"
                        className="w-full h-24 overflow-visible"
                        role="img"
                        aria-label={`Forecast AQI curve for ${activeCity}`}
                      >
                        <defs>
                          <linearGradient id="aetherSplineFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={band.glow} stopOpacity="0.38" />
                            <stop offset="100%" stopColor={band.glow} stopOpacity="0.0" />
                          </linearGradient>
                          <linearGradient id="aetherSplineStroke" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#FBBF24" />
                            <stop offset="55%" stopColor={band.glow} />
                            <stop offset="100%" stopColor="#38BDF8" />
                          </linearGradient>
                        </defs>

                        <path d={splineData.area} fill="url(#aetherSplineFill)" />
                        <path
                          d={splineData.line}
                          fill="none"
                          stroke="url(#aetherSplineStroke)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        />

                        {splineData.coords.map((pt) => (
                          <g key={pt.label}>
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r="3.4"
                              fill={isDark ? "#050914" : "#FFFFFF"}
                              stroke={band.glow}
                              strokeWidth="2"
                            />
                            <text
                              x={pt.x}
                              y={87}
                              textAnchor="middle"
                              fontSize="9"
                              fill={isDark ? "#9AA6B8" : "#475569"}
                            >
                              {pt.label}
                            </text>
                          </g>
                        ))}
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ── Glowing Forecast Strip (Inspired by Skyview's Day Cards) ── */}
        {horizonTiles.length > 0 && (
          <section className="max-w-[1240px] mx-auto px-4 sm:px-8 pb-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {horizonTiles.map((tile) => {
                const tBand = getBandStyle(tile.aqi);
                const tText = isDark ? tBand.darkText : tBand.lightText;
                const highlight = tile.isCurrent || tile.isCleanest;
                return (
                  <div
                    key={tile.key}
                    className={`rounded-2xl border px-4 py-3 backdrop-blur-xl transition-all duration-200 ${
                      highlight
                        ? isDark
                          ? "border-amber-400/45 bg-amber-500/[0.08] shadow-[0_0_24px_rgba(251,191,36,0.12)]"
                          : "border-amber-500/45 bg-amber-50/90 shadow-sm"
                        : isDark
                          ? "border-white/10 bg-[#091020]/65"
                          : "border-slate-900/10 bg-white/75"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-slate-700 dark:text-[#E2E8F0]">
                        {tile.label}
                      </span>
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: tBand.glow }}
                        aria-hidden="true"
                      />
                    </div>
                    <p className="mt-1.5 text-[22px] font-mono font-bold tabular-nums leading-none" style={{ color: tText }}>
                      {Math.round(tile.aqi)}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-600 dark:text-[#9AA6B8] truncate">
                      {tile.isCleanest ? "Best window" : tBand.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Right Now in {city} Decision Strip ─────────────────────── */}
        {(activeAvg !== null || topWard || stationRange) && (
          <section className="max-w-[1240px] mx-auto px-4 sm:px-8 py-4 space-y-4">
            <div className={`${smokedCardClass} p-5 sm:p-6 space-y-5`}>
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <h2 className="text-[16px] font-bold text-slate-900 dark:text-white">
                    Right now in {activeCity}
                  </h2>
                  <p className="text-[14px] text-slate-700 dark:text-[#CBD5E1]">
                    {stationRange
                      ? `${stationRange.count} active monitor${stationRange.count === 1 ? "" : "s"} (AQI ${stationRange.min}–${stationRange.max} across ${activeWards.length} areas)`
                      : adviceText}
                    {activeSummary?.cleanest_window
                      ? ` · Best 24h window near +${activeSummary.cleanest_window.horizon_hours}h (AQI ${activeSummary.cleanest_window.avg_aqi}).`
                      : ""}
                  </p>
                </div>
                {topWard && (
                  <Link
                    href={`/dashboard?city=${encodeURIComponent(activeCity)}&ward_id=${topWard.ward_id}`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-slate-900/12 dark:border-white/18 bg-white/80 dark:bg-white/[0.08] text-[13px] font-semibold text-slate-900 dark:text-white hover:bg-white dark:hover:bg-white/15 transition-colors shrink-0"
                  >
                    <span>Open peak ward: {topWard.ward_name}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </div>

              <ActivitySafetyStrip
                aqi={activeAvg}
                locationLabel={activeCity}
                dominantPollutant={activeSummary?.dominant_pollutant}
                cleanestWindow={activeSummary?.cleanest_window}
              />
            </div>
          </section>
        )}

        {/* ── Circular City Horizons Strip (Inspired by Popular Locations) ── */}
        <section className="max-w-[1240px] mx-auto px-4 sm:px-8 py-6 space-y-3">
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-slate-600 dark:text-[#9AA6B8]">
            Explore city horizons
          </p>
          <div className={`${smokedCardClass} p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-3 gap-4`}>
            {cityCards.map((item) => {
              const cBand = getBandStyle(item.aqi);
              const cText = isDark ? cBand.darkText : cBand.lightText;
              const selected = item.city === activeCity;
              return (
                <button
                  key={item.city}
                  type="button"
                  onClick={() => {
                    setActiveCity(item.city);
                    setSearchQuery("");
                  }}
                  className={`flex items-center gap-3.5 p-2.5 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                    selected
                      ? isDark
                        ? "border-amber-400/50 bg-white/[0.08] shadow-[0_0_24px_rgba(251,191,36,0.12)]"
                        : "border-amber-500/50 bg-amber-50/70 shadow-sm"
                      : "border-transparent hover:border-slate-900/12 dark:hover:border-white/15 hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.04]"
                  }`}
                >
                  <div
                    className="relative w-14 h-14 rounded-full overflow-hidden shrink-0 border-2 shadow-md"
                    style={{ borderColor: selected ? cBand.glow : "rgba(255,255,255,0.22)" }}
                  >
                    <Image
                      src={item.scene.image}
                      alt={`${item.city} skyline`}
                      fill
                      sizes="56px"
                      className="object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
                      {item.city}
                    </p>
                    <p className="text-[12px] text-slate-600 dark:text-[#9AA6B8] truncate">
                      {cBand.label} · {item.stations} stations
                    </p>
                  </div>
                  <span className="text-[24px] font-mono font-extrabold tabular-nums pr-1" style={{ color: cText }}>
                    {item.aqi ?? "—"}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* ── Scenic Community Report Banner ───────────────────────── */}
        <section className="max-w-[1240px] mx-auto px-4 sm:px-8 pt-4 pb-14">
          <div
            className="relative rounded-[26px] border border-slate-900/10 dark:border-white/[0.14] p-7 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6 backdrop-blur-2xl overflow-hidden"
            style={{
              background: isDark
                ? `linear-gradient(135deg, rgba(9,16,32,0.85) 0%, ${band.glow}24 100%)`
                : `linear-gradient(135deg, rgba(255,255,255,0.92) 0%, ${band.glow}18 100%)`,
            }}
          >
            <div className="space-y-2 max-w-xl relative z-10">
              <h2 className="font-editorial text-[28px] sm:text-[34px] font-semibold tracking-tight text-slate-900 dark:text-white">
                See smoke, dust or waste burning?
              </h2>
              <p className="text-[15px] sm:text-[16px] text-slate-700 dark:text-[#CBD5E1] leading-relaxed">
                Share a local observation in {activeCity} so neighbors stay informed and city teams can act.
              </p>
            </div>

            <Link
              href="/citizen"
              className="relative z-10 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full border border-slate-900/15 dark:border-white/20 bg-white/85 dark:bg-white/[0.10] text-[15px] font-semibold text-slate-900 dark:text-white hover:bg-white dark:hover:bg-white/18 transition-colors duration-200 shrink-0"
            >
              <span>Report a problem</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
