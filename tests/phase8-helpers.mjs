// Shared helpers for Phase 8 acceptance tests (not a test file itself).
// Provides a minimal in-memory PostgREST simulator with range/order/limit/
// select support plus deterministic 365/420-day history fixtures.

export function shiftDate(localDate, delta) {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

export function jsonResponse(body, status = 200) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function compareValues(a, b) {
  if (typeof a === "number" || typeof b === "number") return Number(a) - Number(b);
  return String(a ?? "").localeCompare(String(b ?? ""));
}

function matches(row, [col, expr]) {
  const value = row[col];
  if (expr === "is.null") return value === null || value === undefined;
  if (expr === "not.is.null") return value !== null && value !== undefined;
  if (expr.startsWith("eq.")) {
    const needle = expr.slice(3);
    if (needle === "null") return value === null || value === undefined;
    return value !== null && value !== undefined && String(value) === needle;
  }
  if (expr.startsWith("gte.")) {
    if (value === null || value === undefined) return false;
    return compareValues(value, expr.slice(5)) >= 0;
  }
  if (expr.startsWith("lte.")) {
    if (value === null || value === undefined) return false;
    return compareValues(value, expr.slice(5)) <= 0;
  }
  if (expr.startsWith("gt.")) {
    if (value === null || value === undefined) return false;
    return compareValues(value, expr.slice(3)) > 0;
  }
  if (expr.startsWith("lt.")) {
    if (value === null || value === undefined) return false;
    return compareValues(value, expr.slice(3)) < 0;
  }
  return true;
}

/**
 * Minimal in-memory PostgREST simulator covering the Phase 1-5 schema tables.
 * Captures every request with decoded query params, raw URL, and the number
 * of rows actually returned (after select/limit), so tests can assert
 * range-bounded payloads and no full-history reads.
 */
export function makeFakePostgrest({ tables = {}, failOn = null } = {}) {
  const data = new Map();
  for (const [name, rows] of Object.entries(tables)) data.set(name, rows.map((r) => ({ ...r })));
  if (!data.has("settings")) {
    data.set("settings", [
      {
        id: true,
        food_defaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
        ai_settings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
        theme: "light",
        goal_kcal: 2000,
        goal_protein_g: 150,
        goal_carbs_g: 200,
        goal_fat_g: 65,
        goal_kind: "limit",
        manual_goal: null,
        passcode_hash: null,
        tdee_profile: null,
        tdee_goal_selection: null,
        auto_recalc_tdee: false,
      },
    ]);
  }
  for (const name of [
    "entries",
    "target_snapshots",
    "weight_checkins",
    "pantry_items",
    "favorite_meals",
    "entry_groups",
    "sessions",
  ]) {
    if (!data.has(name)) data.set(name, []);
  }

  const calls = [];
  const META = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || "GET").toUpperCase();
    const parsed = new URL(String(url));
    const prefix = "/rest/v1/";
    if (!parsed.pathname.startsWith(prefix)) {
      throw new Error(`unexpected PostgREST URL: ${url}`);
    }
    const table = parsed.pathname.slice(prefix.length);
    const filters = [];
    const params = {};
    for (const [key, value] of parsed.searchParams.entries()) {
      params[key] = value;
      if (!META.has(key)) filters.push([key, value]);
    }
    const call = {
      url: String(url),
      method,
      table,
      params,
      filters,
      localDates: parsed.searchParams.getAll("local_date"),
      select: parsed.searchParams.get("select"),
      order: parsed.searchParams.get("order"),
      limit: parsed.searchParams.get("limit"),
      responseRows: 0,
      body: null,
    };
    calls.push(call);
    if (failOn) {
      const override = await failOn(call);
      if (override) return override;
    }

    const rows = data.get(table) ?? [];
    if (method === "GET") {
      let matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      const order = parsed.searchParams.get("order");
      if (order) {
        const terms = order
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => {
            const [field, dir] = part.split(".");
            return { field, dir: (dir || "asc").toLowerCase() };
          });
        matched = [...matched].sort((a, b) => {
          for (const { field, dir } of terms) {
            const cmp = compareValues(a[field], b[field]);
            if (cmp !== 0) return dir === "desc" ? -cmp : cmp;
          }
          return 0;
        });
      }
      const limit = parsed.searchParams.get("limit");
      if (limit !== null) matched = matched.slice(0, Number(limit));
      const select = parsed.searchParams.get("select");
      if (select && select !== "*") {
        const fields = select.split(",").map((f) => f.trim()).filter(Boolean);
        matched = matched.map((row) => {
          const picked = {};
          for (const field of fields) picked[field] = row[field];
          return picked;
        });
      }
      call.responseRows = matched.length;
      return jsonResponse(matched, 200);
    }
    if (method === "POST") {
      const body = typeof init.body === "string" && init.body ? JSON.parse(init.body) : null;
      call.body = body;
      const incoming = Array.isArray(body) ? body : [body];
      const inserted = incoming.map((row) => ({ ...row }));
      data.set(table, [...rows, ...inserted]);
      call.responseRows = inserted.length;
      return jsonResponse(inserted, 201);
    }
    if (method === "PATCH") {
      const body = typeof init.body === "string" && init.body ? JSON.parse(init.body) : {};
      call.body = body;
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      for (const row of matched) Object.assign(row, body);
      call.responseRows = matched.length;
      return jsonResponse(matched, 200);
    }
    if (method === "DELETE") {
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      data.set(table, rows.filter((row) => !matched.includes(row)));
      call.responseRows = matched.length;
      return jsonResponse(matched, 200);
    }
    return jsonResponse({ message: "unsupported method" }, 405);
  };

  return {
    fetchImpl,
    calls,
    data,
    getCalls(table) {
      return calls.filter((c) => c.method === "GET" && c.table === table);
    },
    resetCalls() {
      calls.length = 0;
    },
  };
}

export function postgrestEntryRow({
  id,
  localDate,
  kcal,
  createdAt,
  name,
  groupId = null,
  deletedAt = null,
}) {
  return {
    id,
    group_id: groupId,
    local_date: localDate,
    created_at: createdAt ?? `${localDate}T12:00:00.000Z`,
    name: name ?? `Meal ${localDate}`,
    kcal,
    protein_g: 20,
    carbs_g: 30,
    fat_g: 10,
    grams: 100,
    quantity: null,
    unit: null,
    assumption_note: null,
    deleted_at: deletedAt,
  };
}

export function postgrestSnapshotRow(date, goal = {}) {
  return {
    local_date: date,
    kcal: goal.kcal ?? 2000,
    protein_g: goal.proteinG ?? 150,
    carbs_g: goal.carbsG ?? 200,
    fat_g: goal.fatG ?? 65,
    kind: goal.kind ?? "limit",
  };
}

export function memoryEntry(localDate, kcal, opts = {}) {
  return {
    id: opts.id ?? `mem-${localDate}-${kcal}`,
    groupId: opts.groupId ?? null,
    localDate,
    createdAt: opts.createdAt ?? `${localDate}T12:00:00.000Z`,
    name: opts.name ?? `Meal ${localDate}`,
    kcal,
    proteinG: opts.proteinG ?? 20,
    carbsG: opts.carbsG ?? 30,
    fatG: opts.fatG ?? 10,
    grams: 100,
    quantity: null,
    unit: null,
    assumptionNote: null,
    deletedAt: opts.deletedAt ?? null,
  };
}

export function memorySnapshot(date, goal = {}) {
  return {
    date,
    kcal: goal.kcal ?? 2000,
    proteinG: goal.proteinG ?? 150,
    carbsG: goal.carbsG ?? 200,
    fatG: goal.fatG ?? 65,
    kind: goal.kind ?? "limit",
  };
}

/**
 * Builds `days` consecutive daily entries + frozen snapshots ending on
 * `endDate` (one entry per day unless entriesPerDay is raised). Returns both
 * snake_case PostgREST rows and camelCase memory-compatible entry objects.
 */
export function buildHistory({ days, endDate, entriesPerDay = 1, goal = {} }) {
  const entriesRows = [];
  const entryObjects = [];
  const snapshotRows = [];
  const snapshotObjects = [];
  const weightRows = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = shiftDate(endDate, -offset);
    const dayGoal = {
      kcal: 2000 + (offset % 5) * 50,
      proteinG: 150,
      carbsG: 200,
      fatG: 65,
      kind: "limit",
    };
    snapshotRows.push(postgrestSnapshotRow(date, dayGoal));
    snapshotObjects.push(memorySnapshot(date, dayGoal));
    for (let i = 0; i < entriesPerDay; i += 1) {
      const kcal = 1700 + ((offset + i) % 7) * 60;
      const id = `hist-${date}-${i}`;
      const createdAt = `${date}T${String(8 + i).padStart(2, "0")}:00:00.000Z`;
      entriesRows.push(
        postgrestEntryRow({
          id,
          localDate: date,
          kcal,
          createdAt,
          name: `History meal ${date} ${i}`,
        }),
      );
      entryObjects.push(
        memoryEntry(date, kcal, { id, createdAt, name: `History meal ${date} ${i}` }),
      );
    }
  }
  for (let i = 0; i < Math.min(days, 12); i += 1) {
    const date = shiftDate(endDate, -(i * Math.max(1, Math.floor(days / 12))));
    weightRows.push({
      id: `weight-${date}`,
      local_date: date,
      weight_kg: 80 - i * 0.2,
      note: null,
      created_at: `${date}T07:00:00.000Z`,
      updated_at: `${date}T07:00:00.000Z`,
    });
  }
  return {
    entriesRows,
    entryObjects,
    snapshotRows,
    snapshotObjects,
    weightRows,
    goal,
    firstDate: shiftDate(endDate, -(days - 1)),
    endDate,
  };
}
