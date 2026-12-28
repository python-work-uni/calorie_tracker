import { defineConfig } from "@playwright/test";

// E2E against the dev server. No APP_PASSCODE_HASH is set, so the
// documented development fallback passcode ("changeme", see README) is
// used. Never point this config at production.
//
// Each phase spec file gets its own dev server port so the phase suites are
// isolated from each other's process-local in-memory stores, while tests
// within a phase still share their phase's store (serialized workers).
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  workers: 1,
  use: {
    baseURL: "http://localhost:3100",
  },
  webServer: [
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase1 npm run dev -- -p 3101",
      url: "http://localhost:3101/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase2 npm run dev -- -p 3102",
      url: "http://localhost:3102/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase3 npm run dev -- -p 3103",
      url: "http://localhost:3103/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase4 npm run dev -- -p 3104",
      url: "http://localhost:3104/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase5 npm run dev -- -p 3105",
      url: "http://localhost:3105/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase6 npm run dev -- -p 3106",
      url: "http://localhost:3106/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase7 npm run dev -- -p 3107",
      url: "http://localhost:3107/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase8 npm run dev -- -p 3108",
      url: "http://localhost:3108/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase9 npm run dev -- -p 3109",
      url: "http://localhost:3109/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase10 npm run dev -- -p 3110",
      url: "http://localhost:3110/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: "NEXT_DIST_DIR=.next-e2e/phase11 npm run dev -- -p 3111",
      url: "http://localhost:3111/login",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      name: "phase1",
      testMatch: /phase1\.spec\.ts/,
      use: { baseURL: "http://localhost:3101" },
    },
    {
      name: "phase2",
      testMatch: /phase2\.spec\.ts/,
      use: { baseURL: "http://localhost:3102" },
    },
    {
      name: "phase3",
      testMatch: /phase3\.spec\.ts/,
      use: { baseURL: "http://localhost:3103" },
    },
    {
      name: "phase4",
      testMatch: /phase4\.spec\.ts/,
      use: { baseURL: "http://localhost:3104" },
    },
    {
      name: "phase5",
      testMatch: /phase5\.spec\.ts/,
      use: { baseURL: "http://localhost:3105" },
    },
    {
      name: "phase6",
      testMatch: /phase6\.spec\.ts/,
      use: { baseURL: "http://localhost:3106" },
    },
    {
      name: "phase7",
      testMatch: /phase7\.spec\.ts/,
      use: { baseURL: "http://localhost:3107" },
    },
    {
      name: "phase8",
      testMatch: /phase8\.spec\.ts/,
      use: { baseURL: "http://localhost:3108" },
    },
    {
      name: "phase9",
      testMatch: /phase9\.spec\.ts/,
      use: { baseURL: "http://localhost:3109" },
    },
    {
      name: "phase10",
      testMatch: /phase10\.spec\.ts/,
      use: { baseURL: "http://localhost:3110" },
    },
    {
      name: "phase11",
      testMatch: /phase11\.spec\.ts/,
      use: { baseURL: "http://localhost:3111" },
    },
  ],
});
