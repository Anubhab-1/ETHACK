import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/dashboard", "/forecast", "/advisory", "/citizen", "/compare", "/reports"],
        disallow: ["/commissioner", "/enforcement", "/field-officer"],
      },
    ],
    sitemap: "https://aether.anubhab.cv/sitemap.xml",
  };
}
