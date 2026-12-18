// MOCK. What a `project-n03` project's backpack holds has not been
// decided (Gerald, 2026-12-08: "let's just mock up the visual states and
// I'll add them in further"), so these are stand-ins that say what each
// part of an item is for, and nothing about what the items will be. They
// are the same on every project and nothing done to them is saved. When
// the real thing comes, it replaces this file and the state in
// `Backpack.tsx`; O.No-OS keeps its backpack in a `_backpack/` folder of
// the project, which `readProjectN03` already passes over.

/** A link goes somewhere; an action does something. */
export type BackpackKind = "link" | "action";

export type BackpackItem = {
  id: string;
  kind: BackpackKind;
  /** What it is called, in the box and in the detailed view. */
  title: string;
  /** A few words under its name in the box. */
  detail: string;
  /** For the client, in the detailed view: what it is and how it is used. */
  description: string;
};

/** How many items the box shows before it says there are more. */
export const BACKPACK_BOX_COUNT = 4;

const LINK_DESCRIPTION = "Placeholder. A sentence or two for the client: what this opens, and when along the way they would reach for it.";
const ACTION_DESCRIPTION = "Placeholder. A sentence or two for the client: what happens when this is pressed, and what to have ready first.";

export const MOCK_BACKPACK: BackpackItem[] = [
  { id: "mock-1", kind: "link", title: "A link", detail: "Where it goes", description: LINK_DESCRIPTION },
  { id: "mock-2", kind: "action", title: "An action", detail: "What it does", description: ACTION_DESCRIPTION },
  { id: "mock-3", kind: "link", title: "Another link", detail: "Where it goes", description: LINK_DESCRIPTION },
  { id: "mock-4", kind: "action", title: "Another action", detail: "What it does", description: ACTION_DESCRIPTION },
  { id: "mock-5", kind: "link", title: "A third link", detail: "Where it goes", description: LINK_DESCRIPTION },
  { id: "mock-6", kind: "action", title: "A third action", detail: "What it does", description: ACTION_DESCRIPTION },
];

/** A stand-in for something a guide adds, numbered so each has its own id. */
export function mockItem(kind: BackpackKind, count: number): BackpackItem {
  return kind === "link"
    ? { id: `mock-added-${count}`, kind, title: "A new link", detail: "Where it goes", description: LINK_DESCRIPTION }
    : { id: `mock-added-${count}`, kind, title: "A new action", detail: "What it does", description: ACTION_DESCRIPTION };
}

/** `items` with the one at `index` moved one place earlier (-1) or later
 * (+1); unchanged if there is nowhere to move it. */
export function moved(items: BackpackItem[], index: number, by: -1 | 1): BackpackItem[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return items;
  const next = [...items];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
