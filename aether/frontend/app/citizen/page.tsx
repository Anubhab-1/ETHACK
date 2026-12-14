"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/AppShell";

const AdvisoryMarkdown = dynamic(
  () =>
    Promise.all([import("react-markdown"), import("remark-gfm")]).then(([rm, gfm]) => {
      const ReactMarkdown = rm.default;
      const remarkGfm = gfm.default;
      return function AdvisoryMarkdownView({ content }: { content: string }) {
        return <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>;
      };
    }),
  {
    ssr: false,
    loading: () => <div className="h-16 rounded-xl skeleton" />,
  }
);
import { useAether } from "@/lib/AetherContext";
import { useAuth } from "@/lib/AuthContext";
import { api, API_BASE, getCsrfToken, isSourceMock, MockSource, CitizenReport, HeatmapPoint, AnywhereAqiResponse } from "@/lib/api";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import { getAQILevel, getAQITextColor } from "@/lib/aqi-colors";
import { getCitizenStrings } from "@/lib/citizen-i18n";
import { AnimatedNumber, StaggerContainer, StaggerItem } from "@/components/MotionPrimitives";
import { ActivitySafetyStrip } from "@/components/ActivitySafetyStrip";
import {
  FileText,
  Bell,
  MessageSquare,
  ThumbsUp,
  Upload,
  Send,
  CheckCircle2,
  ShieldAlert,
  HeartPulse,
  ArrowRight,
  MoreHorizontal,
  Trash2,
  Footprints,
  Globe,
  Plus,
  X,
} from "lucide-react";
import { ExposureTwinPanel } from "@/components/ExposureTwinPanel";

type CitizenTab = "reports" | "exposure" | "alerts" | "advisory";

export default function CitizenHubPage() {
  const router = useRouter();
  const { city, selectedWardId } = useAether();
  const { user } = useAuth();
  const [tab, setTab] = useState<CitizenTab>("exposure");
  const [wards, setWards] = useState<HeatmapPoint[]>([]);
  const [pinnedCities, setPinnedCities] = useState<string[]>([]);
  const [pinnedData, setPinnedData] = useState<Record<string, AnywhereAqiResponse>>({});
  const [pinInput, setPinInput] = useState("");
  const [pinLoading, setPinLoading] = useState(false);
  const [reports, setReports] = useState<CitizenReport[]>([]);
  const [myReportsOnly, setMyReportsOnly] = useState(false);
  const [feedFilter, setFeedFilter] = useState<"all" | "verified" | "resolved">("all");
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [confirmDeleteReport, setConfirmDeleteReport] = useState<CitizenReport | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [heatmapLoading, setHeatmapLoading] = useState(true);
  const [reportsLoading, setReportsLoading] = useState(true);
  const [heatmapError, setHeatmapError] = useState<string | null>(null);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [usingMock, setUsingMock] = useState(false);
  const [slowLoad, setSlowLoad] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("aether_pinned_cities_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setPinnedCities(parsed.filter((x): x is string => typeof x === "string").slice(0, 5));
        }
      }
    } catch { }
  }, []);

  useEffect(() => {
    if (pinnedCities.length === 0) return;
    let active = true;
    (async () => {
      for (const q of pinnedCities) {
        if (pinnedData[q]) continue;
        try {
          const res = await api.anywhereAqi({ q });
          if (active) {
            setPinnedData((prev) => ({ ...prev, [q]: res }));
          }
        } catch { }
      }
    })();
    return () => {
      active = false;
    };
  }, [pinnedCities, pinnedData]);

  useEffect(() => {
    setUsingMock(isSourceMock("heatmap"));
    const onMode = (e: Event) => {
      const detail = (e as CustomEvent<{ isMock: boolean; sources?: MockSource[] }>).detail;
      if (detail) {
        setUsingMock(detail.sources ? detail.sources.includes("heatmap") : detail.isMock);
      }
    };
    window.addEventListener("aether:data-mode", onMode);
    return () => window.removeEventListener("aether:data-mode", onMode);
  }, []);

  useEffect(() => {
    if (!heatmapLoading || wards.length > 0) {
      setSlowLoad(false);
      return;
    }
    const timer = setTimeout(() => setSlowLoad(true), 4000);
    return () => clearTimeout(timer);
  }, [heatmapLoading, wards.length]);

  // Report form
  const [wardId, setWardId] = useState<number>(selectedWardId || 1);
  const [reporterName, setReporterName] = useState("");
  const [reportType, setReportType] = useState("garbage_burning");
  const [severity, setSeverity] = useState("high");
  const [description, setDescription] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Alert subscription form
  const [alertEmail, setAlertEmail] = useState("");
  const [alertPhone, setAlertPhone] = useState("");
  const [alertLevel, setAlertLevel] = useState("poor");
  const [subscribing, setSubscribing] = useState(false);

  // Advisory chat
  const [question, setQuestion] = useState("");
  const [language, setLanguage] = useState("en");
  const [answer, setAnswer] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const langParam = params.get("lang");
      if (langParam === "bn" || langParam === "hi" || langParam === "en") {
        setLanguage(langParam);
      }
      if (params.get("mine") === "1") {
        setMyReportsOnly(true);
      }
    }
  }, []);

  const t = getCitizenStrings(language);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handlePinCity = async (rawQuery: string) => {
    const q = rawQuery.trim();
    if (!q || pinnedCities.some((c) => c.toLowerCase() === q.toLowerCase())) {
      setPinInput("");
      return;
    }
    setPinLoading(true);
    try {
      const res = await api.anywhereAqi({ q });
      const next = [q, ...pinnedCities].slice(0, 5);
      setPinnedCities(next);
      setPinnedData((prev) => ({ ...prev, [q]: res }));
      setPinInput("");
      try {
        window.localStorage.setItem("aether_pinned_cities_v1", JSON.stringify(next));
      } catch { }
    } catch {
      showToast(`Could not find live air data for "${q}".`);
    } finally {
      setPinLoading(false);
    }
  };

  const handleUnpinCity = (q: string) => {
    const next = pinnedCities.filter((c) => c !== q);
    setPinnedCities(next);
    try {
      window.localStorage.setItem("aether_pinned_cities_v1", JSON.stringify(next));
    } catch { }
  };

  const loadHeatmap = useCallback(async () => {
    setHeatmapLoading(true);
    setHeatmapError(null);
    try {
      const w = await api.heatmap(city);
      setWards(w);
      if (selectedWardId && w.some((pt) => pt.ward_id === selectedWardId)) {
        setWardId(selectedWardId);
      } else if (w.length > 0) {
        setWardId(w[0].ward_id);
      }
    } catch {
      setHeatmapError(`Unable to load ${city} ward AQI snapshot.`);
    } finally {
      setHeatmapLoading(false);
    }
  }, [city, selectedWardId]);

  const loadReports = useCallback(async () => {
    if (myReportsOnly && !user) {
      setReports([]);
      setReportsLoading(false);
      return;
    }
    setReportsLoading(true);
    setReportsError(null);
    try {
      const r = await api.citizenReports(city, myReportsOnly);
      setReports(r);
    } catch {
      setReportsError(`Unable to load community reports for ${city}.`);
    } finally {
      setReportsLoading(false);
    }
  }, [city, myReportsOnly, user]);

  const loadData = useCallback(() => {
    void loadHeatmap();
    void loadReports();
  }, [loadHeatmap, loadReports]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const onRecovered = () => {
      void loadData();
    };
    window.addEventListener("aether:backend-recovered", onRecovered);
    return () => window.removeEventListener("aether:backend-recovered", onRecovered);
  }, [loadData]);

  const handlePhotoUpload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const csrf = getCsrfToken();
      const res = await fetch(`${API_BASE}/api/reports/upload-photo`, {
        method: "POST",
        credentials: "include",
        headers: csrf ? { "X-CSRF-Token": csrf } : {},
        body: fd,
      });
      if (!res.ok) throw new Error("Upload failed");
      const data = await res.json();
      setPhotoUrl(data.photo_url);
      showToast("Photo uploaded.");
    } catch {
      showToast("Photo upload failed (JPEG/PNG/WebP under 5MB).");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) return;
    setSubmitting(true);
    const ward = wards.find((w) => w.ward_id === wardId) || wards[0];
    try {
      await api.createCitizenReport({
        ward_id: wardId,
        city,
        reporter_name: reporterName.trim() || "Anonymous Citizen",
        report_type: reportType,
        description: description.trim(),
        severity,
        lat: ward?.lat ?? 0,
        lon: ward?.lon ?? 0,
        photo_url: photoUrl,
      });
      setDescription("");
      setPhotoUrl(undefined);
      showToast("Incident reported and queued for verification.");
      await loadData();
    } catch {
      showToast("Could not submit report.");
    } finally {
      setSubmitting(false);
    }
  };

  const [upvotingId, setUpvotingId] = useState<number | null>(null);

  const handleUpvote = async (id: number) => {
    if (!user) {
      router.push("/login?next=/citizen");
      return;
    }
    if (upvotingId === id) return;
    setUpvotingId(id);
    try {
      const updated = await api.upvoteCitizenReport(id);
      setReports((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                upvote_count: updated.upvote_count,
                user_has_upvoted: true,
                is_verified: updated.is_verified,
                linked_action_id: updated.linked_action_id,
                linked_action_status: updated.linked_action_status,
                status: updated.status,
              }
            : r
        )
      );
    } catch {
      showToast("You have already upvoted this report.");
    } finally {
      setUpvotingId(null);
    }
  };

  const handleReportStatusChange = async (id: number, status: "verified" | "resolved") => {
    try {
      const updated = await api.updateCitizenReportStatus(id, status);
      setReports((prev) => prev.map((r) => (r.id === id ? updated : r)));
      showToast(`Report marked ${status}.`);
    } catch {
      showToast("Official permissions required to update report status.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteReport) return;
    setDeleting(true);
    try {
      await api.deleteCitizenReport(confirmDeleteReport.id);
      setReports((prev) => prev.filter((r) => r.id !== confirmDeleteReport.id));
      setConfirmDeleteReport(null);
      showToast("Report deleted.");
    } catch {
      showToast("You do not have permission to delete this report.");
    } finally {
      setDeleting(false);
    }
  };

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertEmail.trim() && !alertPhone.trim()) {
      showToast("Enter an email or phone number.");
      return;
    }
    setSubscribing(true);
    try {
      await api.subscribeAlerts({
        city,
        ward_id: wardId,
        email: alertEmail.trim() || undefined,
        phone_number: alertPhone.trim() || undefined,
        language,
        notify_level: alertLevel,
      });
      setAlertEmail("");
      setAlertPhone("");
      showToast(`Subscribed to ${city} AQI alerts.`);
    } catch {
      showToast("Subscription failed.");
    } finally {
      setSubscribing(false);
    }
  };

  const handleAsk = async (qText?: string) => {
    const query = (qText ?? question).trim();
    if (!query) return;
    setAsking(true);
    setAnswer(null);
    const ward = wards.find((w) => w.ward_id === wardId);
    try {
      const res = await api.askAdvisory(query, language, ward?.lat, ward?.lon);
      setAnswer(res.answer);
    } catch {
      setAnswer("Unable to reach Advisory AI right now. Please try again.");
    } finally {
      setAsking(false);
    }
  };

  return (
    <AppShell>
      <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-6">
        <div className="rounded-2xl border border-border-subtle bg-surface-2/85 backdrop-blur-xl p-4 sm:p-5 shadow-lg flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-text-primary tracking-tight">Citizen &amp; Advisory Hub</h1>
              <ProvenanceBadge sourceType="interpolated" label="Ward-Level Public Feed" />
            </div>
            <p className="text-xs text-text-muted mt-0.5">
              {city} Personal Exposure Twin · Clean-air commute routing, global city pins, incident reporting &amp; alerts
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Select language"
              className="bg-surface-elevated border border-border-subtle rounded-full px-3 py-1.5 text-xs font-medium text-text-primary cursor-pointer"
            >
              <option value="en" className="bg-surface-2 text-text-primary">English (EN)</option>
              <option value="bn" className="bg-surface-2 text-text-primary">বাংলা (BN)</option>
              <option value="hi" className="bg-surface-2 text-text-primary">हिन्दी (HI)</option>
            </select>
            {(
              [
                { id: "exposure", label: t.tabExposure, icon: Footprints },
                { id: "reports", label: t.tabReports, icon: FileText },
                { id: "alerts", label: t.tabAlerts, icon: Bell },
                { id: "advisory", label: t.tabAdvisory, icon: MessageSquare },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border active:scale-[0.98] ${tab === item.id
                      ? "bg-orange-500/20 border-orange-500/50 text-orange-800 dark:text-orange-300 shadow-sm"
                      : "bg-surface-elevated border-border-subtle text-text-muted hover:text-text-primary"
                    }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Pinned Global Cities Bar (Anywhere AQI) */}
        <div className="rounded-2xl border border-border-subtle bg-surface-2/70 backdrop-blur-xl p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky-400" />
              <span className="text-xs font-bold text-text-primary">{t.pinnedTitle}</span>
              <span className="text-[11px] text-text-muted">{t.pinnedSubtitle}</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handlePinCity(pinInput);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Pin any city (e.g. Bengaluru)..."
                aria-label="Pin any city for live AQI"
                className="w-44 sm:w-52 rounded-full border border-border-subtle bg-surface-elevated px-3 py-1 text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={pinLoading || !pinInput.trim()}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-sky-500/15 border border-sky-400/35 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{pinLoading ? "Pinning..." : "Pin"}</span>
              </button>
            </form>
          </div>

          {pinnedCities.length === 0 ? (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
              <span>Quick pin:</span>
              {["Bengaluru", "Pune", "London"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => void handlePinCity(preset)}
                  className="px-2.5 py-0.5 rounded-full border border-border-subtle bg-surface-elevated hover:border-sky-400/40 text-text-secondary hover:text-text-primary cursor-pointer transition-colors"
                >
                  + {preset}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {pinnedCities.map((q) => {
                const item = pinnedData[q];
                const aqiVal = item?.aqi ?? null;
                return (
                  <div
                    key={q}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-border-subtle bg-surface-elevated text-xs"
                  >
                    <span className="font-semibold text-text-primary">{item?.location_name?.split(",")[0] ?? q}</span>
                    <span
                      className="font-mono font-bold"
                      style={{ color: aqiVal !== null ? getAQITextColor(aqiVal) : undefined }}
                    >
                      {aqiVal !== null ? `AQI ${aqiVal}` : "Loading…"}
                    </span>
                    {item?.dominant_pollutant && (
                      <span className="text-[10px] font-mono text-text-muted">{item.dominant_pollutant}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleUnpinCity(q)}
                      aria-label={`Unpin ${q}`}
                      className="text-text-muted hover:text-text-primary cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {/* Glanceable Ward Health Card */}
        {heatmapLoading && wards.length === 0 ? (
          <div
            role="status"
            aria-live="polite"
            className="min-h-[136px] rounded-2xl skeleton flex items-center justify-center p-4"
          >
            {slowLoad && (
              <p className="text-xs font-medium text-text-secondary bg-surface-2/90 px-3.5 py-1.5 rounded-full border border-border-subtle shadow-sm">
                Waking up the server, this can take a few seconds…
              </p>
            )}
          </div>
        ) : heatmapError && wards.length === 0 ? (
          <div className="p-4 sm:p-5 rounded-2xl surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-text-primary">{heatmapError}</p>
              <p className="text-xs text-text-muted">Check your connection or retry fetching live ward telemetry.</p>
            </div>
            <button
              type="button"
              onClick={() => void loadHeatmap()}
              style={{ backgroundColor: "var(--accent-solid)", color: "var(--on-accent)" }}
              className="px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer shrink-0 active:scale-[0.98]"
            >
              Retry
            </button>
          </div>
        ) : (() => {
          const activeWard = wards.find((w) => w.ward_id === wardId) || wards[0];
          if (!activeWard || activeWard.aqi === null) return null;
          const wardAqi = activeWard.aqi;
          const level = getAQILevel(wardAqi);
          const aqiText = getAQITextColor(wardAqi);
          const advice =
            wardAqi <= 100
              ? t.adviceGood
              : wardAqi <= 200
                ? t.adviceModerate
                : t.adviceUnhealthy;
          const localizedCat = t.categories[level.label] || level.label;
          return (
            <div className="p-4 sm:p-5 rounded-2xl surface-card space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-text-muted">
                      <HeartPulse className="w-3.5 h-3.5 text-orange-500" />
                      {t.snapshotTitle}
                    </span>
                    <span className="text-xs font-semibold text-text-primary truncate">{activeWard.ward_name}</span>
                    {usingMock && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300">
                        Demo data · live feed unavailable
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <span className="text-2xl font-black font-mono" style={{ color: aqiText }}>
                      <AnimatedNumber value={Math.round(wardAqi)} />
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full border border-border-subtle bg-surface-elevated" style={{ color: aqiText }}>
                      <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                      {localizedCat}
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed max-w-2xl">{advice}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTab("reports");
                    document.getElementById("citizen-report-form")?.scrollIntoView({ behavior: "smooth" });
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer shrink-0 active:scale-[0.98]"
                >
                  <span>{t.reportCta}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <ActivitySafetyStrip
                aqi={wardAqi}
                locationLabel={activeWard.ward_name}
              />
            </div>
          );
        })()}

        {/* TAB 1: REPORTS & FEED */}
        {tab === "reports" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {!user ? (
              <div
                id="citizen-report-form"
                className="lg:col-span-5 p-6 rounded-2xl surface-card space-y-3 h-fit"
              >
                <h2 className="text-sm font-bold text-text-primary">Report Pollution Incident</h2>
                <p className="text-xs text-text-secondary leading-relaxed">
                  Sign in to submit pollution incidents, attach site photos, or upvote community reports in {city}.
                </p>
                <Link
                  href="/login?next=/citizen"
                  style={{ backgroundColor: "var(--accent-solid)", color: "var(--on-accent)" }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold active:scale-[0.98]"
                >
                  <span>Sign in to report</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ) : (
              <form
                id="citizen-report-form"
                onSubmit={handleSubmitReport}
                className="lg:col-span-5 p-5 rounded-2xl surface-card space-y-3 h-fit"
              >
                <h2 className="text-sm font-bold text-text-primary">Report Pollution Incident</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="Select ward"
                    value={wardId}
                    onChange={(e) => setWardId(Number(e.target.value))}
                    className="bg-surface-elevated border border-border-subtle rounded-lg px-2.5 py-2 text-xs text-text-primary"
                  >
                    {wards.map((w) => (
                      <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                        {w.ward_name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Select pollution incident type"
                    value={reportType}
                    onChange={(e) => setReportType(e.target.value)}
                    className="bg-surface-elevated border border-border-subtle rounded-lg px-2.5 py-2 text-xs text-text-primary"
                  >
                    <option value="garbage_burning" className="bg-surface-2 text-text-primary">Garbage Burning</option>
                    <option value="construction_dust" className="bg-surface-2 text-text-primary">Construction Dust</option>
                    <option value="industrial_smoke" className="bg-surface-2 text-text-primary">Industrial Smoke</option>
                    <option value="diesel_traffic" className="bg-surface-2 text-text-primary">Diesel / Traffic</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={reporterName}
                    onChange={(e) => setReporterName(e.target.value)}
                    placeholder="Your name (optional)"
                    className="bg-surface-elevated border border-border-subtle rounded-lg px-2.5 py-2 text-xs text-text-primary placeholder:text-text-muted"
                  />
                  <select
                    aria-label="Select severity level"
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value)}
                    className="bg-surface-elevated border border-border-subtle rounded-lg px-2.5 py-2 text-xs text-text-primary"
                  >
                    <option value="medium" className="bg-surface-2 text-text-primary">Medium Severity</option>
                    <option value="high" className="bg-surface-2 text-text-primary">High Severity</option>
                    <option value="critical" className="bg-surface-2 text-text-primary">Critical</option>
                  </select>
                </div>

                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what you observe (smoke, dust, odor, location landmark)..."
                  className="w-full bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted resize-none"
                />

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-xs text-text-secondary cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploading ? "Uploading..." : photoUrl ? "Photo Attached" : "Attach Photo"}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handlePhotoUpload(f);
                      }}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer active:scale-[0.98]"
                  >
                    {submitting ? "Submitting..." : "Submit Report"}
                  </button>
                </div>
              </form>
            )}

            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-text-primary">
                  {myReportsOnly ? `My Reports (${reports.length})` : `Verified Citizen Feed (${reports.length})`}
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: `All (${reports.length})` },
                      {
                        id: "verified",
                        label: `Verified (${reports.filter((r) => r.is_verified || r.status === "verified" || r.linked_action_id != null).length})`,
                      },
                      {
                        id: "resolved",
                        label: `Resolved (${reports.filter((r) => r.status === "resolved" || r.linked_action_status === "resolved").length})`,
                      },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFeedFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                        feedFilter === f.id
                          ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                          : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-text-primary"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                  {user && (
                    <button
                      type="button"
                      onClick={() => setMyReportsOnly((v) => !v)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${myReportsOnly
                          ? "bg-orange-500/15 border-orange-500/40 text-orange-800 dark:text-orange-400"
                          : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-text-primary"
                        }`}
                    >
                      My reports
                    </button>
                  )}
                </div>
              </div>
              {reportsLoading && reports.length === 0 ? (
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-[88px] rounded-xl skeleton" />
                  ))}
                </div>
              ) : reportsError ? (
                <div className="p-6 rounded-2xl surface-card text-center space-y-3">
                  <p className="text-sm font-semibold text-text-primary">{reportsError}</p>
                  <button
                    type="button"
                    onClick={() => void loadReports()}
                    style={{ backgroundColor: "var(--accent-solid)", color: "var(--on-accent)" }}
                    className="px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer active:scale-[0.98]"
                  >
                    Retry
                  </button>
                </div>
              ) : reports.length === 0 ? (
                <div className="p-8 rounded-2xl surface-card text-center space-y-2">
                  <p className="text-sm font-semibold text-text-primary">No reports in {city} yet</p>
                  <p className="text-xs text-text-muted">Be the first resident to report local smoke, dust, or emissions.</p>
                </div>
              ) : (
                <StaggerContainer className="space-y-3">
                  {reports
                    .filter((rep) => {
                      const isResolved = rep.status === "resolved" || rep.linked_action_status === "resolved";
                      const isVerified = Boolean(rep.is_verified || rep.status === "verified" || rep.linked_action_id != null || isResolved);
                      if (feedFilter === "verified") return isVerified && !isResolved;
                      if (feedFilter === "resolved") return isResolved;
                      return true;
                    })
                    .map((rep) => {
                    const isOfficial = user?.role === "commissioner" || user?.role === "field_officer" || user?.role === "admin";
                    const canDelete = Boolean(
                      user && (isOfficial || (rep.user_id != null && rep.user_id === user.id))
                    );
                    const isResolved = rep.status === "resolved" || rep.linked_action_status === "resolved";
                    const isDispatched = Boolean(rep.linked_action_id != null || rep.linked_action_status === "deployed");
                    const isVerified = Boolean(rep.is_verified || rep.status === "verified" || isDispatched || isResolved);
                    return (
                      <StaggerItem
                        key={rep.id}
                        className="p-4 rounded-xl surface-card flex items-start justify-between gap-4 relative"
                      >
                        <div className="space-y-2 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-text-primary">{rep.ward_name || `${city} Ward #${rep.ward_id}`}</span>
                            <span className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase bg-orange-500/15 text-orange-800 dark:text-orange-400">
                              {rep.report_type.replace("_", " ")}
                            </span>
                            <span className="text-[10px] text-text-muted">{rep.severity}</span>
                            {isResolved ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                ✓ Resolved
                              </span>
                            ) : isVerified ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30">
                                {isDispatched ? `Inspector Dispatched (#${rep.linked_action_id})` : "✓ Verified"}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-surface-elevated text-text-muted border border-border-subtle">
                                Pending Review
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-text-secondary">{rep.description}</p>

                          {/* 3-Step Resolution Tracker */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold">
                              1. Submitted
                            </span>
                            <span className="text-text-muted">→</span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                isVerified
                                  ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                  : "bg-surface-elevated text-text-muted"
                              }`}
                            >
                              2. {isDispatched ? "Dispatched" : "Verified"}
                            </span>
                            <span className="text-text-muted">→</span>
                            <span
                              className={`px-2 py-0.5 rounded font-semibold ${
                                isResolved
                                  ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                                  : "bg-surface-elevated text-text-muted"
                              }`}
                            >
                              3. Resolved{rep.resolved_at ? ` (${new Date(rep.resolved_at).toLocaleDateString("en-IN")})` : ""}
                            </span>
                          </div>

                          {rep.photo_url && (
                            <a
                              href={rep.photo_url.startsWith("/") ? `${API_BASE}${rep.photo_url}` : rep.photo_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-block text-[11px] text-sky-700 dark:text-sky-400 hover:underline pt-1"
                            >
                              View attached evidence
                            </a>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleUpvote(rep.id)}
                            disabled={Boolean(rep.user_has_upvoted)}
                            aria-label={
                              rep.user_has_upvoted
                                ? `Upvoted report from ${rep.ward_name || "ward"}`
                                : `Upvote report from ${rep.ward_name || "ward"}`
                            }
                            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer shrink-0 active:scale-[0.98] ${rep.user_has_upvoted
                                ? "bg-orange-500/15 border-orange-500/40 text-orange-800 dark:text-orange-300 font-semibold cursor-default"
                                : "bg-surface-elevated hover:border-border-hover border-border-subtle text-text-secondary"
                              }`}
                          >
                            <ThumbsUp className="w-3.5 h-3.5 text-orange-500" />
                            <span className="font-mono">{rep.upvote_count}</span>
                          </button>

                          {canDelete && (
                            <div className="relative">
                              <button
                                type="button"
                                aria-label={`Report actions for ${rep.ward_name || "ward"}`}
                                onClick={() => setOpenMenuId((cur) => (cur === rep.id ? null : rep.id))}
                                className="p-1.5 rounded-lg bg-surface-elevated border border-border-subtle text-text-secondary hover:text-text-primary cursor-pointer"
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" />
                              </button>
                              {openMenuId === rep.id && (
                                <div className="absolute right-0 mt-1 w-40 rounded-xl border border-border-subtle bg-surface-2 shadow-lg py-1 z-20">
                                  {isOfficial && !isVerified && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        void handleReportStatusChange(rep.id, "verified");
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-sky-700 dark:text-sky-300 hover:bg-surface-elevated cursor-pointer text-left"
                                    >
                                      <span>✓ Mark Verified</span>
                                    </button>
                                  )}
                                  {isOfficial && !isResolved && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        void handleReportStatusChange(rep.id, "resolved");
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-emerald-700 dark:text-emerald-300 hover:bg-surface-elevated cursor-pointer text-left"
                                    >
                                      <span>✓ Mark Resolved</span>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setConfirmDeleteReport(rep);
                                    }}
                                    className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-rose-600 dark:text-rose-400 hover:bg-surface-elevated cursor-pointer text-left"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Delete</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </StaggerItem>
                    );
                  })}
                </StaggerContainer>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: AQI ALERTS */}
        {tab === "alerts" && (
          <form
            onSubmit={handleSubscribe}
            className="max-w-lg p-6 rounded-2xl surface-card space-y-4"
          >
            <h2 className="text-base font-bold text-text-primary">{t.alertsTitle}</h2>
            <p className="text-xs text-text-muted">
              Get notified when your ward crosses safe thresholds in {city}.
            </p>
            <select
              value={wardId}
              onChange={(e) => setWardId(Number(e.target.value))}
              className="w-full bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary"
            >
              {wards.map((w) => (
                <option key={w.ward_id} value={w.ward_id} className="bg-surface-2 text-text-primary">
                  {w.ward_name}
                </option>
              ))}
            </select>
            <input
              type="email"
              value={alertEmail}
              onChange={(e) => setAlertEmail(e.target.value)}
              placeholder="Email address"
              className="w-full bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted"
            />
            <input
              type="tel"
              value={alertPhone}
              onChange={(e) => setAlertPhone(e.target.value)}
              placeholder="Phone number (optional)"
              className="w-full bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted"
            />
            <select
              value={alertLevel}
              onChange={(e) => setAlertLevel(e.target.value)}
              className="w-full bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary"
            >
              <option value="moderate" className="bg-surface-2 text-text-primary">Notify at Moderate (AQI &gt; 100)</option>
              <option value="poor" className="bg-surface-2 text-text-primary">Notify at Poor (AQI &gt; 200)</option>
              <option value="severe" className="bg-surface-2 text-text-primary">Notify at Severe (AQI &gt; 300)</option>
            </select>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="submit"
                disabled={subscribing}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer active:scale-[0.98]"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{subscribing ? "Saving..." : "Enable Alerts"}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await api.sendTestDigest(wardId, alertEmail || user?.email);
                    showToast(`Digest queued (${res.status}): ${res.subject}`);
                  } catch (e) {
                    showToast(e instanceof Error ? e.message : "Sign in or enter an email to preview digest.");
                  }
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-border-subtle bg-surface-elevated hover:border-border-hover text-xs font-semibold text-text-primary cursor-pointer"
              >
                <Send className="w-3.5 h-3.5 text-sky-400" />
                <span>{t.testDigestBtn}</span>
              </button>
            </div>
            <p className="text-[11px] text-text-muted">
              Includes automated morning commute digests at 07:30 IST + instant threshold breach alerts via SMS &amp; email.
            </p>
          </form>
        )}

        {/* TAB 3: ADVISORY AI */}
        {tab === "advisory" && (
          <div className="max-w-3xl space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {[
                "Is it safe to jog outdoors this morning?",
                "What health precautions should asthma patients take today?",
                "Which legal section applies to illegal waste burning?",
              ].map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => {
                    setQuestion(prompt);
                    handleAsk(prompt);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-surface-elevated hover:border-border-hover border border-border-subtle text-xs text-text-secondary cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-surface-elevated border border-border-subtle rounded-lg px-2.5 py-2 text-xs text-text-primary"
              >
                <option value="en" className="bg-surface-2 text-text-primary">EN</option>
                <option value="hi" className="bg-surface-2 text-text-primary">HI</option>
                <option value="bn" className="bg-surface-2 text-text-primary">BN</option>
              </select>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !asking) handleAsk(); }}
                placeholder={`Ask AETHER Advisory about ${city} air quality...`}
                className="flex-1 bg-surface-elevated border border-border-subtle rounded-lg px-3 py-2 text-xs text-text-primary placeholder:text-text-muted"
              />
              <button
                onClick={() => handleAsk()}
                disabled={asking}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold cursor-pointer active:scale-[0.98]"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{asking ? "Thinking..." : "Ask"}</span>
              </button>
            </div>

            {answer && (
              <div className="p-5 rounded-2xl surface-card text-xs text-text-primary leading-relaxed max-w-none">
                <AdvisoryMarkdown content={answer} />
              </div>
            )}
          </div>
        )}

        {tab === "exposure" && (
          <ExposureTwinPanel
            city={city}
            wards={wards}
            defaultWardId={wardId}
            onOpenAlerts={() => setTab("alerts")}
          />
        )}
      </div>

      {confirmDeleteReport && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-report-title"
          className="fixed inset-0 z-[10050] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-border-subtle bg-surface-2 p-5 shadow-2xl space-y-4">
            <h3 id="delete-report-title" className="text-base font-bold text-text-primary">
              Delete this report?
            </h3>
            <p className="text-xs text-text-secondary leading-relaxed">
              This will remove the report from the public feed. This action is recorded in the audit log.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteReport(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-lg border border-border-subtle bg-surface-elevated text-xs font-medium text-text-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDelete()}
                disabled={deleting}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
