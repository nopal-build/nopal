/**
 * The project view's tabs (`/newspaper/:id`). Which tabs a member sees,
 * and which files they're sent, is their group's features (`features.ts`),
 * refused on the server, not just hidden.
 *
 * Efforts is the page the skills write and comes first. The Logbook is
 * every Card written to the project: anyone on it can get there, and it goes
 * last, because the outputs are what surface and the log is where you
 * trace one back to what somebody said (Austin, 2026-09-24).
 */

import type { FileFolder, ProjectFileRow } from "./fileFolders.server";
import type { Feature } from "./features";

export type ProjectTab = "efforts" | "letters" | "photos" | "files" | "sensorData" | "budget" | "costs" | "logbook" | "suggestions";

export const PROJECT_TAB_LABELS: Record<ProjectTab, string> = {
  efforts: "Efforts",
  letters: "Letters",
  photos: "Photos",
  files: "Files",
  sensorData: "Sensor Data",
  budget: "Budget",
  costs: "Costs",
  logbook: "Logbook",
  suggestions: "Suggestions",
};

/** Which file folders each file tab shows. */
export const TAB_FOLDERS: Partial<Record<ProjectTab, FileFolder[]>> = {
  photos: ["gallery"],
  files: ["documents", "unsorted"],
  costs: ["costs"],
};

/** The tabs, in order. Each is a feature of the same name on the
 * features list (`features.ts`): a group sees the tabs it is given.
 * Two exceptions: Suggestions (`seesSuggestions`) and Budget
 * (`seesBudgetTab`; the feature named `budget` is the write, not the
 * tab). */
export const PROJECT_TABS: ProjectTab[] = ["efforts", "letters", "photos", "files", "sensorData", "budget", "costs", "logbook", "suggestions"];

/** The tabs a member with these features sees, in order. Without
 * `project` it answers as if no budget was started: right for what a
 * reader's file rows follow (the Budget tab holds no folder), wrong for
 * drawing navigation, which must say whether one was. */
export function tabsFor(features: readonly Feature[], project: { budgetStarted?: boolean } = {}): ProjectTab[] {
  return PROJECT_TABS.filter((t) => {
    if (t === "suggestions") return seesSuggestions(features);
    if (t === "budget") return seesBudgetTab(features, !!project.budgetStarted);
    return features.includes(t);
  });
}

/** The Budget tab (ADR-033): its own tab, apart from Costs, so a Client
 * is given the Budget and never the cost files. Whoever reads the sheet
 * (`budgetSheet`) sees it once a budget has been started; before that
 * only whoever writes it (`budget`) does, to start one. The tab holds no
 * file folder, so it brings no file row with it (`TAB_FOLDERS`). */
export function seesBudgetTab(features: readonly Feature[], budgetStarted: boolean): boolean {
  return features.includes("budgetSheet") && (budgetStarted || features.includes("budget"));
}

/** The Suggestions tab: a Guide, to take or pass them, and someone whose
 * writing waits there (no `feeds`), to see their own. */
export function seesSuggestions(features: readonly Feature[]): boolean {
  return (
    features.includes("suggestions") ||
    (!features.includes("feeds") && (features.includes("dailyLog") || features.includes("marks")))
  );
}

/** The tab to open: the one asked for when it is given, and the first
 * given one when none (or no real tab) was asked for. Null, a 404, when a
 * real tab is asked for that this member isn't given. */
export function resolveProjectTab(requested: string | null, allowed: readonly ProjectTab[] = PROJECT_TABS): ProjectTab | null {
  // `?tab=deliverables` is a bookmark from before 2026-10-27, when the
  // Letters tab was renamed; it opens the same tab.
  const asked = requested === "deliverables" ? "letters" : requested;
  if (!PROJECT_TABS.includes(asked as ProjectTab)) return allowed[0] ?? null;
  return allowed.includes(asked as ProjectTab) ? (asked as ProjectTab) : null;
}

/** The file rows a member with these features is sent: only rows that
 * sit in a tab they're given; without `costs`, no cost file at all (a
 * photo of a receipt is a cost file), no cost read off anything, and
 * nothing still Unsorted (a file not yet read may be a receipt; 2026-11-03,
 * when Clients got Files); without `logbook`, not the log's words around
 * an attachment. */
export function rowsForReader(rows: readonly ProjectFileRow[], features: readonly Feature[]): ProjectFileRow[] {
  const folders = new Set(tabsFor(features).flatMap((t) => TAB_FOLDERS[t] ?? []));
  const costs = features.includes("costs");
  const logbook = features.includes("logbook");
  return rows
    .filter((r) => r.folders.some((f) => folders.has(f)))
    .filter((r) => costs || (!r.folders.includes("costs") && !r.folders.includes("unsorted")))
    .map((r) => (costs && logbook ? r : { ...r, cost: costs ? r.cost : null, context: logbook ? r.context : "" }));
}

/** The id each Card attachment is served by, keyed by the id the Card
 * names, for a member with these features. The Logbook draws a Card's
 * files through this, so it loads what the file tabs load (the project's
 * copy once a sync has made one, the writer's original until then) and
 * nothing a tab would not send. A Card's markdown names the writer's
 * original, which only the writer can open once the copy exists. */
export function servedFileIds(rows: readonly ProjectFileRow[], features: readonly Feature[]): Record<string, string> {
  return Object.fromEntries(rowsForReader(rows, features).map((r) => [r.fileId, r.serveId]));
}

/** Whether a member with these features may open this file as a photo:
 * the Photos rule, the same one the tab shows. */
export function isReachablePhoto(row: Pick<ProjectFileRow, "folders">, features: readonly Feature[]): boolean {
  return features.includes("photos") && row.folders.includes("gallery") && !row.folders.includes("costs");
}
