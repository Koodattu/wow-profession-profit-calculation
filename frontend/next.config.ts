import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const forever = process.env.NEXT_PUBLIC_GAME === "forever";

// The same code is built once for each game. The retail site forwards /forever to the
// Forever site, which forwards its own /forever/api to the Forever backend.
export default function config(phase: string): NextConfig {
  return {
    output: "standalone",
    // Both development servers can run from this folder at once.
    distDir: forever && phase === PHASE_DEVELOPMENT_SERVER ? ".next-forever" : ".next",
    basePath: forever ? "/forever" : undefined,
    rewrites: async () => forever
      ? [{ source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:4113"}/api/:path*` }]
      : [{ source: "/forever/:path*", destination: `${process.env.FOREVER_URL ?? "http://localhost:3112"}/forever/:path*` }],
  };
}
