/**
 * The backpack on a `project-n03` project's page (`Backpack.tsx`): a
 * series of tools (`backpackTools.ts`), each one the project has for
 * everyone, each one it hasn't on offer to whoever may add it, a mark
 * while one wants a Guide's look, and a tool taken out, which has the
 * window in place of the page. What happens on a press or a key is
 * driven, not tested here (`scripts/camps-walk-backpack.cjs`): these
 * render to a string, and several only hold the page's source to a line. What the page hands it per person is the page's
 * (`project-n03.$folderId.tsx`); the Kanban Garden's own place is also
 * in `projectN03KanbanGarden.test.tsx`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { Backpack, BackpackToolOut, type BackpackTool } from "../components/project-n03/Backpack";
import { BACKPACK_TOOLS, placeQuery, toolOut, withQuery } from "../components/project-n03/backpackTools";

const here = path.dirname(fileURLToPath(import.meta.url));
const render = (props: Parameters<typeof Backpack>[0]) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Backpack {...props} />
    </MemoryRouter>,
  );
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;
const offer = (label: string) => ({ label, busyLabel: "Adding…", onAdd: () => {}, busy: false, error: null });

// The tools as the page hands them over, in the list's order.
const GARDEN = "/project-n03/proj/garden?camp=c4";
const BUDGET = "/project-n03/proj?camp=c4&tool=budget";
const none: BackpackTool[] = [{ key: "garden", name: "Kanban Garden" }, { key: "budget", name: "Budget" }];
const offered: BackpackTool[] = [
  { key: "garden", name: "Kanban Garden", add: offer("Add a Kanban Garden") },
  { key: "budget", name: "Budget", add: offer("Add a Budget") },
];
const both: BackpackTool[] = [
  { key: "garden", name: "Kanban Garden", to: GARDEN },
  { key: "budget", name: "Budget", to: BUDGET },
];

describe("an empty project backpack", () => {
  for (const [who, tools] of [["a Guide", offered], ["a reader", none]] as const) {
    it(`starts as a single icon button for ${who}`, () => {
      const html = render({ tools });
      expect(html).toContain('data-n03-backpack="empty"');
      expect(html).toContain('aria-label="Open the backpack"');
      expect(html).toContain('aria-expanded="false"');
      expect(html.match(/<button/g)).toHaveLength(1);
      expect(html).not.toContain(">Backpack<");
      expect(html).not.toContain("Nothing packed yet.");
      expect(html).not.toContain("<a ");
    });

    it(`explains the empty state to ${who} without placeholder tools`, () => {
      const html = render({ tools, defaultOpen: true });
      expect(html).toContain('data-n03-backpack="open"');
      expect(html).toContain('aria-label="Close the backpack"');
      expect(html).toContain('aria-expanded="true"');
      expect(html).toContain("Nothing packed yet.");
      // The head, and for a Guide one button per tool on offer.
      expect(html.match(/<button/g)).toHaveLength(tools === offered ? 3 : 1);
      expect(html).not.toMatch(/mock|Placeholder|Add a link|Add an action|See it as a client/i);
    });
  }

  it("opens as a non-modal panel pinned to its corner", () => {
    const html = render({ defaultOpen: true });
    expect(html).toContain('role="complementary"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("aria-modal");
    expect(html).toContain("data-n03-backpack-rivet");
  });
});

describe("a backpack as a series of tools", () => {
  it("the list is the Kanban Garden and then the Budget, and the backpack names neither", () => {
    expect(BACKPACK_TOOLS.map((tool) => tool.key)).toEqual(["garden", "budget"]);
    const source = readFileSync(path.join(here, "../components/project-n03/Backpack.tsx"), "utf8");
    // Written for however many it is handed: no tool's name in it.
    expect(source).not.toMatch(/Kanban Garden|"garden"|"budget"|Add a /);
  });

  it("shows each tool the project has, in the order it is handed them, by its name alone", () => {
    for (const defaultOpen of [true, false]) {
      const html = render({ tools: both, defaultOpen });
      expect(count(html, /data-n03-backpack-way="link"/g)).toBe(2);
      expect(html.indexOf("Kanban Garden")).toBeLessThan(html.indexOf("Budget"));
      expect(html).toContain(`href="${GARDEN}"`);
      expect(html).toContain(`href="${BUDGET.replace(/&/g, "&amp;")}"`);
      expect(html).not.toContain("Nothing packed yet.");
      // The name is the whole of a tool's words: nothing said after it.
      expect(html).not.toContain("The project's board");
      expect(html.replace(/<[^>]*>/g, "|").split("|").filter((t) => t.trim()).join("|")).toBe(defaultOpen ? "Backpack|Close|Kanban Garden|Budget" : "Backpack|Kanban Garden|Budget");
    }
    expect(render({ tools: both })).toContain('data-n03-backpack="small"');
  });

  it("a tool the project has comes before one on offer, whichever the list puts first", () => {
    const html = render({ tools: [{ key: "garden", name: "Kanban Garden", add: offer("Add a Kanban Garden") }, both[1]], defaultOpen: true });
    expect(html.indexOf('data-n03-backpack-way="link"')).toBeLessThan(html.indexOf('data-n03-backpack-way="add"'));
    expect(html).toMatch(/data-n03-backpack-tool="garden" data-n03-backpack-way="add"><button[^>]*>Add a Kanban Garden<\/button>/);
    // Closed, a tool on offer has no row: only the one the project has.
    const closed = render({ tools: [{ key: "garden", name: "Kanban Garden", add: offer("Add a Kanban Garden") }, both[1]] });
    expect(count(closed, /data-n03-backpack-tool=/g)).toBe(1);
    expect(closed).not.toContain("Add a ");
  });

  it("a tool with neither a way in nor a way to add draws nothing: what a reader is handed of one not added", () => {
    for (const defaultOpen of [true, false]) {
      const html = render({ tools: none, defaultOpen });
      expect(html).not.toContain("data-n03-backpack-tool");
      expect(html).not.toMatch(/Kanban Garden|Budget|Add a /);
    }
  });

  it("while a tool is being added its button waits, and a refusal is said beside it", () => {
    const busy = render({ tools: [{ key: "budget", name: "Budget", add: { ...offer("Add a Budget"), busy: true } }], defaultOpen: true });
    expect(busy).toMatch(/<button[^>]*disabled=""[^>]*>Adding…<\/button>/);
    const refused = render({ tools: [{ key: "budget", name: "Budget", add: { ...offer("Add a Budget"), error: "This project has a budget already." } }], defaultOpen: true });
    expect(refused).toMatch(/role="alert"[^>]*>This project has a budget already\.</);
  });

  it("the backpack draws a third tool as one more; the page gives each tool in the list its own case, or doesn't compile", () => {
    const three: BackpackTool[] = [...both, { key: "files", name: "Files", to: "/project-n03/proj?tool=files" }];
    for (const defaultOpen of [true, false]) expect(count(render({ tools: three, defaultOpen }), /data-n03-backpack-way="link"/g)).toBe(3);
    // A tool with no case of its own can't fall into another's: the
    // list's keys are checked off one by one, and what is left is `never`.
    const page = readFileSync(path.join(here, "../routes/project-n03.$folderId.tsx"), "utf8");
    for (const { key } of BACKPACK_TOOLS) expect(page).toContain(`case "${key}":`);
    expect(page).toContain("const unplaced: never = key;");
  });
});

describe("a Guide's warning on the backpack", () => {
  const marked: BackpackTool[] = [both[0], { ...both[1], mark: true }];

  it("is one mark on the tool's place and one on the backpack, closed and open, with no number and no words on the page", () => {
    for (const defaultOpen of [true, false]) {
      const html = render({ tools: marked, defaultOpen });
      expect(html).toContain('data-n03-backpack-mark="up"');
      expect(count(html, /data-n03-backpack-pennant/g)).toBe(2);
      // On the Budget's place, not the Kanban Garden's.
      const budget = html.slice(html.indexOf('data-n03-backpack-tool="budget"'));
      expect(budget).toContain("data-n03-backpack-pennant");
      expect(html.slice(html.indexOf('data-n03-backpack-tool="garden"'), html.indexOf('data-n03-backpack-tool="budget"'))).not.toContain("data-n03-backpack-pennant");
      // What a screen reader hears says it; nothing is written on the page, and nothing counts.
      expect(html).toContain("Something in it wants a look.");
      expect(html.replace(/aria-label="[^"]*"/g, "")).not.toMatch(/wants a look|warning|\d+ (thing|line|warning)/i);
    }
  });

  it("is not there with no tool marked, which is what everyone but whoever keeps the budget is handed", () => {
    for (const defaultOpen of [true, false]) {
      const html = render({ tools: both, defaultOpen });
      expect(html).not.toContain("data-n03-backpack-mark");
      expect(html).not.toContain("data-n03-backpack-pennant");
      expect(html).not.toContain("wants a look");
    }
  });

  it("is drawn with no count, badge or length, as the older pages' pack is", () => {
    const source = readFileSync(path.join(here, "../components/project-n03/Backpack.tsx"), "utf8");
    expect(source).not.toMatch(/Badge|\.length\}|count/);
  });
});

describe("a tool taken out of the backpack", () => {
  const out = { key: "budget", name: "Budget", back: { to: "/project-n03/proj?camp=c4", title: "Tile and cabinets" }, children: <p data-the-budget>the budget</p> };
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <BackpackToolOut out={out} />
    </MemoryRouter>,
  );

  it("has the window, named: a region, not a dialog, marked for the keys that act on cards to stand back for", () => {
    expect(html).toContain('data-n03-tool-out="budget"');
    expect(html).toContain('role="region"');
    // The app's bar still works around it: it must not say it is modal.
    expect(html).not.toContain("aria-modal");
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain("data-the-budget");
    // Its heading can be given the keyboard when it comes out.
    expect(html).toMatch(/<h1[^>]*tabindex="-1"[^>]*>Budget<\/h1>/);
    // The card keys look for the mark before acting (driven: line 11).
    expect(readFileSync(path.join(here, "../components/project-n03/PlaceContent.tsx"), "utf8")).toContain(`document.querySelector('[aria-modal="true"], [data-n03-tool-out]')`);
  });

  it("leads back to the place that was left, by its name", () => {
    expect(html).toMatch(/<a[^>]*data-n03-tool-back[^>]*href="\/project-n03\/proj\?camp=c4"[^>]*>← Tile and cabinets<\/a>/);
  });

  it("the page under it is kept and not drawn, and the backpack and the action bar are put aside", () => {
    const page = readFileSync(path.join(here, "../routes/project-n03.$folderId.tsx"), "utf8");
    expect(page).toContain("{out && <BackpackToolOut out={out} />}");
    expect(page).toContain("<CenterContent maxWidth={1160} hidden={!!out}>");
    expect(page).toContain('<div hidden={planning || !!out} className="n03-project-tools">');
  });
});

describe("where a tool's link leads and comes back to", () => {
  it("carries the place being looked at: a camp, a side-quest, and a camp's pressed check", () => {
    expect(placeQuery({ campId: "c4", sideQuestId: null })).toBe("camp=c4");
    expect(placeQuery({ campId: "c4", sideQuestId: "q1" })).toBe("quest=q1");
    expect(placeQuery({ campId: "c4", sideQuestId: null }, "materials")).toBe("camp=c4&check=materials");
    // A side-quest has no checks.
    expect(placeQuery({ campId: "c4", sideQuestId: "q1" }, "materials")).toBe("quest=q1");
    expect(placeQuery(null)).toBe("");
  });

  it("makes an address with what it is given, and the bare path with nothing", () => {
    expect(withQuery("/project-n03/p", "camp=c4", "tool=budget")).toBe("/project-n03/p?camp=c4&tool=budget");
    expect(withQuery("/project-n03/p", "", "tool=budget")).toBe("/project-n03/p?tool=budget");
    expect(withQuery("/project-n03/p", "")).toBe("/project-n03/p");
  });

  it("only a tool laid on the sheet can be asked for in the address", () => {
    expect(toolOut("budget")).toBe("budget");
    for (const other of ["garden", "", "Budget", null]) expect(toolOut(other)).toBeNull();
  });
});

describe("the Budget on a project-n03 project's page", () => {
  const page = readFileSync(path.join(here, "../routes/project-n03.$folderId.tsx"), "utf8");

  it("is the one Budget: the same screen, read by the same function as the older page's tab", () => {
    expect(page).toContain('import { BudgetView } from "../components/BudgetView";');
    expect(page).toContain("readBudget(folder._id, role.features)");
    expect(page).toContain("loadBudgetPage({ folder, features: role.features, read: budgetRead");
    const older = readFileSync(path.join(here, "../routes/newspaper.$folderId.tsx"), "utf8");
    expect(older).toContain("readBudget(folder._id, features)");
    expect(older).toContain("loadBudgetPage({ folder, features, read: budgetRead");
  });

  it("is added by the Budget's own start, offered to whoever writes it and only while there is none, a failed read included", () => {
    expect(page).toContain('JSON.stringify({ act: "start", projectFolderId: project.id, today: localDateString() })');
    expect(page).toContain("const budgetThere = !!budgetRead.sheet || budgetRead.down;");
    expect(page).toContain('canAdd: role.features.includes("budget") && !budgetThere,');
    // Nothing of the Budget is written through this page's own action.
    expect(page.slice(page.indexOf("export async function action"), page.indexOf("function longDate"))).not.toMatch(/budget/i);
  });

  it("marks the backpack from the signals, which are sent only to whoever keeps the budget", () => {
    expect(page).toContain("mark: budgetRead.signals.length > 0,");
  });
});
