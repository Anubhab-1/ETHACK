"use client";

import { RotateCcw, Sliders, Sparkles, X, ShieldAlert, TrendingDown, HeartPulse } from "lucide-react";
import { getAQITextColor } from "@/lib/aqi-colors";

export interface PolicyScenarioPreset {
  id: string;
  title: string;
  description: string;
  trafficReduction: number;
  constructionHalt: boolean;
  industrialRestriction: number;
}

export const POLICY_SCENARIOS: PolicyScenarioPreset[] = [
  {
    id: "school-protection",
    title: "School Protection",
    description: "Light traffic curbs plus construction stop near vulnerable receptors.",
    trafficReduction: 30,
    constructionHalt: true,
    industrialRestriction: 0,
  },
  {
    id: "traffic-crackdown",
    title: "Traffic Crackdown",
    description: "Aggressive transport controls for commuter-driven pollution spikes.",
    trafficReduction: 70,
    constructionHalt: false,
    industrialRestriction: 20,
  },
  {
    id: "full-emergency",
    title: "Full Emergency",
    description: "Citywide suppression package for severe AQI escalation.",
    trafficReduction: 60,
    constructionHalt: true,
    industrialRestriction: 60,
  },
];

export interface PolicyCostBenefits {
  trafficCost: number;
  constructionCost: number;
  industrialCost: number;
  totalCost: number;
  hospitalAvoided: number;
  healthSavings: number;
  roi: string;
  roiColor: string;
  aqiDrop: number;
}

interface PolicySimulatorDrawerProps {
  open: boolean;
  onClose: () => void;
  wardName?: string | null;
  city: string;
  trafficReduction: number;
  onChangeTrafficReduction: (val: number) => void;
  constructionHalt: boolean;
  onChangeConstructionHalt: (val: boolean) => void;
  industrialRestriction: number;
  onChangeIndustrialRestriction: (val: number) => void;
  activeScenarioId: string | null;
  onApplyScenario: (scenario: PolicyScenarioPreset) => void;
  onReset: () => void;
  costBenefits: PolicyCostBenefits | null;
  projectedAQI: number | null;
  hasActiveSimulation: boolean;
  simulating?: boolean;
  onConveneCommittee: () => void;
}

export function PolicySimulatorDrawer({
  open,
  onClose,
  wardName,
  city,
  trafficReduction,
  onChangeTrafficReduction,
  constructionHalt,
  onChangeConstructionHalt,
  industrialRestriction,
  onChangeIndustrialRestriction,
  activeScenarioId,
  onApplyScenario,
  onReset,
  costBenefits,
  projectedAQI,
  hasActiveSimulation,
  simulating = false,
  onConveneCommittee,
}: PolicySimulatorDrawerProps) {
  if (!open) return null;

  return (
    <div className="absolute top-14 right-3 sm:top-24 sm:right-3 z-[1050] w-[calc(100vw-24px)] sm:w-[360px] max-h-[calc(100%-11rem)] overflow-y-auto rounded-2xl border border-slate-900/12 dark:border-amber-400/35 bg-white/95 dark:bg-[#091020]/94 backdrop-blur-2xl shadow-2xl p-4 space-y-3.5 pointer-events-auto animate-slide-up">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-border-subtle pb-2.5">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold text-text-primary">
            <Sliders className="w-3.5 h-3.5 text-orange-500" />
            <span>Live Policy Simulator</span>
            {simulating && (
              <span className="w-2.5 h-2.5 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
            )}
          </div>
          <p className="text-[10px] text-text-muted mt-0.5">
            {wardName ? `Targeting ${wardName} · ${city}` : `Citywide What-If Sandbox · ${city}`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {hasActiveSimulation && (
            <button
              type="button"
              onClick={onReset}
              title="Reset simulation"
              className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Live Policy Simulator"
            className="p-1.5 rounded-lg text-text-muted hover:text-text-primary hover:bg-surface-elevated transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold uppercase tracking-wider text-text-muted">
          Intervention Presets
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {POLICY_SCENARIOS.map((sc) => {
            const active = activeScenarioId === sc.id;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => onApplyScenario(sc)}
                title={sc.description}
                className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition-colors cursor-pointer text-center ${
                  active
                    ? "bg-orange-500/20 border-orange-500/50 text-orange-700 dark:text-orange-300"
                    : "bg-surface-elevated border-border-subtle text-text-secondary hover:text-text-primary"
                }`}
              >
                {sc.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sliders */}
      <div className="space-y-3 text-xs">
        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-text-secondary font-medium">Traffic &amp; Freight Curbs</span>
            <span className="font-mono font-bold text-orange-500">{trafficReduction}%</span>
          </div>
          <input
            type="range"
            aria-label="Traffic reduction percentage"
            min={0}
            max={80}
            step={5}
            value={trafficReduction}
            onChange={(e) => onChangeTrafficReduction(Number(e.target.value))}
            className="w-full accent-orange-500 cursor-pointer"
          />
        </div>

        <div>
          <div className="flex justify-between text-[11px] mb-1">
            <span className="text-text-secondary font-medium">Industrial Stack Restriction</span>
            <span className="font-mono font-bold text-amber-500">{industrialRestriction}%</span>
          </div>
          <input
            type="range"
            aria-label="Industrial restriction percentage"
            min={0}
            max={80}
            step={5}
            value={industrialRestriction}
            onChange={(e) => onChangeIndustrialRestriction(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
        </div>

        <label className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface-elevated px-3 py-2 cursor-pointer">
          <span className="text-[11px] font-medium text-text-primary flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-orange-500" />
            Halt Uncovered Construction Dust
          </span>
          <input
            type="checkbox"
            checked={constructionHalt}
            onChange={(e) => onChangeConstructionHalt(e.target.checked)}
            className="accent-orange-500 w-4 h-4 cursor-pointer"
          />
        </label>
      </div>

      {/* Real-Time Impact Summary */}
      {hasActiveSimulation && costBenefits ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <p className="text-[9px] uppercase text-text-muted">Projected</p>
              <p
                className="text-base font-black font-mono"
                style={{ color: getAQITextColor(projectedAQI) }}
              >
                {projectedAQI !== null ? Math.round(projectedAQI) : "—"}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase text-text-muted">AQI Drop</p>
              <p className="text-base font-black font-mono text-emerald-500 flex items-center justify-center gap-0.5">
                <TrendingDown className="w-3.5 h-3.5" />
                -{costBenefits.aqiDrop.toFixed(1)}
              </p>
            </div>
            <div>
              <p className="text-[9px] uppercase text-text-muted">ROI</p>
              <p className={`text-base font-black font-mono ${costBenefits.roiColor}`}>
                {costBenefits.roi}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] border-t border-emerald-500/20 pt-2">
            <span className="inline-flex items-center gap-1 text-text-secondary">
              <HeartPulse className="w-3.5 h-3.5 text-emerald-500" />
              Avoided hospitalizations
            </span>
            <span className="font-bold font-mono text-text-primary">
              {costBenefits.hospitalAvoided} / day (₹{costBenefits.healthSavings}L)
            </span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border-subtle p-2.5 text-[11px] text-text-muted text-center">
          Move any slider to update ward map colors &amp; avoided hospitalizations live.
        </div>
      )}

      {/* Feed Directly into Agent Committee */}
      <button
        type="button"
        onClick={onConveneCommittee}
        className="w-full py-2.5 rounded-xl bg-accent-solid hover:bg-orange-400 text-on-accent text-xs font-bold shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5"
      >
        <Sparkles className="w-3.5 h-3.5" />
        <span>
          {hasActiveSimulation
            ? "Feed Scenario to AI Committee →"
            : "Convene AI Committee →"}
        </span>
      </button>
    </div>
  );
}
