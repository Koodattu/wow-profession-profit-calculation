import type { MetadataRoute } from "next";
import { fetchItems, fetchProfessions } from "@/lib/api";
import { BASE_PATH, FOREVER, SITE_URL } from "@/lib/game";
import { DEFAULT_SORT } from "@/lib/market-filters";

export const dynamic = "force-dynamic";

const PAGES = ["", "/items", "/flipping", "/economy", ...(FOREVER ? [] : ["/timing"]), "/professions"];

/** The pages worth finding: every section, every profession and what trades most. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [professions, market] = await Promise.all([fetchProfessions().catch(() => []), fetchItems({ sort: DEFAULT_SORT, limit: 200 }).catch(() => null)]);
  return [...PAGES, ...professions.map(({ id }) => `/professions/${id}`), ...(market?.items ?? []).map(({ id }) => `/items/${id}`)]
    .map((path) => ({ url: `${SITE_URL}${BASE_PATH}${path}` }));
}
