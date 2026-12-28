"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import Change from "@/components/Change";
import { DetailPage } from "@/components/Detail";
import Hint from "@/components/Hint";
import ItemLink from "@/components/ItemLink";
import Money from "@/components/Money";
import { Notice } from "@/components/Panel";
import { Fact, Facts, RealmPrice } from "@/components/PriceFacts";
import SortHeader, { sortRows, type SortState } from "@/components/SortHeader";
import WatchButton from "@/components/WatchButton";
import { fetchListedPets, type Item, type ListedPet } from "@/lib/api";
import { useSelectedRealm } from "@/lib/selected-realm";
import { useApi } from "@/lib/use-api";
import GearMarket from "./GearMarket";

const EU_PRICE_TIP = "Median of the cheapest listings on all EU realms.";
const against = (pet: ListedPet) => pet.price === null ? null : pet.price / pet.usual - 1;

/** Every caged pet is the same item with thousands of versions: first a list of pets, then the listings of one. */
export default function PetMarket({ item, backHref = "/items", back }: { item: Item; backHref?: string; back: { href: string; label: string } }) {
  const query = useSearchParams();
  const name = query?.get("pet") ?? "";
  const realm = useSelectedRealm();
  const local = realm.status === "ready" ? realm.options.find(({ id }) => id === realm.selectedId) : undefined;
  const listed = useApi(realm.status === "loading" ? null : `pets:${local?.id ?? "eu"}`, () => fetchListedPets(local?.id));
  const href = (pet: string) => `/items/${item.id}?${new URLSearchParams({ pet, from: backHref })}`;
  if (!name) return <PetList pets={listed.data?.pets ?? null} failed={listed.failed} retry={listed.retry} local={local?.label} itemId={item.id} href={href} back={back} />;

  const pet = listed.data?.pets.find((candidate) => candidate.name.toLowerCase() === name.trim().toLowerCase());
  return <DetailPage name={pet?.name ?? name} icon={pet?.icon} quality={pet?.quality} fallback="inv_box_petcarrier_01" meta={["Battle pet"]} back={back} wowhead={null}
    card={pet && <>
      {local && <RealmPrice realm={local.label} price={pet.price} usual={pet.usual} />}
      <Facts>
        <Fact label={<Hint title="EU price" tip={EU_PRICE_TIP}>EU price</Hint>}><Money value={pet.usual} /></Fact>
        <Fact label="Listed">{pet.listed.toLocaleString("en-GB")}</Fact>
        <Fact label="Realms selling">{pet.realms}</Fact>
      </Facts>
    </>}
    actions={<><WatchButton itemId={item.id} pet={pet?.name ?? name} name={pet?.name ?? name} labelled /><Link href={`/items/${item.id}`} className="button">All pets</Link></>}>
    <GearMarket key={name} item={item} initialScope={query?.get("scope") === "eu" ? "eu" : "realm"} pet={pet?.name ?? name} />
  </DetailPage>;
}

function PetList({ pets, failed, retry, local, itemId, href, back }: {
  pets: ListedPet[] | null; failed: boolean; retry(): void; local?: string; itemId: number; href(pet: string): string; back: { href: string; label: string };
}) {
  const [text, setText] = useState("");
  const [sort, setSort] = useState<SortState>({ key: "listed", direction: "desc" });
  const words = text.trim().toLowerCase().split(/\s+/);
  const rows = pets && sortRows(pets.filter((pet) => words.every((word) => pet.name.toLowerCase().includes(word))), sort,
    (pet, key) => key === "against" ? against(pet) : pet[key as keyof ListedPet]);
  const header = (label: string, key: string, tip?: string) => <SortHeader label={label} name={key} tip={tip} sort={sort} onSort={setSort} />;
  return <div className="panel fill-page fit-page">
    <div className="panel-head">
      <h1 className="font-title text-lg leading-none">Battle pets</h1>
      <Link href={back.href} className="text-xs text-accent hover:underline">← {back.label}</Link>
      <input type="search" aria-label="Find a pet" placeholder="Find a pet" className="control ml-auto w-60" value={text} onChange={(event) => setText(event.target.value)} />
      {rows && <p role="status" className="text-xs text-muted">{rows.length.toLocaleString("en-GB")} {rows.length === 1 ? "pet" : "pets"}</p>}
    </div>
    {failed ? <Notice alert retry={retry}>Pets did not load.</Notice> : !rows ? <Notice>Loading pets…</Notice>
      : rows.length === 0 ? <Notice>{pets!.length ? "No pet on sale has that name." : "No pets are on sale right now."}</Notice>
      : <div className="scroll-area" role="region" aria-label="Battle pets on sale" tabIndex={0} key={`${text}:${sort.key}:${sort.direction}`}>
        <table className="grid-table sticky-head">
          <thead><tr>
            <th scope="col" className="w-8 px-1"><span className="sr-only">Watch</span></th>
            <SortHeader label="Pet" name="name" className="name-column" first="asc" numeric={false} sort={sort} onSort={setSort} />
            {local && header(local, "price", "Cheapest listing on your realm.")}
            {header("EU price", "usual", EU_PRICE_TIP)}
            {local && header("Vs EU", "against", "How far your realm is from the EU price.")}
            {header("Listed", "listed", "Units for sale on all EU realms.")}
            {header("Realms", "realms", "Realms where the pet is for sale.")}
          </tr></thead>
          <tbody>{rows.map((pet) => <tr key={pet.name}>
            <td className="px-1"><WatchButton itemId={itemId} pet={pet.name} name={pet.name} /></td>
            <td className="item-cell"><ItemLink item={{ id: itemId, name: pet.name, icon: pet.icon, itemQuality: pet.quality }} href={href(pet.name)} /></td>
            {local && <td className="num font-medium">{pet.price === null ? <span className="font-normal text-muted">Not listed</span> : <Money value={pet.price} />}</td>}
            <td className="num"><Money value={pet.usual} /></td>
            {local && <td className="num"><Change value={against(pet)} /></td>}
            <td className="num">{pet.listed.toLocaleString("en-GB")}</td><td className="num">{pet.realms}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </div>;
}
