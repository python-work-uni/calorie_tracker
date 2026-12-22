import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, validateSession } from "@/lib/auth";
import LoginForm from "./LoginForm";

export default async function LoginPage() {
  const cookieStore = await cookies();
  if (await validateSession(cookieStore.get(SESSION_COOKIE)?.value)) {
    redirect("/");
  }
  return <LoginForm />;
}
