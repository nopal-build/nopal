/**
 * Kanban presets: sets of columns a `kanban-garden` board can be started
 * from, on its setup page (Gerald, 2026-12-10). Hard-coded here, a few
 * and basic; a board's own columns are still whatever its Guide makes of
 * them afterwards (`guideProjectsBoard.server.ts`).
 *
 * A preset is its columns, first to last, and which of them is the Done
 * column (`type: "end"`: what is moved into it is complete).
 *
 * Plain module (no `.server`): the setup page lists the same presets the
 * server applies (`applyBoardPreset`).
 */

export type KanbanPresetColumn = { name: string; type?: "start" | "end" };

export type KanbanPreset = {
  /** What the route knows it by. */
  id: string;
  /** What the setup page calls it. */
  name: string;
  columns: readonly KanbanPresetColumn[];
};

export const KANBAN_PRESETS: readonly KanbanPreset[] = [
  {
    id: "basic",
    name: "Basic",
    // Canceled comes after Done, so a card dropped along the way has
    // somewhere to be that isn't done.
    columns: [{ name: "Backlog" }, { name: "Ready" }, { name: "In Progress" }, { name: "Done", type: "end" }, { name: "Canceled" }],
  },
];

export function findKanbanPreset(id: string): KanbanPreset | null {
  return KANBAN_PRESETS.find((preset) => preset.id === id) ?? null;
}

/** A preset's columns as one line, first to last, the Done column marked
 * as the board marks it: `Backlog → Ready → Done (end)`. */
export function presetColumnsLine(preset: KanbanPreset): string {
  return preset.columns.map((column) => (column.type ? `${column.name} (${column.type})` : column.name)).join(" → ");
}

/** The columns in `existing` (by name) that using `preset` would take off
 * the board: those it doesn't have, whatever the case. */
export function columnsPresetRemoves(preset: KanbanPreset, existing: readonly string[]): string[] {
  const kept = new Set(preset.columns.map((column) => column.name.toLowerCase()));
  return existing.filter((name) => !kept.has(name.toLowerCase()));
}
