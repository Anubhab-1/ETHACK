"use client";

import { Fragment, useEffect, useMemo } from "react";
import L from "leaflet";
import { MapContainer, TileLayer, Polyline, Marker, Popup, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";

export interface DispatchRoute {
  inspector_id: number;
  stops: Array<{
    site_id: number;
    name: string;
    lat: number;
    lon: number;
    priority: number;
  }>;
  stop_count: number;
  distance_km: number;
  estimated_duration_mins: number;
}

const ROUTE_COLORS = ["#f97316", "#38bdf8", "#10b981", "#a855f7"];

const CITY_CENTERS: Record<string, [number, number]> = {
  Kolkata: [22.5726, 88.3639],
  Delhi: [28.6139, 77.209],
  Mumbai: [19.076, 72.8777],
};

function FitRouteBounds({ routes, city }: { routes: DispatchRoute[]; city: string }) {
  const map = useMap();

  useEffect(() => {
    const pts: [number, number][] = [];
    for (const r of routes) {
      for (const s of r.stops) {
        if (Number.isFinite(s.lat) && Number.isFinite(s.lon)) {
          pts.push([s.lat, s.lon]);
        }
      }
    }
    if (pts.length >= 2) {
      map.fitBounds(pts, { padding: [36, 36], maxZoom: 14 });
    } else if (pts.length === 1) {
      map.setView(pts[0], 13);
    } else {
      map.setView(CITY_CENTERS[city] || CITY_CENTERS.Kolkata, 12);
    }
  }, [routes, city, map]);

  return null;
}

function makeNumberedIcon(num: number, color: string) {
  return L.divIcon({
    className: "dispatch-stop-pin",
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${color};color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.45);">${num}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function DispatchRouteMap({
  routes,
  city,
}: {
  routes: DispatchRoute[];
  city: string;
}) {
  const center = CITY_CENTERS[city] || CITY_CENTERS.Kolkata;
  const cartoApiKey = process.env.NEXT_PUBLIC_CARTO_API_KEY;
  const tileUrl = cartoApiKey
    ? `https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${cartoApiKey}`
    : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

  const activeRoutes = useMemo(
    () => routes.filter((r) => r.stops.length > 0),
    [routes]
  );

  const iconMap = useMemo(() => {
    const map = new Map<string, L.DivIcon>();
    activeRoutes.forEach((r, rIdx) => {
      const color = ROUTE_COLORS[rIdx % ROUTE_COLORS.length];
      r.stops.forEach((_, idx) => {
        const key = `${idx + 1}-${color}`;
        if (!map.has(key)) {
          map.set(key, makeNumberedIcon(idx + 1, color));
        }
      });
    });
    return map;
  }, [activeRoutes]);

  return (
    <div className="rounded-xl overflow-hidden border border-white/10 h-[300px] w-full relative">
      <MapContainer
        center={center}
        zoom={12}
        preferCanvas={true}
        zoomControl={false}
        style={{ height: "100%", width: "100%", background: "#0d1117" }}
      >
        <TileLayer
          url={tileUrl}
          className={cartoApiKey ? undefined : "dark-mode-map"}
          maxZoom={19}
        />
        <FitRouteBounds routes={activeRoutes} city={city} />

        {activeRoutes.map((r, rIdx) => {
          const color = ROUTE_COLORS[rIdx % ROUTE_COLORS.length];
          const positions: [number, number][] = r.stops
            .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
            .map((s) => [s.lat, s.lon]);

          return (
            <Fragment key={`unit-${r.inspector_id}`}>
              {positions.length >= 2 && (
                <Polyline
                  positions={positions}
                  pathOptions={{
                    color,
                    weight: 3.5,
                    opacity: 0.85,
                    dashArray: "6 6",
                  }}
                />
              )}
              {r.stops.map((stop, idx) => (
                <Marker
                  key={`stop-${r.inspector_id}-${stop.site_id}-${idx}`}
                  position={[stop.lat, stop.lon]}
                  icon={iconMap.get(`${idx + 1}-${color}`)}
                >
                  <Tooltip direction="top" offset={[0, -10]} opacity={0.95}>
                    <div className="text-xs font-medium">
                      <span className="font-bold">Unit #{r.inspector_id} · Stop {idx + 1}:</span>{" "}
                      {stop.name}
                    </div>
                  </Tooltip>
                  <Popup>
                    <div className="text-xs space-y-0.5">
                      <div className="font-bold">
                        Unit #{r.inspector_id} — Stop #{idx + 1}
                      </div>
                      <div>{stop.name}</div>
                      <div className="text-slate-500">Priority: P{stop.priority}</div>
                    </div>
                  </Popup>
                </Marker>
              ))}
            </Fragment>
          );
        })}
      </MapContainer>

      {activeRoutes.length > 0 && (
        <div className="absolute bottom-2.5 left-2.5 z-[500] flex flex-wrap gap-2 bg-gray-950/90 border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px]">
          {activeRoutes.map((r, idx) => (
            <span key={r.inspector_id} className="flex items-center gap-1.5 text-slate-200">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: ROUTE_COLORS[idx % ROUTE_COLORS.length] }}
              />
              Unit #{r.inspector_id} ({r.stops.length} stops)
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
