"use client";

import { useState } from "react";
import { fetchListedPets, type Item } from "@/lib/api";
import { useApi } from "@/lib/use-api";
import GearMarket from "./GearMarket";
import styles from "./ItemMarket.module.css";

/** Every caged pet is the same item with thousands of versions, so listings load one pet at a time. */
export default function PetMarket({ item, initialScope, initialPet }: { item: Item; initialScope: "realm" | "eu"; initialPet: string }) {
  const [text, setText] = useState(initialPet);
  const listed = useApi("pets", fetchListedPets);
  const typed = text.trim().toLowerCase();
  // A linked pet loads at once, without waiting for the names.
  const pet = typed === initialPet.trim().toLowerCase() ? initialPet : listed.data?.pets.find((name) => name.toLowerCase() === typed);

  return <div className="grid max-w-2xl gap-3">
    <label className="flex items-center gap-2 text-xs text-muted">Pet
      <input type="search" list="listed-pets" className="control w-full max-w-80" value={text} onChange={(event) => setText(event.target.value)} />
    </label>
    <datalist id="listed-pets">{listed.data?.pets.map((name) => <option key={name} value={name} />)}</datalist>
    {pet ? <GearMarket item={item} initialScope={initialScope} pet={pet} />
      : listed.failed ? <div className={styles.empty} role="alert"><h2>Couldn’t load pets</h2><button className={styles.action} onClick={listed.retry}>Try again</button></div>
      : <p className={styles.empty}>Choose a pet to see its listings.</p>}
  </div>;
}
