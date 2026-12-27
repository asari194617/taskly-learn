import type { NextConfig } from "next";
const revision = process.env.LEARN_WEB_REVISION;
const config: NextConfig = {
  deploymentId: revision,
  assetPrefix: revision ? `/__learn/${revision}` : undefined,
  output: "export",
  productionBrowserSourceMaps: process.env.COVERAGE === "1",
  devIndicators: false,
};
export default config;
