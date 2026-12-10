import type { NextConfig } from "next";

const BACKEND_ORIGIN = (
  process.env.AETHER_BACKEND_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8000"
).replace(/\/$/, "");

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.basemaps.cartocdn.com https://*.tile.openstreetmap.org https://server.arcgisonline.com https://res.cloudinary.com https://unpkg.com",
  "connect-src 'self' https://api.open-meteo.com https://air-quality-api.open-meteo.com https://catalogue.dataspace.copernicus.eu https://router.project-osrm.org https://eonet.gsfc.nasa.gov https://firms.modaps.eosdis.nasa.gov ws: wss:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CSP_DIRECTIVES },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  async redirects() {
    return [
      { source: "/advisory", destination: "/citizen", permanent: false },
      { source: "/reports", destination: "/citizen", permanent: false },
      { source: "/compare", destination: "/analytics", permanent: false },
      { source: "/forecast", destination: "/analytics", permanent: false },
      { source: "/enforcement", destination: "/operations", permanent: false },
      { source: "/commissioner", destination: "/operations", permanent: false },
      { source: "/field-officer", destination: "/operations", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: SECURITY_HEADERS,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/ws/:path*",
        destination: `${BACKEND_ORIGIN}/api/ws/:path*`,
      },
      {
        source: "/api/:path*",
        destination: `${BACKEND_ORIGIN}/api/:path*`,
      },
      {
        source: "/uploads/:path*",
        destination: `${BACKEND_ORIGIN}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
