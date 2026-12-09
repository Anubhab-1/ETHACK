import type { Metadata } from "next";
import { LandingClient } from "@/components/LandingClient";
import type { LiveAQIPoint } from "@/lib/api";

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

async function fetchInitialLiveAQI(): Promise<Record<string, LiveAQIPoint[]>> {
  const backend = (
    process.env.AETHER_BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    ""
  ).replace(/\/$/, "");
  if (!backend) return {};
  try {
    const res = await fetch(`${backend}/api/aqi/live?city=Kolkata`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return {};
    const data = (await res.json()) as LiveAQIPoint[];
    return Array.isArray(data) ? { Kolkata: data } : {};
  } catch {
    return {};
  }
}

export default async function LandingPage() {
  const initialLive = await fetchInitialLiveAQI();
  return <LandingClient initialLive={initialLive} />;
}
