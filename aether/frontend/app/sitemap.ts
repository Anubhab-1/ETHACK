import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://aether.anubhab.cv";
  const routes = ["", "/dashboard", "/forecast", "/advisory", "/citizen", "/compare", "/reports"];
  return routes.map((route) => ({
    url: `${base}${route}`,
    lastModified: new Date(),
    changeFrequency: route === "" || route === "/dashboard" ? "hourly" : "daily",
    priority: route === "" ? 1.0 : 0.8,
  }));
}
