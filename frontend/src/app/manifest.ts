import type { MetadataRoute } from "next";
import { BASE_PATH, FOREVER } from "@/lib/game";

export default function manifest(): MetadataRoute.Manifest {
  const name = FOREVER ? "Copper Forever" : "Copper";
  return {
    name, short_name: name, description: `EU auction house prices for World of Warcraft${FOREVER ? " Forever" : ""}`,
    start_url: BASE_PATH || "/", scope: BASE_PATH || "/", display: "standalone", background_color: "#12100e", theme_color: "#12100e",
    icons: [{ src: `${BASE_PATH}/icon.svg`, sizes: "any", type: "image/svg+xml" }, { src: `${BASE_PATH}/apple-icon`, sizes: "180x180", type: "image/png" }],
  };
}
