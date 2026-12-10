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
import { KanbanSetup, type KanbanSetupColumn } from "../components/kanban/KanbanSetup";

const COLUMNS: KanbanSetupColumn[] = [
  { name: "To do", type: "start", folderId: "todo" },
  { name: "Doing", type: "normal", folderId: "doing" },
  { name: "Done", type: "end", folderId: "done" },
];

function render(columns = COLUMNS) {
  const element = <KanbanSetup boardId="board" columns={columns} />;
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
    expect(buttons(html).at(-1)).toBe("Add column");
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
    expect(buttons(html)).toEqual(["Add column"]);
    // With no columns there is none to be the Done column.
    expect(html).not.toContain("data-kanban-setup-done");
  });

  it("holds no cards: it is the board's shape, not what is on it", () => {
    const html = render();
    expect(html).not.toContain("data-kanban-card");
    expect(html).not.toContain("Move to ");
  });
});
