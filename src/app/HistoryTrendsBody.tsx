"use client";

import { useState } from "react";
import {
  deleteWeightCheckInAction,
  saveAutoRecalcTdee,
} from "./actions";
import type { DashboardSnapshot, TrendsData } from "@/lib/dashboard-data";
import { r0, r1, todayKey } from "./dashboard-shared";

interface WeightLogInput {
  localDate: string;
  weightKg: number;
  note: string | null;
  snapshotDate: string;
}

export default function HistoryTrendsBody({
  trends,
  error,
  localDate,
  onSnapshot,
  onLogWeight,
}: {
  trends: TrendsData | null;
  error: string | null;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onLogWeight: (input: WeightLogInput) => Promise<void>;
}) {
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [weightKg, setWeightKg] = useState("");
  const [checkInDate, setCheckInDate] = useState(() => todayKey());
  const [weightNote, setWeightNote] = useState("");
  const [weightError, setWeightError] = useState<string | null>(null);
  const [autoRecalcOverride, setAutoRecalcOverride] = useState<boolean | null>(null);
  const autoRecalc = autoRecalcOverride ?? trends?.autoRecalcTdee ?? false;

  const series = trends ? (windowDays === 7 ? trends.series7 : trends.series30) : null;
  const points = series?.points ?? [];
  const maxKcal = Math.max(1, ...points.map((p) => Math.max(p.kcal, p.target.kcal)));
  const chartW = 320;
  const chartH = 120;
  const baseline = 110;
  const usableH = 90;
  const slot = (chartW - 16) / Math.max(1, points.length);
  const barW = Math.max(2, slot * 0.55);

  const weightPoints = trends?.weightTrend.points ?? [];
  const weightValues = weightPoints.map((p) => p.weightKg);
  const trendValues = weightPoints.map((p) => p.trendKg);
  const allWeights = [...weightValues, ...trendValues];
  const minWeight = allWeights.length ? Math.min(...allWeights) - 0.5 : 0;
  const maxWeight = allWeights.length ? Math.max(...allWeights) + 0.5 : 1;
  const weightRange = Math.max(0.1, maxWeight - minWeight);
  const wx = (index: number) =>
    weightPoints.length <= 1 ? chartW / 2 : 16 + (index * (chartW - 32)) / (weightPoints.length - 1);
  const wy = (value: number) => 10 + ((maxWeight - value) / weightRange) * 60;
  const trendLine = weightPoints.map((p, i) => `${wx(i)},${wy(p.trendKg)}`).join(" ");

  async function submitWeight() {
    setWeightError(null);
    const kg = Number(weightKg);
    if (!Number.isFinite(kg) || kg <= 0) {
      setWeightError("Enter a positive weight in kg.");
      return;
    }
    try {
      const deviceToday = todayKey();
      await onLogWeight({
        localDate: checkInDate || deviceToday,
        weightKg: kg,
        note: weightNote.trim() || null,
        snapshotDate: localDate,
      });
    } catch (err) {
      setWeightError(err instanceof Error ? err.message : "Could not log weight check-in.");
    }
  }

  return (
    <>
      {error ? <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{error}</p> : null}

      <div className="segmented-group" role="group" aria-label="History window">
        <button
          type="button"
          className="btn btn-segmented"
          aria-pressed={windowDays === 7}
          onClick={() => setWindowDays(7)}
        >
          7 days
        </button>
        <button
          type="button"
          className="btn btn-segmented"
          aria-pressed={windowDays === 30}
          onClick={() => setWindowDays(30)}
        >
          30 days
        </button>
      </div>

      <svg
        role="img"
        aria-label="Calorie trend chart"
        viewBox={`0 0 ${chartW} ${chartH}`}
        style={{ width: "100%", height: 120 }}
      >
        <line x1="8" y1={baseline} x2={chartW - 8} y2={baseline} stroke="var(--border)" strokeWidth="1" />
        {points.map((p, i) => {
          const x = 8 + i * slot + (slot - barW) / 2;
          const h = Math.max(0, (p.kcal / maxKcal) * usableH);
          const th = Math.max(0, (p.target.kcal / maxKcal) * usableH);
          return (
            <g key={p.date}>
              <rect
                x={x}
                y={baseline - th}
                width={barW}
                height={th}
                fill="var(--border)"
                opacity="0.6"
              />
              <rect
                x={x}
                y={baseline - h}
                width={barW}
                height={h}
                fill="var(--accent)"
                rx="1"
              />
            </g>
          );
        })}
      </svg>
      <p style={{ margin: 0, fontSize: 13 }}>
        {windowDays === 7 ? "7-day average" : "30-day average"}:{" "}
        {r0(series?.averageLoggedKcal ?? 0)} kcal logged
        {series ? ` across ${series.loggedDaysCount} day(s)` : ""} · full-window{" "}
        {r0(series?.averageWindowKcal ?? 0)} kcal · P {r1(series?.averageLoggedMacros.proteinG ?? 0)}g
      </p>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <h3 style={{ fontSize: 15, margin: "0 0 8px" }}>Weight log</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Check-in weight (kg)
            <input
              type="number"
              step="any"
              min="0"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Check-in date
            <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
          </label>
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 13, marginTop: 8 }}>
          Weight note (optional)
          <input value={weightNote} onChange={(e) => setWeightNote(e.target.value)} />
        </label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={() => void submitWeight()}>Log weight</button>
        </div>
        <label className="check-label" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={autoRecalc}
            onChange={(e) => {
              const checked = e.target.checked;
              setAutoRecalcOverride(checked);
              void saveAutoRecalcTdee(checked, localDate, todayKey())
                .then((result) => onSnapshot(result))
                .catch((err) => {
                  setAutoRecalcOverride(!checked);
                  setWeightError(err instanceof Error ? err.message : "Could not save auto-recalc setting.");
                });
            }}
          />
          Auto-recalculate TDEE on weight check-in
        </label>
        {weightError ? <p role="alert" style={{ color: "var(--danger)", margin: "6px 0 0" }}>{weightError}</p> : null}

        <svg
          role="img"
          aria-label="Weight trend chart"
          viewBox={`0 0 ${chartW} 80`}
          style={{ width: "100%", height: 80, marginTop: 10 }}
        >
          {weightPoints.length > 1 ? (
            <polyline points={trendLine} fill="none" stroke="var(--accent)" strokeWidth="2" />
          ) : null}
          {weightPoints.map((p, i) => (
            <circle key={p.id} cx={wx(i)} cy={wy(p.weightKg)} r="3" fill="var(--accent)" />
          ))}
        </svg>

        {trends && trends.weightCheckIns.length > 0 ? (
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "grid", gap: 6 }}>
            {trends.weightCheckIns.map((w) => (
              <li
                key={w.id}
                style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", fontSize: 13 }}
              >
                <span>
                  {w.localDate} · {w.weightKg} kg{w.note ? ` · ${w.note}` : ""}
                </span>
                <button
                  type="button"
                  className="btn btn-destructive"
                  onClick={() => {
                    void deleteWeightCheckInAction(w.id, localDate, todayKey())
                      .then((result) => onSnapshot(result))
                      .catch((err) => {
                        setWeightError(err instanceof Error ? err.message : "Could not delete weight check-in.");
                      });
                  }}
                >
                  Remove check-in
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <a href="/api/export?format=csv" download className="btn btn-secondary">
          Export CSV
        </a>
        <a href="/api/export?format=json" download className="btn btn-secondary">
          Export JSON
        </a>
      </div>
    </>
  );
}
