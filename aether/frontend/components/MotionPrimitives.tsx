"use client";

import React, { useRef, useState } from "react";
import { motion, MotionConfig } from "framer-motion";

export function PageTransition({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        className={className}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}

export function MotionCard({
  children,
  className = "",
  tilt = true,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  tilt?: boolean;
  delay?: number;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState({ rx: 0, ry: 0 });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!tilt || !cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTransform({ rx: -y * 7, ry: x * 7 });
  };

  const resetTilt = () => setTransform({ rx: 0, ry: 0 });

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-30px" }}
      transition={{ duration: 0.38, delay, ease: [0.22, 1, 0.36, 1] }}
      onMouseMove={handleMouseMove}
      onMouseLeave={resetTilt}
      style={{
        transform: `perspective(900px) rotateX(${transform.rx}deg) rotateY(${transform.ry}deg)`,
        transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
      }}
      className={`surface-card rounded-2xl ${className}`}
    >
      {children}
    </motion.div>
  );
}

export function InteractiveOrb3D({
  city,
  aqi,
  category,
  color,
}: {
  city: string;
  aqi: number | null;
  category: string;
  color: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -y * 14, ry: x * 14 });
  };

  return (
    <div
      ref={containerRef}
      onMouseMove={onMove}
      onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
      className="relative w-56 h-56 sm:w-64 sm:h-64 mx-auto flex items-center justify-center select-none"
      style={{ perspective: "1000px" }}
    >
      <div
        className="relative w-full h-full flex items-center justify-center"
        style={{
          transformStyle: "preserve-3d",
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
          transition: "transform 0.25s cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Ambient radial halo */}
        <div
          className="absolute inset-4 rounded-full blur-2xl opacity-35 transition-colors duration-700"
          style={{ background: color }}
        />

        {/* 3D Orbital Ring 1 */}
        <div
          className="absolute inset-2 rounded-full border border-white/15 animate-orbit-slow pointer-events-none"
          style={{
            borderColor: `${color}55`,
            boxShadow: `0 0 24px ${color}25`,
          }}
        />

        {/* 3D Orbital Ring 2 */}
        <div
          className="absolute inset-5 rounded-full border border-white/10 animate-orbit-reverse pointer-events-none"
          style={{ borderColor: "rgba(255,255,255,0.16)" }}
        />

        {/* Core Translucent Sphere */}
        <div
          className="relative w-36 h-36 sm:w-40 sm:h-40 rounded-full flex flex-col items-center justify-center border border-white/15 backdrop-blur-xl shadow-2xl"
          style={{
            background: `radial-gradient(circle at 30% 25%, rgba(255,255,255,0.14), rgba(10,15,28,0.88) 70%)`,
            boxShadow: `inset 0 1px 1px rgba(255,255,255,0.22), 0 16px 40px -8px ${color}40`,
            transform: "translateZ(24px)",
          }}
        >
          <span className="text-[10px] uppercase tracking-[0.2em] text-slate-400 font-semibold">
            {city}
          </span>
          <span
            className="text-4xl sm:text-5xl font-extrabold font-mono tracking-tight mt-0.5 transition-colors duration-500"
            style={{ color }}
          >
            {aqi !== null ? aqi : "—"}
          </span>
          <span className="text-[11px] font-medium text-slate-300 mt-1 px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10">
            {category}
          </span>
        </div>
      </div>
    </div>
  );
}
