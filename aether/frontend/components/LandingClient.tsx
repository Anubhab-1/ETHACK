"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Search } from "lucide-react";
import { api, HeatmapPoint, isSourceMock, LiveAQIPoint, MockSource } from "@/lib/api";
import { getCitizenStrings } from "@/lib/citizen-i18n";
import { AnimatedNumber } from "@/components/MotionPrimitives";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicFooter } from "@/components/PublicFooter";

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
    return { label: "Good", glow: "#22C55E", lightText: "#15803D", darkText: "#22C55E" };
  }
  if (aqi <= 100) {
    return { label: "Satisfactory", glow: "#A3E635", lightText: "#3F6212", darkText: "#A3E635" };
  }
  if (aqi <= 200) {
    return { label: "Moderate", glow: "#FBBF24", lightText: "#92400E", darkText: "#FACC15" };
  }
  if (aqi <= 300) {
    return { label: "Poor", glow: "#F97316", lightText: "#C2410C", darkText: "#F97316" };
  }
  if (aqi <= 400) {
    return { label: "Very Poor", glow: "#EF4444", lightText: "#B91C1C", darkText: "#EF4444" };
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
  });
  return {
    text: `Updated ${formatted}`,
    delayed,
  };
}

const CPCB_SEGMENTS = [
  { label: "0–50", color: "#22C55E" },
  { label: "51–100", color: "#A3E635" },
  { label: "101–200", color: "#FBBF24" },
  { label: "201–300", color: "#F97316" },
  { label: "301–400", color: "#EF4444" },
  { label: "401–500", color: "#9F1239" },
];

function HeroRingGauge({
  aqi,
  band,
  isDark,
}: {
  aqi: number | null;
  band: BandStyle;
  isDark: boolean;
}) {
  const [animateArc, setAnimateArc] = useState(false);
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setAnimateArc(true);
      return;
    }
    const id = requestAnimationFrame(() => setAnimateArc(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const radius = 78;
  const circumference = 2 * Math.PI * radius;
  const clamped = aqi === null ? 0 : Math.min(500, Math.max(0, aqi));
  const targetOffset = circumference - (clamped / 500) * circumference;

  return (
    <div className="relative w-[192px] h-[192px] mx-auto flex items-center justify-center">
      <svg viewBox="0 0 192 192" className="w-full h-full -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="aetherGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#22C55E" />
            <stop offset="40%" stopColor="#FBBF24" />
            <stop offset="70%" stopColor="#F97316" />
            <stop offset="100%" stopColor="#EF4444" />
          </linearGradient>
        </defs>
        <circle
          cx="96"
          cy="96"
          r={radius}
          fill="none"
          stroke={isDark ? "rgba(255,255,255,0.10)" : "rgba(15,23,42,0.10)"}
          strokeWidth="12"
        />
        <circle
          cx="96"
          cy="96"
          r={radius}
          fill="none"
          stroke="url(#aetherGaugeGrad)"
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={animateArc ? targetOffset : circumference}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className="text-[40px] font-extrabold tracking-tight leading-none tabular-nums"
          style={{ color: isDark ? band.darkText : band.lightText }}
        >
          {aqi !== null ? aqi : "—"}
        </span>
        <span className="text-[13px] font-medium text-slate-600 dark:text-[#9AA6B8] mt-1">
          out of 500
        </span>
      </div>
    </div>
  );
}

export function LandingClient({ initialLive = {} }: { initialLive?: Record<string, LiveAQIPoint[]> }) {
  const router = useRouter();
  const [activeCity, setActiveCity] = useState<string>("Kolkata");
  const [liveData, setLiveData] = useState<Record<string, LiveAQIPoint[]>>(initialLive);
  const [heatmapData, setHeatmapData] = useState<Record<string, HeatmapPoint[]>>({});
  const [loading, setLoading] = useState(Object.keys(initialLive).length === 0);
  const [usingMock, setUsingMock] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isDark, setIsDark] = useState(false);

  const t = getCitizenStrings("en");

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.getAttribute("data-theme") === "dark");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setUsingMock(isSourceMock("liveAQI"));
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean; sources?: MockSource[] }>).detail;
      if (detail) {
        setUsingMock(detail.sources ? detail.sources.includes("liveAQI") : detail.isMock);
      }
    };
    window.addEventListener("aether:data-mode", onMode);
    return () => window.removeEventListener("aether:data-mode", onMode);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const liveRes = await Promise.all(
          CITIES.map(async (c) => ({ city: c, data: await api.liveAQI(c) }))
        );
        if (!active) return;
        const map: Record<string, LiveAQIPoint[]> = {};
        liveRes.forEach(({ city, data }) => {
          map[city] = data;
        });
        setLiveData(map);
      } catch {
        // apiFetch handles fallback internally
      } finally {
        if (active) setLoading(false);
      }

      Promise.all(CITIES.map(async (c) => ({ city: c, data: await api.heatmap(c) })))
        .then((hmRes) => {
          if (!active) return;
          const hmMap: Record<string, HeatmapPoint[]> = {};
          hmRes.forEach(({ city, data }) => {
            hmMap[city] = data;
          });
          setHeatmapData(hmMap);
        })
        .catch(() => {});
    };

    void load();
    return () => {
      active = false;
    };
  }, []);

  const getCityAvg = (city: string) => {
    const pts = liveData[city] || [];
    const valid = pts.filter((s) => s.aqi !== null).map((s) => s.aqi as number);
    if (valid.length === 0) return null;
    return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
  };

  const activeStations = useMemo(() => liveData[activeCity] || [], [liveData, activeCity]);
  const activeWards = useMemo(() => heatmapData[activeCity] || [], [heatmapData, activeCity]);
  const activeAvg = getCityAvg(activeCity);
  const band = getBandStyle(activeAvg);
  const bandTextColor = isDark ? band.darkText : band.lightText;

  const adviceText = useMemo(() => {
    if (activeAvg === null) return "Checking live air quality readings for your city.";
    if (activeAvg <= 100) return t.adviceGood;
    if (activeAvg <= 200) return t.adviceModerate;
    return t.adviceUnhealthy;
  }, [activeAvg, t]);

  const latestMeasuredAt = useMemo(() => {
    const timestamps = activeStations
      .map((s) => s.measured_at)
      .filter((v): v is string => Boolean(v));
    if (timestamps.length === 0) return undefined;
    return timestamps.sort().at(-1);
  }, [activeStations]);

  const updatedMeta = formatUpdatedStatus(latestMeasuredAt);

  const topWard = useMemo(() => {
    const valid = activeWards.filter((w): w is typeof w & { aqi: number } => w.aqi !== null);
    if (valid.length === 0) return null;
    return valid.reduce((best, cur) => (cur.aqi > best.aqi ? cur : best), valid[0]);
  }, [activeWards]);

  const stationRange = useMemo(() => {
    const valid = activeStations.filter((s) => s.aqi !== null).map((s) => Math.round(s.aqi as number));
    if (valid.length === 0) return null;
    return {
      count: valid.length,
      min: Math.min(...valid),
      max: Math.max(...valid),
    };
  }, [activeStations]);

  const otherCities = useMemo(() => {
    return CITIES.filter((c) => c !== activeCity)
      .map((c) => ({
        city: c,
        aqi: getCityAvg(c),
        stations: (liveData[c] || []).length,
      }))
      .filter((item) => item.aqi !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCity, liveData]);

  const matchingWards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || activeWards.length === 0) return [];
    return activeWards.filter((w) => w.ward_name.toLowerCase().includes(q)).slice(0, 5);
  }, [searchQuery, activeWards]);

  const markerPct = useMemo(() => {
    if (activeAvg === null) return 0;
    const v = Math.min(500, Math.max(0, activeAvg));
    if (v <= 50) return Math.max(2, (v / 50) * (100 / 6));
    if (v <= 100) return (100 / 6) + ((v - 50) / 50) * (100 / 6);
    if (v <= 200) return (200 / 6) + ((v - 100) / 100) * (100 / 6);
    if (v <= 300) return (300 / 6) + ((v - 200) / 100) * (100 / 6);
    if (v <= 400) return (400 / 6) + ((v - 300) / 100) * (100 / 6);
    return Math.min(98, (500 / 6) + ((v - 400) / 100) * (100 / 6));
  }, [activeAvg]);

  const bgGradient = isDark
    ? `radial-gradient(65% 50% at 85% 8%, ${band.glow}4D 0%, transparent 70%), radial-gradient(45% 40% at 10% 35%, rgba(249,115,22,0.18) 0%, transparent 70%), radial-gradient(55% 40% at 50% 95%, rgba(34,211,238,0.12) 0%, transparent 75%), #070B14`
    : `radial-gradient(65% 50% at 85% 8%, ${band.glow}24 0%, transparent 70%), radial-gradient(45% 40% at 10% 35%, rgba(249,115,22,0.09) 0%, transparent 70%), radial-gradient(55% 40% at 50% 95%, rgba(6,182,212,0.07) 0%, transparent 75%), #F4F7FB`;

  const glassCardClass =
    "rounded-[24px] border border-slate-900/10 dark:border-white/[0.11] bg-white/80 dark:bg-white/[0.06] backdrop-blur-[16px] transition-transform duration-200 hover:-translate-y-0.5";

  return (
    <div
      className="min-h-screen font-sans text-slate-900 dark:text-white flex flex-col transition-[background] duration-600"
      style={{ background: bgGradient }}
    >
      <PublicHeader />

      <main className="flex-1">
        {/* ── Hero (2 Columns, stacks cleanly at 390px) ───────────── */}
        <section className="max-w-[1200px] mx-auto px-4 sm:px-8 pt-6 pb-12 md:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* LEFT COLUMN */}
            <div className="lg:col-span-7 space-y-5">
              {/* City Segmented Control */}
              <div
                role="group"
                aria-label="Select city"
                className="inline-flex items-center p-1 rounded-full border border-slate-900/12 dark:border-white/12 bg-white/75 dark:bg-white/[0.06] backdrop-blur-md"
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
                      className={`px-4 py-1.5 rounded-full text-[14px] font-semibold transition-colors duration-200 cursor-pointer ${
                        isActive
                          ? "bg-slate-900 text-white dark:bg-white dark:text-[#070B14]"
                          : "text-slate-700 dark:text-[#B6C0D0] hover:text-slate-900 dark:hover:text-white"
                      }`}
                    >
                      {city}
                    </button>
                  );
                })}
              </div>

              <p className="text-[17px] sm:text-[19px] font-medium text-slate-700 dark:text-[#B6C0D0]">
                Air quality in {activeCity} right now
              </p>

              {/* Huge Hero AQI + Chip */}
              <div className="flex flex-wrap items-baseline gap-4">
                <div
                  className="font-extrabold tracking-tight leading-none tabular-nums"
                  style={{
                    fontSize: "clamp(110px, 15vw, 176px)",
                    color: bandTextColor,
                    textShadow: isDark ? `0 0 42px ${band.glow}55` : "none",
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

                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[15px] font-semibold border border-slate-900/10 dark:border-white/15 bg-white/80 dark:bg-white/[0.07] backdrop-blur-md"
                    style={{ color: bandTextColor }}
                  >
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: band.glow }}
                      aria-hidden="true"
                    />
                    {loading && activeAvg === null ? "Loading" : band.label}
                  </span>

                  {usingMock && (
                    <span className="inline-flex items-center px-3.5 py-1.5 rounded-full text-[13px] font-medium border border-amber-600/30 dark:border-amber-400/30 bg-amber-500/15 text-amber-900 dark:text-amber-200">
                      Demo data
                    </span>
                  )}
                </div>
              </div>

              <p className="text-[16px] sm:text-[18px] text-slate-800 dark:text-slate-100 leading-relaxed max-w-xl">
                {adviceText}
              </p>

              {/* Search Pill + Primary CTA */}
              <div className="space-y-3 max-w-xl pt-1">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    router.push(`/dashboard?city=${encodeURIComponent(activeCity)}`);
                  }}
                  className="relative"
                >
                  <label htmlFor="landing-ward-search" className="sr-only">
                    Search your ward or area
                  </label>
                  <Search className="w-4 h-4 text-slate-500 dark:text-[#9AA6B8] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="landing-ward-search"
                    type="text"
                    value={searchQuery}
                    onFocus={() => setShowSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setShowSuggestions(true);
                    }}
                    placeholder="Search your ward or area"
                    className="w-full pl-11 pr-4 py-3 rounded-full border border-slate-900/12 dark:border-white/15 bg-white/85 dark:bg-white/[0.06] backdrop-blur-md text-[15px] text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#9AA6B8] focus:outline-none focus:border-slate-900/30 dark:focus:border-white/30"
                  />

                  {showSuggestions && matchingWards.length > 0 && (
                    <ul className="absolute left-0 right-0 mt-1.5 rounded-2xl border border-slate-900/12 dark:border-white/15 bg-white dark:bg-[#0D1424] shadow-xl z-20 overflow-hidden">
                      {matchingWards.map((w) => (
                        <li key={w.ward_id}>
                          <Link
                            href={`/dashboard?city=${encodeURIComponent(activeCity)}&ward_id=${w.ward_id}`}
                            className="flex items-center justify-between px-4 py-2.5 text-[15px] text-slate-900 dark:text-white hover:bg-slate-900/5 dark:hover:bg-white/10"
                          >
                            <span>{w.ward_name}</span>
                            <span className="text-[14px] font-medium text-slate-600 dark:text-[#B6C0D0]">
                              {w.aqi !== null ? `AQI ${Math.round(w.aqi)}` : "Unavailable"}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </form>

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/dashboard?city=${encodeURIComponent(activeCity)}`}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-[15px] font-semibold text-[#1A0F00] shadow-md hover:opacity-95 transition-opacity duration-200"
                    style={{
                      background: "linear-gradient(135deg, #FBBF24 0%, #F97316 100%)",
                    }}
                  >
                    <span>Open live map</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>

                  <Link
                    href={`/analytics?city=${encodeURIComponent(activeCity)}`}
                    className="inline-flex items-center gap-1.5 px-5 py-3 rounded-full border border-slate-900/15 dark:border-white/15 bg-white/70 dark:bg-white/[0.06] text-[15px] font-medium text-slate-800 dark:text-white hover:bg-white dark:hover:bg-white/10 transition-colors duration-200"
                  >
                    <span>See 72-hour forecast</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>

              {/* Honest Timestamp & Source */}
              <p className="text-[14px] text-slate-600 dark:text-[#9AA6B8]">
                {updatedMeta.text} · {usingMock ? "Demo fallback feed" : "CPCB / WAQI"}
                {updatedMeta.delayed && !usingMock ? " · Data delayed" : ""}
              </p>
            </div>

            {/* RIGHT COLUMN: Hero Glass Card */}
            <div className="lg:col-span-5">
              <div className="rounded-[28px] border border-slate-900/10 dark:border-white/[0.12] bg-white/80 dark:bg-white/[0.06] backdrop-blur-[18px] p-6 sm:p-8 shadow-[0_24px_70px_rgba(15,23,42,0.10)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.55)] space-y-6">
                <div className="flex items-center justify-between">
                  <p className="text-[15px] font-semibold text-slate-800 dark:text-white">
                    {activeCity} AQI Index
                  </p>
                  <span
                    className="text-[14px] font-semibold"
                    style={{ color: bandTextColor }}
                  >
                    {band.label}
                  </span>
                </div>

                <HeroRingGauge aqi={activeAvg} band={band} isDark={isDark} />

                {/* 6-segment CPCB Scale Bar with Marker */}
                <div className="space-y-2.5">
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
                        className="absolute top-0.5 -translate-x-1/2 w-3.5 h-5 rounded-full border-2 border-white dark:border-[#070B14] shadow-md"
                        style={{ left: `${markerPct}%`, backgroundColor: band.glow }}
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-slate-600 dark:text-[#9AA6B8]">
                    <span>Good</span>
                    <span>Moderate</span>
                    <span>Severe</span>
                  </div>
                </div>

                {topWard && (
                  <div className="pt-4 border-t border-slate-900/10 dark:border-white/10 flex items-center justify-between text-[14px]">
                    <span className="text-slate-600 dark:text-[#B6C0D0]">Peak ward now</span>
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {topWard.ward_name} · {topWard.aqi !== null ? Math.round(topWard.aqi) : "—"}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* ── Right Now in {city} ───────────────────────────────────── */}
        {(activeAvg !== null || topWard || stationRange) && (
          <section className="max-w-[1200px] mx-auto px-4 sm:px-8 py-12 md:py-16 space-y-6">
            <h2 className="text-[30px] sm:text-[34px] font-bold tracking-tight text-slate-900 dark:text-white">
              Right now in {activeCity}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {activeAvg !== null && (
                <div className={`${glassCardClass} p-6 space-y-2`}>
                  <h3 className="text-[18px] font-semibold text-slate-900 dark:text-white">
                    Health advice
                  </h3>
                  <p className="text-[15px] text-slate-700 dark:text-[#B6C0D0] leading-relaxed">
                    {adviceText}
                  </p>
                </div>
              )}

              {topWard && (
                <div className={`${glassCardClass} p-6 space-y-2`}>
                  <h3 className="text-[18px] font-semibold text-slate-900 dark:text-white">
                    Highest reading ward
                  </h3>
                  <p className="text-[17px] font-semibold text-slate-900 dark:text-white">
                    {topWard.ward_name} · {topWard.aqi !== null ? `AQI ${Math.round(topWard.aqi)}` : "Unavailable"}
                  </p>
                  <p className="text-[14px] text-slate-600 dark:text-[#9AA6B8]">
                    Highest among {activeWards.length} monitored areas in {activeCity}.
                  </p>
                </div>
              )}

              {stationRange && (
                <div className={`${glassCardClass} p-6 space-y-2`}>
                  <h3 className="text-[18px] font-semibold text-slate-900 dark:text-white">
                    Active monitors
                  </h3>
                  <p className="text-[17px] font-semibold text-slate-900 dark:text-white">
                    {stationRange.count} {stationRange.count === 1 ? "station" : "stations"} live
                  </p>
                  <p className="text-[14px] text-slate-600 dark:text-[#9AA6B8]">
                    Readings range from AQI {stationRange.min} to {stationRange.max}.
                  </p>
                </div>
              )}
            </div>
          </section>
        )}

        {/* ── Other Cities ──────────────────────────────────────────── */}
        {otherCities.length > 0 && (
          <section className="max-w-[1200px] mx-auto px-4 sm:px-8 py-10 md:py-14 space-y-6">
            <h2 className="text-[30px] sm:text-[34px] font-bold tracking-tight text-slate-900 dark:text-white">
              Other cities
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              {otherCities.map((item) => {
                const cBand = getBandStyle(item.aqi);
                const cText = isDark ? cBand.darkText : cBand.lightText;
                return (
                  <button
                    key={item.city}
                    type="button"
                    onClick={() => setActiveCity(item.city)}
                    className={`${glassCardClass} p-6 text-left flex items-center justify-between gap-4 cursor-pointer`}
                  >
                    <div className="space-y-1">
                      <p className="text-[20px] font-bold text-slate-900 dark:text-white">
                        {item.city}
                      </p>
                      <p className="text-[14px] text-slate-600 dark:text-[#9AA6B8]">
                        {cBand.label} · {item.stations} stations
                      </p>
                    </div>
                    <div
                      className="text-[42px] font-extrabold tracking-tight tabular-nums leading-none"
                      style={{ color: cText }}
                    >
                      {item.aqi}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* ── Community Report Banner ───────────────────────────────── */}
        <section className="max-w-[1200px] mx-auto px-4 sm:px-8 py-12 md:py-16">
          <div
            className="rounded-[26px] border border-slate-900/10 dark:border-white/[0.12] p-8 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6 backdrop-blur-[16px]"
            style={{
              background: isDark
                ? `linear-gradient(135deg, rgba(255,255,255,0.07) 0%, ${band.glow}22 100%)`
                : `linear-gradient(135deg, rgba(255,255,255,0.90) 0%, ${band.glow}18 100%)`,
            }}
          >
            <div className="space-y-2 max-w-xl">
              <h2 className="text-[28px] sm:text-[34px] font-bold tracking-tight text-slate-900 dark:text-white">
                See smoke, dust or waste burning?
              </h2>
              <p className="text-[16px] text-slate-700 dark:text-[#B6C0D0] leading-relaxed">
                Share a local observation in {activeCity} so neighbors stay informed and city teams can act.
              </p>
            </div>

            <Link
              href="/citizen"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full border border-slate-900/15 dark:border-white/20 bg-white/85 dark:bg-white/[0.08] text-[15px] font-semibold text-slate-900 dark:text-white hover:bg-white dark:hover:bg-white/15 transition-colors duration-200 shrink-0"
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
