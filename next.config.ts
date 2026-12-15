import type { NextConfig } from "next";

// Hide the idle dev-tools badge: its accessible name ("Open Next.js Dev
// Tools") otherwise collides with in-app controls in e2e (dev server only;
// compile/runtime error indicators still appear).
const nextConfig: NextConfig = {
  devIndicators: false,
};

export default nextConfig;
