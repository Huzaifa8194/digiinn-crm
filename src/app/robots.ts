import type { MetadataRoute } from "next";

/** Internal tool: ask every search engine and AI crawler to stay out. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
