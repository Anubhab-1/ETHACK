"use client";

import { useEffect, useState } from "react";
import { api, type TrainingJobResponse } from "@/lib/api";
import { AppShell } from "@/components/AppShell";
import {
  Cpu,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  Layers,
  Sparkles,
  Database,
  BarChart3,
  GitBranch,
} from "lucide-react";

interface ModelArtifact {
  filename: string;
  size_bytes: number;
  modified_at: string;
  city?: string;
  model?: string;
  metrics?: {
    status?: string;
    rmse?: number;
    r2?: number;
    rmse_24h?: number;
    rmse_72h?: number;
    [key: string]: any;
  };
}

const ARCHITECTURE_ENGINES = [
  {
    name: "ST-GCN / XGBoost Forecaster",
    version: "v2.4 Production",
    desc: "Spatiotemporal Graph Convolutional Network predicting 72-hour hourly PM2.5, NO₂, and O₃.",
    status: "Operational",
    badge: "Active",
    color: "emerald",
  },
  {
    name: "Gaussian Plume / PINN Dispersion",
    version: "v1.8 Analytical Plume",
    desc: "Physics-Informed Neural dispersion estimating industrial stack emissions and wind dispersal.",
    status: "Operational",
    badge: "Active",
    color: "blue",
  },
  {
    name: "Synthetic Control / BSTS Causal Impact",
    version: "v1.2 Bayesian BSTS",
    desc: "Causal evaluation engine isolating policy interventions from background meteorological noise.",
    status: "Operational",
    badge: "Active",
    color: "purple",
  },
  {
    name: "OR-Tools Field Routing Optimizer",
    version: "v9.8 Vehicle Routing",
    desc: "Graph-based Travelling Salesperson & Vehicle Routing solver for municipal enforcement units.",
    status: "Operational",
    badge: "Active",
    color: "orange",
  },
];

export default function ModelsPage() {
  const [models, setModels] = useState<ModelArtifact[]>([]);
  const [loading, setLoading] = useState(false);
  const [job, setJob] = useState<TrainingJobResponse | null>(null);
  const [trainStatus, setTrainStatus] = useState<string | null>(null);
  const [selectedCity, setSelectedCity] = useState("Kolkata");

  const refreshModels = async () => {
    try {
      const r = await api.models();
      setModels(r.models || []);
    } catch (e) {
      console.error("Failed to fetch models:", e);
    }
  };

  useEffect(() => {
    setLoading(true);
    refreshModels().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!job?.job_id) return;

    const poll = async () => {
      try {
        const next = await api.trainingJob(job.job_id);
        setJob(next);
        setTrainStatus(`${next.status.toUpperCase()}: ${next.message}`);
        if (next.status === "completed" || next.status === "failed") {
          await refreshModels();
        }
      } catch (e) {
        console.error("Failed to poll job:", e);
      }
    };

    poll();
    const interval = window.setInterval(poll, 2000);
    return () => window.clearInterval(interval);
  }, [job?.job_id]);

  const retrain = async (city: string) => {
    setSelectedCity(city);
    setTrainStatus(`Initiating pipeline for ${city}...`);
    try {
      const nextJob = await api.trainModels(city);
      setJob(nextJob);
      setTrainStatus(`${nextJob.status.toUpperCase()}: ${nextJob.message}`);
    } catch (e) {
      console.error(e);
      setTrainStatus(`Failed to start training for ${city}`);
    }
  };

  const cities = ["Kolkata", "Delhi", "Mumbai"];

  return (
    <AppShell city={selectedCity}>
      <div className="min-h-screen bg-gray-950 text-white p-4 md:p-8">
        <div className="max-w-7xl mx-auto space-y-8">
          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/5 pb-6">
            <div>
              <div className="flex items-center gap-2 text-xs text-orange-400 font-mono mb-1">
                <Cpu className="w-4 h-4" />
                <span>SYSTEM &bull; MODEL REGISTRY & TELEMETRY</span>
              </div>
              <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white">
                AI & Dispersion Models
              </h1>
              <p className="text-xs md:text-sm text-gray-400 mt-1">
                Machine learning model registry, physics solvers, and asynchronous training pipeline.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={() => {
                  setLoading(true);
                  refreshModels().finally(() => setLoading(false));
                }}
                disabled={loading}
                className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-semibold border border-white/10 transition-colors cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                <span>Refresh Registry</span>
              </button>
            </div>
          </div>

          {/* Model Architecture Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {ARCHITECTURE_ENGINES.map((engine) => (
              <div
                key={engine.name}
                className="bg-gray-900/60 border border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      {engine.status}
                    </span>
                    <span className="text-[10px] text-gray-500 font-mono">{engine.version}</span>
                  </div>
                  <h3 className="text-sm font-bold text-white">{engine.name}</h3>
                  <p className="text-xs text-gray-400 leading-relaxed">{engine.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Training Control Station */}
          <div className="bg-gray-900/40 border border-white/5 rounded-2xl p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/5 pb-4">
              <div>
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-400" />
                  <span>Asynchronous Model Retraining Pipeline</span>
                </h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Triggers automated CPCB feature extraction, XGBoost hyperparameter tuning, and weight serialization.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {cities.map((c) => {
                  const isBusy = Boolean(job?.job_id && job.status !== "completed" && job.status !== "failed");
                  return (
                    <button
                      key={c}
                      onClick={() => retrain(c)}
                      disabled={isBusy}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        selectedCity === c
                          ? "bg-orange-500 hover:bg-orange-600 text-white shadow-lg shadow-orange-500/20"
                          : "bg-white/5 hover:bg-white/10 text-gray-300 border border-white/5"
                      } disabled:opacity-40 disabled:cursor-not-allowed`}
                    >
                      Train {c}
                    </button>
                  );
                })}
              </div>
            </div>

            {trainStatus && (
              <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-between text-xs animate-in fade-in duration-200">
                <div className="flex items-center gap-2 text-orange-300">
                  <Clock className="w-4 h-4 animate-spin shrink-0" />
                  <span>{trainStatus}</span>
                </div>
                {job?.job_id && (
                  <span className="text-[11px] font-mono text-gray-400">Job: {job.job_id}</span>
                )}
              </div>
            )}
          </div>

          {/* Model Registry Data Table */}
          <div className="bg-gray-900/50 border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
            <div className="p-4 border-b border-white/5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database className="w-4 h-4 text-orange-400" />
                <h3 className="text-sm font-bold text-white">Serialized Model Artifacts</h3>
              </div>
              <span className="text-xs text-gray-500 font-mono">{models.length} artifacts indexed</span>
            </div>

            {loading ? (
              <div className="py-16 text-center space-y-2">
                <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin mx-auto" />
                <p className="text-xs text-gray-400">Loading model telemetry registry...</p>
              </div>
            ) : models.length === 0 ? (
              <div className="py-16 text-center text-xs text-gray-500">
                No model artifacts registered. Click a city above to train your first model.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-white/5 text-gray-400 font-mono text-[11px]">
                      <th className="p-4 font-semibold">Artifact File</th>
                      <th className="p-4 font-semibold">City / Target</th>
                      <th className="p-4 font-semibold">Size</th>
                      <th className="p-4 font-semibold">Modified</th>
                      <th className="p-4 font-semibold">Status</th>
                      <th className="p-4 font-semibold">Evaluation Metrics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-mono">
                    {models.map((m) => {
                      const isTrained = m.metrics?.status === "trained";
                      return (
                        <tr key={m.filename} className="hover:bg-white/[0.02] transition-colors">
                          <td className="p-4 font-semibold text-white font-sans flex items-center gap-2">
                            <Layers className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                            <span>{m.filename}</span>
                          </td>
                          <td className="p-4 text-gray-300 font-sans font-medium">
                            {m.city || m.model || "Universal"}
                          </td>
                          <td className="p-4 text-gray-400">
                            {(m.size_bytes / 1024).toFixed(1)} KB
                          </td>
                          <td className="p-4 text-gray-400">
                            {new Date(m.modified_at).toLocaleDateString()}
                          </td>
                          <td className="p-4">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                isTrained
                                  ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
                                  : "bg-amber-500/10 text-amber-300 border border-amber-500/20"
                              }`}
                            >
                              {m.metrics?.status || "Available"}
                            </span>
                          </td>
                          <td className="p-4 text-gray-300 font-sans">
                            {m.metrics ? (
                              <div className="flex flex-wrap gap-2 text-[11px]">
                                {m.metrics.rmse_24h !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded bg-white/5 text-gray-300 font-mono">
                                    RMSE 24h: <strong>{m.metrics.rmse_24h.toFixed(1)}</strong>
                                  </span>
                                )}
                                {m.metrics.rmse_72h !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded bg-white/5 text-gray-300 font-mono">
                                    RMSE 72h: <strong>{m.metrics.rmse_72h.toFixed(1)}</strong>
                                  </span>
                                )}
                                {m.metrics.r2 !== undefined && (
                                  <span className="px-1.5 py-0.5 rounded bg-white/5 text-emerald-300 font-mono">
                                    R²: <strong>{m.metrics.r2.toFixed(3)}</strong>
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-gray-500">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
