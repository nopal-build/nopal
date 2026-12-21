/**
 * Changing a `project-n03` project's map: what is allowed
 * (`projectN03.ts`), the writes that do it (`projectN03.server.ts`), and
 * what the page offers (`PlaceTools.tsx`'s place header, the route rail).
 * The database is a small one kept here, as in `projectN03Cards.test.tsx`:
 * the vault's reads and writes are stubbed over it; the rules are what is
 * under test.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { parse as parseYaml } from "yaml";
import type { ReactElement } from "react";

type Folder = { _id: string; name: string; parent_folder_id: string | null };
type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[] };
const db: { folders: Folder[]; files: File[] } = { folders: [], files: [] };
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });
const NOW = new Date().toISOString();

vi.mock("robustness-core/data/generic.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/generic.server")>();
  return {
    ...actual,
    query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[] }) => {
      if (sql.includes("FROM vault_folders")) {
        return [db.folders.filter((f) => params.parentIds!.includes(f.parent_folder_id ?? "")).map((f) => raw("vault_folders", f))];
      }
      if (sql.includes("FROM file_refs")) return [db.files.filter((f) => params.folderIds!.includes(f.folder_id)).map((f) => raw("file_refs", f))];
      throw new Error(`unexpected query: ${sql}`);
    }),
  };
});
vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  const under = (id: string): string[] => [id, ...db.folders.filter((f) => f.parent_folder_id === id).flatMap((f) => under(f._id))];
  return {
    ...actual,
    getFolderById: vi.fn(async (id: string) => db.folders.find((f) => f._id === id)),
    getFileRefById: vi.fn(async (id: string) => db.files.find((f) => f._id === id)),
    createVaultFolder: vi.fn(async (data: { name: string; parent_folder_id: string }) => {
      const made = { _id: `folder-${db.folders.length}`, name: data.name, parent_folder_id: data.parent_folder_id };
      db.folders.push(made);
      return made;
    }),
    updateVaultFolder: vi.fn(async (id: string, updates: { name?: string }) => {
      const found = db.folders.find((f) => f._id === id);
      if (found && updates.name !== undefined) found.name = updates.name;
      return found;
    }),
    moveVaultFolder: vi.fn(async (moved: Folder, parent: Folder) => {
      const found = db.folders.find((f) => f._id === moved._id);
      if (found) found.parent_folder_id = parent._id;
      return found;
    }),
    deleteVaultFolderCascade: vi.fn(async (id: string) => {
      const gone = new Set(under(id));
      db.folders = db.folders.filter((f) => !gone.has(f._id));
      db.files = db.files.filter((f) => !gone.has(f.folder_id));
    }),
    createFileRef: vi.fn(async (data: { name: string; content: string; folder_id: string }) => {
      const made = { _id: `file-${db.files.length}`, name: data.name, content: data.content, folder_id: data.folder_id, updated_at: NOW, md_versions: [] };
      db.files.push(made);
      return made;
    }),
    updateFileRef: vi.fn(async (id: string, updates: Partial<File>) => {
      const found = db.files.find((f) => f._id === id);
      if (found) Object.assign(found, updates);
      return found;
    }),
  };
});

const { addCamp, addSideQuest, deletePlace, editCamp, editSideQuest, loadProjectN03, moveCamp, moveFocus, reorderCamps, setPhaseStart } =
  await import("robustness-core/data/projectN03.server");
const {
  campMoves,
  canReorder,
  nextCamp,
  phaseRuns,
  deleteRefusal,
  findPlace,
  forkChoices,
  forkOf,
  nextCampNumber,
  nextSideQuestNumber,
  orderAfterFocus,
  orderAfterMove,
  planRenumbering,
  sideQuestFolderName,
  sideQuestRef,
  withFields,
} = await import("robustness-core/data/projectN03");
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const { ProjectMap, RouteRail } = await import("../components/project-n03/ProjectMap");
const { PlaceHeader } = await import("../components/project-n03/PlaceTools");

const PROJECT = { _id: "proj", human_id: "guide1", name: "Hillside House" } as never;
const folder = (_id: string, name: string, parent_folder_id: string): Folder => ({ _id, name, parent_folder_id });
const file = (_id: string, name: string, folder_id: string, content: string): File => ({ _id, name, folder_id, content, updated_at: NOW, md_versions: [] });
const campMd = (title: string, extra = "") => `---\ntitle: ${title}\n${extra}---\n`;
const stored = (id: string) => db.files.find((f) => f._id === id)!;
const meta = (id: string) => parseYaml(splitFrontmatter(stored(id).content).frontmatter ?? "") as Record<string, unknown>;
const folderNamed = (id: string) => db.folders.find((f) => f._id === id)?.name;
const load = async () => (await loadProjectN03(PROJECT)).project;
/** The path as it reads: each camp's folder and state. */
const path = async () => (await load()).camps.map((c) => `${c.folderName} ${c.state}`);

/**
 * orient (reached, a side-quest that led to design)
 * design (in focus, came out of orient's side-quest; two side-quests, one with a card)
 * permits, build, move-in (ahead; build came out of design's side-quest 2; permits has a card)
 */
beforeEach(() => {
  db.folders = [
    folder("orient", "0-orient", "proj"),
    folder("soil", "side-1-soil-test", "orient"),
    folder("design", "1-design", "proj"),
    folder("windows", "side-1-windows", "design"),
    folder("roof", "side-2-roof", "design"),
    folder("permits", "2-permits", "proj"),
    folder("build", "3-build", "proj"),
    folder("movein", "4-move-in", "proj"),
    folder("backpack", "_backpack", "proj"),
  ];
  db.files = [
    file("orient-camp", "camp.md", "orient", campMd("Orient", "start: 2026-09-01T09:00:00.000Z\nend: 2026-09-20T09:00:00.000Z\n") + "Where it starts.\n"),
    file("soil-quest", "quest.md", "soil", campMd("Soil test")),
    file("design-camp", "camp.md", "design", campMd("Design", "start: 2026-09-20T09:00:00.000Z\nfrom: 0/side-1\n") + "Drawing the house.\n"),
    file("windows-quest", "quest.md", "windows", campMd("Windows")),
    file("windows-card", "project-card-5.md", "windows", "# Quotes\n"),
    file("roof-quest", "quest.md", "roof", campMd("Roof")),
    file("permits-camp", "camp.md", "permits", campMd("Permits")),
    file("permits-card", "project-card-6.md", "permits", "# Forms\n"),
    file("build-camp", "camp.md", "build", campMd("Build", "from: 1/side-2\n")),
    file("movein-camp", "camp.md", "movein", campMd("Move in")),
  ];
});

describe("a document's fields", () => {
  it("are set or taken out one by one, the rest and the text as they were", () => {
    const before = "---\ntitle: Design\nstart: 2026-09-20T09:00:00.000Z\nkind: phase\n---\nDrawing the house.\n";
    const after = withFields(before, { end: "2026-10-01T09:00:00.000Z", kind: null });
    expect(parseYaml(splitFrontmatter(after).frontmatter!)).toEqual({ title: "Design", start: "2026-09-20T09:00:00.000Z", end: "2026-10-01T09:00:00.000Z" });
    expect(splitFrontmatter(after).body).toBe("Drawing the house.\n");
  });

  it("a document with none gets them; taking the last one out leaves just the text", () => {
    expect(withFields("# Notes\n", { title: "Permits" })).toBe("---\ntitle: Permits\n---\n# Notes\n");
    expect(withFields("---\nfrom: 1/side-2\n---\nWords.\n", { from: null })).toBe("Words.\n");
    expect(withFields("", { title: "Build", from: null })).toBe("---\ntitle: Build\n---\n");
  });
});

describe("what may move on the path", () => {
  it("only a camp still ahead moves, one place at a time, and never to before a camp that has had focus", async () => {
    const project = await load();
    expect(campMoves(project, "orient")).toEqual({ earlier: false, later: false });
    expect(campMoves(project, "design")).toEqual({ earlier: false, later: false });
    // Right after the camp in focus: later only.
    expect(campMoves(project, "permits")).toEqual({ earlier: false, later: true });
    expect(campMoves(project, "build")).toEqual({ earlier: true, later: true });
    // The last camp: earlier only.
    expect(campMoves(project, "movein")).toEqual({ earlier: true, later: false });
    expect(campMoves(project, "nowhere")).toEqual({ earlier: false, later: false });
  });

  it("a move swaps the camp with its neighbour", async () => {
    const project = await load();
    expect(orderAfterMove(project, "build", "earlier")).toEqual(["orient", "design", "build", "permits", "movein"]);
    expect(orderAfterMove(project, "build", "later")).toEqual(["orient", "design", "permits", "movein", "build"]);
    expect(orderAfterMove(project, "permits", "earlier")).toBeNull();
    expect(orderAfterMove(project, "design", "later")).toBeNull();
  });

  it("focus moves on to any camp still ahead, which comes to stand right after the last one that had it", async () => {
    const project = await load();
    expect(orderAfterFocus(project, "permits")).toEqual(["orient", "design", "permits", "build", "movein"]);
    expect(orderAfterFocus(project, "movein")).toEqual(["orient", "design", "movein", "permits", "build"]);
    // Never back, and never to the camp that has it.
    expect(orderAfterFocus(project, "orient")).toBeNull();
    expect(orderAfterFocus(project, "design")).toBeNull();
    expect(orderAfterFocus(project, "nowhere")).toBeNull();
  });
});

describe("putting the camps in a new order", () => {
  it("renames only the folders whose number changes, keeping the rest of each name", async () => {
    const project = await load();
    expect(planRenumbering(project, ["orient", "design", "permits", "build", "movein"])).toEqual({ renames: [], forks: [] });
    expect(planRenumbering(project, ["orient", "design", "movein", "permits", "build"]).renames).toEqual([
      { id: "permits", name: "3-permits" },
      { id: "build", name: "4-build" },
      { id: "movein", name: "2-move-in" },
    ]);
  });

  it("writes a fork again when the camp it names by number is renumbered, and not otherwise", async () => {
    const project = await load();
    // Build came out of design's side-quest; design keeps its number.
    expect(planRenumbering(project, ["orient", "design", "build", "permits", "movein"]).forks).toEqual([]);
    // Take orient away: design becomes camp 0, so build's fork must say so.
    expect(planRenumbering(project, ["design", "permits", "build", "movein"])).toEqual({
      renames: [
        { id: "design", name: "0-design" },
        { id: "permits", name: "1-permits" },
        { id: "build", name: "2-build" },
        { id: "movein", name: "3-move-in" },
      ],
      forks: [{ campId: "build", from: "0/side-2" }],
    });
  });

  it("numbers, names and references", async () => {
    const project = await load();
    expect(nextCampNumber(project)).toBe(5);
    expect(nextCampNumber({ camps: [] })).toBe(0);
    expect(nextSideQuestNumber(project.camps[1])).toBe(3);
    expect(nextSideQuestNumber(project.camps[2])).toBe(1);
    expect(sideQuestFolderName(3, "Crew & Trades")).toBe("side-3-crew-trades");
    expect(sideQuestFolderName(1, "…")).toBe("side-1-quest");
    expect(sideQuestRef({ camp: 2, sideQuest: 1 })).toBe("2/side-1");
  });
});

describe("forks and deleting", () => {
  it("a camp can be said to come out of another camp's side-quest that hasn't led anywhere else", async () => {
    const project = await load();
    // For move-in: roof led to build and soil to design, so only windows.
    expect(forkChoices(project, "movein").map((c) => c.sideQuest.id)).toEqual(["windows"]);
    // For build: its own source stays a choice.
    expect(forkChoices(project, "build").map((c) => c.sideQuest.id)).toEqual(["windows", "roof"]);
    // For design: not its own side-quests.
    expect(forkChoices(project, "design").map((c) => c.sideQuest.id)).toEqual(["soil"]);
    expect(forkOf(project, "build")?.id).toBe("roof");
    expect(forkOf(project, "permits")).toBeNull();
  });

  it("a side-quest with no cards can go; a camp only while still ahead and empty", async () => {
    const project = await load();
    const refusal = (id: string) => deleteRefusal(findPlace(project, id)!);
    expect(refusal("roof")).toBeNull();
    expect(refusal("windows")).toBe("Delete its cards first.");
    expect(refusal("movein")).toBeNull();
    expect(refusal("permits")).toBe("Delete its cards first.");
    expect(refusal("orient")).toBe("A camp that has had focus stays on the map.");
    expect(refusal("design")).toBe("A camp that has had focus stays on the map.");
  });
});

describe("addCamp and addSideQuest", () => {
  it("a new camp goes on the end of the path, still ahead, with its name written down", async () => {
    const result = await addCamp(PROJECT, "  Landscaping ");
    expect(result).toMatchObject({ ok: true });
    expect((await path()).at(-1)).toBe("5-landscaping upcoming");
    const made = (await load()).camps.at(-1)!;
    expect(made).toMatchObject({ id: (result as { placeId: string }).placeId, title: "Landscaping", start: null, end: null });
    expect(await addCamp(PROJECT, "  ")).toMatchObject({ ok: false, status: 400 });
  });

  it("a new side-quest is numbered after its camp's others", async () => {
    const result = await addSideQuest(PROJECT, "design", "Stairs");
    expect(folderNamed((result as { placeId: string }).placeId)).toBe("side-3-stairs");
    const first = await addSideQuest(PROJECT, "permits", "Fees");
    expect(folderNamed((first as { placeId: string }).placeId)).toBe("side-1-fees");
    expect((await load()).camps[1].sideQuests.map((q) => q.title)).toEqual(["Windows", "Roof", "Stairs"]);
    expect(await addSideQuest(PROJECT, "soil", "On a side-quest")).toMatchObject({ ok: false, status: 404 });
    expect(await addSideQuest(PROJECT, "design", "")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("editCamp", () => {
  it("renames the camp and its folder, and keeps its number, times and words", async () => {
    expect(await editCamp(PROJECT, "design", "Schematic Design", "soil")).toEqual({ ok: true });
    expect(folderNamed("design")).toBe("1-schematic-design");
    expect(meta("design-camp")).toEqual({ title: "Schematic Design", start: "2026-09-20T09:00:00.000Z", from: "0/side-1" });
    expect(stored("design-camp").content.endsWith("Drawing the house.\n")).toBe(true);
    expect((await load()).camps[1]).toMatchObject({ title: "Schematic Design", state: "focus", number: 1 });
  });

  it("says which side-quest it came out of, or that it came out of none", async () => {
    await editCamp(PROJECT, "movein", "Move in", "windows");
    expect(meta("movein-camp")).toEqual({ title: "Move in", from: "1/side-1" });
    expect((await load()).camps[1].sideQuests[0].ledTo).toBe("movein");

    await editCamp(PROJECT, "build", "Build", null);
    expect(meta("build-camp")).toEqual({ title: "Build" });
    expect((await load()).camps[1].sideQuests[1].ledTo).toBeNull();
  });

  it("wants a name, a camp of this project, and a side-quest that isn't its own", async () => {
    expect(await editCamp(PROJECT, "design", " ", null)).toMatchObject({ ok: false, status: 400 });
    expect(await editCamp(PROJECT, "soil", "A side-quest", null)).toMatchObject({ ok: false, status: 404 });
    expect(await editCamp(PROJECT, "design", "Design", "windows")).toMatchObject({ ok: false, status: 404 });
    expect(await editCamp(PROJECT, "design", "Design", "permits")).toMatchObject({ ok: false, status: 404 });
    expect(meta("design-camp").from).toBe("0/side-1");
  });
});

describe("moveCamp", () => {
  it("swaps two camps still ahead, renaming their folders", async () => {
    expect(await moveCamp(PROJECT, "build", "earlier")).toEqual({ ok: true });
    expect(await path()).toEqual(["0-orient reached", "1-design focus", "2-build upcoming", "3-permits upcoming", "4-move-in upcoming"]);
    // Build's fork names design, which didn't move.
    expect(meta("build-camp").from).toBe("1/side-2");
    expect((await load()).camps[1].sideQuests[1].ledTo).toBe("build");
  });

  it("refuses a camp that has had focus, and a move to before one", async () => {
    expect(await moveCamp(PROJECT, "design", "later")).toMatchObject({ ok: false, status: 409 });
    expect(await moveCamp(PROJECT, "permits", "earlier")).toMatchObject({ ok: false, status: 409 });
    expect(await moveCamp(PROJECT, "movein", "later")).toMatchObject({ ok: false, status: 409 });
    expect(await moveCamp(PROJECT, "nowhere", "later")).toMatchObject({ ok: false, status: 404 });
    expect(await path()).toEqual(["0-orient reached", "1-design focus", "2-permits upcoming", "3-build upcoming", "4-move-in upcoming"]);
  });
});

describe("moveFocus", () => {
  const now = new Date("2026-12-08T17:00:00.000Z");

  it("ends the camp that had focus and starts the new one, at the same moment", async () => {
    expect(await moveFocus(PROJECT, "permits", now)).toEqual({ ok: true });
    expect(meta("design-camp")).toMatchObject({ start: "2026-09-20T09:00:00.000Z", end: "2026-12-08T17:00:00.000Z" });
    expect(meta("permits-camp")).toEqual({ title: "Permits", start: "2026-12-08T17:00:00.000Z" });
    expect(await path()).toEqual(["0-orient reached", "1-design reached", "2-permits focus", "3-build upcoming", "4-move-in upcoming"]);
  });

  it("a camp further ahead comes to stand right after the one just finished", async () => {
    expect(await moveFocus(PROJECT, "movein", now)).toEqual({ ok: true });
    expect(await path()).toEqual(["0-orient reached", "1-design reached", "2-move-in focus", "3-permits upcoming", "4-build upcoming"]);
    // Nothing that names a camp by number went stale.
    const project = await load();
    expect(project.camps[1].sideQuests[1].ledTo).toBe("build");
    expect(project.camps[0].sideQuests[0].ledTo).toBe("design");
  });

  it("never goes back, and never to the camp that has it", async () => {
    expect(await moveFocus(PROJECT, "orient", now)).toMatchObject({ ok: false, status: 409 });
    expect(await moveFocus(PROJECT, "design", now)).toMatchObject({ ok: false, status: 409 });
    expect(await moveFocus(PROJECT, "soil", now)).toMatchObject({ ok: false, status: 404 });
    expect(meta("design-camp").end).toBeUndefined();
    expect(meta("orient-camp").end).toBe("2026-09-20T09:00:00.000Z");
  });

  it("a camp made by hand, with no camp.md, is given one when it takes focus", async () => {
    db.folders.push(folder("extra", "5-extra-works", "proj"));
    expect(await moveFocus(PROJECT, "extra", now)).toEqual({ ok: true });
    const made = db.files.find((f) => f.folder_id === "extra" && f.name === "camp.md")!;
    expect(parseYaml(splitFrontmatter(made.content).frontmatter!)).toEqual({ title: "Extra works", start: "2026-12-08T17:00:00.000Z" });
    expect((await path()).slice(0, 3)).toEqual(["0-orient reached", "1-design reached", "2-extra-works focus"]);
  });

  it("with no camp in focus, the new one just starts", async () => {
    stored("design-camp").content = campMd("Design", "start: 2026-09-20T09:00:00.000Z\nend: 2026-10-30T09:00:00.000Z\nfrom: 0/side-1\n");
    expect(await moveFocus(PROJECT, "build", now)).toEqual({ ok: true });
    expect(meta("design-camp").end).toBe("2026-10-30T09:00:00.000Z");
    expect(await path()).toEqual(["0-orient reached", "1-design reached", "2-build focus", "3-permits upcoming", "4-move-in upcoming"]);
  });
});

describe("editSideQuest", () => {
  it("renames the side-quest and its folder", async () => {
    expect(await editSideQuest(PROJECT, "roof", "Roof geometry", "design")).toEqual({ ok: true });
    expect(folderNamed("roof")).toBe("side-2-roof-geometry");
    expect(meta("roof-quest")).toEqual({ title: "Roof geometry" });
    // Still where it was, and still what build came out of.
    expect((await load()).camps[1].sideQuests[1]).toMatchObject({ id: "roof", ledTo: "build" });
  });

  it("moves it to another camp, numbered after that camp's own, and the camp it led to follows it", async () => {
    await addSideQuest(PROJECT, "permits", "Fees");
    expect(await editSideQuest(PROJECT, "roof", "Roof", "permits")).toEqual({ ok: true });
    expect(db.folders.find((f) => f._id === "roof")).toMatchObject({ parent_folder_id: "permits", name: "side-2-roof" });
    expect(meta("build-camp").from).toBe("2/side-2");
    const project = await load();
    expect(project.camps[1].sideQuests.map((q) => q.id)).toEqual(["windows"]);
    expect(project.camps[2].sideQuests.map((q) => q.title)).toEqual(["Fees", "Roof"]);
    expect(project.camps[2].sideQuests[1].ledTo).toBe("build");
  });

  it("wants a name, a side-quest and a camp of this project", async () => {
    expect(await editSideQuest(PROJECT, "roof", "", "design")).toMatchObject({ ok: false, status: 400 });
    expect(await editSideQuest(PROJECT, "design", "A camp", "design")).toMatchObject({ ok: false, status: 404 });
    expect(await editSideQuest(PROJECT, "roof", "Roof", "soil")).toMatchObject({ ok: false, status: 404 });
    expect(await editSideQuest(PROJECT, "roof", "Roof", "elsewhere")).toMatchObject({ ok: false, status: 404 });
    expect(db.folders.find((f) => f._id === "roof")).toMatchObject({ parent_folder_id: "design", name: "side-2-roof" });
  });
});

describe("deletePlace", () => {
  it("a side-quest with no cards goes, and the camp that came out of it no longer says so", async () => {
    expect(await deletePlace(PROJECT, "roof")).toEqual({ ok: true, campId: "design" });
    expect(db.folders.some((f) => f._id === "roof")).toBe(false);
    expect(db.files.some((f) => f._id === "roof-quest")).toBe(false);
    expect(meta("build-camp")).toEqual({ title: "Build" });
  });

  it("a camp still ahead and empty goes, and the camps after it close up", async () => {
    await moveCamp(PROJECT, "movein", "earlier");
    expect(await path()).toEqual(["0-orient reached", "1-design focus", "2-permits upcoming", "3-move-in upcoming", "4-build upcoming"]);
    expect(await deletePlace(PROJECT, "movein")).toEqual({ ok: true, campId: null });
    expect(await path()).toEqual(["0-orient reached", "1-design focus", "2-permits upcoming", "3-build upcoming"]);
    expect(db.files.some((f) => f._id === "movein-camp")).toBe(false);
  });

  it("refuses what still holds something, and a camp that has had focus", async () => {
    expect(await deletePlace(PROJECT, "windows")).toMatchObject({ ok: false, status: 409, error: "Delete its cards first." });
    expect(await deletePlace(PROJECT, "permits")).toMatchObject({ ok: false, status: 409 });
    expect(await deletePlace(PROJECT, "orient")).toMatchObject({ ok: false, status: 409 });
    expect(await deletePlace(PROJECT, "design")).toMatchObject({ ok: false, status: 409 });
    expect(await deletePlace(PROJECT, "backpack")).toMatchObject({ ok: false, status: 404 });
    expect(await deletePlace(PROJECT, "proj")).toMatchObject({ ok: false, status: 404 });
    expect(db.folders).toHaveLength(9);
  });
});

describe("reordering, the camp next in line, and phases", () => {
  it("camps still ahead may stand in any order among themselves; a camp that has had focus keeps its place", async () => {
    const project = await load();
    expect(canReorder(project, ["orient", "design", "movein", "permits", "build"])).toBe(true);
    expect(canReorder(project, ["orient", "movein", "design", "permits", "build"])).toBe(false);
    expect(canReorder(project, ["orient", "design", "movein", "permits"])).toBe(false);
    expect(canReorder(project, ["orient", "design", "movein", "movein", "build"])).toBe(false);
  });

  it("reorderCamps moves a camp any distance, renaming folders and keeping forks right", async () => {
    expect(await reorderCamps(PROJECT, ["orient", "design", "movein", "permits", "build"])).toEqual({ ok: true });
    expect(await path()).toEqual(["0-orient reached", "1-design focus", "2-move-in upcoming", "3-permits upcoming", "4-build upcoming"]);
    expect((await load()).camps[1].sideQuests[1].ledTo).toBe("build");
    expect(await reorderCamps(PROJECT, ["design", "orient", "movein", "permits", "build"])).toMatchObject({ ok: false, status: 409 });
  });

  it("the camp next in line is the one right after the last that has had focus, if it is still ahead", async () => {
    expect(nextCamp(await load())?.id).toBe("permits");
    stored("design-camp").content = campMd("Design", "start: 2026-09-20T09:00:00.000Z\nend: 2026-10-30T09:00:00.000Z\n");
    expect(nextCamp(await load())?.id).toBe("permits");
    expect(nextCamp({ camps: [] })).toBeNull();
  });

  it("a phase runs from the camp that starts it to the next one, so phases never interlace", async () => {
    expect(await setPhaseStart(PROJECT, "design", " Design ")).toEqual({ ok: true });
    expect(meta("design-camp")["phase-start"]).toBe("Design");
    expect(await setPhaseStart(PROJECT, "build", "Build out")).toEqual({ ok: true });
    expect((await addCamp(PROJECT, "Landscaping")).ok).toBe(true);
    const project = await load();
    expect(project.camps.map((c) => c.phase)).toEqual([null, "Design", "Design", "Build out", "Build out", "Build out"]);
    expect(phaseRuns(project).map((run) => [run.phase, run.camps.map((c) => c.title)])).toEqual([
      [null, ["Orient"]],
      ["Design", ["Design", "Permits"]],
      ["Build out", ["Build", "Move in", "Landscaping"]],
    ]);
  });

  it("a phase that starts where it moves to goes with its camp; two of one name are still two", async () => {
    await setPhaseStart(PROJECT, "permits", "Paperwork");
    await setPhaseStart(PROJECT, "movein", "Paperwork");
    expect(phaseRuns(await load()).map((run) => run.phase)).toEqual([null, "Paperwork", "Paperwork"]);
    await reorderCamps(PROJECT, ["orient", "design", "build", "permits", "movein"]);
    expect(phaseRuns(await load()).map((run) => [run.phase, run.camps.map((c) => c.title)])).toEqual([
      [null, ["Orient", "Design", "Build"]],
      ["Paperwork", ["Permits"]],
      ["Paperwork", ["Move in"]],
    ]);
  });

  it("a phase is renamed at its first camp, or removed there, its camps joining the phase before", async () => {
    await setPhaseStart(PROJECT, "design", "Design");
    await setPhaseStart(PROJECT, "build", "Build out");
    expect(await setPhaseStart(PROJECT, "build", "Construction")).toEqual({ ok: true });
    expect((await load()).camps.at(-1)!.phase).toBe("Construction");
    expect(await setPhaseStart(PROJECT, "build", "  ")).toEqual({ ok: true });
    expect(meta("build-camp")["phase-start"]).toBeUndefined();
    expect((await load()).camps.map((c) => c.phase)).toEqual([null, "Design", "Design", "Design", "Design"]);
    expect(await setPhaseStart(PROJECT, "roof", "Nope")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("what the page offers", () => {
  const inRouter = (element: ReactElement) => renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
  async function head(placeId: string, { canFocus = true } = {}) {
    const project = await load();
    return inRouter(<PlaceHeader project={project} place={findPlace(project, placeId)!} overline="" canFocus={canFocus} />);
  }
  const offered = (html: string) => [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);

  it("only the next camp offers the move focus button and clickable mark", async () => {
    const next = await head("permits");
    expect(offered(next)).toEqual(["Move focus here"]);
    expect(next).toContain("data-n03-focus-icon");
    const further = await head("build");
    expect(offered(further)).toEqual([]);
    expect(further).not.toContain("data-n03-focus-icon");
  });

  it("moving focus is not put forward to someone who isn't a Guide, nor on a camp that has had focus", async () => {
    const html = await head("permits", { canFocus: false });
    expect(offered(html)).toEqual([]);
    expect(html).not.toContain("data-n03-focus-icon");
    expect(offered(await head("design"))).toEqual([]);
    expect(offered(await head("orient"))).toEqual([]);
  });

  it("a side-quest's head has nothing to do; someone who only reads sees no tools", async () => {
    expect(offered(await head("roof"))).toEqual([]);
    expect(await head("permits", { canFocus: false })).not.toContain("data-n03-tools");
  });

  it("only places headings at phase starts and leaves adding camps to the planner", async () => {
    async function route() {
      return inRouter(<ProjectMap project={await load()} selectedId={null} campTo={(c) => `/p?camp=${c.id}`} sideQuestTo={(id) => `/p?quest=${id}`} />);
    }
    expect(await route()).not.toContain("data-n03-phase");
    await setPhaseStart(PROJECT, "permits", "Paperwork");
    await setPhaseStart(PROJECT, "movein", "Moving");
    const html = await route();
    expect(html).not.toContain("Add camp");
    expect(html.match(/data-n03-phase=/g)).toHaveLength(2);
    expect(html).toMatch(/data-camp="design".*<h2[^>]*>Paperwork<\/h2>.*data-camp="permits".*data-camp="build".*<h2[^>]*>Moving<\/h2>.*data-camp="movein"/);
  });
});

describe("the planner route", () => {
  const camps = [
    { id: "a", title: "First", phaseStart: null, sideQuests: [] },
    { id: "b", title: "Second", phaseStart: "Build", sideQuests: [{ id: "q", title: "Branch" }] },
  ];
  function render(previewIds?: Set<string>) {
    return renderToStaticMarkup(
      <RouteRail camps={camps} stateOf={(id) => id === "a" ? "focus" : "upcoming"} selectedId="q" onSelect={vi.fn()} previewIds={previewIds}>
        <button type="button">Sketch</button>
      </RouteRail>,
    );
  }

  it("uses buttons, keeps focus separate from the selected quest and puts actions last", () => {
    const html = render();
    expect(html).not.toContain("disabled");
    expect(html).not.toContain("href=");
    expect(html).toMatch(/data-camp="a".*>Here<.*aria-current="true"[^>]*data-side-quest="q".*>Sketch<\/button><\/nav>/);
    expect(html.match(/aria-current=/g)).toHaveLength(1);
  });

  it("disables every place even for an empty preview, marking only new camps and their branches", () => {
    const empty = render(new Set());
    expect(empty.match(/disabled=""/g)).toHaveLength(3);
    expect(empty).not.toContain("aria-current");
    expect(empty).not.toContain("data-preview");
    const html = render(new Set(["b"]));
    expect(html.match(/disabled=""/g)).toHaveLength(3);
    expect(html.match(/data-preview="true"/g)).toHaveLength(1);
    expect(html).toMatch(/>Here<.*data-preview="true".*>Build<.*>Second<.*>New<.*data-side-quest="q".*>Branch</);
  });
});
