"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LoginForm() {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    setBusy(false);
    if (!res.ok) {
      setError("Invalid passcode.");
      return;
    }
    router.push("/");
    router.refresh();
  }

  return (
    <main className="login-shell">
      <form onSubmit={submit} className="card login-card">
        <h1 className="login-title">Calorie Tracker</h1>
        <p className="login-sub">Enter your passcode to continue.</p>
        <label className="field">
          Passcode
          <input
            type="password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>
        {error ? (
          <p role="alert" className="form-error">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="btn btn-primary btn-block">
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </main>
  );
}
