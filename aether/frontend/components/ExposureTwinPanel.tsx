"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Clock,
  Footprints,
  Home,
  Briefcase,
  Navigation,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
  Share2,
  Bell,
  Check,
  Sparkles,
} from "lucide-react";
import { api, CleanRouteResponse, ForecastPoint, HeatmapPoint } from "@/lib/api";
import { getAQIColor, getAQILevel, getAQITextColor } from "@/lib/aqi-colors";

interface ExposureTwinPanelProps {
  city: string;
  wards: HeatmapPoint[];
  defaultWardId?: number | null;
  onOpenAlerts?: () => void;
}

/**
 * Approximate CPCB AQI -> PM2.5 (ug/m3) inverse piecewise mapping
 * for indicative inhaled-dose budgeting.
 */
function aqiToEstimatedPm25(aqi: number): number {
  const v = Math.max(0, aqi);
  if (v <= 50) return (v / 50) * 30;
  if (v <= 100) return 30 + ((v - 50) / 50) * 30;
  if (v <= 200) return 60 + ((v - 100) / 100) * 30;
  if (v <= 300) return 90 + ((v - 200) / 100) * 30;
  if (v <= 400) return 120 + ((v - 300) / 100) * 130;
  return 250 + ((v - 400) / 100) * 250;
}

export function ExposureTwinPanel({
  city,
  wards,
  defaultWardId,
  onOpenAlerts,
}: ExposureTwinPanelProps) {
  const storageKey = `aether:exposure-profile:${city.toLowerCase()}`;
  const [homeWardId, setHomeWardId] = useState<number>(() => defaultWardId || wards[0]?.ward_id || 1);
  const [workWardId, setWorkWardId] = useState<number>(() => wards[1]?.ward_id || wards[0]?.ward_id || 1);
  const [commuteMins, setCommuteMins] = useState<number>(45);
  const [outdoorMins, setOutdoorMins] = useState<number>(30);
  const [plannedDepartureOffset, setPlannedDepartureOffset] = useState<number>(1);
  const [doseAlertThresholdUg, setDoseAlertThresholdUg] = useState<number>(180);
  const [profileHydrated, setProfileHydrated] = useState<boolean>(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const [hourlyForecast, setHourlyForecast] = useState<ForecastPoint[]>([]);
  const [forecastLoading, setForecastLoading] = useState(false);

  const [routeResult, setRouteResult] = useState<CleanRouteResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(false);
  const [alertBanner, setAlertBanner] = useState<string | null>(null);

  // Hydrate persisted Exposure Twin profile from localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<{
          homeWardId: number;
          workWardId: number;
          commuteMins: number;
          outdoorMins: number;
          plannedDepartureOffset: number;
          doseAlertThresholdUg: number;
        }>;
        if (typeof parsed.homeWardId === "number") setHomeWardId(parsed.homeWardId);
        if (typeof parsed.workWardId === "number") setWorkWardId(parsed.workWardId);
        if (typeof parsed.commuteMins === "number") setCommuteMins(parsed.commuteMins);
        if (typeof parsed.outdoorMins === "number") setOutdoorMins(parsed.outdoorMins);
        if (typeof parsed.plannedDepartureOffset === "number") {
          setPlannedDepartureOffset(parsed.plannedDepartureOffset);
        }
        if (typeof parsed.doseAlertThresholdUg === "number") {
          setDoseAlertThresholdUg(parsed.doseAlertThresholdUg);
        }
      }
    } catch {
      // Ignore malformed localStorage state
    } finally {
      setProfileHydrated(true);
    }
  }, [storageKey]);

  // Persist profile changes to localStorage
  useEffect(() => {
    if (!profileHydrated || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          homeWardId,
          workWardId,
          commuteMins,
          outdoorMins,
          plannedDepartureOffset,
          doseAlertThresholdUg,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    storageKey,
    profileHydrated,
    homeWardId,
    workWardId,
    commuteMins,
    outdoorMins,
    plannedDepartureOffset,
    doseAlertThresholdUg,
  ]);

  useEffect(() => {
    if (!wards.length) return;
    if (!wards.some((w) => w.ward_id === homeWardId)) {
      setHomeWardId(wards[0].ward_id);
    }
    if (!wards.some((w) => w.ward_id === workWardId)) {
      setWorkWardId((wards[1] ?? wards[0]).ward_id);
    }
  }, [wards, homeWardId, workWardId]);

  const homeWard = useMemo(
    () => wards.find((w) => w.ward_id === homeWardId) ?? wards[0] ?? null,
    [wards, homeWardId]
  );
  const workWard = useMemo(
    () => wards.find((w) => w.ward_id === workWardId) ?? wards[1] ?? wards[0] ?? null,
    [wards, workWardId]
  );

  // Fetch real 24h forecast for home ward to compute Best Outdoor Window
  useEffect(() => {
    if (!homeWard) return;
    let active = true;
    setForecastLoading(true);
    api
      .forecast(homeWard.lat, homeWard.lon, city, 24)
      .then((res) => {
        if (active) setHourlyForecast(res.forecasts || []);
      })
      .catch(() => {
        if (active) setHourlyForecast([]);
      })
      .finally(() => {
        if (active) setForecastLoading(false);
      });
    return () => {
      active = false;
    };
  }, [homeWard, city]);

  // Dose calculation: 0.9 m3/hr resting/light activity, 1.5 m3/hr commuting/brisk walking
  // Assumes indoor filtration factor ~0.55 for home/work indoor hours
  const exposureSummary = useMemo(() => {
    if (!homeWard || !workWard) return null;
    const homePm = aqiToEstimatedPm25(homeWard.aqi ?? 0);
    const workPm = aqiToEstimatedPm25(workWard.aqi ?? 0);
    const commutePm = (homePm + workPm) / 2;

    const commuteHours = commuteMins / 60;
    const outdoorHours = outdoorMins / 60;
    const workHours = 8;
    const homeHours = Math.max(0, 24 - workHours - commuteHours - outdoorHours);

    const homeDoseUg = homePm * 0.55 * homeHours * 0.54;
    const workDoseUg = workPm * 0.55 * workHours * 0.6;
    const commuteDoseUg = commutePm * commuteHours * 1.2;
    const outdoorDoseUg = homePm * outdoorHours * 1.5;

    const totalUg = Math.round(homeDoseUg + workDoseUg + commuteDoseUg + outdoorDoseUg);
    // WHO 24h PM2.5 guideline (15 ug/m3) at ~14 m3/day * 0.65 avg indoor factor ≈ 136 ug/day reference budget
    const whoRefBudget = 136;
    const budgetPct = Math.round((totalUg / whoRefBudget) * 100);

    return {
      totalUg,
      budgetPct,
      commutePct: totalUg > 0 ? Math.round(((commuteDoseUg + outdoorDoseUg) / totalUg) * 100) : 0,
      homePm: Math.round(homePm),
      workPm: Math.round(workPm),
    };
  }, [homeWard, workWard, commuteMins, outdoorMins]);

  const windowInsights = useMemo(() => {
    if (hourlyForecast.length < 4) return null;
    const slice24 = hourlyForecast.slice(0, 24);
    let bestIdx = 0;
    let worstIdx = 0;
    let bestAvg = Infinity;
    let worstAvg = -Infinity;

    for (let i = 0; i < slice24.length - 1; i++) {
      const pairAvg = (slice24[i].predicted_aqi + slice24[i + 1].predicted_aqi) / 2;
      if (pairAvg < bestAvg) {
        bestAvg = pairAvg;
        bestIdx = i;
      }
      if (pairAvg > worstAvg) {
        worstAvg = pairAvg;
        worstIdx = i;
      }
    }

    const fmtHour = (pt: ForecastPoint) => {
      const d = new Date(pt.forecast_for);
      return Number.isNaN(d.getTime())
        ? `+${pt.horizon_hours}h`
        : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    };

    return {
      slice24,
      bestWindow: `${fmtHour(slice24[bestIdx])} – ${fmtHour(slice24[bestIdx + 1])}`,
      bestAqi: Math.round(bestAvg),
      worstWindow: `${fmtHour(slice24[worstIdx])} – ${fmtHour(slice24[worstIdx + 1])}`,
      worstAqi: Math.round(worstAvg),
    };
  }, [hourlyForecast]);

  const departureRecommendation = useMemo(() => {
    if (!hourlyForecast.length) return null;
    const slice = hourlyForecast.slice(0, 12);
    const plannedIdx = Math.min(slice.length - 1, Math.max(0, plannedDepartureOffset));
    const plannedPt = slice[plannedIdx];
    const bestPt = slice.reduce((best, cur) =>
      cur.predicted_aqi < best.predicted_aqi ? cur : best
    );
    const bestIdx = slice.indexOf(bestPt);
    const plannedPm = aqiToEstimatedPm25(plannedPt.predicted_aqi);
    const bestPm = aqiToEstimatedPm25(bestPt.predicted_aqi);
    const reductionPct =
      plannedPm > 0 ? Math.max(0, Math.round(((plannedPm - bestPm) / plannedPm) * 100)) : 0;
    const diffHours = bestIdx - plannedIdx;
    const fmt = (pt: ForecastPoint) => {
      const d = new Date(pt.forecast_for);
      return Number.isNaN(d.getTime())
        ? `+${pt.horizon_hours}h`
        : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    };
    return {
      plannedTime: fmt(plannedPt),
      plannedAqi: Math.round(plannedPt.predicted_aqi),
      bestTime: fmt(bestPt),
      bestAqi: Math.round(bestPt.predicted_aqi),
      reductionPct,
      shiftText:
        diffHours === 0
          ? "Your planned departure is already the cleanest window"
          : diffHours < 0
          ? `Leave ${Math.abs(diffHours)}h earlier (${fmt(bestPt)})`
          : `Delay ${diffHours}h (${fmt(bestPt)})`,
    };
  }, [hourlyForecast, plannedDepartureOffset]);

  const handleShareCleanAirCard = async () => {
    if (!homeWard || !workWard || !exposureSummary) return;
    const lines = [
      `AETHER Clean-Air Card (${city})`,
      `Route: ${homeWard.ward_name} -> ${workWard.ward_name}`,
      `Daily Inhaled PM2.5 Dose: ${exposureSummary.totalUg} ug/day (${exposureSummary.budgetPct}% of WHO 24h ref)`,
      windowInsights ? `Best Outdoor Window: ${windowInsights.bestWindow} (AQI ${windowInsights.bestAqi})` : "",
      departureRecommendation && departureRecommendation.reductionPct > 0
        ? `Departure Tip: ${departureRecommendation.shiftText} to cut commute PM2.5 by ${departureRecommendation.reductionPct}%`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: `AETHER Clean-Air Card · ${city}`, text: lines });
        setShareFeedback("Shared!");
      } else if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(lines);
        setShareFeedback("Copied Clean-Air Card!");
      }
    } catch {
      setShareFeedback("Unable to copy card");
    }
    setTimeout(() => setShareFeedback(null), 2500);
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setAlertBanner("Browser notifications are not supported on this device.");
      return;
    }
    if (Notification.permission === "denied") {
      setAlertBanner("Notifications are blocked in browser settings.");
      return;
    }
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm !== "granted") {
      setAlertBanner("Allow notification permission to receive proactive commute alerts.");
      return;
    }
    const next = !browserAlertsEnabled;
    setBrowserAlertsEnabled(next);
    try {
      window.localStorage.setItem("aether_browser_dose_alerts_v1", next ? "1" : "0");
    } catch {}
    if (next) {
      new Notification(`AETHER Alert Active · ${city}`, {
        body: `Monitoring your ${homeWard?.ward_name ?? city} -> ${workWard?.ward_name ?? city} commute against a ${doseAlertThresholdUg} ug daily limit.`,
      });
      setAlertBanner(`Proactive alerts armed (limit ${doseAlertThresholdUg} µg).`);
    } else {
      setAlertBanner("Browser threshold alerts paused.");
    }
  };

  const handleTestThresholdAlert = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setAlertBanner("Browser notifications unavailable — in-app alert threshold is active.");
      return;
    }
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm !== "granted") {
      setAlertBanner("Notification permission not granted.");
      return;
    }
    const currentUg = exposureSummary?.totalUg ?? 0;
    const body =
      currentUg > doseAlertThresholdUg
        ? `Estimated daily dose (${currentUg} ug) exceeds your ${doseAlertThresholdUg} ug limit. ${departureRecommendation?.shiftText ?? "Consider shifting departure."}`
        : `Current daily dose is ${currentUg} ug (under your ${doseAlertThresholdUg} ug limit).`;
    new Notification(`AETHER Dose Check · ${city}`, { body });
    setAlertBanner("Test notification sent.");
  };

  useEffect(() => {
    try {
      setBrowserAlertsEnabled(window.localStorage.getItem("aether_browser_dose_alerts_v1") === "1");
    } catch {}
  }, []);

  const handleCompareRoutes = async () => {
    if (!homeWard || !workWard) return;
    if (homeWard.ward_id === workWard.ward_id) {
      setRouteError("Select different Home and Work wards to compare commute routes.");
      return;
    }
    setRouteLoading(true);
    setRouteError(null);
    try {
      const res = await api.getCleanRoute(city, homeWard.lat, homeWard.lon, workWard.lat, workWard.lon);
      setRouteResult(res);
    } catch {
      setRouteError("Unable to compute OSRM clean-air route right now.");
    } finally {
      setRouteLoading(false);
    }
  };

  if (!wards.length) {
    return (
      <div className="rounded-2xl border border-border-subtle bg-surface-2 p-6 text-xs text-text-muted">
        Loading ward telemetry to build your Personal Exposure Twin…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Profile + Daily Exposure Twin */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Profile Controls */}
        <div className="lg:col-span-5 rounded-2xl border border-border-subtle bg-surface-2 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-text-primary flex items-center gap-2">
                <Footprints className="w-4 h-4 text-orange-500" />
                Your Daily Exposure Profile
              </h2>
              <p className="text-[11px] text-text-muted mt-0.5">
                Saved automatically for {city} · Personalize home, work &amp; commute
              </p>
            </div>
            {profileHydrated && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                <Check className="w-3 h-3" />
                Saved
              </span>
            )}
          </div>

          <div className="space-y-3">
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary mb-1">
                <Home className="w-3.5 h-3.5 text-sky-500" /> Home Ward
              </label>
              <select
                value={homeWardId}
                onChange={(e) => setHomeWardId(Number(e.target.value))}
                className="w-full rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2 text-xs text-text-primary"
              >
                {wards.map((w) => (
                  <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                    {w.ward_name} (AQI {Math.round(w.aqi ?? 0)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-text-secondary mb-1">
                <Briefcase className="w-3.5 h-3.5 text-amber-500" /> Work / School Ward
              </label>
              <select
                value={workWardId}
                onChange={(e) => setWorkWardId(Number(e.target.value))}
                className="w-full rounded-lg border border-border-subtle bg-surface-elevated px-3 py-2 text-xs text-text-primary"
              >
                {wards.map((w) => (
                  <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                    {w.ward_name} (AQI {Math.round(w.aqi ?? 0)})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Commute</span>
                  <span className="font-mono font-bold text-text-primary">{commuteMins} min</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={180}
                  step={5}
                  value={commuteMins}
                  onChange={(e) => setCommuteMins(Number(e.target.value))}
                  className="w-full accent-orange-500 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Outdoor Exercise</span>
                  <span className="font-mono font-bold text-text-primary">{outdoorMins} min</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={10}
                  value={outdoorMins}
                  onChange={(e) => setOutdoorMins(Number(e.target.value))}
                  className="w-full accent-orange-500 cursor-pointer"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Planned Departure</span>
                  <span className="font-mono font-bold text-text-primary">+{plannedDepartureOffset}h</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={11}
                  step={1}
                  value={plannedDepartureOffset}
                  onChange={(e) => setPlannedDepartureOffset(Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Dose Alert Limit</span>
                  <span className="font-mono font-bold text-text-primary">{doseAlertThresholdUg} µg</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={350}
                  step={10}
                  value={doseAlertThresholdUg}
                  onChange={(e) => setDoseAlertThresholdUg(Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface-elevated/80 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
                  <Bell className={`w-3.5 h-3.5 ${browserAlertsEnabled ? "text-emerald-500" : "text-amber-500"}`} />
                  <span>Proactive Dose &amp; Commute Alerts</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserAlerts()}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      browserAlertsEnabled
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                        : "bg-surface-2 border-border-subtle text-text-primary hover:border-border-hover"
                    }`}
                  >
                    {browserAlertsEnabled ? "Alerts Armed" : "Arm Browser Alerts"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTestThresholdAlert()}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-border-subtle bg-surface-2 text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>
              {alertBanner && (
                <p className="text-[11px] text-text-muted">{alertBanner}</p>
              )}
            </div>
          </div>
        </div>

        {/* Daily Inhaled Dose Ledger */}
        <div className="lg:col-span-7 rounded-2xl border border-border-subtle bg-surface-2 p-5 flex flex-col justify-between space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-orange-500">
                Personal Exposure Twin
              </span>
              <h3 className="text-lg font-bold text-text-primary mt-0.5">
                Estimated Daily Inhaled PM2.5 Dose
              </h3>
            </div>
            {exposureSummary && (
              <div className="text-right">
                <div className="text-3xl font-black font-mono text-text-primary">
                  {exposureSummary.totalUg} <span className="text-xs font-normal text-text-muted">µg/day</span>
                </div>
                <p
                  className={`text-[11px] font-semibold ${
                    exposureSummary.budgetPct > 150
                      ? "text-red-500"
                      : exposureSummary.budgetPct > 100
                      ? "text-amber-500"
                      : "text-emerald-500"
                  }`}
                >
                  {exposureSummary.budgetPct}% of WHO 24h reference budget
                </p>
              </div>
            )}
          </div>

          {exposureSummary && (
            <div className="space-y-3">
              <div className="h-3 w-full rounded-full bg-surface-elevated overflow-hidden border border-border-subtle">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, exposureSummary.budgetPct)}%`,
                    backgroundColor:
                      exposureSummary.budgetPct > 150
                        ? "#ef4444"
                        : exposureSummary.budgetPct > 100
                        ? "#f59e0b"
                        : "#10b981",
                  }}
                />
              </div>

              <div className="grid grid-cols-3 gap-3 text-xs">
                <div className="rounded-xl border border-border-subtle bg-surface-elevated p-3">
                  <p className="text-[10px] text-text-muted">Home Est. PM2.5</p>
                  <p className="text-base font-bold font-mono text-text-primary mt-0.5">
                    {exposureSummary.homePm} µg/m³
                  </p>
                </div>
                <div className="rounded-xl border border-border-subtle bg-surface-elevated p-3">
                  <p className="text-[10px] text-text-muted">Work Est. PM2.5</p>
                  <p className="text-base font-bold font-mono text-text-primary mt-0.5">
                    {exposureSummary.workPm} µg/m³
                  </p>
                </div>
                <div className="rounded-xl border border-border-subtle bg-surface-elevated p-3">
                  <p className="text-[10px] text-text-muted">Transit + Outdoor Share</p>
                  <p className="text-base font-bold font-mono text-orange-500 mt-0.5">
                    {exposureSummary.commutePct}%
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                      exposureSummary.totalUg > doseAlertThresholdUg
                        ? "bg-red-500/12 border-red-500/30 text-red-700 dark:text-red-300"
                        : "bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    {exposureSummary.totalUg > doseAlertThresholdUg
                      ? `Exceeds your ${doseAlertThresholdUg} µg/day limit by +${exposureSummary.totalUg - doseAlertThresholdUg} µg`
                      : `Within your ${doseAlertThresholdUg} µg/day personal limit`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleShareCleanAirCard}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-border-subtle bg-surface-elevated hover:border-orange-500/40 text-[11px] font-semibold text-text-primary transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-orange-500" />
                    <span>{shareFeedback || "Share My Clean-Air Card"}</span>
                  </button>
                  {onOpenAlerts && (
                    <button
                      type="button"
                      onClick={onOpenAlerts}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/15 border border-orange-500/30 text-[11px] font-semibold text-orange-700 dark:text-orange-300 hover:bg-orange-500/25 transition-colors cursor-pointer"
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>Set Alert</span>
                    </button>
                  )}
                </div>
              </div>

              {departureRecommendation && (
                <div className="rounded-xl border border-sky-500/25 bg-sky-500/8 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
                    <span className="font-semibold text-text-primary">
                      Departure Optimizer: {departureRecommendation.shiftText}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-sky-600 dark:text-sky-300">
                    {departureRecommendation.reductionPct > 0
                      ? `Cuts commute PM2.5 by ${departureRecommendation.reductionPct}% (AQI ${departureRecommendation.plannedAqi} → ${departureRecommendation.bestAqi})`
                      : `Optimal AQI ${departureRecommendation.bestAqi}`}
                  </span>
                </div>
              )}

              <p className="text-[10px] text-text-muted">
                Indicative physics estimate derived from live ward AQI, standard indoor filtration (0.55×), and activity ventilation rates.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* 24-Hour Best Outdoor Window Planner */}
      <div className="rounded-2xl border border-border-subtle bg-surface-2 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-500" />
              24-Hour Best Outdoor Window — {homeWard?.ward_name}
            </h3>
            <p className="text-[11px] text-text-muted">
              Based on live 24-hour ward forecast trajectory
            </p>
          </div>
          {windowInsights && (
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/12 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Best: {windowInsights.bestWindow} (AQI {windowInsights.bestAqi})
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/12 border border-red-500/30 text-red-700 dark:text-red-300 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5" />
                Avoid: {windowInsights.worstWindow} (AQI {windowInsights.worstAqi})
              </span>
            </div>
          )}
        </div>

        {forecastLoading ? (
          <div className="h-20 rounded-xl skeleton" />
        ) : windowInsights ? (
          <div className="space-y-2">
            <div className="grid grid-cols-12 sm:grid-cols-24 gap-1 items-end h-20 pt-2">
              {windowInsights.slice24.map((pt, idx) => {
                const maxBar = Math.max(200, windowInsights.worstAqi + 20);
                const pct = Math.max(15, Math.min(100, (pt.predicted_aqi / maxBar) * 100));
                const d = new Date(pt.forecast_for);
                const lbl = Number.isNaN(d.getTime()) ? `+${pt.horizon_hours}h` : `${d.getHours()}h`;
                return (
                  <div
                    key={idx}
                    title={`${lbl}: AQI ${Math.round(pt.predicted_aqi)} (${getAQILevel(pt.predicted_aqi).label})`}
                    className="flex flex-col items-center gap-1 h-full justify-end group"
                  >
                    <div
                      className="w-full rounded-t transition-all group-hover:opacity-80"
                      style={{
                        height: `${pct}%`,
                        backgroundColor: getAQIColor(pt.predicted_aqi),
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between text-[10px] font-mono text-text-muted">
              <span>Now</span>
              <span>+6h</span>
              <span>+12h</span>
              <span>+18h</span>
              <span>+24h</span>
            </div>
          </div>
        ) : (
          <p className="text-xs text-text-muted">24-hour forecast unavailable for this ward right now.</p>
        )}
      </div>

      {/* Side-by-Side Cleanest vs Fastest Commute */}
      <div className="rounded-2xl border border-border-subtle bg-surface-2 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
              <Navigation className="w-4 h-4 text-sky-500" />
              Cleanest vs. Fastest Commute Comparison
            </h3>
            <p className="text-[11px] text-text-muted">
              Compare live OSRM routes between {homeWard?.ward_name} and {workWard?.ward_name}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCompareRoutes}
              disabled={routeLoading}
              className="px-4 py-2 rounded-xl bg-accent-solid hover:bg-orange-400 disabled:opacity-50 text-on-accent text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{routeLoading ? "Computing Routes…" : "Compare Live Routes"}</span>
            </button>
            <Link
              href={`/dashboard?city=${encodeURIComponent(city)}`}
              className="px-3 py-2 rounded-xl border border-border-subtle bg-surface-elevated hover:border-border-hover text-xs font-medium text-text-primary inline-flex items-center gap-1"
            >
              <span>Map View</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Planned Departure</span>
                  <span className="font-mono font-bold text-text-primary">+{plannedDepartureOffset}h</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={11}
                  step={1}
                  value={plannedDepartureOffset}
                  onChange={(e) => setPlannedDepartureOffset(Number(e.target.value))}
                  className="w-full accent-sky-500 cursor-pointer"
                />
              </div>
              <div>
                <div className="flex justify-between text-[11px] text-text-secondary mb-1">
                  <span>Dose Alert Limit</span>
                  <span className="font-mono font-bold text-text-primary">{doseAlertThresholdUg} µg</span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={350}
                  step={10}
                  value={doseAlertThresholdUg}
                  onChange={(e) => setDoseAlertThresholdUg(Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface-elevated/80 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-text-primary">
                  <Bell className={`w-3.5 h-3.5 ${browserAlertsEnabled ? "text-emerald-500" : "text-amber-500"}`} />
                  <span>Proactive Dose &amp; Commute Alerts</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleEnableBrowserAlerts()}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                      browserAlertsEnabled
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300"
                        : "bg-surface-2 border-border-subtle text-text-primary hover:border-border-hover"
                    }`}
                  >
                    {browserAlertsEnabled ? "Alerts Armed" : "Arm Browser Alerts"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTestThresholdAlert()}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-medium border border-border-subtle bg-surface-2 text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>
              {alertBanner && (
                <p className="text-[11px] text-text-muted">{alertBanner}</p>
              )}
            </div>
          </div>
        </div>

        {routeError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            {routeError}
          </div>
        )}

        {(routeResult?.fastest_route || routeResult?.clean_route) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              routeResult.fastest_route
                ? { kind: "fastest" as const, label: "Fastest Route", leg: routeResult.fastest_route }
                : null,
              routeResult.clean_route
                ? { kind: "cleanest" as const, label: "Cleanest Air Route", leg: routeResult.clean_route }
                : null,
            ]
              .filter((x): x is NonNullable<typeof x> => x !== null)
              .map(({ kind, label, leg }) => {
                const fastestDose = routeResult.fastest_route?.inhaledDoseUg ?? 0;
                const cleanestDose = routeResult.clean_route?.inhaledDoseUg ?? 0;
                const savedPct =
                  fastestDose > 0 && cleanestDose > 0 && fastestDose > cleanestDose
                    ? Math.round(((fastestDose - cleanestDose) / fastestDose) * 100)
                    : 0;
                return (
                  <div
                    key={kind}
                    className={`rounded-xl border p-4 space-y-2 ${
                      kind === "cleanest"
                        ? "border-emerald-500/40 bg-emerald-500/5"
                        : "border-border-subtle bg-surface-elevated"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-text-primary">{label}</span>
                      <span
                        className="font-mono text-xs font-black px-2 py-0.5 rounded-full bg-surface-2 border border-border-subtle"
                        style={{ color: getAQITextColor(leg.avgAqi) }}
                      >
                        Avg AQI {Math.round(leg.avgAqi)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs pt-1">
                      <div>
                        <p className="text-[10px] text-text-muted">Duration</p>
                        <p className="font-bold text-text-primary">{leg.durationMins} min</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-text-muted">Distance</p>
                        <p className="font-bold text-text-primary">{leg.distanceKm} km</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-text-muted">Inhaled Dose</p>
                        <p className="font-bold text-text-primary">{leg.inhaledDoseUg} µg</p>
                      </div>
                    </div>
                    {kind === "cleanest" && savedPct > 0 && (
                      <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 pt-1">
                        ✓ Saves {savedPct}% PM2.5 exposure compared to fastest route
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </div>
    </div>
  );
}
