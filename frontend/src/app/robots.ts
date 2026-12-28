import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/game";

/** Crawlers read this at the root of the site only, so it speaks for both games. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: ["/api/", "/forever/api/"] }, sitemap: [`${SITE_URL}/sitemap.xml`, `${SITE_URL}/forever/sitemap.xml`] };
}
