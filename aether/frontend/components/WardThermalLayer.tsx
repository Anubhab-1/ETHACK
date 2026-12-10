"use client";
/**
 * AETHER — Smooth Continuous Thermal AQI Field Overlay
 * Renders an organic Gaussian-interpolated air quality plume layer directly
 * inside the Leaflet container so wards blend smoothly across real geography
 * without boxy polygon grid artifacts or obscuring street labels.
 */

import { useEffect } from "react";
import { useMap } from "react-leaflet";
import type { HeatmapPoint } from "@/lib/api";

interface WardThermalLayerProps {
  heatmapData: HeatmapPoint[];
  isDark?: boolean;
}

const AQI_STOPS: Array<{ aqi: number; rgb: [number, number, number] }> = [
  { aqi: 0, rgb: [34, 197, 94] },      // Good
  { aqi: 75, rgb: [132, 204, 22] },    // Satisfactory
  { aqi: 150, rgb: [234, 179, 8] },    // Moderate
  { aqi: 250, rgb: [249, 115, 22] },   // Poor
  { aqi: 350, rgb: [239, 68, 68] },    // Very Poor
  { aqi: 450, rgb: [159, 18, 57] },    // Severe
];

function sampleAqiRgb(aqi: number): [number, number, number] {
  if (aqi <= AQI_STOPS[0].aqi) return AQI_STOPS[0].rgb;
  const last = AQI_STOPS[AQI_STOPS.length - 1];
  if (aqi >= last.aqi) return last.rgb;

  for (let i = 0; i < AQI_STOPS.length - 1; i++) {
    const a = AQI_STOPS[i];
    const b = AQI_STOPS[i + 1];
    if (aqi >= a.aqi && aqi <= b.aqi) {
      const t = (aqi - a.aqi) / Math.max(1, b.aqi - a.aqi);
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * t),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * t),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * t),
      ];
    }
  }
  return last.rgb;
}

export function WardThermalLayer({ heatmapData, isDark = true }: WardThermalLayerProps) {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    const canvas = document.createElement("canvas");
    canvas.style.position = "absolute";
    canvas.style.top = "0";
    canvas.style.left = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.pointerEvents = "none";
    canvas.style.zIndex = "350";
    canvas.style.mixBlendMode = isDark ? "screen" : "multiply";
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const offscreen = document.createElement("canvas");
    const offCtx = offscreen.getContext("2d");
    if (!offCtx) return;

    container.appendChild(canvas);

    let rafId = 0;

    const renderField = () => {
      rafId = 0;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.clearRect(0, 0, w, h);

      const validWards = heatmapData.filter(
        (pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lon) && typeof pt.aqi === "number"
      );
      if (validWards.length === 0) return;

      const scale = 8;
      const gw = Math.max(32, Math.ceil(w / scale));
      const gh = Math.max(24, Math.ceil(h / scale));
      if (offscreen.width !== gw || offscreen.height !== gh) {
        offscreen.width = gw;
        offscreen.height = gh;
      }

      const zoom = map.getZoom();
      const kmSpread = validWards.length < 45 ? 5.8 : 2.3;
      const metersPerPx = (156543.03 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / Math.pow(2, zoom);
      const radiusGrid = Math.max(7, Math.min(54, (kmSpread * 1000) / Math.max(1, metersPerPx) / scale));
      const sigma2 = radiusGrid * radiusGrid * 0.44;
      const cutoff2 = radiusGrid * radiusGrid * 2.2;

      const projected = validWards.map((pt) => {
        const p = map.latLngToContainerPoint([pt.lat, pt.lon]);
        return {
          gx: p.x / scale,
          gy: p.y / scale,
          aqi: pt.aqi as number,
        };
      });

      const img = offCtx.createImageData(gw, gh);
      const data = img.data;
      const maxAlpha = isDark ? 64 : 58;

      for (let y = 0; y < gh; y++) {
        for (let x = 0; x < gw; x++) {
          let wSum = 0;
          let aqiSum = 0;
          let maxInfluence = 0;

          for (let i = 0; i < projected.length; i++) {
            const p = projected[i];
            const dx = x - p.gx;
            const dy = y - p.gy;
            const d2 = dx * dx + dy * dy;
            if (d2 > cutoff2) continue;

            const weight = Math.exp(-d2 / sigma2);
            wSum += weight;
            aqiSum += weight * p.aqi;
            if (weight > maxInfluence) maxInfluence = weight;
          }

          if (wSum > 0.006 && maxInfluence > 0.015) {
            const localAqi = aqiSum / wSum;
            const [r, g, b] = sampleAqiRgb(localAqi);
            const coverage = Math.min(1, Math.pow(maxInfluence * 2.3, 0.75));
            const idx = (y * gw + x) * 4;
            data[idx] = r;
            data[idx + 1] = g;
            data[idx + 2] = b;
            data[idx + 3] = Math.round(maxAlpha * coverage);
          }
        }
      }

      offCtx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(offscreen, 0, 0, gw, gh, 0, 0, w, h);
    };

    const scheduleRender = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(renderField);
      }
    };

    renderField();
    const settleTimer = window.setTimeout(scheduleRender, 1500);
    map.on("move zoom moveend zoomend resize", scheduleRender);

    return () => {
      window.clearTimeout(settleTimer);
      map.off("move zoom moveend zoomend resize", scheduleRender);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (container.contains(canvas)) container.removeChild(canvas);
    };
  }, [map, heatmapData, isDark]);

  return null;
}
