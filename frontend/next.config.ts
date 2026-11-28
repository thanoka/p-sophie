import path from "node:path";
import type { NextConfig } from "next";

const qrOrigin = process.env.NEXT_PUBLIC_POS_QR_ORIGIN;
const qrUrl = qrOrigin && URL.canParse(qrOrigin) ? new URL(qrOrigin) : undefined;

const config: NextConfig = {
  allowedDevOrigins: qrUrl?.protocol === "http:" ? [qrUrl.hostname] : [],
  distDir: process.env.STOCKSOPHIE_BUILD_DIR || ".next",
  trailingSlash: true,
  devIndicators: false,
  agentRules: false,
  turbopack: { root: path.resolve(__dirname, "..") },
};

export default config;
