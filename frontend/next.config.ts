import path from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  distDir: process.env.STOCKSOPHIE_BUILD_DIR || ".next",
  trailingSlash: true,
  devIndicators: false,
  agentRules: false,
  turbopack: { root: path.resolve(__dirname, "..") },
};

export default config;
