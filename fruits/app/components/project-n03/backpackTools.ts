// The tools a `project-n03` project's backpack can hold, in the order
// they are shown (Austin, 2026-12-30: "a series of tools ... Kanban is
// the first of those tools"). Every tool lives here on every such
// project: added, or on offer to a Guide (2026-12-31; a place tools are
// kept and loaded from, or a set by project type, is for when there are
// tools some projects never want).
//
// A third tool is three things: a row here; its case in the page's list
// of tools (`project-n03.$folderId.tsx`, which won't compile until it
// has one), with what the page's loader knows of it (does the project
// have it, may this person add it); and where it opens, either a page of
// its own, as the Kanban Garden's, or taking the window in place of the
// project's page, as the Budget does (`BackpackToolOut`, and then
// `toolOut` below names it too). The backpack itself (`Backpack.tsx`) is
// not touched.
//
// Plain module: the page and its tests read the names.

export const BACKPACK_TOOLS = [
  { key: "garden", name: "Kanban Garden", addLabel: "Add a Kanban Garden" },
  { key: "budget", name: "Budget", addLabel: "Add a Budget" },
] as const;

export type BackpackToolKey = (typeof BACKPACK_TOOLS)[number]["key"];

/** The tool a page's address asks to have out (`?tool=`), or null. Only
 * a tool that takes the window in place of the project's page can be
 * asked for this way; one with a page of its own has its own address. */
export function toolOut(param: string | null): "budget" | null {
  return param === "budget" ? "budget" : null;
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

/** A path with a query, or the bare path when there is none. */
export function withQuery(path: string, ...parts: string[]): string {
  const query = parts.filter(Boolean).join("&");
  return query ? `${path}?${query}` : path;
}
