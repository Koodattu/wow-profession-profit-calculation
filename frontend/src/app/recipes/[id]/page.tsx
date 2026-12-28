import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { fetchRecipeCost } from "@/lib/api";
import { BASE_PATH } from "@/lib/game";
import RecipeDetailClient from "./RecipeDetailClient";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = Number((await params).id);
  const recipe = await fetchRecipeCost(id).catch(() => null);
  if (!recipe) return { title: "Recipe" };
  return { title: recipe.recipeName, description: `Materials, crafting cost and profit of ${recipe.recipeName} (${recipe.professionName}) at current EU auction house prices.`, alternates: { canonical: `${BASE_PATH}/recipes/${id}` } };
}

export default async function RecipeDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await params;
  const { from } = await searchParams;
  const recipeId = Number(id);
  if (!Number.isInteger(recipeId) || recipeId < 1 || recipeId > 2147483647) notFound();

  return <RecipeDetailClient recipeId={recipeId} returnTo={typeof from === "string" ? from : undefined} />;
}
