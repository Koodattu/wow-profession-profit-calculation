import type { Metadata } from "next";
import { fetchProfessions } from "@/lib/api";
import BestCrafts from "./BestCrafts";
import ProfessionTabs from "./ProfessionTabs";

export const metadata: Metadata = { title: "Crafting" };

export const dynamic = "force-dynamic";

export default async function ProfessionsPage() {
  const professions = await fetchProfessions();

  return <div className="fill-page">
    <ProfessionTabs professions={professions} current={null} />
    <BestCrafts />
  </div>;
}
