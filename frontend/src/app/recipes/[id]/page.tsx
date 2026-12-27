import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchRecipeCost } from "@/lib/api";
import RecipeDetailClient from "./RecipeDetailClient";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const recipe = await fetchRecipeCost(Number((await params).id)).catch(() => null);
  return { title: recipe?.recipeName ?? "Recipe" };
}

export default async function RecipeDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params;
  const { from } = await searchParams;
  const recipeId = Number(id);
  if (!Number.isInteger(recipeId) || recipeId < 1 || recipeId > 2147483647) notFound();

  return <RecipeDetailClient recipeId={recipeId} returnTo={typeof from === "string" ? from : undefined} />;
}
