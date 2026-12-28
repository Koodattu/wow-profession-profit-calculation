import WowheadLink from "@/app/WowheadLink";
import { getItemQualityClass } from "@/lib/item-quality";
import ItemIcon from "./ItemIcon";
import ItemName from "./ItemName";

export interface ItemIdentity {
  id: number;
  name: string;
  itemQuality: number | null;
  qualityRank?: number | null;
  icon?: string | null;
}

export function Rank({ value }: { value: number | null | undefined }) {
  // eslint-disable-next-line @next/next/no-img-element -- the game's own quality marks, from the same host as item icons
  return value ? <img src={`https://wow.zamimg.com/images/wow/TextureAtlas/live/professions-chaticon-quality-12-tier${value}.png`} alt={`Rank ${value}`} width={22} height={22} loading="lazy" className="rank" /> : null;
}

/** Text such as "R1 materials" with the ranks drawn as the game draws them. */
export function RankedText({ children }: { children: string }) {
  return <>{children.split(/R([12])/).map((part, index) => index % 2 ? <Rank key={index} value={Number(part)} /> : part)}</>;
}

/** The tooltip of a pet cage is the same for every pet. */
const PET_CAGE_ITEM_ID = 82_800;

export default function ItemLink({ item, href, size, children }: { item: ItemIdentity; href?: string; size?: number; children?: React.ReactNode }) {
  return <span className="flex min-w-0 items-center gap-2">
    <ItemIcon icon={item.icon} quality={item.itemQuality} size={size} />
    <WowheadLink href={href ?? `/items/${item.id}`} about={item.id === PET_CAGE_ITEM_ID ? null : ["item", item.id]} className={`row-link min-w-0 ${getItemQualityClass(item.itemQuality)}`}><ItemName>{item.name}</ItemName></WowheadLink>
    <Rank value={item.qualityRank} />
    {children}
  </span>;
}
