import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, validateSession } from "@/lib/auth";
import { localDateKey } from "@/lib/dates";
import { loadDashboardData } from "@/lib/dashboard-data";
import Dashboard from "./Dashboard";

export default async function HomePage() {
  const cookieStore = await cookies();
  if (!(await validateSession(cookieStore.get(SESSION_COOKIE)?.value))) {
    redirect("/login");
  }
  const localDate = localDateKey(
    new Date(),
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const data = await loadDashboardData({ localDate, deviceToday: localDate });
  return (
    <Dashboard
      initialDate={localDate}
      initialDay={data.day}
      initialTrends={data.trends}
    />
  );
}
