import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

test("AC-24/AC-32/P4-AC-4: getDay accepts and uses client deviceToday for gamification instead of server timezone only", () => {
  const actions = readRel("src/app/actions.ts");
  assert.match(
    actions,
    /export\s+async\s+function\s+getDay\s*\(\s*localDate:\s*string\s*,\s*deviceToday\?:\s*string\s*\)/,
    "getDay must accept optional deviceToday parameter",
  );
  const fnStart = actions.indexOf("export async function getDay");
  const fnBody = actions.slice(fnStart, fnStart + 1800);
  assert.match(
    fnBody,
    /todayLocalDate:\s*resolveDeviceToday\(deviceToday\)/,
    "getDay must evaluate computeGamification using resolveDeviceToday(deviceToday)",
  );

  const dashboard = readRel("src/app/Dashboard.tsx");
  assert.match(
    dashboard,
    /getDay\(\s*d\s*,\s*deviceToday\s*\)/,
    "Dashboard load() must pass device todayKey() to getDay()",
  );
  assert.match(
    dashboard,
    /getDay\(\s*initialToday\s*,\s*initialToday\s*\)/,
    "Dashboard initial effect must pass device todayKey() to getDay()",
  );
});

test("AC-25/AC-26/AC-30/P4-AC-3: logWeightCheckIn uses client todayLocalDate and clears stale manualGoal on auto-recalculation", () => {
  const actions = readRel("src/app/actions.ts");
  const fnStart = actions.indexOf("export async function logWeightCheckIn");
  const fnBody = actions.slice(fnStart, fnStart + 1400);
  assert.match(
    fnBody,
    /todayLocalDate\?:\s*string/,
    "logWeightCheckIn must accept optional client todayLocalDate",
  );
  assert.match(
    fnBody,
    /const\s+effectiveToday\s*=\s*resolveDeviceToday\(input\.todayLocalDate\)/,
    "logWeightCheckIn must resolve device-local today date before writing snapshot",
  );
  assert.match(
    fnBody,
    /setGoalForDate\(\s*effectiveToday\s*,\s*recalculated\s*\)/,
    "logWeightCheckIn must apply recalculated goal to effectiveToday only",
  );
  assert.match(
    fnBody,
    /manualGoal:\s*null/,
    "logWeightCheckIn must clear stale manualGoal when auto-recalculating TDEE",
  );

  const dashboard = readRel("src/app/Dashboard.tsx");
  assert.match(
    dashboard,
    /logWeightCheckIn\(\s*\{[\s\S]{0,200}todayLocalDate:\s*deviceToday/,
    "Dashboard submitWeight must pass deviceToday as todayLocalDate",
  );
});

