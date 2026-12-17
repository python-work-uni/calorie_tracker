import type { NextConfig } from "next";

// Hide the idle dev-tools badge: its accessible name ("Open Next.js Dev
// Tools") otherwise collides with in-app controls in e2e (dev server only;
// compile/runtime error indicators still appear).
const nextConfig: NextConfig = {
  devIndicators: false,
  // Optional per-project build/dev output directory (used by the Playwright
  // config to run isolated phase dev servers without sharing one .next lock).
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
};

export default nextConfig;
