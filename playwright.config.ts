import { defineConfig } from "@playwright/test";

// E2E against the dev server. No APP_PASSCODE_HASH is set, so the
// documented development fallback passcode ("changeme", see README)
// is used. Never point this config at production.
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  // The dev server's in-memory store is shared across the run; serialize
  // workers so concurrently saved entries cannot collide with assertions.
  workers: 1,
  use: {
    baseURL: "http://localhost:3100",
  },
  webServer: {
    command: "npm run dev -- -p 3100",
    url: "http://localhost:3100/login",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
