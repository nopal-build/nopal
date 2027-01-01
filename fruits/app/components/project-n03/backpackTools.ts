// The tools a `project-n03` project's backpack can hold, in the order
// they are shown (Austin, 2026-12-30: "a series of tools ... Kanban is
// the first of those tools"). Every tool lives here on every such
// project: added, or on offer to a Guide (2026-12-31; a place tools are
// kept and loaded from, or a set by project type, is for when there are
// tools some projects never want).
//
// Letters came third (2027-01-01) and is in every one from the start:
// there is nothing to add, so it has no words for adding.
//
// Another tool is three things: a row here; its case in the page's list
// of tools (`project-n03.$folderId.tsx`, which won't compile until it
// has one), with what the page's loader knows of it (does the project
// have it, may this person add it); and where it opens, either a page of
// its own, as the Kanban Garden's, or taking the window in place of the
// project's page, as the Budget and Letters do (`BackpackToolOut`, and then
// `toolOut` below names it too). The backpack itself (`Backpack.tsx`) is
// not touched.
//
// Plain module: the page and its tests read the names.

export const BACKPACK_TOOLS = [
  { key: "garden", name: "Kanban Garden", addLabel: "Add a Kanban Garden" },
  { key: "budget", name: "Budget", addLabel: "Add a Budget" },
  { key: "letters", name: "Letters" },
] as const;

export type BackpackToolKey = (typeof BACKPACK_TOOLS)[number]["key"];

/** The tool a page's address asks to have out (`?tool=`), or null. Only
 * a tool that takes the window in place of the project's page can be
 * asked for this way; one with a page of its own has its own address. */
export function toolOut(param: string | null): "budget" | "letters" | null {
  return param === "budget" || param === "letters" ? param : null;
}

/** The place being looked at, as the address says it: what a tool's
 * link carries so that putting the tool away, or the browser's Back,
 * lands where the person was (Austin, 2026-12-31: "any tool put back
 * into the pack should take you back to what was in progress"). */
export function placeQuery(selected: { campId: string; sideQuestId: string | null } | null, check?: string | null): string {
  if (!selected) return "";
  const place = selected.sideQuestId ? `quest=${selected.sideQuestId}` : `camp=${selected.campId}`;
  return check && !selected.sideQuestId ? `${place}&check=${check}` : place;
}

/** What every address in letters carries: the place left (`placeQuery`)
 * and the camp whose letters are being looked at, if it is one camp's. */
export function lettersQuery(here: string, campId: string | null): string {
  return [here, campId ? `of=${campId}` : ""].filter(Boolean).join("&");
}

/** A path with a query, or the bare path when there is none. */
export function withQuery(path: string, ...parts: string[]): string {
  const query = parts.filter(Boolean).join("&");
  return query ? `${path}?${query}` : path;
}
