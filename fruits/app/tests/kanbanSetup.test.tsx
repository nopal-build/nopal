/**
 * A `kanban-garden` board's setup as drawn (`components/kanban/
 * KanbanSetup.tsx`): the page of its own where a Guide adds to, renames
 * and orders the board's columns, and says which is the Done column. What a press then does is a browser's to
 * show, and what each change writes is `kanbanColumns.test.ts`'s; what is
 * drawn is pinned here.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { KANBAN_PRESETS, columnsPresetRemoves, findKanbanPreset, presetColumnsLine } from "robustness-core/data/kanbanPresets";
import { KanbanSetup, presetAsk, type KanbanSetupColumn } from "../components/kanban/KanbanSetup";

const COLUMNS: KanbanSetupColumn[] = [
  { name: "To do", type: "start", folderId: "todo" },
  { name: "Doing", type: "normal", folderId: "doing" },
  { name: "Done", type: "end", folderId: "done" },
];

function render(columns = COLUMNS, canUsePreset = false) {
  const element = <KanbanSetup boardId="board" columns={columns} canUsePreset={canUsePreset} />;
  return renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
}
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
const rowOf = (html: string, id: string) => html.slice(html.indexOf(`data-kanban-setup-column="${id}"`)).split("data-kanban-setup-column=")[1];

describe("a board's setup", () => {
  it("lists its columns first to last, each by name, with what the board says it is", () => {
    const html = render();
    expect([...html.matchAll(/data-kanban-setup-column="([^"]+)"/g)].map((m) => m[1])).toEqual(["todo", "doing", "done"]);
    expect(rowOf(html, "todo")).toContain("To do");
    expect(rowOf(html, "todo")).toMatch(/>start</);
    expect(rowOf(html, "done")).toMatch(/>end</);
    expect(rowOf(html, "doing")).not.toMatch(/>normal</);
  });

  it("each column can be renamed and moved up or down, except past either end", () => {
    const html = render();
    for (const id of ["todo", "doing", "done"]) expect(buttons(rowOf(html, id)).slice(0, 3)).toEqual(["Rename", "Move up", "Move down"]);
    expect([...html.matchAll(/<button[^>]*disabled=""[^>]*aria-label="([^"]+)"/g)].map((m) => m[1])).toEqual(["Move To do up", "Move Done down"]);
  });

  it("a new column is named under the list, to go last", () => {
    const html = render();
    expect(count(html, /data-kanban-setup-add/g)).toBe(1);
    expect(html.indexOf("data-kanban-setup-add")).toBeGreaterThan(html.lastIndexOf("data-kanban-setup-column="));
    expect(html.slice(html.indexOf("data-kanban-setup-add"))).toMatch(/<input[^>]*placeholder="New column&#x27;s name"/);
    expect(buttons(html.slice(0, html.indexOf("data-kanban-setup-done"))).at(-1)).toBe("Add column");
    // One field until a column is being renamed.
    expect(count(html, /<input/g)).toBe(1);
  });

  it("the Done column is picked from the columns, or none; what is picked is the column the board marks end", () => {
    const done = (html: string) => html.slice(html.indexOf("data-kanban-setup-done"));
    const options = (html: string) => [...done(html).matchAll(/<option value="([^"]*)"( selected="")?>([^<]*)<\/option>/g)].map((m) => `${m[1]}:${m[3]}${m[2] ? " *" : ""}`);
    expect(options(render())).toEqual([":No Done column", "todo:To do", "doing:Doing", "done:Done *"]);
    // A board with no end column has none picked.
    expect(options(render(COLUMNS.map((column) => ({ ...column, type: "normal" as const }))))).toEqual([":No Done column *", "todo:To do", "doing:Doing", "done:Done"]);
    expect(done(render())).toContain("is complete");
  });

  it("a board with no columns says so, with the field for its first", () => {
    const html = render([]);
    expect(html).toContain("This board has no columns yet.");
    expect(html).not.toContain("data-kanban-setup-column");
    expect(buttons(html)).toEqual(["Add column", "Use preset"]);
    // With no columns there is none to be the Done column.
    expect(html).not.toContain("data-kanban-setup-done");
  });

  it("offers the presets last, each by name with its columns in order and its Done column marked", () => {
    const html = render([], true);
    const presets = html.slice(html.indexOf("data-kanban-setup-presets"));
    expect(html.indexOf("data-kanban-setup-presets")).toBeGreaterThan(html.indexOf("data-kanban-setup-add"));
    expect(count(presets, /data-kanban-setup-preset=/g)).toBe(KANBAN_PRESETS.length);
    expect(presets).toContain('data-kanban-setup-preset="basic"');
    expect(presets).toContain("Backlog → Ready → In Progress → Done (end) → Canceled");
    expect(presets).toMatch(/<button type="button" class="[^"]*">Use preset<\/button>/);
  });

  it("a preset can't be used on a board whose columns aren't empty: it is shown, says why, and its button waits", () => {
    const presets = (html: string) => html.slice(html.indexOf("data-kanban-setup-presets"));
    expect(presets(render(COLUMNS, false))).toMatch(/<button[^>]*disabled=""[^>]*>Use preset<\/button>/);
    expect(presets(render(COLUMNS, false))).toContain("aren&#x27;t empty");
    // Columns with nothing in them are no bar.
    expect(presets(render(COLUMNS, true))).not.toContain('disabled=""');
  });

  it("holds no cards: it is the board's shape, not what is on it", () => {
    const html = render();
    expect(html).not.toContain("data-kanban-card");
    expect(html).not.toContain("Move to ");
  });
});

describe("the presets", () => {
  const basic = findKanbanPreset("basic")!;

  it("Basic is Backlog, Ready, In Progress, Done and Canceled, in that order, with Done the Done column", () => {
    expect(basic.columns).toEqual([{ name: "Backlog" }, { name: "Ready" }, { name: "In Progress" }, { name: "Done", type: "end" }, { name: "Canceled" }]);
    expect(presetColumnsLine(basic)).toBe("Backlog → Ready → In Progress → Done (end) → Canceled");
    expect(findKanbanPreset("no-such")).toBeNull();
    expect(new Set(KANBAN_PRESETS.map((preset) => preset.id)).size).toBe(KANBAN_PRESETS.length);
  });

  it("using one takes off the board the columns it doesn't have, whatever the case of the ones it does", () => {
    expect(columnsPresetRemoves(basic, ["To do", "done", "BACKLOG", "Ideas"])).toEqual(["To do", "Ideas"]);
    expect(columnsPresetRemoves(basic, [])).toEqual([]);
    expect(columnsPresetRemoves(basic, ["Backlog", "Ready"])).toEqual([]);
  });

  it("and that is asked first, naming them", () => {
    expect(presetAsk(basic, ["To do"])).toBe("Use the Basic preset? The empty column To do isn't in it and will be removed.");
    expect(presetAsk(basic, ["To do", "Ideas"])).toBe("Use the Basic preset? The empty columns To do, Ideas aren't in it and will be removed.");
  });
});
