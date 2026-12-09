import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://ethack-weld.vercel.app").replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/dashboard", "/forecast", "/advisory", "/citizen", "/compare", "/reports"],
        disallow: ["/commissioner", "/enforcement", "/field-officer", "/operations"],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
