"use client";

import { lazy } from "react";

// Phase 11 (P11-AC-4): dedicated collapsed-by-default Gym cardio card directly
// below the day's food entries. The body is code-split so the card adds no
// meaningful weight to the initial dashboard chunk.
export const GymCardioSection = lazy(() => import("./GymCardioBody"));
