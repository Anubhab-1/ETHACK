"use client";

import { Plus, Minus } from "lucide-react";

interface MapLayersPanelProps {
  minimized: boolean;
  onToggleMinimize: () => void;
  showWind: boolean;
  onToggleWind: (val: boolean) => void;
  windDir: number;
  onChangeWindDir: (val: number) => void;
  windSpeed: number;
  onChangeWindSpeed: (val: number) => void;
  isWindOverridden: boolean;
  onResetWind: () => void;
  showCitizenReports: boolean;
  onToggleCitizenReports: (val: boolean) => void;
  showSatellite: boolean;
  onToggleSatellite: (val: boolean) => void;
  scanning: boolean;
  onRunTelemetryScan: () => void;
  showRoute: boolean;
  onToggleRoute: (val: boolean) => void;
  hasSelectedWard: boolean;
  showHotspots: boolean;
  onToggleHotspots: (val: boolean) => void;
  onOpenCommuteModal: () => void;
  hasCommuteRoute: boolean;
  onClearCommuteRoute: () => void;
  onToggleCalibration: () => void;
}

export function MapLayersPanel({
  minimized,
  onToggleMinimize,
  showWind,
  onToggleWind,
  windDir,
  onChangeWindDir,
  windSpeed,
  onChangeWindSpeed,
  isWindOverridden,
  onResetWind,
  showCitizenReports,
  onToggleCitizenReports,
  showSatellite,
  onToggleSatellite,
  scanning,
  onRunTelemetryScan,
  showRoute,
  onToggleRoute,
  hasSelectedWard,
  showHotspots,
  onToggleHotspots,
  onOpenCommuteModal,
  hasCommuteRoute,
  onClearCommuteRoute,
  onToggleCalibration,
}: MapLayersPanelProps) {
  return (
    <div className="rounded-xl p-3 md:p-4 w-full md:w-56 text-xs space-y-3 border border-border-subtle shadow-lg bg-surface-2/95 backdrop-blur-md text-text-primary">
      <div className="flex items-center justify-between cursor-pointer select-none" onClick={onToggleMinimize}>
        <p className="font-bold text-[9px] uppercase tracking-wider text-orange-500">
          Map Layers & Controls
        </p>
        <span className="text-text-muted">{minimized ? <Plus className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}</span>
      </div>

      {!minimized && (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-text-secondary text-[11px] font-medium">Wind Flow Layer</span>
              <input
                type="checkbox"
                aria-label="Toggle Wind Flow Layer"
                checked={showWind}
                onChange={(e) => onToggleWind(e.target.checked)}
                className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
              />
            </div>

            {showWind && (
              <div className="space-y-2 pl-2 border-l border-white/5 pt-1">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-gray-400 font-mono">
                    <span>Wind Dir</span>
                    <span className="text-orange-400 font-bold">{Math.round(windDir)}°</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Wind direction degrees"
                    min="0"
                    max="360"
                    step="5"
                    value={windDir}
                    onChange={(e) => onChangeWindDir(Number(e.target.value))}
                    className="w-full h-1 bg-gray-800 rounded appearance-none cursor-pointer accent-orange-500"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-gray-400 font-mono">
                    <span>Wind Speed</span>
                    <span className="text-orange-400 font-bold">{windSpeed.toFixed(1)} km/h</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Wind speed km/h"
                    min="0.5"
                    max="40"
                    step="0.5"
                    value={windSpeed}
                    onChange={(e) => onChangeWindSpeed(Number(e.target.value))}
                    className="w-full h-1 bg-gray-800 rounded appearance-none cursor-pointer accent-orange-500"
                  />
                </div>
                {isWindOverridden && (
                  <button
                    onClick={onResetWind}
                    className="text-[9px] text-red-400 hover:text-red-300 hover:underline block text-right w-full font-semibold"
                  >
                    Reset to Live Weather
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="border-t border-border-subtle pt-2 flex items-center justify-between">
            <span className="text-text-secondary text-[11px] font-medium">Citizen Reports</span>
            <input
              type="checkbox"
              aria-label="Toggle Citizen Reports Layer"
              checked={showCitizenReports}
              onChange={(e) => onToggleCitizenReports(e.target.checked)}
              className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
            />
          </div>

          <div className="border-t border-border-subtle pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-text-secondary text-[11px] font-medium">Sentinel-5P NO₂</span>
                <span className="text-[9px] text-amber-600 dark:text-amber-400/70 ml-1">(calibrated proxy)</span>
              </div>
              <input
                type="checkbox"
                aria-label="Toggle Sentinel-5P NO2 Layer"
                checked={showSatellite}
                onChange={(e) => onToggleSatellite(e.target.checked)}
                className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
              />
            </div>

            {showSatellite && (
              <button
                onClick={onRunTelemetryScan}
                disabled={scanning}
                className="w-full py-1 text-[9px] bg-orange-600/20 hover:bg-orange-600/30 text-orange-400 border border-orange-500/30 rounded font-semibold transition-all cursor-pointer text-center disabled:opacity-50"
              >
                {scanning ? "📡 DOWNLINK SWEEP ACTIVE..." : "📡 RUN TELEMETRY SCAN"}
              </button>
            )}
          </div>

          <div className="border-t border-border-subtle pt-2 flex items-center justify-between">
            <span className="text-text-secondary text-[11px] font-medium">Mitigation Route</span>
            <input
              type="checkbox"
              aria-label="Toggle Mitigation Route Layer"
              checked={showRoute}
              onChange={(e) => onToggleRoute(e.target.checked)}
              className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
              disabled={!hasSelectedWard}
              title={!hasSelectedWard ? "Select a ward to enable routing" : ""}
            />
          </div>

          <div className="border-t border-border-subtle pt-2 flex items-center justify-between">
            <div>
              <span className="text-text-secondary text-[11px] font-medium">NASA Hotspots</span>
              <span className="text-[9px] text-red-600 dark:text-red-400/80 ml-1">(FIRMS)</span>
            </div>
            <input
              type="checkbox"
              aria-label="Toggle NASA Hotspots Layer"
              checked={showHotspots}
              onChange={(e) => onToggleHotspots(e.target.checked)}
              className="w-4 h-4 rounded text-red-500 accent-red-500 cursor-pointer"
            />
          </div>

          <div className="border-t border-border-subtle pt-2 space-y-1">
            <button
              onClick={onOpenCommuteModal}
              className="w-full py-1.5 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 font-bold text-[10px] flex items-center justify-center gap-1.5 transition-all cursor-pointer"
            >
              <span>Clean-Air Commute</span>
            </button>
            {hasCommuteRoute && (
              <button
                onClick={onClearCommuteRoute}
                className="text-[9px] text-text-muted hover:text-red-500 block text-center w-full underline cursor-pointer"
              >
                Clear Route Overlay
              </button>
            )}
          </div>

          <div className="pt-2 border-t border-border-subtle flex gap-2">
            <button
              onClick={onToggleCalibration}
              className="flex-1 py-1 text-[9px] bg-surface-elevated border border-border-subtle text-orange-800 dark:text-orange-400 hover:border-orange-500/40 rounded font-bold transition-colors cursor-pointer text-center"
            >
              Calibration Curve
            </button>
          </div>
        </>
      )}
    </div>
  );
}
