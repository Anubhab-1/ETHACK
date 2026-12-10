import { Fragment } from "react";
import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans, Playfair_Display, Noto_Sans_Bengali, Noto_Sans_Devanagari } from "next/font/google";
import Script from "next/script";
import { AetherProvider } from "@/lib/AetherContext";
import { AuthProvider } from "@/lib/AuthContext";
import "./globals.css";

function parseOrigin(raw?: string): string | null {
  if (!raw) return null;
  try {
    return new URL(raw.trim()).origin;
  } catch {
    return null;
  }
}

const DEFAULT_TILE_ORIGINS = process.env.NEXT_PUBLIC_CARTO_API_KEY
  ? "https://a.basemaps.cartocdn.com,https://b.basemaps.cartocdn.com,https://c.basemaps.cartocdn.com"
  : "https://a.tile.openstreetmap.org,https://b.tile.openstreetmap.org,https://c.tile.openstreetmap.org";

const apiPreconnectOrigin = parseOrigin(process.env.NEXT_PUBLIC_API_URL);
const tilePreconnectOrigins = (process.env.NEXT_PUBLIC_MAP_TILE_ORIGINS || DEFAULT_TILE_ORIGINS)
  .split(",")
  .map((s) => parseOrigin(s))
  .filter((v): v is string => Boolean(v));

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

const playfairDisplay = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-serif",
  weight: ["500", "600", "700"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const notoBengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  variable: "--font-bengali",
  display: "swap",
  preload: false,
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-devanagari",
  display: "swap",
  preload: false,
});

const siteBaseUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteBaseUrl),
  title: "AETHER — Urban Air Quality Intelligence",
  description:
    "AI-powered urban air quality platform. Live CPCB telemetry, 72h XGBoost forecasting, source attribution, and enforcement dispatch for smart cities.",
  keywords: "AQI, air quality, Kolkata, Delhi, Mumbai, India, pollution, CPCB, smart city",
  openGraph: {
    title: "AETHER — Urban Air Quality Intelligence",
    description: "From measurement to intervention — intelligence that cleans the air.",
    url: "/",
    type: "website",
    images: [{ url: "/icon-512x512.png", width: 512, height: 512, alt: "AETHER Mission Control" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${plusJakarta.variable} ${playfairDisplay.variable} ${jetbrainsMono.variable} ${notoBengali.variable} ${notoDevanagari.variable}`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        {apiPreconnectOrigin && (
          <>
            <link rel="preconnect" href={apiPreconnectOrigin} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={apiPreconnectOrigin} />
          </>
        )}
        {tilePreconnectOrigins.map((origin) => (
          <Fragment key={origin}>
            <link rel="preconnect" href={origin} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={origin} />
          </Fragment>
        ))}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var s=localStorage.getItem("aether_theme");var t=(s==="light"||s==="dark")?s:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.setAttribute("data-theme",t);if(t==="dark"){document.documentElement.classList.add("dark");}else{document.documentElement.classList.remove("dark");}}catch(e){}})();`,
          }}
        />
        <link rel="manifest" href="/manifest.json" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="theme-color" content="#030712" />
        <link rel="apple-touch-icon" href="/icon-192x192.png" />
      </head>
      <body className="font-sans bg-surface text-text-primary antialiased">
        <AuthProvider>
          <AetherProvider>{children}</AetherProvider>
        </AuthProvider>
        {process.env.NODE_ENV === "production" ? (
          <Script id="sw-register" strategy="afterInteractive">
            {`
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js').then(
                    function(reg) { console.log('PWA ServiceWorker registered:', reg.scope); },
                    function(err) { console.log('PWA ServiceWorker failed:', err); }
                  );
                });
              }
            `}
          </Script>
        ) : (
          <Script id="sw-cleanup" strategy="afterInteractive">
            {`
              if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then(function(registrations) {
                  for (let registration of registrations) {
                    registration.unregister().then(function(success) {
                      if (success) {
                        console.log('Development mode: active service worker cleared.');
                        window.location.reload();
                      }
                    });
                  }
                });
              }
            `}
          </Script>
        )}
      </body>
    </html>
  );
}
