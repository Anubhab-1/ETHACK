import type { Metadata } from "next";
import { LandingClient } from "@/components/LandingClient";
import type { LandingSummaryResponse } from "@/lib/api";

export const metadata: Metadata = {
  title: "AETHER — Live Urban Air Quality & 72-Hour Forecast",
  description:
    "Check live air quality, plain-language health guidance, and 72-hour forecasts for Kolkata, Delhi, and Mumbai.",
  openGraph: {
    title: "AETHER — Live Urban Air Quality & 72-Hour Forecast",
    description:
      "Check live air quality, plain-language health guidance, and 72-hour forecasts for Kolkata, Delhi, and Mumbai.",
    type: "website",
    images: [{ url: "/icon-512x512.png", width: 512, height: 512, alt: "AETHER Urban Air Quality" }],
  },
};

async function fetchInitialLandingSummary(): Promise<LandingSummaryResponse | null> {
  const backend = (
    process.env.AETHER_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    ""
  ).replace(/\/$/, "");
  if (!backend) return null;
  try {
    const res = await fetch(`${backend}/api/aqi/landing-summary`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    return (await res.json()) as LandingSummaryResponse;
  } catch {
    return null;
  }
}

export default async function LandingPage() {
  const initialSummary = await fetchInitialLandingSummary();
  return <LandingClient initialSummary={initialSummary} />;
}
