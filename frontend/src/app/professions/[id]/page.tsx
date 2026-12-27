import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError, fetchProfession, fetchProfessions } from "@/lib/api";
import ProfessionTabs from "../ProfessionTabs";
import ProfessionClient from "./ProfessionClient";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const profession = await fetchProfession(Number((await params).id)).catch(() => null);
  return { title: profession?.name ?? "Crafting" };
}

export const dynamic = "force-dynamic";

export default async function ProfessionDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const professionId = Number(id);
  if (!Number.isInteger(professionId) || professionId < 1 || professionId > 2147483647) notFound();

  const [profession, professions] = await Promise.all([
    fetchProfession(professionId).catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }),
    // The tabs are a shortcut; the recipes work without them.
    fetchProfessions().catch(() => []),
  ]);

  return <div className="fill-page">
    <ProfessionTabs professions={professions} current={professionId} />
    <ProfessionClient key={professionId} profession={profession} />
  </div>;
}
