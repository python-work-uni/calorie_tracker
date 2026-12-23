// Phase 10: entry delete/undo flows are dynamically loaded from Dashboard
// event handlers so their server-action calls and messages stay out of the
// initial dashboard JS.
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import { todayKey } from "./dashboard-shared";

export interface EntryFlowHooks {
  announce: (message: string) => void;
  setError: (message: string) => void;
  applySnapshot: (snapshot: DashboardSnapshot) => void;
}

export async function deleteEntryFlow(
  id: string,
  hooks: EntryFlowHooks,
): Promise<boolean> {
  hooks.announce("Deleting entry…");
  let result: DashboardSnapshot;
  try {
    const { deleteEntry } = await import("./actions");
    result = await deleteEntry(id, todayKey());
  } catch {
    hooks.setError("Could not delete that entry. Nothing was changed — please try again.");
    hooks.announce("Could not delete entry. Please try again.");
    return false;
  }
  hooks.applySnapshot(result);
  hooks.announce("Entry removed. Undo is available.");
  return true;
}

export async function undoDeleteFlow(
  id: string,
  snapshotDate: string,
  hooks: EntryFlowHooks,
): Promise<boolean> {
  hooks.announce("Undoing delete…");
  try {
    const { undoDeleteEntry } = await import("./actions");
    const result = await undoDeleteEntry(id, snapshotDate, todayKey());
    hooks.applySnapshot(result);
    hooks.announce("Delete undone. Entry restored.");
    return true;
  } catch {
    hooks.setError("Could not undo that delete. Please try again.");
    hooks.announce("Could not undo delete. Please try again.");
    return false;
  }
}
