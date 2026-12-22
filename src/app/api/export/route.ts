import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from "@/lib/auth";
import { buildCsvExport, buildJsonExport } from "@/lib/export";
import {
  getSettings,
  listAllEntries,
  listFavoriteMeals,
  listPantryItems,
  listSnapshots,
  listWeightCheckIns,
} from "@/lib/store";

export const dynamic = "force-dynamic";

function pruneResponse(token: string, status: number, body: unknown) {
  const res = NextResponse.json(body, { status });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}

export async function GET(request: Request) {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !validateSession(token)) {
    return NextResponse.json(
      { error: "Please sign in to export your data.", code: "UNAUTHORIZED" },
      { status: 401 },
    );
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format");
  if (format !== "csv" && format !== "json") {
    return pruneResponse(token, 400, {
      error: "Export format must be csv or json.",
      code: "VALIDATION_ERROR",
    });
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  if (format === "csv") {
    const csv = buildCsvExport(listAllEntries());
    const res = new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="calorie-tracker-${dateStamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return res;
  }

  const payload = buildJsonExport({
    entries: listAllEntries(),
    snapshots: listSnapshots(),
    pantryItems: listPantryItems(),
    favoriteMeals: listFavoriteMeals(),
    weightCheckIns: listWeightCheckIns(),
    settings: getSettings() as unknown as Record<string, unknown>,
  });
  const res = new NextResponse(JSON.stringify(payload), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="calorie-tracker-${dateStamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return res;
}
