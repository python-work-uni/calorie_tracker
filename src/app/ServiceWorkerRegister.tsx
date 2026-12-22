"use client";

import { useEffect } from "react";

// Registers the minimal online-only service worker in production builds
// (Phase 5, P5-T2). Kept off in development so dev servers and Playwright
// suites never intercept HMR requests.
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  }, []);
  return null;
}
