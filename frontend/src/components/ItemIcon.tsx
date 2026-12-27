import { getItemQualityClass } from "@/lib/item-quality";

/** Game icon with a quality-coloured edge. Decorative: the item name always stands beside it. */
export default function ItemIcon({ icon, quality, size = 22, fallback = "inv_misc_questionmark" }: {
  icon: string | null | undefined;
  quality?: number | null;
  size?: number;
  fallback?: string;
}) {
  const source = size > 36 ? "large" : "medium";
  // Icons known only by number have no picture on the CDN.
  const name = icon && !/^\d+$/.test(icon) ? icon : fallback;
  // Icons come ready-sized from the CDN that also serves the item tooltips, so the image optimizer has nothing to add.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`https://wow.zamimg.com/images/wow/icons/${source}/${encodeURIComponent(name)}.jpg`}
    alt="" width={size} height={size} loading="lazy" decoding="async" className={`item-icon ${getItemQualityClass(quality)}`} />;
}
