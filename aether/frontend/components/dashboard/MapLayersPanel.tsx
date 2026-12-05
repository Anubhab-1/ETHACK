"use client";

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
    <div className="glass-card p-3 md:p-4 w-56 text-xs space-y-3 border border-white/5 shadow-lg bg-gray-950/90">
      <div className="flex items-center justify-between cursor-pointer select-none" onClick={onToggleMinimize}>
        <p className="text-gray-400 font-bold text-[9px] uppercase tracking-wider text-orange-500">
          Map Layers & Controls
        </p>
        <span className="text-[10px] text-gray-400">{minimized ? "➕" : "➖"}</span>
      </div>

      {!minimized && (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-gray-300 text-[11px] font-medium">Wind Flow Layer</span>
              <input
                type="checkbox"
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

          <div className="border-t border-white/5 pt-2 flex items-center justify-between">
            <span className="text-gray-300 text-[11px] font-medium">Citizen Reports</span>
            <input
              type="checkbox"
              checked={showCitizenReports}
              onChange={(e) => onToggleCitizenReports(e.target.checked)}
              className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
            />
          </div>

          <div className="border-t border-white/5 pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-gray-300 text-[11px] font-medium">Sentinel-5P NO₂</span>
                <span className="text-[9px] text-amber-400/70 ml-1">(calibrated proxy)</span>
              </div>
              <input
                type="checkbox"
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

          <div className="border-t border-white/5 pt-2 flex items-center justify-between">
            <span className="text-gray-300 text-[11px] font-medium">Mitigation Route</span>
            <input
              type="checkbox"
              checked={showRoute}
              onChange={(e) => onToggleRoute(e.target.checked)}
              className="w-4 h-4 rounded text-orange-500 accent-orange-500 cursor-pointer"
              disabled={!hasSelectedWard}
              title={!hasSelectedWard ? "Select a ward to enable routing" : ""}
            />
          </div>

          <div className="border-t border-white/5 pt-2 flex items-center justify-between">
            <div>
              <span className="text-gray-300 text-[11px] font-medium">🔥 NASA Hotspots</span>
              <span className="text-[9px] text-red-400/80 ml-1">(FIRMS)</span>
            </div>
            <input
              type="checkbox"
              checked={showHotspots}
              onChange={(e) => onToggleHotspots(e.target.checked)}
              className="w-4 h-4 rounded text-red-500 accent-red-500 cursor-pointer"
            />
          </div>

          <div className="border-t border-white/5 pt-2 space-y-1">
            <button
              onClick={onOpenCommuteModal}
              className="w-full py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 font-bold text-[10px] flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-lg shadow-emerald-500/10"
            >
              <span>🧭 Clean-Air Commute</span>
            </button>
            {hasCommuteRoute && (
              <button
                onClick={onClearCommuteRoute}
                className="text-[9px] text-gray-400 hover:text-red-400 block text-center w-full underline cursor-pointer"
              >
                ✕ Clear Route Overlay
              </button>
            )}
          </div>

          <div className="pt-2 border-t border-white/5 flex gap-2">
            <button
              onClick={onToggleCalibration}
              className="flex-1 py-1 text-[9px] bg-gray-900 border border-gray-800 text-orange-400 hover:text-orange-300 rounded font-bold transition-colors cursor-pointer text-center"
            >
              📊 Calibration Curve
            </button>
          </div>
        </>
      )}
    </div>
  );
}
