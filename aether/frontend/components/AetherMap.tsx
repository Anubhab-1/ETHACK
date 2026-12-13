"use client";
/**
 * AETHER — Interactive Map Component
 * React-Leaflet with theme-adaptive dark/light tiles, glowing station beacons,
 * interactive hover-highlighted ward choropleth, wind compass, and custom zoom HUD.
 */

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  CircleMarker,
  MapContainer,
  Polygon,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";
import { Compass, LocateFixed, Map as MapIcon, Minus, Plus } from "lucide-react";
import "leaflet/dist/leaflet.css";
import { api, FirmsHotspot, HeatmapPoint, LiveAQIPoint, WardDetail } from "@/lib/api";
import { getAQIColor, getAQILevel, getAQITextColor } from "@/lib/aqi-colors";
import { buildWardPolygons } from "@/lib/wardPolygons";
import { WindOverlay } from "./WindOverlay";
import { PlumeOverlay } from "./PlumeOverlay";
import { MitigationRouting } from "./MitigationRouting";
import { WardThermalLayer } from "./WardThermalLayer";

export type WardViewMode = "field" | "hubs" | "zones";

interface AetherMapProps {
  liveData: LiveAQIPoint[];
  heatmapData: HeatmapPoint[];
  onWardClick?: (wardId: number) => void;
  selectedWardId?: number | null;
  wardViewMode?: WardViewMode;
  city?: string;
  showWind?: boolean;
  windSpeed?: number;
  windDir?: number;
  showSatellite?: boolean;
  satelliteGrid?: {
    lat: number;
    lon: number;
    value: number;
    pm25?: number | null;
    no2?: number | null;
    aod_550nm?: number | null;
    dust_ug_m3?: number | null;
    uncertainty_margin?: number;
    summary?: string;
  }[];
  showRoute?: boolean;
  wardDetail?: WardDetail | null;
  citizenReports?: import("@/lib/api").CitizenReport[];
  onUpvoteReport?: (id: number) => void;
  showCitizenReports?: boolean;
  commuteRoute?: { waypoints: Array<[number, number]>; color: string } | null;
  showHotspots?: boolean;
  flyToTarget?: { lat: number; lon: number; zoom?: number; key: number } | null;
}

const CITY_CENTERS: Record<string, [number, number]> = {
  Kolkata: [22.5726, 88.3639],
  Delhi: [28.6139, 77.209],
  Mumbai: [19.076, 72.8777],
};

function FlyToCity({ city }: { city: string }) {
  const map = useMap();
  useEffect(() => {
    const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;
    map.flyTo(center, 12, { duration: 1.4 });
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

function ZoomTracker({ onZoomChange }: { onZoomChange: (zoom: number) => void }) {
  const map = useMap();
  useEffect(() => {
    const syncZoom = () => onZoomChange(map.getZoom());
    syncZoom();
    map.on("zoomend", syncZoom);
    return () => {
      map.off("zoomend", syncZoom);
    };
  }, [map, onZoomChange]);
  return null;
}

type BasemapStyle = "streets" | "canvas" | "satellite";

function MapHudControls({
  city,
  showWind,
  windSpeed,
  windDir,
  basemap,
  onChangeBasemap,
}: {
  city: string;
  showWind: boolean;
  windSpeed: number;
  windDir: number;
  basemap: BasemapStyle;
  onChangeBasemap: (style: BasemapStyle) => void;
}) {
  const map = useMap();
  const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;

  return (
    <div className="leaflet-bottom leaflet-right pointer-events-none !bottom-32 sm:!bottom-24 !right-3 z-[750] flex flex-col items-end gap-2">
      <div
        className="pointer-events-auto inline-flex items-center p-0.5 rounded-xl border border-slate-900/12 dark:border-white/15 bg-white/88 dark:bg-[#091020]/84 backdrop-blur-xl shadow-lg text-[10px] font-semibold"
        role="group"
        aria-label="Map basemap style"
      >
        <MapIcon className="w-3 h-3 mx-1.5 text-amber-500 dark:text-amber-300 shrink-0 hidden sm:block" />
        {(
          [
            { id: "streets", label: "Streets" },
            { id: "canvas", label: "Minimal" },
            { id: "satellite", label: "Aerial" },
          ] as const
        ).map((item) => {
          const active = basemap === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeBasemap(item.id)}
              aria-pressed={active}
              className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                active
                  ? "bg-slate-900 text-white dark:bg-amber-400 dark:text-[#1A0F00]"
                  : "text-slate-600 dark:text-[#CBD5E1] hover:text-slate-950 dark:hover:text-white"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {showWind && windSpeed > 0 && (
        <div
          className="pointer-events-auto flex items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-900/12 dark:border-white/15 bg-white/85 dark:bg-[#091020]/82 backdrop-blur-xl shadow-lg"
          title={`Wind blowing from ${Math.round(windDir)}° at ${windSpeed.toFixed(1)} km/h`}
        >
          <div className="relative w-6 h-6 rounded-full border border-sky-400/35 bg-sky-500/10 flex items-center justify-center">
            <Compass
              className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400 transition-transform duration-500"
              style={{ transform: `rotate(${Math.round(windDir)}deg)` }}
            />
          </div>
          <div className="leading-tight">
            <p className="text-[9px] uppercase tracking-wider text-slate-500 dark:text-[#9AA6B8]">Wind</p>
            <p className="text-[11px] font-mono font-bold text-slate-900 dark:text-white">
              {windSpeed.toFixed(1)} km/h
            </p>
          </div>
        </div>
      )}

      <div className="pointer-events-auto flex flex-col rounded-2xl border border-slate-900/12 dark:border-white/15 bg-white/88 dark:bg-[#091020]/84 backdrop-blur-xl shadow-xl overflow-hidden">
        <button
          type="button"
          onClick={() => map.zoomIn()}
          aria-label="Zoom in map"
          title="Zoom in"
          className="w-9 h-9 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 hover:text-orange-500 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => map.zoomOut()}
          aria-label="Zoom out map"
          title="Zoom out"
          className="w-9 h-9 flex items-center justify-center border-t border-slate-900/8 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/10 hover:text-orange-500 transition-colors cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => map.flyTo(center, 12, { duration: 1.0 })}
          aria-label={`Recenter map on ${city}`}
          title={`Recenter on ${city}`}
          className="w-9 h-9 flex items-center justify-center border-t border-slate-900/8 dark:border-white/10 text-slate-700 dark:text-amber-300 hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function AetherMap({
  liveData,
  heatmapData,
  onWardClick,
  selectedWardId,
  wardViewMode = "field",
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
  const [hoveredWardId, setHoveredWardId] = useState<number | null>(null);
  const [isDark, setIsDark] = useState(true);
  const [basemap, setBasemap] = useState<BasemapStyle>("streets");
  const [mapZoom, setMapZoom] = useState(12);
  const tileErrorCountRef = useRef(0);

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(document.documentElement.getAttribute("data-theme") !== "light");
    };
    syncTheme();
    const obs = new MutationObserver(syncTheme);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    tileErrorCountRef.current = 0;
  }, [basemap, isDark]);

  useEffect(() => {
    if (!showHotspots) {
      setHotspots([]);
      return;
    }
    let active = true;
    api
      .getFirmsHotspots(city)
      .then((res) => {
        if (active) {
          setHotspots(res.hotspots || []);
          setHotspotSource(res.source || "");
        }
      })
      .catch(() => { });

    return () => {
      active = false;
    };
  }, [city, showHotspots]);

  const cartoApiKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
  const tileConfig = useMemo(() => {
    if (basemap === "satellite") {
      return {
        url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        labelsUrl: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        attribution: "Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics",
        className: undefined,
        maxNativeZoom: 18,
      };
    }
    if (basemap === "canvas") {
      if (cartoApiKey) {
        return {
          url: `https://{s}.basemaps.cartocdn.com/rastertiles/${isDark ? "dark_all" : "light_all"}/{z}/{x}/{y}.png?key=${cartoApiKey}`,
          labelsUrl: null as string | null,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
          className: undefined,
          maxNativeZoom: 19,
        };
      }
      return {
        url: isDark
          ? "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          : "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        labelsUrl: isDark
          ? "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
          : "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}",
        attribution: "Tiles &copy; Esri, HERE, Garmin, OpenStreetMap contributors",
        className: undefined,
        maxNativeZoom: 16,
      };
    }
    if (cartoApiKey) {
      return {
        url: `https://{s}.basemaps.cartocdn.com/rastertiles/${isDark ? "dark_all" : "light_all"}/{z}/{x}/{y}.png?key=${cartoApiKey}`,
        labelsUrl: null as string | null,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        className: undefined,
        maxNativeZoom: 19,
      };
    }
    return {
      url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      labelsUrl: null as string | null,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      className: isDark ? "dark-mode-map" : undefined,
      maxNativeZoom: 19,
    };
  }, [basemap, cartoApiKey, isDark]);

  const wardPolygons = useMemo(
    () => (wardViewMode === "zones" ? buildWardPolygons(heatmapData) : []),
    [heatmapData, wardViewMode]
  );

  // Spatially de-cluttered subset of ward IDs to display zoom-adaptive map badges at zoom >= 13
  const labeledWardIds = useMemo(() => {
    const ids = new Set<number>();
    if (selectedWardId) ids.add(selectedWardId);
    if (mapZoom < 13) return ids;

    const minSpacing2 = mapZoom >= 14 ? 0.009 ** 2 : 0.016 ** 2;
    const picked: Array<{ lat: number; lon: number }> = [];
    const sorted = [...heatmapData]
      .filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon))
      .sort((a, b) => (b.aqi ?? 0) - (a.aqi ?? 0));

    for (const w of sorted) {
      if (w.ward_id === selectedWardId) {
        picked.push({ lat: w.lat, lon: w.lon });
        continue;
      }
      if (picked.length >= 16) break;
      const tooClose = picked.some(
        (p) => (p.lat - w.lat) ** 2 + (p.lon - w.lon) ** 2 < minSpacing2
      );
      if (!tooClose) {
        ids.add(w.ward_id);
        picked.push({ lat: w.lat, lon: w.lon });
      }
    }
    return ids;
  }, [heatmapData, mapZoom, selectedWardId]);

  const computeHubRadius = (ward: HeatmapPoint, isSelected: boolean, isHovered: boolean) => {
    const popNorm = ward.population ? Math.min(1, Math.max(0, (ward.population - 40000) / 360000)) : 0.4;
    const sviNorm = ward.svi_index ? Math.min(1, Math.max(0, (ward.svi_index - 0.05) / 0.25)) : 0.35;
    const base = 7 + popNorm * 5 + sviNorm * 3.5;
    if (isSelected) return Math.round(base + 4);
    if (isHovered) return Math.round(base + 2.5);
    return Math.round(base);
  };

  return (
    <div className="relative h-full w-full">
      <MapContainer
        center={center}
        zoom={12}
        preferCanvas={true}
        style={{ height: "100%", width: "100%", background: isDark ? "#050914" : "#eef3f9" }}
        className="rounded-none"
        zoomControl={false}
      >
        <TileLayer
          key={`base-${basemap}-${isDark ? "dark" : "light"}`}
          url={tileConfig.url}
          attribution={tileConfig.attribution}
          className={tileConfig.className}
          maxZoom={19}
          maxNativeZoom={tileConfig.maxNativeZoom}
          eventHandlers={{
            tileerror: () => {
              tileErrorCountRef.current += 1;
              if (tileErrorCountRef.current >= 2) {
                if (basemap === "streets") setBasemap("canvas");
                else if (basemap === "canvas") setBasemap("satellite");
              }
            },
          }}
        />
        {tileConfig.labelsUrl && (
          <TileLayer
            key={`labels-${basemap}-${isDark ? "dark" : "light"}`}
            url={tileConfig.labelsUrl}
            maxZoom={19}
            maxNativeZoom={16}
          />
        )}

        <FlyToCity city={city} />
        <FlyToTarget target={flyToTarget} />
        <ResizeMap />
        <ZoomTracker onZoomChange={setMapZoom} />
        <MapHudControls
          city={city}
          showWind={showWind}
          windSpeed={windSpeed}
          windDir={windDir}
          basemap={basemap}
          onChangeBasemap={setBasemap}
        />

        {/* Continuous Thermal AQI Field Overlay ("field" mode) */}
        {wardViewMode === "field" && (
          <WardThermalLayer heatmapData={heatmapData} isDark={isDark} />
        )}

        {/* Ward Zones Mode: Smooth Density-Aware Choropleth Polygons */}
        {wardViewMode === "zones" &&
          wardPolygons
            .filter(({ polygon }) => polygon.length >= 3)
            .map(({ ward, polygon }) => {
              const isSelected = ward.ward_id === selectedWardId;
              const isHovered = ward.ward_id === hoveredWardId;
              const level = getAQILevel(ward.aqi);
              return (
                <Polygon
                  key={`ward-${ward.ward_id}`}
                  positions={polygon}
                  pathOptions={{
                    fillColor: getAQIColor(ward.aqi),
                    fillOpacity: isSelected ? 0.48 : isHovered ? 0.34 : 0.16,
                    color: isSelected
                      ? "#FBBF24"
                      : isHovered
                        ? isDark
                          ? "#ffffff"
                          : "#0f172a"
                        : isDark
                          ? "rgba(255,255,255,0.22)"
                          : "rgba(15,23,42,0.24)",
                    weight: isSelected ? 2.8 : isHovered ? 1.8 : 0.9,
                    opacity: isSelected ? 1 : isHovered ? 0.95 : 0.65,
                  }}
                  eventHandlers={{
                    click: () => onWardClick?.(ward.ward_id),
                    mouseover: () => setHoveredWardId(ward.ward_id),
                    mouseout: () => setHoveredWardId((cur) => (cur === ward.ward_id ? null : cur)),
                  }}
                >
                  <Tooltip direction="top" sticky opacity={1}>
                    <div className="space-y-1 min-w-[155px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs">{ward.ward_name}</span>
                        <span className="text-[10px] font-mono opacity-75">#{ward.ward_no}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="opacity-80">{level.label}</span>
                        <span
                          style={{ color: getAQITextColor(ward.aqi ?? 0) }}
                          className="font-mono font-extrabold"
                        >
                          {ward.aqi !== null ? `AQI ${Math.round(ward.aqi)}` : "Unavailable"}
                        </span>
                      </div>
                    </div>
                  </Tooltip>
                </Polygon>
              );
            })}

        {/* Field & Hubs Modes: Crisp Interactive Ward Beacons / SVI-Scaled Bubbles */}
        {wardViewMode !== "zones" &&
          heatmapData
            .filter((w) => Number.isFinite(w.lat) && Number.isFinite(w.lon))
            .map((ward) => {
              const isSelected = ward.ward_id === selectedWardId;
              const isHovered = ward.ward_id === hoveredWardId;
              const level = getAQILevel(ward.aqi);
              const wardColor = getAQIColor(ward.aqi);
              const radius =
                wardViewMode === "hubs"
                  ? computeHubRadius(ward, isSelected, isHovered)
                  : isSelected
                    ? 9
                    : isHovered
                      ? 7.5
                      : 5;
              const showBadge = labeledWardIds.has(ward.ward_id);

              return (
                <Fragment key={`ward-node-${ward.ward_id}`}>
                  {isSelected && (
                    <CircleMarker
                      center={[ward.lat, ward.lon]}
                      radius={radius + 8}
                      interactive={false}
                      pathOptions={{
                        fillColor: "#FBBF24",
                        fillOpacity: 0.16,
                        color: "#FBBF24",
                        weight: 2,
                        opacity: 0.85,
                      }}
                    />
                  )}
                  <CircleMarker
                    center={[ward.lat, ward.lon]}
                    radius={radius}
                    pathOptions={{
                      fillColor: wardColor,
                      fillOpacity: wardViewMode === "hubs" ? (isSelected ? 0.65 : 0.42) : isSelected ? 0.95 : 0.72,
                      color: isSelected
                        ? "#FBBF24"
                        : isHovered
                          ? "#ffffff"
                          : isDark
                            ? "rgba(255,255,255,0.45)"
                            : "rgba(15,23,42,0.45)",
                      weight: isSelected ? 2.5 : isHovered ? 2 : wardViewMode === "hubs" ? 1.6 : 1.1,
                      opacity: 0.95,
                    }}
                    eventHandlers={{
                      click: () => onWardClick?.(ward.ward_id),
                      mouseover: () => setHoveredWardId(ward.ward_id),
                      mouseout: () => setHoveredWardId((cur) => (cur === ward.ward_id ? null : cur)),
                    }}
                  >
                    {showBadge ? (
                      <Tooltip
                        key={`perm-${ward.ward_id}-${isSelected}`}
                        direction="top"
                        offset={[0, -radius - 2]}
                        permanent
                        opacity={0.94}
                      >
                        <div className="flex items-center gap-1.5 text-[10px] leading-none py-0.5">
                          <span className="font-semibold max-w-[110px] truncate">{ward.ward_name.replace(/\s+Ward\s+\d+$/, "")}</span>
                          <span
                            className="font-mono font-extrabold"
                            style={{ color: getAQITextColor(ward.aqi ?? 0) }}
                          >
                            {ward.aqi !== null ? Math.round(ward.aqi) : "—"}
                          </span>
                        </div>
                      </Tooltip>
                    ) : (
                      <Tooltip direction="top" sticky opacity={1}>
                        <div className="space-y-1 min-w-[155px]">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-xs">{ward.ward_name}</span>
                            <span className="text-[10px] font-mono opacity-75">#{ward.ward_no}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="opacity-80">{level.label}</span>
                            <span
                              style={{ color: getAQITextColor(ward.aqi ?? 0) }}
                              className="font-mono font-extrabold"
                            >
                              {ward.aqi !== null ? `AQI ${Math.round(ward.aqi)}` : "Unavailable"}
                            </span>
                          </div>
                          {ward.svi_index !== null && ward.svi_index !== undefined && (
                            <div className="flex items-center justify-between text-[10px] opacity-75 pt-0.5 border-t border-white/10">
                              <span>SVI {(ward.svi_index * 100).toFixed(0)}%</span>
                              {ward.population ? <span>{(ward.population / 1000).toFixed(0)}k pop</span> : null}
                            </div>
                          )}
                        </div>
                      </Tooltip>
                    )}
                  </CircleMarker>
                </Fragment>
              );
            })}

        {/* Radiant Telemetry Station Beacons */}
        {liveData
          .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
          .map((station, idx) => {
            const beaconColor = getAQIColor(station.aqi);
            return (
              <Fragment key={`station-${station.station_id}-${idx}`}>
                <CircleMarker
                  center={[station.lat, station.lon]}
                  radius={15}
                  interactive={false}
                  pathOptions={{
                    fillColor: beaconColor,
                    fillOpacity: 0.18,
                    stroke: false,
                  }}
                />
                <CircleMarker
                  center={[station.lat, station.lon]}
                  radius={7}
                  pathOptions={{
                    fillColor: beaconColor,
                    fillOpacity: 1,
                    color: "#ffffff",
                    weight: 2,
                    opacity: 0.95,
                  }}
                >
                  <Popup className="aether-popup">
                    <div className="text-slate-900 dark:text-slate-100 bg-white/95 dark:bg-[#091020]/95 backdrop-blur-xl border border-slate-900/12 dark:border-white/15 p-3.5 rounded-2xl shadow-2xl min-w-[230px]">
                      <div className="flex items-center justify-between gap-2 mb-2.5 border-b border-slate-900/8 dark:border-white/10 pb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: beaconColor, boxShadow: `0 0 10px ${beaconColor}` }}
                          />
                          <h3 className="font-bold text-xs truncate">{station.name}</h3>
                        </div>
                        {station.source_type && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold uppercase tracking-wider bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-slate-300 shrink-0">
                            {station.source_type}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-xs">
                        <div className="text-slate-500 dark:text-[#9AA6B8]">AQI</div>
                        <div className="font-mono font-bold text-right" style={{ color: getAQITextColor(station.aqi) }}>
                          {station.aqi !== null && station.aqi !== undefined ? Math.round(station.aqi) : "—"} ·{" "}
                          {station.category || "Unknown"}
                        </div>

                        {station.pm25 != null && (
                          <>
                            <div className="text-slate-500 dark:text-[#9AA6B8]">PM2.5</div>
                            <div className="text-right font-mono">{station.pm25.toFixed(1)} µg/m³</div>
                          </>
                        )}
                        {station.pm10 != null && (
                          <>
                            <div className="text-slate-500 dark:text-[#9AA6B8]">PM10</div>
                            <div className="text-right font-mono">{station.pm10.toFixed(1)} µg/m³</div>
                          </>
                        )}
                        {station.measured_at && (
                          <>
                            <div className="text-slate-500 dark:text-[#9AA6B8]">Updated</div>
                            <div
                              className="text-right text-slate-500 dark:text-[#9AA6B8] text-[10px] font-mono"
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
              </Fragment>
            );
          })}

        {/* Windy-style Wind Particle Overlay */}
        {showWind && windSpeed > 0 && <WindOverlay windSpeed={windSpeed} windDir={windDir} />}

        {/* Gaussian Plume Dispersion Overlay */}
        {showWind &&
          selectedWardId &&
          (() => {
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

        {/* Sentinel-5P NO2 Satellite Layer */}
        {showSatellite &&
          (satelliteGrid || []).map((gridPoint, idx) => {
            const opacity = Math.min(0.45, Math.max(0.14, gridPoint.value / 5.5));
            const isHigh = gridPoint.value > 2.5;
            const isMod = gridPoint.value > 1.4;
            const color = isHigh ? "#ef4444" : isMod ? "#f97316" : "#eab308";
            const badgeText = isHigh ? "Elevated Plume" : isMod ? "Moderate" : "Low";

            return (
              <CircleMarker
                key={`sat-${idx}`}
                center={[gridPoint.lat, gridPoint.lon]}
                radius={34}
                pathOptions={{
                  fillColor: color,
                  fillOpacity: opacity,
                  color,
                  opacity: 0.35,
                  weight: 1,
                }}
              >
                <Popup className="aether-popup">
                  <div className="text-slate-900 dark:text-slate-100 bg-white/95 dark:bg-[#091020]/95 backdrop-blur-xl border border-slate-900/12 dark:border-white/15 p-3 rounded-2xl shadow-2xl text-xs space-y-2 min-w-[225px]">
                    <div className="flex items-center justify-between border-b border-slate-900/10 dark:border-white/10 pb-1.5 gap-2">
                      <span className="font-bold text-orange-600 dark:text-orange-400">
                        Atmospheric &amp; NO₂ Proxy
                      </span>
                      <span
                        className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${
                          isHigh
                            ? "bg-red-500/15 text-red-700 dark:text-red-300"
                            : isMod
                              ? "bg-orange-500/15 text-orange-700 dark:text-orange-300"
                              : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        }`}
                      >
                        {badgeText}
                      </span>
                    </div>

                    {gridPoint.summary && (
                      <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200 leading-snug">
                        {gridPoint.summary}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div className="bg-slate-900/5 dark:bg-white/5 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500 dark:text-slate-400">Traffic NO₂</span>
                        <span className="font-bold font-mono">{gridPoint.no2 != null ? `${gridPoint.no2} µg/m³` : "N/A"}</span>
                      </div>
                      <div className="bg-slate-900/5 dark:bg-white/5 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500 dark:text-slate-400">Fine Dust PM₂.₅</span>
                        <span className="font-bold font-mono">{gridPoint.pm25 != null ? `${gridPoint.pm25} µg/m³` : "N/A"}</span>
                      </div>
                      <div className="bg-slate-900/5 dark:bg-white/5 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500 dark:text-slate-400">Sky Haze (AOD)</span>
                        <span className="font-bold font-mono">{gridPoint.aod_550nm != null ? gridPoint.aod_550nm : "N/A"}</span>
                      </div>
                      <div className="bg-slate-900/5 dark:bg-white/5 rounded-lg px-2 py-1">
                        <span className="block text-[9px] text-slate-500 dark:text-slate-400">Coarse Dust</span>
                        <span className="font-bold font-mono">{gridPoint.dust_ug_m3 != null ? `${gridPoint.dust_ug_m3} µg/m³` : "N/A"}</span>
                      </div>
                    </div>

                    <div className="text-[9.5px] text-slate-500 dark:text-[#9AA6B8] pt-1 border-t border-slate-900/10 dark:border-white/10 font-mono">
                      NO₂ Column: {gridPoint.value} × 10⁻⁴ mol/m²
                      {gridPoint.uncertainty_margin !== undefined ? ` (±${gridPoint.uncertainty_margin})` : ""}
                    </div>
                  </div>
                </Popup>
              </CircleMarker>
            );
          })}

        {/* Citizen Incident Reports Layer */}
        {showCitizenReports &&
          citizenReports.map((report) => (
            <CircleMarker
              key={`citizen-report-${report.id}`}
              center={[report.lat, report.lon]}
              radius={8}
              pathOptions={{
                fillColor: report.severity === "high" ? "#ef4444" : report.severity === "medium" ? "#f97316" : "#eab308",
                fillOpacity: 0.9,
                color: "#ffffff",
                weight: 2,
                opacity: 1,
                className: "pulse-dot",
              }}
            >
              <Popup className="aether-popup">
                <div className="text-slate-900 dark:text-slate-100 bg-white/95 dark:bg-[#091020]/95 backdrop-blur-xl border border-slate-900/12 dark:border-white/15 p-3.5 rounded-2xl shadow-2xl min-w-[225px] space-y-2">
                  <div className="flex justify-between items-center border-b border-slate-900/10 dark:border-white/10 pb-1.5">
                    <span className="font-bold text-[10px] uppercase tracking-wider text-red-600 dark:text-red-400">
                      Citizen Report
                    </span>
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded font-bold uppercase ${report.severity === "high"
                          ? "bg-red-500/20 text-red-700 dark:text-red-300"
                          : report.severity === "medium"
                            ? "bg-orange-500/20 text-orange-700 dark:text-orange-300"
                            : "bg-yellow-500/20 text-yellow-800 dark:text-yellow-300"
                        }`}
                    >
                      {report.severity}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <p className="font-bold text-xs text-slate-900 dark:text-gray-100">
                      {report.report_type.replaceAll("_", " ").toUpperCase()}
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-gray-300 leading-normal">{report.description}</p>
                    <div className="text-[10px] text-slate-500 dark:text-gray-400 space-y-0.5 pt-0.5">
                      <p>Reporter: {report.reporter_name}</p>
                      <p>Ward: {report.ward_name || `Ward #${report.ward_id}`}</p>
                      <p>
                        Status:{" "}
                        <span
                          className={`font-semibold ${report.status === "verified" || report.status === "resolved"
                              ? "text-emerald-700 dark:text-emerald-400"
                              : "text-amber-700 dark:text-yellow-400"
                            }`}
                        >
                          {report.status.toUpperCase()}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="flex justify-between items-center border-t border-slate-900/10 dark:border-white/10 pt-2 mt-1">
                    <span className="text-[10px] text-slate-600 dark:text-gray-300 font-mono">{report.upvote_count} upvotes</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpvoteReport?.(report.id);
                      }}
                      className="px-2.5 py-1 bg-orange-600 hover:bg-orange-500 active:bg-orange-700 text-white font-bold rounded-lg text-[10px] transition-colors cursor-pointer"
                    >
                      Upvote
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
                <div className="text-slate-900 dark:text-gray-100 bg-white/95 dark:bg-[#091020]/95 backdrop-blur-xl border border-red-500/30 p-3 rounded-2xl shadow-2xl text-xs space-y-1.5 min-w-[215px]">
                  <div className="flex items-center justify-between border-b border-red-500/30 pb-1">
                    <span className="font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                      {hotspotSource === "nasa_firms_live"
                        ? "NASA FIRMS Live"
                        : hotspotSource === "nasa_eonet_live"
                          ? "NASA EONET Live"
                          : "Thermal Anomaly"}
                    </span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-red-500/15 text-red-700 dark:text-red-300 font-mono">
                      {hotspot.confidence}% Conf
                    </span>
                  </div>
                  <p className="font-semibold text-slate-950 dark:text-white">{hotspot.location}</p>
                  <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-600 dark:text-gray-300 pt-1">
                    <div>
                      Brightness: <span className="text-amber-700 dark:text-amber-300 font-mono">{hotspot.brightnessK} K</span>
                    </div>
                    <div>
                      Power (FRP): <span className="text-red-700 dark:text-red-300 font-mono">{hotspot.frpMw} MW</span>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-gray-400 italic pt-1 border-t border-slate-900/10 dark:border-white/10">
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
