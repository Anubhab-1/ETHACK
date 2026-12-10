import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";

const CITIES = ["Kolkata", "Delhi", "Mumbai"];

export function PublicFooter() {
  return (
    <footer className="relative z-10 border-t border-slate-900/10 dark:border-white/[0.08] bg-[#E9F0F8]/90 dark:bg-[#050914]/90 backdrop-blur-xl">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[1px]"
        style={{
          background: "linear-gradient(90deg, transparent 0%, rgba(251,191,36,0.45) 50%, transparent 100%)",
        }}
      />

      <div className="max-w-[1240px] mx-auto px-4 sm:px-8 py-10 sm:py-12 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          {/* Brand */}
          <div className="md:col-span-5 space-y-2.5">
            <Link href="/" className="inline-flex items-center gap-2.5 group">
              <span
                aria-hidden="true"
                className="w-7 h-7 rounded-full flex items-center justify-center border border-amber-500/40 bg-gradient-to-br from-amber-400/25 via-orange-500/20 to-sky-400/20"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" />
              </span>
              <span className="text-[15px] font-bold tracking-[0.12em] text-slate-900 dark:text-white">
                AETHER
              </span>
            </Link>
            <p className="text-[13px] text-slate-600 dark:text-[#9AA6B8] leading-relaxed max-w-sm">
              Hyperlocal air-quality intelligence, 72-hour forecasting, and civic dispatch across Indian cities.
            </p>
          </div>

          {/* Explore Links */}
          <div className="md:col-span-4 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-[#9AA6B8]">
              Platform
            </p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
              <Link href="/dashboard" className="text-slate-700 dark:text-[#CBD5E1] hover:text-amber-600 dark:hover:text-amber-300 transition-colors">
                Live Air Map
              </Link>
              <Link href="/analytics" className="text-slate-700 dark:text-[#CBD5E1] hover:text-amber-600 dark:hover:text-amber-300 transition-colors">
                Forecast &amp; Analytics
              </Link>
              <Link href="/citizen" className="text-slate-700 dark:text-[#CBD5E1] hover:text-amber-600 dark:hover:text-amber-300 transition-colors">
                Citizen Exposure
              </Link>
              <Link href="/about" className="text-slate-700 dark:text-[#CBD5E1] hover:text-amber-600 dark:hover:text-amber-300 transition-colors">
                About &amp; Methodology
              </Link>
              <Link href="/privacy" className="text-slate-700 dark:text-[#CBD5E1] hover:text-amber-600 dark:hover:text-amber-300 transition-colors">
                Privacy &amp; Data
              </Link>
            </div>
          </div>

          {/* Cities Quick Links */}
          <div className="md:col-span-3 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-[#9AA6B8]">
              Monitored Cities
            </p>
            <div className="flex flex-wrap gap-2">
              {CITIES.map((c) => (
                <Link
                  key={c}
                  href={`/dashboard?city=${encodeURIComponent(c)}`}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-slate-900/12 dark:border-white/14 bg-white/70 dark:bg-white/[0.05] text-[12px] font-semibold text-slate-800 dark:text-[#E2E8F0] hover:border-amber-500/50 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                >
                  <span>{c}</span>
                  <ArrowUpRight className="w-3 h-3 opacity-60" />
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-900/10 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600 dark:text-[#9AA6B8]">
          <p>
            Data provenance: CPCB, WAQI, Open-Meteo, Copernicus Sentinel-5P, and OpenStreetMap contributors.
          </p>
          <div className="flex items-center gap-4">
            <Link href="/about#methodology" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Methodology
            </Link>
            <Link href="/about#privacy" className="hover:text-slate-900 dark:hover:text-white transition-colors">
              Privacy
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
