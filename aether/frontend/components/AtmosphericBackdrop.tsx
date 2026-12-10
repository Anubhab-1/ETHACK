"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";

export const CITY_SCENES: Record<
  string,
  { image: string; subtitle: string; landmark: string }
> = {
  Kolkata: {
    image: "/scenes/kolkata-horizon.jpg",
    subtitle: "Hooghly River & Howrah",
    landmark: "Howrah Bridge Skyline",
  },
  Delhi: {
    image: "/scenes/delhi-horizon.jpg",
    subtitle: "Kartavya Path & India Gate",
    landmark: "India Gate Boulevard",
  },
  Mumbai: {
    image: "/scenes/mumbai-horizon.jpg",
    subtitle: "Marine Drive & Sea Link",
    landmark: "Arabian Sea Horizon",
  },
};

export function getCityScene(city: string) {
  return CITY_SCENES[city] ?? CITY_SCENES.Kolkata;
}

interface AtmosphericBackdropProps {
  city?: string;
  aqi: number | null;
  windSpeed: number | null;
  color: string;
  isDark?: boolean;
  variant?: "hero" | "ambient";
}

interface DepthParticle {
  x: number;
  y: number;
  z: number;
  radius: number;
  drift: number;
  phase: number;
  kind: "mote" | "bokeh" | "streak";
  tint: "band" | "amber" | "cyan";
}

export function AtmosphericBackdrop({
  city = "Kolkata",
  aqi,
  windSpeed,
  color,
  isDark = true,
  variant = "hero",
}: AtmosphericBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const parallaxRef = useRef<HTMLDivElement>(null);
  const raysRef = useRef<HTMLDivElement>(null);

  const scene = getCityScene(city);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) return;

    let animationId = 0;
    let width = 0;
    let height = 0;
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    let pointerCurrentX = 0;
    let pointerCurrentY = 0;
    const particles: DepthParticle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);

      const baseDensity = variant === "ambient" ? 18 : 42;
      const density =
        aqi === null
          ? baseDensity
          : Math.max(16, Math.min(variant === "ambient" ? 28 : 68, Math.round(baseDensity + aqi / 10)));

      particles.length = 0;
      for (let i = 0; i < density; i += 1) {
        const z = 0.28 + Math.random() * 0.72;
        const roll = Math.random();
        const kind: DepthParticle["kind"] =
          roll < 0.24 ? "bokeh" : roll < 0.48 ? "streak" : "mote";
        const tintRoll = Math.random();
        const tint: DepthParticle["tint"] =
          tintRoll < 0.45 ? "band" : tintRoll < 0.75 ? "amber" : "cyan";

        particles.push({
          x: Math.random() * width,
          y: Math.random() * height,
          z,
          radius:
            kind === "bokeh"
              ? (18 + Math.random() * 40) * z
              : kind === "streak"
                ? (14 + Math.random() * 28) * z
                : (1.2 + Math.random() * 2.6) * z,
          drift: (0.14 + Math.random() * 0.34) * z,
          phase: Math.random() * Math.PI * 2,
          kind,
          tint,
        });
      }
    };

    const resolveTintHex = (tint: DepthParticle["tint"]) => {
      if (tint === "amber") return "#F59E0B";
      if (tint === "cyan") return "#38BDF8";
      return color;
    };

    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion || variant === "ambient") return;
      const nx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      pointerTargetX = Math.max(-1, Math.min(1, nx));
      pointerTargetY = Math.max(-1, Math.min(1, ny));
    };

    const drawFrame = (timeMs: number, stepMotion: boolean) => {
      context.clearRect(0, 0, width, height);
      const windFactor = windSpeed === null ? 1 : Math.max(0.55, Math.min(2.6, windSpeed / 6));
      const t = timeMs * 0.00045;

      if (stepMotion) {
        pointerCurrentX += (pointerTargetX - pointerCurrentX) * 0.045;
        pointerCurrentY += (pointerTargetY - pointerCurrentY) * 0.045;

        if (parallaxRef.current && variant === "hero") {
          const driftX = Math.sin(t * 0.8) * 10 - pointerCurrentX * 16;
          const driftY = Math.cos(t * 0.6) * 6 - pointerCurrentY * 10;
          const rotY = pointerCurrentX * 1.8;
          const rotX = -pointerCurrentY * 1.2;
          parallaxRef.current.style.transform = `perspective(1200px) translate3d(${driftX.toFixed(2)}px, ${driftY.toFixed(2)}px, 0) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) scale(1.07)`;
        }

        if (raysRef.current && variant === "hero") {
          const rayShift = Math.sin(t * 0.65) * 18 - pointerCurrentX * 22;
          raysRef.current.style.transform = `translate3d(${rayShift.toFixed(2)}px, 0, 0) rotate(-14deg)`;
        }
      }

      for (const p of particles) {
        if (stepMotion) {
          p.x += p.drift * windFactor;
          p.y += Math.sin(t * 1.8 + p.phase) * 0.14 * p.z;
          if (p.x - p.radius * 2 > width) p.x = -p.radius * 2;
          if (p.y < -40) p.y = height + 20;
          if (p.y > height + 40) p.y = -20;
        }

        const hex = resolveTintHex(p.tint);

        if (p.kind === "bokeh") {
          const grad = context.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
          grad.addColorStop(0, isDark ? `${hex}20` : `${hex}14`);
          grad.addColorStop(1, `${hex}00`);
          context.fillStyle = grad;
          context.beginPath();
          context.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          context.fill();
        } else if (p.kind === "streak") {
          const streakGrad = context.createLinearGradient(p.x - p.radius, p.y, p.x + p.radius, p.y);
          streakGrad.addColorStop(0, `${hex}00`);
          streakGrad.addColorStop(0.5, isDark ? `${hex}38` : `${hex}22`);
          streakGrad.addColorStop(1, `${hex}00`);
          context.strokeStyle = streakGrad;
          context.lineWidth = Math.max(0.8, 1.4 * p.z);
          context.beginPath();
          context.moveTo(p.x - p.radius, p.y);
          context.lineTo(p.x + p.radius, p.y - 2 * p.z);
          context.stroke();
        } else {
          const alpha = isDark
            ? Math.round((0.28 + 0.45 * p.z) * 255)
                .toString(16)
                .padStart(2, "0")
            : Math.round((0.18 + 0.3 * p.z) * 255)
                .toString(16)
                .padStart(2, "0");
          context.fillStyle = `${hex}${alpha}`;
          context.beginPath();
          context.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          context.fill();
        }
      }
    };

    const tick = (now: number) => {
      if (document.hidden || reducedMotion) {
        animationId = 0;
        return;
      }
      drawFrame(now, true);
      animationId = window.requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (!document.hidden && !reducedMotion && animationId === 0) {
        animationId = window.requestAnimationFrame(tick);
      }
    };

    resize();
    if (reducedMotion) {
      drawFrame(0, false);
    } else if (!document.hidden) {
      animationId = window.requestAnimationFrame(tick);
    }

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (animationId) window.cancelAnimationFrame(animationId);
    };
  }, [aqi, windSpeed, color, isDark, variant]);

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* ── Layer 1: 3D Parallax City Horizon Backdrop ── */}
      <div
        ref={parallaxRef}
        className={`absolute inset-x-0 top-0 transition-opacity duration-700 will-change-transform ${
          variant === "hero" ? "h-[680px] sm:h-[760px]" : "h-[360px]"
        }`}
        style={{
          transform: "perspective(1200px) scale(1.05)",
        }}
      >
        {/* Render all three scenes softly stacked so city switching crossfades with zero flash */}
        {Object.entries(CITY_SCENES).map(([key, item]) => {
          const active = key === (CITY_SCENES[city] ? city : "Kolkata");
          return (
            <Image
              key={key}
              src={item.image}
              alt=""
              fill
              sizes="100vw"
              priority={variant === "hero" && active}
              className={`object-cover object-center transition-all duration-700 ${
                active
                  ? variant === "hero"
                    ? isDark
                      ? "opacity-85 scale-100"
                      : "opacity-78 scale-100 saturate-115 contrast-105"
                    : isDark
                      ? "opacity-24 scale-100"
                      : "opacity-28 scale-100"
                  : "opacity-0 scale-105"
              }`}
            />
          );
        })}

        {/* Color-reactive atmospheric aura tint */}
        <div
          className="absolute inset-0 transition-colors duration-700"
          style={{
            background: isDark
              ? `radial-gradient(60% 55% at 74% 28%, ${color}33 0%, transparent 72%)`
              : `radial-gradient(60% 55% at 74% 28%, ${color}24 0%, transparent 72%)`,
            mixBlendMode: isDark ? "screen" : "multiply",
          }}
        />
      </div>

      {/* ── Layer 2: Volumetric Light Rays & Vignette Blending ── */}
      {variant === "hero" && (
        <div
          ref={raysRef}
          className="absolute -top-24 right-[10%] h-[520px] w-[540px] opacity-40 blur-2xl will-change-transform"
          style={{
            background: isDark
              ? `conic-gradient(from 195deg at 50% 0%, transparent 0deg, ${color}38 22deg, rgba(251,191,36,0.22) 40deg, transparent 68deg)`
              : `conic-gradient(from 195deg at 50% 0%, transparent 0deg, ${color}24 26deg, rgba(251,191,36,0.18) 44deg, transparent 70deg)`,
          }}
        />
      )}

      {/* Left readability + bottom fade vignette */}
      <div
        className="absolute inset-0"
        style={{
          background: isDark
            ? variant === "hero"
              ? "linear-gradient(180deg, rgba(5,9,20,0.32) 0%, rgba(5,9,20,0.44) 36%, rgba(5,9,20,0.92) 66%, #050914 80%), linear-gradient(90deg, rgba(5,9,20,0.84) 0%, rgba(5,9,20,0.52) 44%, rgba(5,9,20,0.14) 76%, rgba(5,9,20,0.48) 100%)"
              : "linear-gradient(180deg, rgba(3,7,18,0.68) 0%, rgba(3,7,18,0.92) 42%, #030712 75%)"
            : variant === "hero"
              ? "linear-gradient(180deg, rgba(235,242,250,0.28) 0%, rgba(235,242,250,0.42) 38%, rgba(235,242,250,0.88) 66%, #EBF1F8 80%), linear-gradient(90deg, rgba(235,242,250,0.84) 0%, rgba(235,242,250,0.56) 46%, rgba(235,242,250,0.12) 80%, rgba(235,242,250,0.45) 100%)"
              : "linear-gradient(180deg, rgba(242,246,252,0.62) 0%, rgba(242,246,252,0.90) 48%, #f8fafc 78%)",
        }}
      />

      {/* ── Layer 3: Interactive Wind-Driven 3D Particle Field ── */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
      />
    </div>
  );
}
