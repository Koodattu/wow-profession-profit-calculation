import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, fetchItem } from "@/lib/api";
import ItemDetailClient from "./ItemDetailClient";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const item = await fetchItem(Number((await params).id)).catch(() => null);
  return { title: item?.name ?? "Item" };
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
