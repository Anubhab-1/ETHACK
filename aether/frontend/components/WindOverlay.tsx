"use client";
/**
 * AETHER — Windy-Style Wind Particle Canvas Overlay
 * Custom Leaflet overlay that renders animated particles showing current wind vector.
 */

import { useEffect, useRef } from "react";
import { useMap } from "react-leaflet";

interface WindOverlayProps {
  windSpeed: number; // in km/h
  windDir: number;   // in degrees (meteorological, from where it blows)
}

export function WindOverlay({ windSpeed, windDir }: WindOverlayProps) {
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    // Get the Leaflet map container to append our canvas
    const mapContainer = map.getContainer();
    const canvas = document.createElement("canvas");
    canvas.style.position = "absolute";
    canvas.style.top = "0";
    canvas.style.left = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.pointerEvents = "none";
    canvas.style.zIndex = "400"; // display over map tiles, under markers
    mapContainer.appendChild(canvas);
    canvasRef.current = canvas;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = (canvas.width = mapContainer.clientWidth);
    let height = (canvas.height = mapContainer.clientHeight);

    // Particle pool — 240 particles for dense, fluid Windy-style streamlines
    const PARTICLE_COUNT = 240;
    const particles: Array<{
      x: number;
      y: number;
      age: number;
      maxAge: number;
      speedModifier: number;
    }> = [];

    const initParticle = (index: number, randomStart = false) => {
      particles[index] = {
        x: Math.random() * width,
        y: Math.random() * height,
        age: randomStart ? Math.floor(Math.random() * 90) : 0,
        maxAge: 45 + Math.floor(Math.random() * 65),
        speedModifier: 0.6 + Math.random() * 0.8,
      };
    };

    // Initialize all particles
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      initParticle(i, true);
    }

    // Convert meteorological wind direction to vector angle in radians
    const angleRad = ((270 - windDir) * Math.PI) / 180;
    
    // Scale speed to responsive movement velocity
    const baseVelocity = Math.max(0.5, windSpeed * 0.09);
    const vx = Math.cos(angleRad) * baseVelocity;
    const vy = Math.sin(angleRad) * baseVelocity;

    let animationFrameId: number;

    const animate = () => {
      // Fade out previous particles using destination-out to preserve transparent background
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0, 0, 0, 0.09)";
      ctx.fillRect(0, 0, width, height);

      // Switch back to normal drawing mode for new particles
      ctx.globalCompositeOperation = "source-over";
      ctx.lineCap = "round";

      // Color scheme based on velocity: Cyan/Blue (calm) -> Amber (moderate) -> Vivid Orange (high)
      const r = windSpeed > 15 ? 249 : windSpeed > 8 ? 251 : 56;
      const g = windSpeed > 15 ? 115 : windSpeed > 8 ? 146 : 189;
      const b = windSpeed > 15 ? 22 : windSpeed > 8 ? 60 : 248;

      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const p = particles[i];
        
        // Compute subtle organic turbulence based on coordinates
        const turbulence = Math.sin(p.x * 0.008) * Math.cos(p.y * 0.008) * 0.22;
        const curAngle = angleRad + turbulence;
        
        const curVx = Math.cos(curAngle) * baseVelocity * p.speedModifier;
        const curVy = Math.sin(curAngle) * baseVelocity * p.speedModifier;

        // Smooth sine fade-in and fade-out based on particle lifecycle
        const lifeFraction = p.age / p.maxAge;
        const alpha = Math.sin(lifeFraction * Math.PI) * (windSpeed > 15 ? 0.65 : 0.48);

        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.1 + (1 - lifeFraction) * 0.4;

        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + curVx * 2.2, p.y + curVy * 2.2);
        ctx.stroke();

        // Update position
        p.x += curVx;
        p.y += curVy;
        p.age++;

        // Reset if out of bounds or age exceeded
        if (
          p.x < -10 ||
          p.x > width + 10 ||
          p.y < -10 ||
          p.y > height + 10 ||
          p.age >= p.maxAge
        ) {
          initParticle(i, false);
          // Jitter starting point to edges to keep flow continuous
          if (Math.abs(vx) > Math.abs(vy)) {
            particles[i].x = vx > 0 ? -5 : width + 5;
            particles[i].y = Math.random() * height;
          } else {
            particles[i].x = Math.random() * width;
            particles[i].y = vy > 0 ? -5 : height + 5;
          }
        }
      }

      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    // Map listeners to handle resizing and panning
    const handleResizeAndMove = () => {
      if (!canvas) return;
      width = canvas.width = mapContainer.clientWidth;
      height = canvas.height = mapContainer.clientHeight;
      ctx.fillStyle = "rgba(3, 7, 18, 1)";
      ctx.fillRect(0, 0, width, height);
    };

    map.on("move", handleResizeAndMove);
    map.on("resize", handleResizeAndMove);

    // Cleanup
    return () => {
      cancelAnimationFrame(animationFrameId);
      map.off("move", handleResizeAndMove);
      map.off("resize", handleResizeAndMove);
      if (mapContainer.contains(canvas)) {
        mapContainer.removeChild(canvas);
      }
    };
  }, [map, windSpeed, windDir]);

  return null;
}
