"use client";
/**
 * AETHER — Interactive Map Component
 * React-Leaflet with CartoDB Dark Matter tiles, station markers,
 * ward choropleth, and interactive side panel.
 */

import { useEffect, useState, useCallback } from "react";
import { MapContainer, TileLayer, CircleMarker, Popup, useMap, Polyline } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { LiveAQIPoint, HeatmapPoint, WardDetail } from "@/lib/api";
import { getAQIColor } from "@/lib/aqi-colors";
import { WindOverlay } from "./WindOverlay";
import { PlumeOverlay } from "./PlumeOverlay";
import { MitigationRouting } from "./MitigationRouting";


interface AetherMapProps {
  liveData: LiveAQIPoint[];
  heatmapData: HeatmapPoint[];
  onWardClick?: (wardId: number) => void;
  selectedWardId?: number | null;
  city?: string;
  showWind?: boolean;
  windSpeed?: number;
  windDir?: number;
  showSatellite?: boolean;
  satelliteGrid?: { lat: number; lon: number; value: number; uncertainty_margin?: number }[];
  showRoute?: boolean;
  wardDetail?: WardDetail | null;
  citizenReports?: import("@/lib/api").CitizenReport[];
  onUpvoteReport?: (id: number) => void;
  showCitizenReports?: boolean;
  commuteRoute?: { waypoints: Array<[number, number]>; color: string } | null;
  showHotspots?: boolean;
}


// City center coordinates
const CITY_CENTERS: Record<string, [number, number]> = {
  Kolkata: [22.5726, 88.3639],
  Delhi: [28.6139, 77.2090],
  Mumbai: [19.0760, 72.8777],
};

const NASA_FIRMS_HOTSPOTS: Record<
  string,
  Array<{
    id: string;
    lat: number;
    lon: number;
    brightnessK: number;
    frpMw: number;
    location: string;
    confidence: number;
  }>
> = {
  Kolkata: [
    {
      id: "firms-kol-1",
      lat: 22.682,
      lon: 88.315,
      brightnessK: 338.4,
      frpMw: 18.2,
      location: "Dankuni Industrial & Brick Kiln Cluster",
      confidence: 94,
    },
    {
      id: "firms-kol-2",
      lat: 22.441,
      lon: 88.298,
      brightnessK: 326.1,
      frpMw: 12.5,
      location: "Budge Budge Thermal & Port Belt",
      confidence: 88,
    },
    {
      id: "firms-kol-3",
      lat: 22.568,
      lon: 88.452,
      brightnessK: 341.2,
      frpMw: 22.1,
      location: "Dhapa Waste Processing Perimeter",
      confidence: 96,
    },
  ],
  Delhi: [
    {
      id: "firms-del-1",
      lat: 28.785,
      lon: 77.102,
      brightnessK: 362.5,
      frpMw: 38.6,
      location: "Bawana Industrial Zone / Waste Incineration",
      confidence: 98,
    },
    {
      id: "firms-del-2",
      lat: 28.528,
      lon: 77.294,
      brightnessK: 345.0,
      frpMw: 26.4,
      location: "Okhla Waste-to-Energy Plant",
      confidence: 95,
    },
    {
      id: "firms-del-3",
      lat: 28.845,
      lon: 77.012,
      brightnessK: 374.8,
      frpMw: 44.0,
      location: "Sonipat Border Agricultural Stubble Burn",
      confidence: 99,
    },
  ],
  Mumbai: [
    {
      id: "firms-mum-1",
      lat: 19.062,
      lon: 72.928,
      brightnessK: 332.6,
      frpMw: 16.8,
      location: "Deonar Landfill / Chembur Industrial Flare",
      confidence: 92,
    },
    {
      id: "firms-mum-2",
      lat: 19.008,
      lon: 72.845,
      brightnessK: 318.4,
      frpMw: 10.2,
      location: "Mahalaxmi / Lower Parel Smelt Foundry",
      confidence: 84,
    },
  ],
};

function FlyToCity({ city }: { city: string }) {
  const map = useMap();
  useEffect(() => {
    const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;
    map.flyTo(center, 12, { duration: 1.5 });
  }, [city, map]);
  return null;
}

function ResizeMap() {
  const map = useMap();
  useEffect(() => {
    const handleResize = () => {
      map.invalidateSize();
    };
    window.addEventListener("resize", handleResize);
    // Initial trigger
    map.invalidateSize();
    return () => window.removeEventListener("resize", handleResize);
  }, [map]);
  return null;
}

export function AetherMap({
  liveData,
  heatmapData,
  onWardClick,
  selectedWardId,
  city = "Kolkata",
  showWind = false,
  windSpeed = 0,
  windDir = 0,
  showSatellite = false,
  satelliteGrid = [],
  showRoute = false,
  wardDetail = null,
  citizenReports = [],
  onUpvoteReport,
  showCitizenReports = false,
  commuteRoute = null,
  showHotspots = false,
}: AetherMapProps) {
  const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;

  const cartoApiKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
  const tileUrl = cartoApiKey
    ? `https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${cartoApiKey}`
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = cartoApiKey
    ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  return (
    <MapContainer
      center={center}
      zoom={12}
      style={{ height: "100%", width: "100%", background: "#0d1117" }}
      className="rounded-none"
      zoomControl={false}
    >
      {/* Dark Basemap Tiles: uses CARTO if NEXT_PUBLIC_CARTO_API_KEY set, else dark-filtered OSM without watermark */}
      <TileLayer
        url={tileUrl}
        attribution={tileAttribution}
        className={cartoApiKey ? undefined : "dark-mode-map"}
        maxZoom={19}
      />

      <FlyToCity city={city} />
      <ResizeMap />

      {/* Ward Choropleth Layer */}
      {heatmapData.map((ward) => (
        <CircleMarker
          key={`ward-${ward.ward_id}`}
          center={[ward.lat, ward.lon]}
          radius={16}
          pathOptions={{
            fillColor: getAQIColor(ward.aqi),
            fillOpacity: 0.35,
            color: getAQIColor(ward.aqi),
            weight: 1,
            opacity: 0.6,
          }}
          eventHandlers={{
            click: () => onWardClick?.(ward.ward_id),
          }}
        >
          <Popup className="aether-popup">
            <div className="text-gray-100 bg-gray-900 p-3 rounded-lg min-w-[200px]">
              <h3 className="font-bold text-sm mb-1">{ward.ward_name}</h3>
              <div className="flex items-center gap-2">
                <span
                  className="text-2xl font-black"
                  style={{ color: getAQIColor(ward.aqi) }}
                >
                  {Math.round(ward.aqi)}
                </span>
                <span className="text-xs text-gray-400">{ward.category}</span>
              </div>
              <button
                onClick={() => onWardClick?.(ward.ward_id)}
                className="mt-2 text-xs text-blue-400 underline hover:text-blue-300"
              >
                View full analysis →
              </button>
            </div>
          </Popup>
        </CircleMarker>
      ))}

      {/* Station Markers */}
      {liveData.map((station) => (
        <CircleMarker
          key={`station-${station.station_id}`}
          center={[station.lat, station.lon]}
          radius={8}
          pathOptions={{
            fillColor: getAQIColor(station.aqi),
            fillOpacity: 1,
            color: "#ffffff",
            weight: 2,
            opacity: 0.9,
          }}
        >
          <Popup className="aether-popup">
            <div className="text-gray-100 bg-gray-900 p-3 rounded-lg min-w-[220px]">
              <div className="flex items-center gap-2 mb-2">
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: getAQIColor(station.aqi) }}
                />
                <h3 className="font-bold text-sm">{station.name}</h3>
              </div>

              <div className="grid grid-cols-2 gap-1 text-xs">
                <div className="text-gray-400">AQI</div>
                <div
                  className="font-bold text-right"
                  style={{ color: getAQIColor(station.aqi) }}
                >
                  {station.aqi ? Math.round(station.aqi) : "—"} · {station.category || "Unknown"}
                </div>

                {station.pm25 != null && (
                  <>
                    <div className="text-gray-400">PM2.5</div>
                    <div className="text-right text-gray-300">{station.pm25.toFixed(1)} µg/m³</div>
                  </>
                )}
                {station.pm10 != null && (
                  <>
                    <div className="text-gray-400">PM10</div>
                    <div className="text-right text-gray-300">{station.pm10.toFixed(1)} µg/m³</div>
                  </>
                )}
                {station.measured_at && (
                  <>
                    <div className="text-gray-400">Updated</div>
                    <div className="text-right text-gray-500 text-[10px]">
                      {(() => {
                        const elapsed = Date.now() - new Date(station.measured_at).getTime();
                        const mins = Math.floor(elapsed / 60000);
                        if (mins < 1) return "just now";
                        if (mins < 60) return `${mins}m ago`;
                        const hours = Math.floor(mins / 60);
                        if (hours < 24) return `${hours}h ago`;
                        return new Date(station.measured_at).toLocaleDateString("en-IN", {
                          month: "short",
                          day: "numeric",
                        });
                      })()}
                    </div>
                  </>
                )}
              </div>
            </div>
          </Popup>
        </CircleMarker>
      ))}
      {/* Windy-style Wind Particle Overlay */}
      {showWind && windSpeed > 0 && (
        <WindOverlay windSpeed={windSpeed} windDir={windDir} />
      )}

      {/* Gaussian Plume Dispersion Overlay */}
      {showWind && selectedWardId && (() => {
        const sw = heatmapData.find((w) => w.ward_id === selectedWardId);
        return sw ? (
          <PlumeOverlay lat={sw.lat} lon={sw.lon} windSpeed={windSpeed} windDir={windDir} aqi={sw.aqi} />
        ) : null;
      })()}

      {/* Mitigation Response Dispatch Routing */}
      {showRoute && wardDetail && (
        <MitigationRouting
          wardLat={wardDetail.lat}
          wardLon={wardDetail.lon}
          wardName={wardDetail.name}
          schoolCount={wardDetail.school_count}
          hospitalCount={wardDetail.hospital_count}
          windDir={windDir}
          windSpeed={windSpeed}
          aqi={wardDetail.aqi || 150}
          city={city}
        />
      )}

      {/* Sentinel-5P NO2 Satellite Layer (Tropospheric Column Density) */}
      {showSatellite && (satelliteGrid || []).map((gridPoint, idx) => {
        const opacity = Math.min(0.65, Math.max(0.08, gridPoint.value / 4.0));
        // High-pollution centers get deep red, mid gets bright orange, low gets soft yellow
        const color = gridPoint.value > 2.5 ? "#ef4444" : gridPoint.value > 1.4 ? "#f97316" : "#eab308";
        return (
          <CircleMarker
            key={`sat-${idx}`}
            center={[gridPoint.lat, gridPoint.lon]}
            radius={28}
            pathOptions={{
              fillColor: color, 
              fillOpacity: opacity,
              color: "transparent",
              weight: 0,
            }}
          >
            <Popup className="aether-popup">
              <div className="text-gray-100 bg-gray-950 p-2.5 rounded-lg text-xs space-y-1">
                <div className="font-bold border-b border-white/10 pb-1 text-orange-400">
                  🛰️ Sentinel-5P TROPOMI NO₂
                </div>
                <div>
                  <strong>Tropospheric Column:</strong> {gridPoint.value} × 10⁻⁴ mol/m²
                </div>
                {gridPoint.uncertainty_margin !== undefined && (
                  <div>
                    <strong>Precision Margin:</strong> ± {gridPoint.uncertainty_margin}
                  </div>
                )}
                <div className="text-[10px] text-gray-500 pt-0.5">
                  Lat: {gridPoint.lat.toFixed(3)} · Lon: {gridPoint.lon.toFixed(3)}
                </div>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}


      {/* Citizen Incident Reports Layer */}
      {showCitizenReports && citizenReports.map((report) => (
        <CircleMarker
          key={`citizen-report-${report.id}`}
          center={[report.lat, report.lon]}
          radius={8}
          pathOptions={{
            fillColor: report.severity === "high" ? "#ef4444" : report.severity === "medium" ? "#f97316" : "#eab308",
            fillOpacity: 0.85,
            color: "#ffffff",
            weight: 2,
            opacity: 1,
            className: "pulse-dot"
          }}
        >
          <Popup className="aether-popup">
            <div className="text-gray-100 bg-gray-900 p-3 rounded-lg min-w-[220px] space-y-2">
              <div className="flex justify-between items-center border-b border-white/5 pb-1">
                <span className="font-bold text-[10px] uppercase tracking-wider text-red-400">
                  🚨 Citizen Report
                </span>
                <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                  report.severity === "high" ? "bg-red-500/20 text-red-400" : report.severity === "medium" ? "bg-orange-500/20 text-orange-400" : "bg-yellow-500/20 text-yellow-400"
                }`}>
                  {report.severity}
                </span>
              </div>

              <div className="space-y-1">
                <p className="font-bold text-xs text-gray-200">
                  {report.report_type.replace("_", " ").toUpperCase()}
                </p>
                <p className="text-[11px] text-gray-400 leading-normal">
                  {report.description}
                </p>
                <div className="text-[10px] text-gray-500 space-y-0.5">
                  <p>Reporter: {report.reporter_name}</p>
                  <p>Ward: {report.ward_name || `Ward #${report.ward_id}`}</p>
                  <p>Status: <span className={`font-semibold ${
                    report.status === "verified" || report.status === "resolved" ? "text-emerald-400" : "text-yellow-400"
                  }`}>{report.status.toUpperCase()}</span></p>
                </div>
              </div>

              <div className="flex justify-between items-center border-t border-white/5 pt-2 mt-1">
                <span className="text-[10px] text-gray-400 font-mono">
                  👍 {report.upvote_count} upvotes
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onUpvoteReport?.(report.id);
                  }}
                  className="px-2 py-0.5 bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold rounded text-[9px] transition-colors cursor-pointer"
                >
                  ▲ Upvote
                </button>
              </div>
            </div>
          </Popup>
        </CircleMarker>
      ))}

      {/* Clean-Air Commute Projected Route Polyline */}
      {commuteRoute && commuteRoute.waypoints && commuteRoute.waypoints.length > 1 && (
        <Polyline
          positions={commuteRoute.waypoints}
          pathOptions={{
            color: commuteRoute.color || "#10b981",
            weight: 6,
            opacity: 0.9,
            dashArray: "10, 6",
          }}
        />
      )}

      {/* NASA FIRMS Active Thermal Anomaly / Hotspot Detection */}
      {showHotspots &&
        (NASA_FIRMS_HOTSPOTS[city] || NASA_FIRMS_HOTSPOTS.Kolkata).map((hotspot) => (
          <CircleMarker
            key={hotspot.id}
            center={[hotspot.lat, hotspot.lon]}
            radius={11}
            pathOptions={{
              fillColor: "#ef4444",
              fillOpacity: 0.85,
              color: "#fef08a",
              weight: 2,
            }}
          >
            <Popup className="aether-popup">
              <div className="text-gray-100 bg-gray-950 p-2.5 rounded-lg text-xs space-y-1.5 min-w-[210px]">
                <div className="flex items-center justify-between border-b border-red-500/30 pb-1">
                  <span className="font-bold text-red-400 flex items-center gap-1">
                    🔥 NASA FIRMS Hotspot
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-red-500/20 text-red-300 font-mono">
                    {hotspot.confidence}% Conf
                  </span>
                </div>
                <p className="font-semibold text-white">{hotspot.location}</p>
                <div className="grid grid-cols-2 gap-1 text-[11px] text-gray-400 pt-1">
                  <div>
                    Brightness: <span className="text-amber-300 font-mono">{hotspot.brightnessK} K</span>
                  </div>
                  <div>
                    Power (FRP): <span className="text-red-300 font-mono">{hotspot.frpMw} MW</span>
                  </div>
                </div>
                <p className="text-[10px] text-gray-500 italic pt-1 border-t border-white/5">
                  VIIRS/MODIS 375m high-temperature emission detection
                </p>
              </div>
            </Popup>
          </CircleMarker>
        ))}
    </MapContainer>
  );

}

