import type { NextConfig } from "next";
// Root tooling adds a separate lockfile; keep the standalone web output self-contained.
const config: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
};
export default config;
