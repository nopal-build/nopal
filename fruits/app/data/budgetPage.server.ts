// app/data/budgetPage.server.ts
// The Budget as a page loads it, for both pages that show it: the older
// project page's Budget tab (`newspaper.$folderId.tsx`) and a
// `project-n03` project's backpack (`project-n03.$folderId.tsx`). One
// Budget, one way to read it (2026-12-31): who is sent what is decided
// in `budgetPageFor`, and nothing here knows which page asked. One thing
// goes by the kind of project: only a `project-n02` has cost files, so
// on any other kind (a `project-n03` among them) no document is read,
// shown or offered to link, and `api.budget.tsx` refuses the link itself
// by the same test.
import type { VaultFolder } from "robustness-core/data/vault.server";
import { listBudgetChanges } from "robustness-core/data/budget.server";
import { listBudgetLinks } from "robustness-core/data/budgetLinks.server";
import { EARLIEST_DAY, budgetFromChanges, budgetPageFor, budgetSignals, firstDayOf, isCalendarDay, type BudgetChange, type BudgetPage, type BudgetSheet, type BudgetSignal } from "robustness-core/data/budgetSheet";
import { loadProjectFiles } from "robustness-core/data/fileFolders.server";
import { getHumansById } from "robustness-core/data/humans.server";
import { firstName } from "robustness-core/data/humanNames";

import type { BudgetNames } from "../components/BudgetView";

export type BudgetRead = {
  /** Every row, or null: nothing read (the reader has no `budgetSheet`,
   * or the read failed). */
  changes: BudgetChange[] | null;
  /** The sheet as it stands, or null: none started, or nothing read. */
  sheet: BudgetSheet | null;
  /** The read failed. Not the same as none started: a page must not
   * offer to start one on the strength of it. */
  down: boolean;
  /** Paid running past what a line was expected to cost, for whoever
   * keeps the budget and nobody else. Always from the sheet as it
   * stands, whatever day a page is showing. */
  signals: BudgetSignal[];
};

/** The project's Budget in one query: whether there is one, and what a
 * guide should hear about. Whoever doesn't read the sheet is read nothing. */
export async function readBudget(projectFolderId: string, features: readonly string[]): Promise<BudgetRead> {
  let down = false;
  const changes = features.includes("budgetSheet")
    ? await listBudgetChanges(projectFolderId).catch(() => {
        down = true;
        return null;
      })
    : null;
  const sheet = changes ? budgetFromChanges(changes) : null;
  const signals: BudgetSignal[] = sheet && features.includes("budget") ? budgetSignals(sheet) : [];
  return { changes, sheet, down, signals };
}

/** `?asOf=2026-07-20` reads the Budget as of that day, from the same
 * rows. Anything that is not a calendar day is as it stands. A day that
 * hasn't happened is no earlier day. The server's own day is let
 * through: a reader ahead of it (their yesterday is the server's today)
 * must be able to go back one day. The page treats any day it is given
 * as an earlier one and offers the way back. */
export function budgetAsOf(param: string | null): string | null {
  return isCalendarDay(param) && param >= EARLIEST_DAY && param <= new Date().toISOString().slice(0, 10) ? param : null;
}

/** The Budget's page for one reader, from a read that found a sheet. A
 * reader without `costs` is sent no cost file row here either:
 * `budgetPageFor` narrows what a linked document says to them. `budget`
 * null with `down` true: the sheet without its documents is not the
 * sheet, so it says it didn't load. */
export async function loadBudgetPage(input: {
  folder: VaultFolder;
  features: readonly string[];
  read: BudgetRead;
  asOf: string | null;
}): Promise<{ budget: BudgetPage | null; names: BudgetNames; down: boolean }> {
  const { folder, features, read, asOf } = input;
  const names: BudgetNames = {};
  if (!read.sheet) return { budget: null, names, down: read.down };
  const links = await listBudgetLinks(folder._id).catch(() => null);
  if (links === null) return { budget: null, names, down: true };
  // The cost rows are about ten queries: read only when a document is
  // linked, or for the guide's list to pick from. Only a `project-n02`
  // has cost files: on any other project nothing is linked or linkable.
  const costRows = (links.length > 0 || features.includes("budget")) && folder.folder_type === "project-n02" ? await loadProjectFiles(folder) : [];
  const shown = asOf && read.changes ? (budgetFromChanges(read.changes, { asOf }) ?? read.sheet) : read.sheet;
  const budget = budgetPageFor({ sheet: shown, links, rows: costRows, features, asOf, current: read.sheet, since: (read.changes && firstDayOf(read.changes)) ?? undefined });
  // From the page as this reader gets it: no name for a hidden line's history.
  const ids = [...new Set(budget.sheet.groups.flatMap((g) => [...g.ownHistory, ...g.lines.flatMap((l) => l.history)].map((h) => h.authorHumanId)))];
  for (const h of await getHumansById(ids)) names[h._id] = firstName(h);
  return { budget, names, down: read.down };
}
