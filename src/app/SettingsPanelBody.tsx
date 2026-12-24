"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  changePasscode,
  saveAiSettings,
  saveFoodDefaults,
  saveTheme,
} from "./actions";
import type { DashboardSnapshot, DayView } from "@/lib/dashboard-data";
import { applyThemeSetting, todayKey } from "./dashboard-shared";

export default function SettingsPanelBody({
  day,
  localDate,
  onSnapshot,
}: {
  day: DayView;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
}) {
  const router = useRouter();
  const defaults = day.settings.foodDefaults;
  const [meatVeg, setMeatVeg] = useState(defaults.meatVegDefault);
  const [rice, setRice] = useState(defaults.riceDefault);
  const [extra, setExtra] = useState(defaults.extraRules);
  const [theme, setTheme] = useState(day.settings.theme);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const aiSettings = day.settings.aiSettings ?? {
    primaryProvider: null,
    opencodeGoModel: "",
    openrouterModel: "",
  };
  const aiSummary = day.aiConfigSummary;
  const [aiProvider, setAiProvider] = useState<"opencode_go" | "openrouter">(
    aiSettings.primaryProvider ?? aiSummary?.primaryProvider ?? "opencode_go",
  );
  const [opencodeGoModel, setOpencodeGoModel] = useState(aiSettings.opencodeGoModel);
  const [openrouterModel, setOpenrouterModel] = useState(aiSettings.openrouterModel);
  const [aiSavedMsg, setAiSavedMsg] = useState<string | null>(null);

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };

  return (
    <>

      <h3 style={{ fontSize: 15 }}>My Food Defaults</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Region: Australia. Actively used by AI estimation, correction, and meal photo prompts.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>Meat &amp; vegetables measured
          <select style={sel} value={meatVeg} onChange={(e) => setMeatVeg(e.target.value as "raw" | "cooked")}>
            <option value="raw">Raw (default)</option>
            <option value="cooked">Cooked</option>
          </select>
        </label>
        <label>Jasmine white rice measured
          <select style={sel} value={rice} onChange={(e) => setRice(e.target.value as "cooked" | "raw")}>
            <option value="cooked">Cooked (default)</option>
            <option value="raw">Raw</option>
          </select>
        </label>
        <label>Extra personal rules
          <textarea style={sel} rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
      </div>

      <h3 style={{ fontSize: 15 }}>AI provider</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Choose the primary AI provider and optional model overrides. API keys stay
        server-side in environment variables and are never shown here.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>
          Primary AI provider
          <select
            style={sel}
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as "opencode_go" | "openrouter")}
          >
            <option value="opencode_go">OpenCode Go (primary)</option>
            <option value="openrouter">OpenRouter (primary)</option>
          </select>
        </label>
        <label>
          OpenCode Go model
          <input style={sel} value={opencodeGoModel} onChange={(e) => setOpencodeGoModel(e.target.value)} />
        </label>
        <label>
          OpenRouter model
          <input style={sel} value={openrouterModel} onChange={(e) => setOpenrouterModel(e.target.value)} />
        </label>
        {aiSummary ? (
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Effective AI models — primary: {aiSummary.primary.provider} ({aiSummary.primary.model}); fallback:{" "}
            {aiSummary.fallback.provider} ({aiSummary.fallback.model})
            {aiSummary.primary.configured ? " · primary configured" : " · primary not configured"}
            {aiSummary.fallback.configured ? " · fallback configured" : " · fallback not configured"}.
          </p>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            const result = await saveAiSettings(
              {
                primaryProvider: aiProvider,
                opencodeGoModel,
                openrouterModel,
              },
              localDate,
              todayKey(),
            );
            onSnapshot(result);
            setAiSavedMsg("AI settings saved.");
          }}
        >
          Save AI settings
        </button>
        {aiSavedMsg ? <p role="status">{aiSavedMsg}</p> : null}
      </div>

      <h3 style={{ fontSize: 15 }}>Theme</h3>
      <select
        aria-label="Theme"
        style={sel}
        value={theme}
        onChange={async (e) => {
          const t = e.target.value as "system" | "light" | "dark";
          setTheme(t);
          applyThemeSetting(t);
          try {
            const result = await saveTheme(t, localDate, todayKey());
            onSnapshot(result);
          } catch {
            setTheme(day.settings.theme);
            applyThemeSetting(day.settings.theme);
          }
        }}
      >
        <option value="system">System (AMOLED true-black in dark)</option>
        <option value="light">Light</option>
        <option value="dark">Dark (AMOLED true-black)</option>
      </select>

      <h3 style={{ fontSize: 15 }}>Change passcode</h3>
      <div style={{ display: "grid", gap: 8 }}>
        <input type="password" aria-label="Current passcode" placeholder="Current passcode" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
        <input type="password" aria-label="New passcode" placeholder="New passcode (6+ characters)" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
        {pwMsg ? <p role="status">{pwMsg}</p> : null}
        <button
          type="button"
          className="btn btn-secondary"
          onClick={async () => {
            const res = await changePasscode(currentPw, newPw);
            setPwMsg(res.ok ? "Passcode changed. Sign in again with the new passcode." : res.error ?? "Could not change passcode.");
            if (res.ok) {
              setCurrentPw(""); setNewPw("");
              // Server revoked all sessions including this one.
              router.push("/login");
              router.refresh();
            }
          }}
        >
          Change passcode
        </button>
      </div>

      <button
        type="button"
        className="btn btn-primary"
        style={{ marginTop: 16 }}
        onClick={async () => {
          const result = await saveFoodDefaults(
            { meatVegDefault: meatVeg, riceDefault: rice, extraRules: extra },
            localDate,
            todayKey(),
          );
          onSnapshot(result);
          setSavedMsg("Settings saved.");
        }}
      >
        Save settings
      </button>
      {savedMsg ? <p role="status">{savedMsg}</p> : null}

      <p className="muted" style={{ fontSize: 12, marginTop: 16 }}>
        AI provider keys are configured server-side via environment variables; the
        switcher above stores only non-secret provider/model overrides. Voice
        transcription runs server-side through OpenRouter when configured.
      </p>
    </>
  );
}
