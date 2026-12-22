import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, validateSession } from "@/lib/auth";
import Dashboard from "./Dashboard";

export default async function HomePage() {
  const cookieStore = await cookies();
  if (!(await validateSession(cookieStore.get(SESSION_COOKIE)?.value))) {
    redirect("/login");
  }
  return <Dashboard />;
}
