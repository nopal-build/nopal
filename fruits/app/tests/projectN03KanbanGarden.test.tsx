/**
 * A `project-n03` project's Kanban Garden: where a board may be made and
 * that a project has one (`validateFolderTypeForParent`), adding it
 * (`addKanbanGarden`), finding it when the project is read
 * (`loadProjectN03`, `findKanbanGarden`), its place in the backpack
 * (`Backpack.tsx`), and what its page reads of it (`listBoardColumns`,
 * `listPhaseCards`; the board as drawn is `kanbanBoard.test.tsx`'s).
 * The database is a small one kept here, as in `projectN03Cards.test.tsx`.
 * That adding it is a Guide's is the routes' to check (the project's page,
 * `api.vault.folders.tsx`), and a running app's to show.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { VaultFolder } from "robustness-core/data/vault.types";

type File = { _id: string; name: string; folder_id: string; content: string };
const db: { folders: VaultFolder[]; files: File[] } = { folders: [], files: [] };
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });

// The reads the Vault's own functions make (`listFolderChildren`,
// `getFolderById`) and the two `loadProjectN03` makes.
vi.mock("robustness-core/data/generic.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/generic.server")>();
  return {
    ...actual,
    query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[]; folderId?: string; rid?: { id: unknown } }) => {
      // A folder's listing comes back in name order (`ORDER BY name ASC`).
      const listed = <T extends { name: string }>(found: T[]) => (params.folderId ? [...found].sort((a, b) => a.name.localeCompare(b.name)) : found);
      if (sql.includes("FROM vault_folders")) {
        if (params.rid) return [db.folders.filter((f) => f._id === params.rid!.id).map((f) => raw("vault_folders", f))];
        const parents = params.parentIds ?? [params.folderId!];
        return [listed(db.folders.filter((f) => parents.includes(f.parent_folder_id ?? ""))).map((f) => raw("vault_folders", f))];
      }
      if (sql.includes("FROM file_refs")) {
        if (params.rid) return [db.files.filter((f) => f._id === params.rid!.id).map((f) => raw("file_refs", f))];
        const folders = params.folderIds ?? [params.folderId!];
        return [listed(db.files.filter((f) => folders.includes(f.folder_id))).map((f) => raw("file_refs", f))];
      }
      throw new Error(`unexpected query: ${sql}`);
    }),
  };
});
const createVaultFolder = vi.fn(async (data: { id?: string; name: string; parent_folder_id: string; folder_type?: string }) => {
  const made = folder(data.id ?? `made-${db.folders.length}`, data.name, data.parent_folder_id, {
    folder_type: data.folder_type as VaultFolder["folder_type"],
    is_folder_type_root: !!data.folder_type,
  });
  db.folders.push(made);
  return made;
});
vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  return { ...actual, createVaultFolder };
});

const { validateFolderTypeForParent } = await import("robustness-core/data/vault.server");
const { addKanbanGarden, findKanbanGarden, loadProjectN03 } = await import("robustness-core/data/projectN03.server");
const { listBoardColumns, listBoardPhases, listPhaseCards } = await import("robustness-core/data/guideProjectsBoard.server");
const { KANBAN_GARDEN_FOLDER } = await import("robustness-core/data/projectN03");
const { Backpack, BackpackToolEntry } = await import("../components/project-n03/Backpack");


function folder(_id: string, name: string, parent_folder_id: string | null, over: Partial<VaultFolder> = {}): VaultFolder {
  return {
    _id,
    human_id: "guide1",
    name,
    parent_folder_id,
    shared_with: [],
    vault_root_key: "projects",
    folder_type: "project-n03",
    is_folder_type_root: false,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-01T00:00:00.000Z",
    ...over,
  } as VaultFolder;
}
const board = (_id: string, name: string, parentId: string, over: Partial<VaultFolder> = {}) =>
  folder(_id, name, parentId, { folder_type: "kanban-garden", is_folder_type_root: true, ...over });
const PROJECT = folder("proj", "Hillside House", "projects-root", { is_folder_type_root: true });
const N02_PROJECT = folder("n02", "Coronado", "projects-root", { folder_type: "project-n02", is_folder_type_root: true });
const count = (html: string, pattern: RegExp) => (html.match(pattern) ?? []).length;

beforeEach(() => {
  createVaultFolder.mockClear();
  db.folders = [PROJECT, N02_PROJECT, folder("orient", "0-orient", "proj")];
  db.files = [
    { _id: "orient-camp", name: "camp.md", folder_id: "orient", content: "---\ntitle: Orient\nstart: 2026-12-01T09:00:00.000Z\n---\n" },
    { _id: "c0", name: "project-card-0.md", folder_id: "orient", content: "First notes.\n" },
  ];
});

describe("where a Kanban Garden may be made", () => {
  it("a project-n03 project takes one, and only one, whatever the first is called", async () => {
    expect(await validateFolderTypeForParent(PROJECT, "kanban-garden", "Human")).toBeNull();
    db.folders.push(board("garden", "roadmap", "proj"));
    expect(await validateFolderTypeForParent(PROJECT, "kanban-garden", "Human")).toBe("This project already has a Kanban Garden");
  });

  it("a folder inside a board is not a second board, and a plain folder is not a first", async () => {
    db.folders.push(folder("bp", "_backpack", "proj"));
    expect(await validateFolderTypeForParent(PROJECT, "kanban-garden", "Human")).toBeNull();
  });

  it("the project itself takes it, not a camp inside it", async () => {
    expect(await validateFolderTypeForParent(db.folders.find((f) => f._id === "orient")!, "kanban-garden", "Human")).toMatch(/can only be created/);
  });

  it("everywhere else a parent still takes any number of boards", async () => {
    db.folders.push(board("one", "roadmap", "n02"), board("two", "ideas", "n02"));
    expect(await validateFolderTypeForParent(N02_PROJECT, "kanban-garden", "Human")).toBeNull();
  });
});

describe("addKanbanGarden", () => {
  it("makes the board in a folder of its own in the project, with an id worked out from the project", async () => {
    const result = await addKanbanGarden(PROJECT, "Human");
    expect(result).toEqual({ ok: true, folderId: `guide1_proj_${KANBAN_GARDEN_FOLDER}` });
    expect(createVaultFolder).toHaveBeenCalledTimes(1);
    expect(createVaultFolder).toHaveBeenCalledWith({
      human_id: "guide1",
      name: "kanban-garden",
      parent_folder_id: "proj",
      folder_type: "kanban-garden",
      id: "guide1_proj_kanban-garden",
    });
  });

  it("a project that has one is refused another, and nothing is made", async () => {
    expect(await addKanbanGarden(PROJECT, "Human")).toMatchObject({ ok: true });
    expect(await addKanbanGarden(PROJECT, "Human")).toEqual({ ok: false, status: 409, error: "This project already has a Kanban Garden" });
    expect(createVaultFolder).toHaveBeenCalledTimes(1);
  });

  it("one renamed in the Vault is still the project's one", async () => {
    db.folders.push(board("garden", "roadmap", "proj"));
    expect(await addKanbanGarden(PROJECT, "Human")).toMatchObject({ ok: false, status: 409 });
    expect(createVaultFolder).not.toHaveBeenCalled();
  });

  it("a plain folder already called that is in the way", async () => {
    db.folders.push(folder("plain", "Kanban-Garden", "proj"));
    const result = await addKanbanGarden(PROJECT, "Human");
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(result.ok ? "" : result.error).toContain("already has a folder called kanban-garden");
    expect(createVaultFolder).not.toHaveBeenCalled();
  });
});

describe("reading a project that has a Kanban Garden", () => {
  it("the board comes back beside the path, and is not on it", async () => {
    db.folders.push(board("garden", "kanban-garden", "proj"));
    const { project, kanbanGarden } = await loadProjectN03(PROJECT);
    expect(kanbanGarden?._id).toBe("garden");
    expect(project.camps.map((c) => c.folderName)).toEqual(["0-orient"]);
  });

  it("its columns and cards are not read, even ones named like a camp's", async () => {
    db.folders.push(board("garden", "1-roadmap", "proj"), folder("doing", "side-1-doing", "garden", { folder_type: "kanban-garden" }));
    db.files.push(
      { _id: "board-readme", name: "camp.md", folder_id: "garden", content: "---\ntitle: Not a camp\n---\n" },
      { _id: "board-card", name: "project-card-9.md", folder_id: "doing", content: "A board's card.\n" },
    );
    const { project, content, kanbanGarden } = await loadProjectN03(PROJECT);
    expect(kanbanGarden?._id).toBe("garden");
    expect(project.camps.map((c) => c.folderName)).toEqual(["0-orient"]);
    expect([...content.keys()].sort()).toEqual(["c0", "orient-camp"]);
  });

  it("a project with none has none; if the files say more than one, it is the first made", async () => {
    expect((await loadProjectN03(PROJECT)).kanbanGarden).toBeNull();
    expect(await findKanbanGarden(PROJECT)).toBeNull();
    db.folders.push(
      board("later", "a-later-one", "proj", { created_at: "2026-12-09T00:00:00.000Z" }),
      board("first", "the-first", "proj", { created_at: "2026-12-02T00:00:00.000Z" }),
    );
    expect((await loadProjectN03(PROJECT)).kanbanGarden?._id).toBe("first");
    // The board's own page finds the same one, without reading the path.
    expect((await findKanbanGarden(PROJECT))?._id).toBe("first");
  });
});

describe("what the board's page reads", () => {
  const GARDEN = board("garden", "kanban-garden", "proj");
  const column = (id: string, name: string) => folder(id, name, "garden", { folder_type: "kanban-garden" });
  const names = (columns: { name: string; type: string }[]) => columns.map((c) => `${c.name} ${c.type}`);

  beforeEach(() => {
    db.folders.push(GARDEN, column("doing", "doing"), column("todo", "To do"), column("done", "done"), column("ideas", "ideas"));
  });

  it("a board with no README shows every column, in name order, each an ordinary one", async () => {
    expect(names(await listBoardColumns(GARDEN))).toEqual(["doing normal", "done normal", "ideas normal", "To do normal"]);
    // None of them is a phase: nothing has said so.
    expect(await listBoardPhases(GARDEN)).toEqual([]);
  });

  it("the README's phases come first, in its order and by its names, then the columns it doesn't name", async () => {
    db.files.push({
      _id: "garden-readme",
      name: "README.md",
      folder_id: "garden",
      content: "---\nphases:\n  - name: To Do\n    type: start\n  - name: Doing\n  - name: Gone\n  - name: Done\n    type: end\n---\n",
    });
    const columns = await listBoardColumns(GARDEN);
    expect(names(columns)).toEqual(["To Do start", "Doing normal", "Done end", "ideas normal"]);
    expect(columns.map((c) => c.folder._id)).toEqual(["todo", "doing", "done", "ideas"]);
    // A phase is still only what the README declares and a folder backs.
    expect(names(await listBoardPhases(GARDEN))).toEqual(["To Do start", "Doing normal", "Done end"]);
  });

  it("a column's cards are its markdown files: a plain one goes by its file's name, one with a title by that; a README is not a card", async () => {
    db.files.push(
      { _id: "k1", name: "Pick the windows.md", folder_id: "doing", content: "Three quotes so far.\n" },
      { _id: "k2", name: "roof.md", folder_id: "doing", content: "---\ntitle: Decide on the roof\n---\n" },
      { _id: "k3", name: "README.md", folder_id: "doing", content: "What is being done.\n" },
    );
    const [doing] = await listBoardColumns(GARDEN);
    const cards = await listPhaseCards(doing);
    expect(cards.map((c) => [c.file._id, c.title])).toEqual([
      ["k1", "Pick the windows"],
      ["k2", "Decide on the roof"],
    ]);
    // No project behind a project's own card, and no guide or target.
    expect(cards.every((c) => c.projectFolderId === null && c.guideHumanId === null && c.targetFinish === null)).toBe(true);
  });

  it("a card is archived by `archived: true` in its front matter, and by nothing else", async () => {
    db.files.push(
      { _id: "a1", name: "a-put-away.md", folder_id: "doing", content: "---\narchived: true\n---\nOld.\n" },
      { _id: "a2", name: "b-said-otherwise.md", folder_id: "doing", content: "---\narchived: false\n---\n" },
      { _id: "a3", name: "c-not-a-flag.md", folder_id: "doing", content: '---\narchived: "yes"\n---\n' },
      { _id: "a4", name: "d-plain.md", folder_id: "doing", content: "Says nothing.\n" },
    );
    const [doing] = await listBoardColumns(GARDEN);
    expect((await listPhaseCards(doing)).map((c) => [c.file._id, c.archived])).toEqual([
      ["a1", true],
      ["a2", false],
      ["a3", false],
      ["a4", false],
    ]);
  });
});

describe("the Kanban Garden in the backpack", () => {
  const render = (props: Parameters<typeof Backpack>[0]) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <Backpack {...props} />
      </MemoryRouter>,
    );
  // As the page hands it over (`project-n03.$folderId.tsx`): a link for
  // everyone once the project has it, the way to add it for a Guide
  // while it hasn't, and neither for anyone else.
  const link = { key: "garden", name: "Kanban Garden", to: "/project-n03/proj/garden" };
  const add = { key: "garden", name: "Kanban Garden", add: { label: "Add a Kanban Garden", busyLabel: "Adding…", onAdd: () => {}, busy: false, error: null as string | null } };
  const neither = { key: "garden", name: "Kanban Garden" };

  it("the small box links directly to the board for everyone", () => {
    const html = render({ tools: [link] });
    expect(html).toMatch(/<a[^>]*data-n03-backpack-tool="garden"[^>]*href="\/project-n03\/proj\/garden"/);
    expect(html).toContain("Kanban Garden");
    expect(html).toContain('data-n03-backpack="small"');
    expect(count(html, /<a /g)).toBe(1);
  });

  it("opened, the link is at the top, and nothing offers to add another", () => {
    const html = render({ tools: [link], defaultOpen: true });
    expect(count(html, /data-n03-backpack-tool="garden" data-n03-backpack-way="link"/g)).toBe(1);
    expect(html).toContain('href="/project-n03/proj/garden"');
    expect(html).not.toContain("Nothing packed yet.");
    expect(html).not.toContain("Add a Kanban Garden");
  });

  it("a Guide setting up a project with none adds it from the opened box; the small box has no row for it yet", () => {
    const opened = render({ tools: [add], defaultOpen: true });
    expect(opened).toMatch(/data-n03-backpack-tool="garden" data-n03-backpack-way="add"><button[^>]*>Add a Kanban Garden<\/button>/);
    expect(opened).not.toContain("<a ");
    expect(render({ tools: [add] })).not.toContain("data-n03-backpack-tool");
  });

  it("adding is never drawn for someone who isn't handed it, and a project with neither has no place for it", () => {
    for (const defaultOpen of [true, false]) {
      expect(render({ tools: [neither], defaultOpen })).not.toContain("data-n03-backpack-tool");
      expect(render({ tools: [], defaultOpen })).not.toContain("data-n03-backpack-tool");
    }
    // The page hands the way to add to a Guide alone, and only with no board.
    const page = readFileSync(path.join(here, "../routes/project-n03.$folderId.tsx"), "utf8");
    expect(page).toContain("canAddKanbanGarden: role.guiding && !kanbanGarden,");
    expect(page).toContain('if (!role.guiding) throw data("Forbidden", { status: 403 });');
  });

  it("while it is being added the button waits, and a refusal is said beside it", () => {
    const busy = renderToStaticMarkup(<BackpackToolEntry tool={{ ...add, add: { ...add.add, busy: true } }} />);
    expect(busy).toMatch(/<button[^>]*disabled=""[^>]*>Adding…<\/button>/);
    const refused = renderToStaticMarkup(<BackpackToolEntry tool={{ ...add, add: { ...add.add, error: "This project already has a Kanban Garden" } }} />);
    expect(refused).toMatch(/role="alert"[^>]*>This project already has a Kanban Garden</);
  });

  it("its way back is to the place that was left, named, or to the project when none was", () => {
    const board = readFileSync(path.join(here, "../routes/project-n03.$folderId_.garden.tsx"), "utf8");
    expect(board).toContain('const left = findPlace(map, quest ?? asked.get("camp") ?? "");');
    expect(board).toContain("to={back ? `${projectN03Path(project.id)}?${back.query}` : projectN03Path(project.id)}");
    expect(board).toContain("← {back?.title || project.name}");
  });
});
