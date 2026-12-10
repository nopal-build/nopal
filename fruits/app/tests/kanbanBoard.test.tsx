/**
 * A `kanban-garden` board as drawn (`components/kanban/KanbanBoard.tsx`),
 * the one component behind "All Projects" (`GuideProjectsBoard.tsx`) and
 * a `project-n03` project's Kanban Garden. What a press on Move then does
 * is a browser's to show; what is drawn, and for whom, is pinned here.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { KanbanBoard, type KanbanColumn } from "../components/kanban/KanbanBoard";

const COLUMNS: KanbanColumn[] = [
  {
    name: "To do",
    type: "start",
    folderId: "todo",
    cards: [
      { fileId: "k1", title: "Pick the windows", meta: "Ana · target 2027-01-15", to: "/vault?file=k1" },
      { fileId: "k2", title: "Decide on the roof" },
    ],
  },
  { name: "Doing", type: "normal", folderId: "doing", cards: [{ fileId: "k3", title: "Soil test", to: null }] },
  { name: "Done", type: "end", folderId: "done", cards: [] },
];

function render(props: Partial<Parameters<typeof KanbanBoard>[0]> = {}) {
  const element = <KanbanBoard columns={COLUMNS} canMove {...props} />;
  return renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
}
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
const columnOf = (html: string, id: string) => html.slice(html.indexOf(`data-kanban-column="${id}"`)).split("data-kanban-column=")[1];

describe("the board", () => {
  it("is its columns, left to right in the order given, each with its cards in order", () => {
    const html = render();
    expect([...html.matchAll(/data-kanban-column="([^"]+)"/g)].map((m) => m[1])).toEqual(["todo", "doing", "done"]);
    expect([...html.matchAll(/data-kanban-card="([^"]+)"/g)].map((m) => m[1])).toEqual(["k1", "k2", "k3"]);
    expect(columnOf(html, "todo")).toContain("Pick the windows");
    expect(columnOf(html, "doing")).toContain("Soil test");
  });

  it("a column says where things start or end when its board does, and how many cards it holds", () => {
    const html = render();
    expect(columnOf(html, "todo")).toMatch(/>start</);
    expect(columnOf(html, "done")).toMatch(/>end</);
    expect(columnOf(html, "doing")).not.toMatch(/>normal</);
    expect(columnOf(html, "todo")).toContain("2 cards");
    expect(columnOf(html, "doing")).toContain("1 card<");
    expect(columnOf(html, "done")).toContain("0 cards");
    expect(columnOf(html, "done")).toContain("Nothing here.");
  });

  it("counts in the page's own word for a card", () => {
    const html = render({ noun: ["project", "projects"] });
    expect(columnOf(html, "todo")).toContain("2 projects");
    expect(columnOf(html, "doing")).toContain("1 project<");
  });

  it("a card leads somewhere only when the page says where, and says a second line only when it has one", () => {
    const html = render();
    expect(count(html, /<a /g)).toBe(1);
    expect(html).toMatch(/<a[^>]*href="\/vault\?file=k1"/);
    expect(count(html, /kanban__card-meta/g)).toBe(1);
    expect(html).toContain("Ana · target 2027-01-15");
  });

  it("a card that is archived says so, where it sits; the others say nothing of it", () => {
    const columns = COLUMNS.map((column) => ({ ...column, cards: column.cards.map((card) => ({ ...card, archived: card.fileId === "k3" })) }));
    const html = render({ columns });
    expect(count(html, /data-kanban-card-archived/g)).toBe(1);
    expect(columnOf(html, "doing")).toMatch(/data-kanban-card-archived[^>]*><span[^>]*>archived</);
    expect(render()).not.toContain("archived");
  });

  it("someone who may move cards moves each one column on, by name; the last column leads nowhere", () => {
    const html = render();
    expect(count(columnOf(html, "todo"), />Move to Doing →</g)).toBe(2);
    expect(count(columnOf(html, "doing"), />Move to Done →</g)).toBe(1);
    expect(count(html, /<button/g)).toBe(3);
  });

  it("someone who may not gets the board to read, with nothing to press", () => {
    const html = render({ canMove: false });
    expect(html).not.toContain("<button");
    expect(count(html, /data-kanban-card=/g)).toBe(3);
  });

  it("a board with no columns says so", () => {
    const html = render({ columns: [] });
    expect(html).toContain("This board has no columns yet.");
    expect(html).not.toContain("data-kanban-column");
  });
});


describe("the way to the board's setup", () => {
  const SETUP = "/kanban/board/setup";

  it("someone who may set the board up has one link to its setup, over the board", () => {
    const html = render({ canMove: false, setupTo: SETUP });
    expect(count(html, /data-kanban-setup-link/g)).toBe(1);
    expect(html).toMatch(/<a[^>]*href="\/kanban\/board\/setup"[^>]*>Kanban setup<\/a>/);
    expect(html.indexOf("data-kanban-setup-link")).toBeLessThan(html.indexOf("data-kanban-column="));
  });

  it("nobody else has it, whatever else they may do", () => {
    for (const setupTo of [null, undefined]) {
      const html = render({ canMove: true, setupTo });
      expect(html).not.toContain("data-kanban-setup-link");
      expect(html).not.toContain("Kanban setup");
    }
  });

  it("the link is all of it: nothing on the board changes its columns, for anyone", () => {
    const html = render({ canMove: false, setupTo: SETUP });
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<form");
    for (const word of ["Rename", "Add column", "Edit columns"]) expect(html).not.toContain(word);
  });

  it("a board with no columns says so and shows the same link: it puts no setup on the board, and sends nobody anywhere", () => {
    const html = render({ columns: [], canMove: false, setupTo: SETUP });
    expect(html).toContain("This board has no columns yet.");
    expect(count(html, /data-kanban-setup-link/g)).toBe(1);
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<button");
    // Anyone else only reads that it is empty.
    expect(render({ columns: [], canMove: true })).not.toContain("<a ");
  });
});
