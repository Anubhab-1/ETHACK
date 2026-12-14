"use client";

import { Footprints, Users, HeartPulse, Wind, Clock, ShieldCheck } from "lucide-react";

interface ActivitySafetyStripProps {
  aqi: number | null;
  locationLabel: string;
  dominantPollutant?: string | null;
  cleanestWindow?: { horizon_hours: number; avg_aqi: number } | null;
  className?: string;
}

type SafetyTier = "safe" | "caution" | "avoid";

interface ActivityVerdict {
  id: string;
  title: string;
  tier: SafetyTier;
  badge: string;
  guidance: string;
  icon: typeof Footprints;
}

const TIER_STYLES: Record<SafetyTier, string> = {
  safe: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  caution: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30",
  avoid: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
};

function getPollutantTip(dominant?: string | null, aqi?: number | null): string | null {
  if (aqi === null || aqi === undefined) return null;
  const p = (dominant || "").toUpperCase();
  if (p.includes("PM2") || p.includes("PM10")) {
    return aqi > 150
      ? "Fine dust (PM2.5) is elevated — wear an N95 mask on main roads."
      : "Particulate dust is moderate — avoid dusty construction stretches.";
  }
  if (p.includes("NO2")) {
    return "Traffic NO₂ is elevated — prefer side streets over arterial highways.";
  }
  if (p.includes("O3")) {
    return "Ground ozone peaks in afternoon sun — schedule outdoor exercise early or after sunset.";
  }
  return aqi > 150
    ? "Keep high-exertion outdoor trips brief until dispersion improves."
    : null;
}

export function ActivitySafetyStrip({
  aqi,
  locationLabel,
  dominantPollutant,
  cleanestWindow,
  className = "",
}: ActivitySafetyStripProps) {
  if (aqi === null || aqi === undefined) return null;

  const roundedAqi = Math.round(aqi);
  const activities: ActivityVerdict[] = [
    {
      id: "run",
      title: "Outdoor Run",
      tier: roundedAqi <= 100 ? "safe" : roundedAqi <= 200 ? "caution" : "avoid",
      badge: roundedAqi <= 100 ? "Safe" : roundedAqi <= 200 ? "Caution" : "Avoid",
      guidance:
        roundedAqi <= 100
          ? "Normal pace outdoors."
          : roundedAqi <= 200
            ? "Shorten intense runs; pick parks."
            : "Move cardio indoors today.",
      icon: Footprints,
    },
    {
      id: "kids",
      title: "Kids & School Play",
      tier: roundedAqi <= 100 ? "safe" : roundedAqi <= 150 ? "caution" : "avoid",
      badge: roundedAqi <= 100 ? "Safe" : roundedAqi <= 150 ? "Caution" : "Avoid",
      guidance:
        roundedAqi <= 100
          ? "Normal outdoor play is fine."
          : roundedAqi <= 150
            ? "Limit heavy midday exertion."
            : "Keep recess & play indoors.",
      icon: Users,
    },
    {
      id: "elderly",
      title: "Elderly & Asthma",
      tier: roundedAqi <= 50 ? "safe" : roundedAqi <= 100 ? "caution" : "avoid",
      badge: roundedAqi <= 50 ? "Safe" : roundedAqi <= 100 ? "Caution" : "Avoid",
      guidance:
        roundedAqi <= 50
          ? "Normal outdoor routine."
          : roundedAqi <= 100
            ? "Lighter pace; keep inhaler handy."
            : "Stay indoors; N95 if stepping out.",
      icon: HeartPulse,
    },
    {
      id: "windows",
      title: "Open Windows",
      tier: roundedAqi <= 100 ? "safe" : roundedAqi <= 150 ? "caution" : "avoid",
      badge: roundedAqi <= 100 ? "Safe" : roundedAqi <= 150 ? "Brief Only" : "Keep Shut",
      guidance:
        roundedAqi <= 100
          ? "Cross-ventilate rooms freely."
          : roundedAqi <= 150
            ? "Air out briefly in cleanest window."
            : "Keep shut; run purifier if available.",
      icon: Wind,
    },
  ];

  const pollutantTip = getPollutantTip(dominantPollutant, roundedAqi);

  return (
    <div className={`space-y-3 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-orange-500 shrink-0" />
          <h3 className="text-xs sm:text-sm font-bold text-[var(--text-primary)]">
            Is it safe right now in {locationLabel}?
          </h3>
        </div>
        {cleanestWindow && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
            <Clock className="w-3 h-3 shrink-0" />
            Best window: +{cleanestWindow.horizon_hours}h (~AQI {Math.round(cleanestWindow.avg_aqi)})
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {activities.map((act) => {
          const Icon = act.icon;
          return (
            <div
              key={act.id}
              className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-elevated)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)] truncate">
                  <Icon className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  <span className="truncate">{act.title}</span>
                </span>
                <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border shrink-0 ${TIER_STYLES[act.tier]}`}>
                  {act.badge}
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] leading-snug">{act.guidance}</p>
            </div>
          );
        })}
      </div>

      {pollutantTip && (
        <p className="text-[11px] text-[var(--text-muted)]">
          💡 <span className="font-medium text-[var(--text-secondary)]">{pollutantTip}</span>
        </p>
      )}
    </div>
  );
}
