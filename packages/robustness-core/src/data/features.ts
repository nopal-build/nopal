/**
 * What each group on a project gets (Austin, 2026-09-25: "features drive
 * the UI", "clients get photos"). One list, read by the server and the
 * screen alike: `getProjectRole` hands a member their group's features,
 * and every check below it reads those, never the group's name. A view a
 * group isn't given is refused on the server, not just hidden.
 *
 * The groups are pre-made bundles. Nobody gets a hand-built set; a new
 * need is a new row here, changed by a pull request.
 *
 * Plain module (no `.server`): the screen imports the names.
 */

export const GROUPS = ["Guide", "Crafter", "Observer", "Client"] as const;
export type Group = (typeof GROUPS)[number];

export const GUIDE: Group = "Guide";
export const CLIENT: Group = "Client";

export const FEATURE_NAMES = [
  /** The Efforts page (the project README the skills write). */
  "efforts",
  /** The Letters tab, which is the desk: where letters are written and
   * kept (`letters.server.ts`, `letterHouses.ts`). The tab alone: who
   * writes which letter is `mayWriteLetter` (everyone with a group here
   * since 2027-01-01, a Client, a Crafter and an Observer their own), and
   * the Letters folder in the Vault stays a Guide's (`writesInFolder`). A Client
   * has the tab since 2026-11-06 (Austin, 2026-11-05: both houses
   * write), drawn with less on it (`deskRows`); mail reaches everyone at
   * the mailbox in the project's banner. */
  "letters",
  /** The Photos tab, and the photos themselves, never a cost file. */
  "photos",
  /** The Files tab. */
  "files",
  /** The Costs tab, and the cost read off any file. */
  "costs",
  /** The Logbook tab: every Card written to the project. */
  "logbook",
  /** The Sensor Data tab — only ever shown on a project that actually has
   * a recognized `load-cell` sync-api folder (`loadCellSensorData.server.ts`).
   * Same reading tier as Files/Costs; a Client doesn't get it. */
  "sensorData",
  /** Writing a mark: a note on a passage of the page or on a file.
   * Moving a passage, filing a file and confirming a cost are `edit`. */
  "marks",
  /** Tapping your own Steep-o-meter reading. */
  "steepTap",
  /** Seeing other people's Steep readings. */
  "steepReadings",
  /** Writing a Card to the project from the Daily Log. */
  "dailyLog",
  /** Changing the project's content: upload, move, rename, GraphLog runs,
   * moving a passage to another project, filing a file, confirming a cost. */
  "edit",
  /** Running the project: its people, name, status and deletion. */
  "people",
  /** What they write (Cards, notes) goes into the project as written.
   * Without it, it waits as a suggestion for a Guide (Austin, 2026-09-28). */
  "feeds",
  /** Taking or passing what someone without `feeds` suggests. */
  "suggestions",
  /** Reading the Budget: every line's cost, confidence, low and high,
   * its notes and its linked documents (ADR-033; Austin, 2026-12-02:
   * "the idea is for this to be open book"). Everyone on a project has
   * it. It shows the Budget tab once a budget has been started
   * (`seesBudgetTab`); a Client gets that tab and never Costs. The tab
   * grants no cost file and no reading. What a Client does get of costs is on the sheet: each
   * document a guide linked to a line, by its confirmed vendor, kind,
   * date and amount, and the file itself through the sheet's own gate
   * (`newspaper.$folderId_.budget-file.$fileId.tsx`). */
  "budgetSheet",
  /** Writing the Budget: starting one, entries, splits, links, marks,
   * payments, added and hidden lines. Guides only. Reading it is `budgetSheet`. */
  "budget",
  /** Pressing "Print an update" on the Efforts page, once a week (Austin,
   * 2026-10-01). A Guide (`people`) prints any time. See
   * `effortsPrint.server.ts`, ADR-030. */
  "print",
  /** Writing a card in a camp or a side-quest of a `project-n03`, saying
   * it is an *I need*, rewording a card of
   * your own and answering your own need (Austin, 2026-12-29: "Clients
   * should be able to raise needs"). Everything else there is `edit`:
   * the summary, any card's words, deleting, filing, calling a check,
   * answering someone else's need, the route. An Observer doesn't have
   * it. Nothing but a `project-n03`'s page looks at it
   * (`project-n03.$folderId.tsx`): on any other project it does nothing. */
  "campCards",
] as const;
export type Feature = (typeof FEATURE_NAMES)[number];

const READING: Feature[] = ["efforts", "letters", "photos", "files", "costs", "logbook", "sensorData"];

/** The list. Guide is what Owner reached, Crafter what Crafter reached;
 * Observer reads what a Crafter reads, writes Cards and notes, and doesn't
 * edit; what they write waits as a suggestion until a Guide takes it
 * (Austin, 2026-09-28);
 * Client gets Efforts, Photos, Files, the pen for a note, their own tap
 * and their own log (Austin, 2026-09-28: "clients should be able to mark
 * with the annotation"; moving, filing and confirming stay `edit`; Files
 * added 2026-11-03: "they need access to that tab", without costs; the
 * Budget to read, 2026-12-02, still without `costs`). */
export const GROUP_FEATURES: Record<Group, readonly Feature[]> = {
  Guide: [...READING, "marks", "steepTap", "steepReadings", "dailyLog", "edit", "people", "feeds", "suggestions", "budgetSheet", "budget", "print", "campCards"],
  Crafter: [...READING, "marks", "steepTap", "dailyLog", "edit", "feeds", "budgetSheet", "print", "campCards"],
  Observer: [...READING, "marks", "steepTap", "dailyLog", "budgetSheet", "print"],
  Client: ["efforts", "letters", "photos", "files", "marks", "steepTap", "dailyLog", "feeds", "budgetSheet", "print", "campCards"],
};

/** What a `project-n03` project has so far: its content to write, its
 * people to run, cards to write in its camps, and the Budget, to read
 * (`budgetSheet`) and for a Guide to write (`budget`). It has the same
 * four groups, but none of the other tabs and tools above exist on it
 * yet, so a group's features there are cut down to this list
 * (`featuresForProject`) and every check that reads a feature refuses
 * the rest. Bringing a feature over is adding it here.
 *
 * The Budget came over on 2026-12-31, the first of the older pages'
 * tools: the same Budget, by the same rules, reached from the backpack
 * (`project-n03.$folderId.tsx`). `costs` did not come with it, so
 * nothing is offered to link there (`budgetPageFor`); and a
 * `project-n03` has no cost files, so nothing is linked or shown as
 * linked either (`budgetPage.server.ts`, `api.budget.tsx`).
 *
 * Letters came over on 2027-01-01, the second: the desk in the backpack
 * (`projectN03Letters.server.ts`), for all four groups. What letters lean
 * on that isn't in this list stays behind: the Daily Log (a reader's
 * thoughts go on no Card), the brief, the outline and the project's
 * photos. */
export const PROJECT_N03_FEATURES: readonly Feature[] = ["edit", "people", "campCards", "budgetSheet", "budget", "letters"];

/** A group's features on a project of this folder type: all of them,
 * except on a `project-n03`, which keeps only what it has so far. */
export function featuresForProject(features: readonly Feature[], folderType: string | null | undefined): Feature[] {
  return folderType === "project-n03" ? features.filter((f) => PROJECT_N03_FEATURES.includes(f)) : [...features];
}

/** The groups someone may give: every group for an admin; a Guide who
 * isn't one gives Client, Crafter or Observer (only an admin makes a
 * Guide, ADR-024). The server refuses the rest either way
 * (`promotionRefusal`); this keeps dead choices off the screen. */
export function assignableGroups(isAdmin: boolean): Group[] {
  return isAdmin ? [...GROUPS] : GROUPS.filter((g) => g !== GUIDE);
}

/** Old names a README may still carry. Owner folded into Guide
 * (2026-09-25); read as Guide, written as Guide on the next save. */
const ALIASES: Record<string, Group> = { Owner: "Guide" };

/** The group a stored role name means, or null for a name nobody knows. */
export function groupOf(name: string): Group | null {
  if ((GROUPS as readonly string[]).includes(name)) return name as Group;
  return ALIASES[name] ?? null;
}

/** A group's features. An unknown name gets nothing. */
export function featuresOf(name: string | null | undefined, list: Record<Group, readonly Feature[]> = GROUP_FEATURES): Feature[] {
  const group = name ? groupOf(name) : null;
  return group ? [...list[group]] : [];
}
