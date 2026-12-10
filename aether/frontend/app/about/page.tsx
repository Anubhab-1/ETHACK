import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PublicHeader } from "@/components/PublicHeader";
import { PublicFooter } from "@/components/PublicFooter";
import { AtmosphericBackdrop } from "@/components/AtmosphericBackdrop";

export const metadata: Metadata = {
  title: "About & Methodology — AETHER",
  description:
    "How AETHER combines CPCB/WAQI station telemetry, Sentinel-5P satellite data, Gaussian Plume dispersion, XGBoost + Weather forecasting, and municipal enforcement.",
};

const SYSTEMS = [
  {
    title: "Live AQI Situation Room",
    desc: "Real-time ward-level choropleth heatmap with CPCB station feeds, ward intelligence, and satellite verification via Sentinel-5P NO2.",
    href: "/dashboard",
  },
  {
    title: "72-Hour AI Forecast",
    desc: "Hyperlocal XGBoost and weather-adjusted persistence predictions with policy intervention simulation so cities can evaluate AQI impact before acting.",
    href: "/analytics",
  },
  {
    title: "Enforcement Command",
    desc: "Priority-ranked enforcement actions, OR-Tools GPS dispatch routing, multi-channel alert broadcasting, and an immutable audit trail.",
    href: "/operations",
  },
  {
    title: "Multi-City Analytics",
    desc: "Simultaneous Kolkata, Delhi, and Mumbai monitoring with comparative AQI distribution and causal impact benchmarking.",
    href: "/analytics",
  },
  {
    title: "Public Advisory AI",
    desc: "Multilingual (English, Hindi, and Bengali) conversational health advisory for citizens with ward-aware guidance.",
    href: "/citizen",
  },
  {
    title: "AI Agent Committee",
    desc: "5-agent constitutional policy deliberation across Meteorological, Traffic, Industrial, Health, and Logistics perspectives.",
    href: "/operations",
  },
];

const TECH_STACK = [
  { label: "Gaussian Plume Model", sub: "Atmospheric dispersion across urban grids" },
  { label: "XGBoost + Weather", sub: "72h indicative AQI forecasting" },
  { label: "Sentinel-5P / TROPOMI", sub: "Satellite NO2 calibration proxy" },
  { label: "5-Agent Consensus", sub: "Constitutional policy deliberation" },
  { label: "CPCB / WAQI Live API", sub: "Real-time ground station feeds" },
  { label: "Digital Twin Sandbox", sub: "Policy ROI & intervention simulation" },
];

const PIPELINE = [
  { step: "1. Data Ingestion", sub: "CPCB stations, satellite grids, and Open-Meteo weather telemetry" },
  { step: "2. AI Processing", sub: "XGBoost forecasting, source attribution, and rule/LLM committee review" },
  { step: "3. Live Dashboard", sub: "Ward-level choropleth heatmaps and citizen health advisories" },
  { step: "4. Enforcement", sub: "OR-Tools dispatch routing, alerts, and statutory audit logs" },
];

export default function AboutPage() {
  return (
    <div className="relative min-h-screen bg-surface text-text-primary flex flex-col overflow-hidden">
      <AtmosphericBackdrop city="Kolkata" aqi={130} windSpeed={8} color="#F59E0B" variant="ambient" />
      <PublicHeader />

      <main className="relative z-10 flex-1">
        <section className="py-16 md:py-24 border-b border-border-subtle">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
            <h1 className="font-editorial text-[40px] sm:text-[50px] font-semibold tracking-tight leading-tight text-text-primary">
              About AETHER
            </h1>
            <p className="text-[18px] text-text-secondary leading-relaxed">
              AETHER is an urban air quality intelligence platform built for both residents and municipal teams. It turns live monitoring feeds, weather data, and 72-hour forecasts into clear health guidance and actionable field dispatch.
            </p>
            <div className="pt-2">
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 text-[15px] font-medium text-text-primary hover:underline"
              >
                <span>Open live air quality map</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </section>

        <section id="methodology" className="py-16 md:py-24 border-b border-border-subtle">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-[32px] font-semibold tracking-tight text-text-primary">
                Six Systems. One Mission.
              </h2>
              <p className="text-[17px] text-text-secondary leading-relaxed">
                End-to-end intelligence: from raw station and satellite telemetry to public health advisories and municipal enforcement.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {SYSTEMS.map((sys) => (
                <Link
                  key={sys.title}
                  href={sys.href}
                  className="p-6 rounded-2xl border border-border-subtle bg-surface-2 hover:border-border-hover transition-colors duration-200 space-y-2"
                >
                  <h3 className="text-[18px] font-semibold text-text-primary">{sys.title}</h3>
                  <p className="text-[15px] text-text-secondary leading-relaxed">{sys.desc}</p>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16 md:py-24 border-b border-border-subtle">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-12">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-[32px] font-semibold tracking-tight text-text-primary">
                Scientific &amp; Engineering Stack
              </h2>
              <p className="text-[17px] text-text-secondary leading-relaxed">
                Built with Next.js, FastAPI, Leaflet, Recharts, and calibrated atmospheric and machine learning models.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {TECH_STACK.map((item) => (
                <div
                  key={item.label}
                  className="p-5 rounded-xl border border-border-subtle bg-surface-2 space-y-1"
                >
                  <p className="text-[16px] font-semibold text-text-primary">{item.label}</p>
                  <p className="text-[14px] text-text-muted">{item.sub}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="py-16 md:py-24 border-b border-border-subtle">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-3">
              <h2 className="text-[32px] font-semibold tracking-tight text-text-primary">
                Data to Insight to Action
              </h2>
              <p className="text-[17px] text-text-secondary leading-relaxed">
                The full intelligence pipeline in four stages.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {PIPELINE.map((item) => (
                <div key={item.step} className="p-5 rounded-xl border border-border-subtle bg-surface-2 space-y-2">
                  <p className="text-[16px] font-semibold text-text-primary">{item.step}</p>
                  <p className="text-[14px] text-text-secondary leading-relaxed">{item.sub}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="privacy" className="py-16 md:py-24 border-b border-border-subtle">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-4">
            <h2 className="text-[28px] font-semibold tracking-tight text-text-primary">
              Privacy &amp; Data Attribution
            </h2>
            <p className="text-[16px] text-text-secondary leading-relaxed">
              Public air quality readings, forecasts, and citizen incident feeds do not require an account. Optional alert subscriptions and community reports store only the details you submit. Ground telemetry is sourced from CPCB and WAQI, weather data from Open-Meteo, and map tiles from OpenStreetMap contributors.
            </p>
          </div>
        </section>

        <section id="contact" className="py-16 md:py-24">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-4">
            <h2 className="text-[28px] font-semibold tracking-tight text-text-primary">
              Contact
            </h2>
            <p className="text-[16px] text-text-secondary leading-relaxed">
              For municipal deployments, research collaboration, or reporting data discrepancies, reach out through the Citizen &amp; Advisory Hub or sign in with your municipal credentials.
            </p>
          </div>
        </section>
      </main>

      <PublicFooter />
    </div>
  );
}
