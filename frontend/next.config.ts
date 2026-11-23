import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.STOCKSOPHIE_BUILD_DIR || ".next",
  trailingSlash: true,
  devIndicators: false,
  agentRules: false,
};

export default config;
