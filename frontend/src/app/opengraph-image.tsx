import { ImageResponse } from "next/og";
import CoinArt from "@/components/CoinArt";
import { FOREVER } from "@/lib/game";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = FOREVER ? "Copper, WoW Forever auction house prices" : "Copper, WoW auction house prices";

/** What a link to the site looks like in chats and on social sites. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", gap: 64, padding: 96, background: "#12100e", color: "#f1e6d6" }}>
      <CoinArt size={300} />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ fontSize: 120 }}>Copper</div>
        <div style={{ fontSize: 40, color: "#d98a58" }}>{FOREVER ? "WoW Forever auction house" : "WoW auction house"}</div>
        <div style={{ fontSize: 32, color: "#a89886" }}>Prices, flips and crafting profits, EU</div>
      </div>
    </div>, size);
}
