import { ImageResponse } from "next/og";
import CoinArt from "@/components/CoinArt";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#12100e" }}><CoinArt size={148} /></div>, size);
}
