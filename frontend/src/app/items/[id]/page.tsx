import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, fetchItem, fetchItemInsights } from "@/lib/api";
import { BASE_PATH, FOREVER, HOUSES } from "@/lib/game";
import { moneyText } from "@/lib/money";
import ItemDetailClient from "./ItemDetailClient";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = Number((await params).id);
  const [item, insights] = await Promise.all([fetchItem(id).catch(() => null), fetchItemInsights(id).catch(() => null)]);
  if (!item) return { title: "Item" };
  const price = insights?.stats && `${item.name} costs ${moneyText(insights.stats.price)} on the ${FOREVER ? `${HOUSES[0].name} auction house in WoW Forever` : "EU auction house"}. `;
  return { title: item.name, description: `${price ?? ""}Price history, usual price, sales and crafting cost of ${item.name}.`, alternates: { canonical: `${BASE_PATH}/items/${id}` } };
}

export const dynamic = "force-dynamic";

export default async function ItemDetailPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId < 1 || itemId > 2147483647) notFound();
  const item = await fetchItem(itemId).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const { from } = await searchParams;
  const backHref = typeof from === "string" && (
    ["/items", "/flipping", "/watchlist"].some((path) => from === path || from.startsWith(`${path}?`))
    || from === "/craft-plan" || from === "/craft-plan#plan-shopping"
    || /^\/recipes\/[1-9]\d*(?:\?|$)/.test(from)
  ) ? from : "/items";

  return <ItemDetailClient item={item} backHref={backHref} />;
}
