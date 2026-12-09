"use client";
/**
 * AETHER — Interactive Map Component
 * React-Leaflet with CartoDB Dark Matter tiles, station markers,
 * ward choropleth, and interactive side panel.
 */

import { useEffect, useState, useCallback, useMemo } from "react";
import { MapContainer, TileLayer, CircleMarker, Polygon, Popup, Tooltip, useMap, Polyline } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { api, FirmsHotspot, LiveAQIPoint, HeatmapPoint, WardDetail } from "@/lib/api";
import { getAQIColor, getAQITextColor } from "@/lib/aqi-colors";
import { buildWardPolygons } from "@/lib/wardPolygons";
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
  flyToTarget?: { lat: number; lon: number; zoom?: number; key: number } | null;
}


// City center coordinates
const CITY_CENTERS: Record<string, [number, number]> = {
  Kolkata: [22.5726, 88.3639],
  Delhi: [28.6139, 77.2090],
  Mumbai: [19.0760, 72.8777],
};

// NASA FIRMS / EONET hotspots are now fetched dynamically from /api/aqi/firms-hotspots

function FlyToCity({ city }: { city: string }) {
  const map = useMap();
  useEffect(() => {
    const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;
    map.flyTo(center, 12, { duration: 1.5 });
  }, [city, map]);
  return null;
}

function FlyToTarget({
  target,
}: {
  target?: { lat: number; lon: number; zoom?: number; key: number } | null;
}) {
  const map = useMap();
  const targetLat = target?.lat;
  const targetLon = target?.lon;
  const targetZoom = target?.zoom;
  const targetKey = target?.key;
  useEffect(() => {
    if (
      targetKey === undefined ||
      targetLat === undefined ||
      targetLon === undefined ||
      !Number.isFinite(targetLat) ||
      !Number.isFinite(targetLon)
    ) {
      return;
    }
    map.flyTo([targetLat, targetLon], targetZoom ?? 14, { duration: 1.25 });
  }, [targetKey, targetLat, targetLon, targetZoom, map]);
  return null;
}

function ResizeMap() {
  const map = useMap();
  useEffect(() => {
    const safeInvalidate = () => {
      const el = map.getContainer();
      if (el && el.clientWidth > 0 && el.clientHeight > 0) {
        map.invalidateSize();
      }
    };
    window.addEventListener("resize", safeInvalidate);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(safeInvalidate) : null;
    const container = map.getContainer();
    if (observer && container) observer.observe(container);
    safeInvalidate();

    return () => {
      window.removeEventListener("resize", safeInvalidate);
      observer?.disconnect();
    };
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
  flyToTarget = null,
}: AetherMapProps) {
  const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;
  const [hotspots, setHotspots] = useState<FirmsHotspot[]>([]);
  const [hotspotSource, setHotspotSource] = useState<string>("");

  useEffect(() => {
    if (!showHotspots) {
      setHotspots([]);
      return;
    }
    let active = true;
    api.getFirmsHotspots(city)
      .then((res) => {
        if (active) {
          setHotspots(res.hotspots || []);
          setHotspotSource(res.source || "");
        }
      })
      .catch(() => { });

    return () => { active = false; };
  }, [city, showHotspots]);

  const cartoApiKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
  const tileUrl = cartoApiKey
    ? `https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${cartoApiKey}`
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileAttribution = cartoApiKey
    ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
    : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

  const wardPolygons = useMemo(() => buildWardPolygons(heatmapData), [heatmapData]);

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={center}
        zoom={12}
        preferCanvas={true}
        style={{ height: "100%", width: "100%", background: "#0d1117" }}
        className="rounded-none"
        zoomControl={false}
      >
        {/* Dark Basemap Tiles: uses CARTO if NEXT_PUBLIC_CARTO_API_KEY set, else dark-filtered OSM without API key */}
        <TileLayer
          url={tileUrl}
          attribution={tileAttribution}
          className={cartoApiKey ? undefined : "dark-mode-map"}
          maxZoom={19}
        />

        <FlyToCity city={city} />
        <FlyToTarget target={flyToTarget} />
        <ResizeMap />

        {/* Ward Choropleth Polygons */}
        {wardPolygons
          .filter(({ polygon }) => polygon.length >= 3)
          .map(({ ward, polygon }) => (
            <Polygon
              key={`ward-${ward.ward_id}`}
              positions={polygon}
              pathOptions={{
                fillColor: getAQIColor(ward.aqi),
                fillOpacity: ward.ward_id === selectedWardId ? 0.55 : 0.3,
                color: ward.ward_id === selectedWardId ? "#ffffff" : "rgba(255,255,255,0.22)",
                weight: ward.ward_id === selectedWardId ? 2.5 : 1,
                opacity: ward.ward_id === selectedWardId ? 1 : 0.7,
              }}
              eventHandlers={{
                click: () => onWardClick?.(ward.ward_id),
              }}
            >
              <Tooltip direction="top" sticky opacity={1}>
                <div className="text-xs font-medium text-text-primary">
                  <span className="font-bold text-text-primary">{ward.ward_name}</span>{" "}
                  <span className="text-text-secondary">(Ward #{ward.ward_no})</span> -{" "}
                  <span style={{ color: getAQITextColor(ward.aqi ?? 0) }} className="font-mono font-bold">
                    {ward.aqi !== null ? `AQI ${Math.round(ward.aqi)}` : "Unavailable"}
                  </span>
                </div>
              </Tooltip>
            </Polygon>
          ))}

        {/* Station Markers */}
        {liveData
          .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
          .map((station, idx) => (
            <CircleMarker
              key={`station-${station.station_id}-${idx}`}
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
                <div className="text-text-primary bg-surface-2 border border-border-subtle p-3 rounded-lg min-w-[220px]">
                  <div className="flex items-center gap-2 mb-2">
                    <div
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: getAQIColor(station.aqi) }}
                    />
                    <h3 className="font-bold text-sm">{station.name}</h3>
                  </div>

                  <div className="grid grid-cols-2 gap-1 text-xs">
                    <div className="text-text-muted">AQI</div>
                    <div
                      className="font-bold text-right"
                      style={{ color: getAQITextColor(station.aqi) }}
                    >
                      {station.aqi !== null && station.aqi !== undefined ? Math.round(station.aqi) : "—"} · {station.category || "Unknown"}
                    </div>

                    {station.pm25 != null && (
                      <>
                        <div className="text-text-muted">PM2.5</div>
                        <div className="text-right text-text-secondary">{station.pm25.toFixed(1)} µg/m³</div>
                      </>
                    )}
                    {station.pm10 != null && (
                      <>
                        <div className="text-text-muted">PM10</div>
                        <div className="text-right text-text-secondary">{station.pm10.toFixed(1)} µg/m³</div>
                      </>
                    )}
                    {station.measured_at && (
                      <>
                        <div className="text-text-muted">Updated</div>
                        <div
                          className="text-right text-text-muted text-[10px]"
                          title={new Date(station.measured_at).toISOString()}
                        >
                          {new Date(station.measured_at).toLocaleString("en-IN", {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: false,
                          })}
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
          return sw && sw.aqi !== null ? (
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
                <div className="text-text-primary bg-surface-2 border border-border-subtle p-2.5 rounded-lg text-xs space-y-1">
                  <div className="font-bold border-b border-border-subtle pb-1 text-orange-500">
                    Sentinel-5P TROPOMI NO₂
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
                  <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${report.severity === "high" ? "bg-red-500/20 text-red-400" : report.severity === "medium" ? "bg-orange-500/20 text-orange-400" : "bg-yellow-500/20 text-yellow-400"
                    }`}>
                    {report.severity}
                  </span>
                </div>

                <div className="space-y-1">
                  <p className="font-bold text-xs text-gray-200">
                    {report.report_type.replaceAll("_", " ").toUpperCase()}
                  </p>
                  <p className="text-[11px] text-gray-400 leading-normal">
                    {report.description}
                  </p>
                  <div className="text-[10px] text-gray-500 space-y-0.5">
                    <p>Reporter: {report.reporter_name}</p>
                    <p>Ward: {report.ward_name || `Ward #${report.ward_id}`}</p>
                    <p>Status: <span className={`font-semibold ${report.status === "verified" || report.status === "resolved" ? "text-emerald-400" : "text-yellow-400"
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
          hotspots.map((hotspot) => (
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
                      🔥 {hotspotSource === "nasa_firms_live" ? "NASA FIRMS Live" : hotspotSource === "nasa_eonet_live" ? "NASA EONET Live" : "Thermal Anomaly"}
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
                    {hotspot.type || "VIIRS/MODIS 375m high-temperature emission detection"}
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          ))}
      </MapContainer>
    </div>
  );

}

