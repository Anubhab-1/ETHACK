"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AppShell } from "@/components/AppShell";
import { useAether } from "@/lib/AetherContext";
import { api, API_BASE, CitizenReport, HeatmapPoint } from "@/lib/api";
import { ProvenanceBadge } from "@/components/ProvenanceBadge";
import {
  FileText,
  Bell,
  MessageSquare,
  ThumbsUp,
  Upload,
  Send,
  CheckCircle2,
} from "lucide-react";

type CitizenTab = "reports" | "alerts" | "advisory";

export default function CitizenHubPage() {
  const { city, selectedWardId } = useAether();
  const [tab, setTab] = useState<CitizenTab>("reports");
  const [wards, setWards] = useState<HeatmapPoint[]>([]);
  const [reports, setReports] = useState<CitizenReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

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

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [w, r] = await Promise.all([api.heatmap(city), api.citizenReports(city)]);
      setWards(w);
      setReports(r);
      if (selectedWardId && w.some((pt) => pt.ward_id === selectedWardId)) {
        setWardId(selectedWardId);
      } else if (w.length > 0) {
        setWardId(w[0].ward_id);
      }
    } catch {
      showToast("Failed to load citizen data.");
    } finally {
      setLoading(false);
    }
  }, [city, selectedWardId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handlePhotoUpload = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API_BASE}/api/reports/upload-photo`, {
        method: "POST",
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
        lat: ward?.lat || 22.5726,
        lon: ward?.lon || 88.3639,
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

  const handleUpvote = async (id: number) => {
    try {
      await api.upvoteCitizenReport(id);
      setReports((prev) =>
        prev.map((r) => (r.id === id ? { ...r, upvote_count: r.upvote_count + 1 } : r))
      );
    } catch {}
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold text-white tracking-tight">Citizen & Advisory Hub</h1>
              <ProvenanceBadge sourceType="interpolated" label="Ward-Level Public Feed" />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {city} Public Portal · Incident reporting, AQI alerts, and AI health/legal guidance
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "reports", label: "Report & Feed", icon: FileText },
                { id: "alerts", label: "AQI Alerts", icon: Bell },
                { id: "advisory", label: "Advisory AI", icon: MessageSquare },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                    tab === item.id
                      ? "bg-orange-500/15 border-orange-500/40 text-orange-400"
                      : "bg-white/[0.03] border-white/10 text-slate-400 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {toast && (
          <div className="px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
            {toast}
          </div>
        )}

        {/* TAB 1: REPORTS & FEED */}
        {tab === "reports" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSubmitReport}
              className="lg:col-span-5 p-5 rounded-2xl bg-white/[0.02] border border-white/10 space-y-3 h-fit"
            >
              <h2 className="text-sm font-bold text-white">Report Pollution Incident</h2>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={wardId}
                  onChange={(e) => setWardId(Number(e.target.value))}
                  className="bg-gray-900 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                >
                  {wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id}>
                      {w.ward_name}
                    </option>
                  ))}
                </select>
                <select
                  value={reportType}
                  onChange={(e) => setReportType(e.target.value)}
                  className="bg-gray-900 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                >
                  <option value="garbage_burning">Garbage Burning</option>
                  <option value="construction_dust">Construction Dust</option>
                  <option value="industrial_smoke">Industrial Smoke</option>
                  <option value="diesel_traffic">Diesel / Traffic</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder="Your name (optional)"
                  className="bg-gray-900 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                />
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                  className="bg-gray-900 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
                >
                  <option value="medium">Medium Severity</option>
                  <option value="high">High Severity</option>
                  <option value="critical">Critical</option>
                </select>
              </div>

              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe what you observe (smoke, dust, odor, location landmark)..."
                className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white resize-none"
              />

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer">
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
                  className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
                >
                  {submitting ? "Submitting..." : "Submit Report"}
                </button>
              </div>
            </form>

            <div className="lg:col-span-7 space-y-3">
              <h2 className="text-sm font-bold text-white">Live Community Feed ({reports.length})</h2>
              {loading ? (
                <div className="py-12 text-center text-xs text-slate-500">Loading reports...</div>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="p-4 rounded-xl bg-white/[0.02] border border-white/10 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-white">{rep.ward_name || `${city} Ward #${rep.ward_id}`}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] uppercase bg-orange-500/15 text-orange-400">
                          {rep.report_type.replace("_", " ")}
                        </span>
                        <span className="text-[10px] text-slate-500">{rep.severity}</span>
                      </div>
                      <p className="text-xs text-slate-300">{rep.description}</p>
                      {rep.photo_url && (
                        <a
                          href={rep.photo_url.startsWith("/") ? `${API_BASE}${rep.photo_url}` : rep.photo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-block text-[11px] text-blue-400 hover:underline pt-1"
                        >
                          View attached evidence
                        </a>
                      )}
                    </div>
                    <button
                      onClick={() => handleUpvote(rep.id)}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer shrink-0"
                    >
                      <ThumbsUp className="w-3.5 h-3.5 text-orange-400" />
                      <span className="font-mono">{rep.upvote_count}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 2: AQI ALERTS */}
        {tab === "alerts" && (
          <form
            onSubmit={handleSubscribe}
            className="max-w-lg p-6 rounded-2xl bg-white/[0.02] border border-white/10 space-y-4"
          >
            <h2 className="text-base font-bold text-white">Subscribe to Hyperlocal AQI Alerts</h2>
            <p className="text-xs text-slate-400">
              Get notified when your ward crosses safe thresholds in {city}.
            </p>
            <select
              value={wardId}
              onChange={(e) => setWardId(Number(e.target.value))}
              className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            >
              {wards.map((w) => (
                <option key={w.ward_id} value={w.ward_id}>
                  {w.ward_name}
                </option>
              ))}
            </select>
            <input
              type="email"
              value={alertEmail}
              onChange={(e) => setAlertEmail(e.target.value)}
              placeholder="Email address"
              className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            />
            <input
              type="tel"
              value={alertPhone}
              onChange={(e) => setAlertPhone(e.target.value)}
              placeholder="Phone number (optional)"
              className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            />
            <select
              value={alertLevel}
              onChange={(e) => setAlertLevel(e.target.value)}
              className="w-full bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
            >
              <option value="moderate">Notify at Moderate (AQI &gt; 100)</option>
              <option value="poor">Notify at Poor (AQI &gt; 200)</option>
              <option value="severe">Notify at Severe (AQI &gt; 300)</option>
            </select>
            <button
              type="submit"
              disabled={subscribing}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{subscribing ? "Saving..." : "Enable Alerts"}</span>
            </button>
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
                  className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="bg-gray-900 border border-white/10 rounded-lg px-2.5 py-2 text-xs text-white"
              >
                <option value="en">EN</option>
                <option value="hi">HI</option>
                <option value="bn">BN</option>
              </select>
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAsk()}
                placeholder={`Ask AETHER Advisory about ${city} air quality...`}
                className="flex-1 bg-gray-900 border border-white/10 rounded-lg px-3 py-2 text-xs text-white"
              />
              <button
                onClick={() => handleAsk()}
                disabled={asking}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-xs font-semibold cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{asking ? "Thinking..." : "Ask"}</span>
              </button>
            </div>

            {answer && (
              <div className="p-5 rounded-2xl bg-white/[0.02] border border-white/10 text-xs text-slate-200 leading-relaxed prose prose-invert prose-xs max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
