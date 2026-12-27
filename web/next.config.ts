import type { NextConfig } from "next";
const config: NextConfig = {
  output: "export",
  productionBrowserSourceMaps: process.env.COVERAGE === "1",
  devIndicators: false,
};
export default config;
