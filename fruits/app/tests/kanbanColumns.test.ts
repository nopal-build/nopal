/**
 * Changing a `kanban-garden` board's columns (`addBoardColumn`,
 * `renameBoardColumn`, `moveBoardColumn`, which is the Done column,
 * `setBoardDoneColumn`, and starting from a preset, `applyBoardPreset`,
 * in `guideProjectsBoard.server.ts`), who may
 * (`canEditBoardColumns`,
 * `data/kanbanBoard.server.ts`), and where the setup page leads back to
 * (`boardPage`). The database is a small one kept here,
 * as in `projectN03KanbanGarden.test.tsx`: the Vault's reads go to it and
 * its writes are stubbed over it; the rules are what is under test. The
 * setup as drawn is `kanbanSetup.test.tsx`'s, and the routes' refusals a
 * running app's to show.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import type { VaultFolder } from "robustness-core/data/vault.types";

type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[] };
const db: { folders: VaultFolder[]; files: File[] } = { folders: [], files: [] };
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });
const NOW = new Date().toISOString();

vi.mock("robustness-core/data/generic.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/generic.server")>();
  return {
    ...actual,
    query: vi.fn(async (sql: string, params: { folderId?: string; rid?: { id: unknown } }) => {
      const table = sql.includes("FROM vault_folders") ? "vault_folders" : sql.includes("FROM file_refs") ? "file_refs" : null;
      if (!table) throw new Error(`unexpected query: ${sql}`);
      const rows: { _id: string; name: string }[] = table === "vault_folders" ? db.folders : db.files;
      if (params.rid) return [rows.filter((r) => r._id === params.rid!.id).map((r) => raw(table, r))];
      // A folder's listing, in name order (`ORDER BY name ASC`).
      const inFolder = table === "vault_folders" ? db.folders.filter((f) => f.parent_folder_id === params.folderId) : db.files.filter((f) => f.folder_id === params.folderId);
      return [[...inFolder].sort((a, b) => a.name.localeCompare(b.name)).map((r) => raw(table, r))];
    }),
  };
});
const createVaultFolder = vi.fn(async (data: { name: string; parent_folder_id: string; human_id: string }) => {
  const made = folder(`made-${db.folders.length}`, data.name, data.parent_folder_id);
  db.folders.push(made);
  return made;
});
const updateVaultFolder = vi.fn(async (id: string, updates: { name?: string }) => {
  const found = db.folders.find((f) => f._id === id);
  if (found && updates.name !== undefined) found.name = updates.name;
  return found;
});
const createFileRef = vi.fn(async (data: { name: string; content: string; folder_id: string }) => {
  const made = { _id: `file-${db.files.length}`, name: data.name, content: data.content, folder_id: data.folder_id, updated_at: NOW, md_versions: [] };
  db.files.push(made);
  return made;
});
const updateFileRef = vi.fn(async (id: string, updates: Partial<File>) => {
  const found = db.files.find((f) => f._id === id);
  if (found) Object.assign(found, updates);
  return found;
});
const deleteVaultFolderCascade = vi.fn(async (id: string) => {
  db.folders = db.folders.filter((f) => f._id !== id && f.parent_folder_id !== id);
  db.files = db.files.filter((f) => f.folder_id !== id);
});
vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  return { ...actual, createVaultFolder, updateVaultFolder, createFileRef, updateFileRef, deleteVaultFolderCascade };
});
const recomputeProjectStatus = vi.fn(async (_project: VaultFolder) => {});
vi.mock("robustness-core/data/projectStatus.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/projectStatus.server")>();
  return { ...actual, recomputeProjectStatus };
});
// A card's `project:` is a path; here the last part of it is the project's id.
vi.mock("robustness-core/data/fileReferences.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/fileReferences.server")>();
  return { ...actual, resolveVaultPath: vi.fn(async (_humanId: string, path: string) => ({ type: "folder", id: path.split("/").pop() })) };
});
const getOrganization = vi.fn();
vi.mock("robustness-core/data/organizations.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/organizations.server")>();
  return { ...actual, getOrganization };
});
const sharing = { findOwningProjectFolder: vi.fn(), getProjectRole: vi.fn(), canActAsProjectOwner: vi.fn() };
vi.mock("robustness-core/data/projectSharing.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/projectSharing.server")>();
  return { ...actual, ...sharing };
});

const {
  addBoardColumn,
  applyBoardPreset,
  columnsHoldNothing,
  listBoardColumns,
  listBoardPhases,
  moveBoardColumn,
  renameBoardColumn,
  setBoardDoneColumn,
  withBoardPhases,
} = await import("robustness-core/data/guideProjectsBoard.server");
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const { boardPage, canEditBoardColumns } = await import("../data/kanbanBoard.server");

function folder(_id: string, name: string, parent_folder_id: string | null, over: Partial<VaultFolder> = {}): VaultFolder {
  return {
    _id,
    human_id: "guide1",
    name,
    parent_folder_id,
    shared_with: [],
    vault_root_key: "projects",
    folder_type: "kanban-garden",
    is_folder_type_root: false,
    created_at: NOW,
    updated_at: NOW,
    ...over,
  } as VaultFolder;
}
const BOARD = folder("board", "kanban-garden", "proj", { is_folder_type_root: true });
const README = `---
title: Projects
phases:
  - name: Seed
    type: start
  - name: Gone
  - name: Done
    type: end
    colour: green
---

# Projects

What each phase is for.
`;
const readme = () => db.files.find((f) => f.folder_id === "board" && f.name === "README.md");
const fields = () => parseYaml(splitFrontmatter(readme()!.content).frontmatter!) as { title?: string; phases: Record<string, unknown>[] };
const declared = () => fields().phases.map((p) => p.name);
/** The board as its page lists it. */
const shown = async () => (await listBoardColumns(BOARD)).map((c) => (c.type === "normal" ? c.name : `${c.name} (${c.type})`));
const folderNamed = (id: string) => db.folders.find((f) => f._id === id)?.name;
/** A board with a README: Seed (its folder is `seed`), a phase with no
 * folder, Done, and a column the README doesn't name. */
function declaredBoard() {
  db.folders.push(folder("seed", "seed", "board"), folder("done", "Done", "board"), folder("extra", "extra", "board"));
  db.files.push({ _id: "readme", name: "README.md", folder_id: "board", content: README, updated_at: NOW, md_versions: [] });
}

beforeEach(() => {
  vi.clearAllMocks();
  db.folders = [BOARD, folder("elsewhere", "Elsewhere", "another-board")];
  db.files = [];
});

describe("adding a column", () => {
  it("a board with nothing on it gets the column's folder, and a README that names it", async () => {
    const result = await addBoardColumn(BOARD, "  To do ");
    expect(result).toMatchObject({ ok: true });
    expect(createVaultFolder).toHaveBeenCalledWith({ human_id: "guide1", name: "To do", parent_folder_id: "board" });
    expect(fields().phases).toEqual([{ name: "To do" }]);
    expect(await shown()).toEqual(["To do"]);
  });

  it("goes at the end, after columns no README has named, which are named now, where the page had them", async () => {
    db.folders.push(folder("ideas", "ideas", "board"), folder("doing", "doing", "board"));
    expect(await shown()).toEqual(["doing", "ideas"]);
    expect(await addBoardColumn(BOARD, "Review")).toMatchObject({ ok: true });
    expect(declared()).toEqual(["doing", "ideas", "Review"]);
    expect(await shown()).toEqual(["doing", "ideas", "Review"]);
  });

  it("keeps the rest of the README: its other fields, its text, each phase's type and whatever else is written on one", async () => {
    declaredBoard();
    expect(await addBoardColumn(BOARD, "Review")).toMatchObject({ ok: true });
    expect(fields().title).toBe("Projects");
    expect(splitFrontmatter(readme()!.content).body).toBe("\n# Projects\n\nWhat each phase is for.\n");
    expect(fields().phases).toEqual([
      { name: "Seed", type: "start" },
      // Declared with no folder: kept as written, in its place.
      { name: "Gone" },
      { name: "Done", type: "end", colour: "green" },
      { name: "extra" },
      { name: "Review" },
    ]);
    expect(await shown()).toEqual(["Seed (start)", "Done (end)", "extra", "Review"]);
  });

  it("wants a name, with no / in it, that nothing on the board already goes by", async () => {
    declaredBoard();
    for (const name of ["", "   "]) expect(await addBoardColumn(BOARD, name)).toMatchObject({ ok: false, status: 400 });
    expect(await addBoardColumn(BOARD, "now/later")).toMatchObject({ ok: false, status: 400 });
    // A phase's name, a folder's name, and a phase declared with no folder: whatever the case.
    for (const name of ["SEED", "done", "Extra", "gone"]) expect(await addBoardColumn(BOARD, name)).toMatchObject({ ok: false, status: 409 });
    expect(createVaultFolder).not.toHaveBeenCalled();
    expect(readme()!.content).toBe(README);
  });
});

describe("renaming a column", () => {
  beforeEach(declaredBoard);

  it("renames its folder and its phase, and keeps its type and its place", async () => {
    expect(await renameBoardColumn(BOARD, "seed", "Start here")).toEqual({ ok: true });
    expect(folderNamed("seed")).toBe("Start here");
    expect(fields().phases[0]).toEqual({ name: "Start here", type: "start" });
    expect(await shown()).toEqual(["Start here (start)", "Done (end)", "extra"]);
  });

  it("a column the README didn't name is named by it from then on", async () => {
    expect(await renameBoardColumn(BOARD, "extra", "Backlog")).toEqual({ ok: true });
    expect(folderNamed("extra")).toBe("Backlog");
    expect(declared()).toEqual(["Seed", "Gone", "Done", "Backlog"]);
  });

  it("the name it has writes nothing; the same name written another way changes the phase and leaves a folder already called that", async () => {
    expect(await renameBoardColumn(BOARD, "seed", "Seed")).toEqual({ ok: true });
    expect(updateFileRef).not.toHaveBeenCalled();
    expect(await renameBoardColumn(BOARD, "seed", "seed")).toEqual({ ok: true });
    expect(updateVaultFolder).not.toHaveBeenCalled();
    expect(fields().phases[0]).toEqual({ name: "seed", type: "start" });
  });

  it("is refused a name another column has, or no name, and a column that isn't on this board", async () => {
    expect(await renameBoardColumn(BOARD, "seed", "done")).toMatchObject({ ok: false, status: 409 });
    expect(await renameBoardColumn(BOARD, "seed", "Gone")).toMatchObject({ ok: false, status: 409 });
    expect(await renameBoardColumn(BOARD, "seed", " ")).toMatchObject({ ok: false, status: 400 });
    expect(await renameBoardColumn(BOARD, "elsewhere", "Mine now")).toMatchObject({ ok: false, status: 404 });
    expect(await renameBoardColumn(BOARD, "nothing", "Mine now")).toMatchObject({ ok: false, status: 404 });
    expect(updateVaultFolder).not.toHaveBeenCalled();
    expect(readme()!.content).toBe(README);
  });
});

describe("moving a column", () => {
  beforeEach(declaredBoard);

  it("goes past the column beside it, one place, and a phase with no folder stays where it was written", async () => {
    expect(await moveBoardColumn(BOARD, "done", "earlier")).toEqual({ ok: true });
    expect(await shown()).toEqual(["Done (end)", "Seed (start)", "extra"]);
    expect(declared()).toEqual(["Done", "Gone", "Seed", "extra"]);
    expect(await moveBoardColumn(BOARD, "done", "later")).toEqual({ ok: true });
    expect(await shown()).toEqual(["Seed (start)", "Done (end)", "extra"]);
  });

  it("a column the README didn't name moves like any other, and is named by it from then on", async () => {
    expect(await moveBoardColumn(BOARD, "extra", "earlier")).toEqual({ ok: true });
    expect(await shown()).toEqual(["Seed (start)", "extra", "Done (end)"]);
    expect(declared()).toEqual(["Seed", "Gone", "extra", "Done"]);
  });

  it("the first has nowhere earlier to go, the last nowhere later, and a column not on this board doesn't move", async () => {
    expect(await moveBoardColumn(BOARD, "seed", "earlier")).toMatchObject({ ok: false, status: 409 });
    expect(await moveBoardColumn(BOARD, "extra", "later")).toMatchObject({ ok: false, status: 409 });
    expect(await moveBoardColumn(BOARD, "elsewhere", "later")).toMatchObject({ ok: false, status: 404 });
    expect(readme()!.content).toBe(README);
  });

  it("no folder moves, and what is a phase is still what the README declares and a folder backs", async () => {
    await moveBoardColumn(BOARD, "done", "earlier");
    expect(updateVaultFolder).not.toHaveBeenCalled();
    expect(createVaultFolder).not.toHaveBeenCalled();
    expect((await listBoardPhases(BOARD)).map((p) => `${p.name} ${p.type}`)).toEqual(["Done end", "Seed start", "extra normal"]);
  });
});

describe("choosing the Done column", () => {
  beforeEach(declaredBoard);

  it("the column chosen is the one marked end, and the one that was is an ordinary column, keeping what else is written on it", async () => {
    expect(await setBoardDoneColumn(BOARD, "extra")).toEqual({ ok: true });
    expect(fields().phases).toEqual([{ name: "Seed", type: "start" }, { name: "Gone" }, { name: "Done", colour: "green" }, { name: "extra", type: "end" }]);
    expect(await shown()).toEqual(["Seed (start)", "Done", "extra (end)"]);
    // Nothing else of the README moves.
    expect(fields().title).toBe("Projects");
    expect(splitFrontmatter(readme()!.content).body).toBe("\n# Projects\n\nWhat each phase is for.\n");
  });

  it("a board has one: the column where things start, chosen, is where they end instead", async () => {
    expect(await setBoardDoneColumn(BOARD, "seed")).toEqual({ ok: true });
    expect(await shown()).toEqual(["Seed (end)", "Done", "extra"]);
  });

  it("none can be chosen, and then nothing on the board is done", async () => {
    expect(await setBoardDoneColumn(BOARD, null)).toEqual({ ok: true });
    expect(await shown()).toEqual(["Seed (start)", "Done", "extra"]);
    expect((await listBoardPhases(BOARD)).some((p) => p.type === "end")).toBe(false);
  });

  it("a phase marked end that has no folder gives the mark up too", async () => {
    readme()!.content = README.replace("  - name: Gone\n", "  - name: Gone\n    type: end\n");
    expect(await setBoardDoneColumn(BOARD, "done")).toEqual({ ok: true });
    expect(fields().phases).toEqual([{ name: "Seed", type: "start" }, { name: "Gone" }, { name: "Done", type: "end", colour: "green" }, { name: "extra" }]);
  });

  it("the column that already is writes nothing, and a column that isn't on this board is not chosen", async () => {
    expect(await setBoardDoneColumn(BOARD, "done")).toEqual({ ok: true });
    expect(await setBoardDoneColumn(BOARD, "elsewhere")).toMatchObject({ ok: false, status: 404 });
    expect(await setBoardDoneColumn(BOARD, "")).toMatchObject({ ok: false, status: 404 });
    expect(updateFileRef).not.toHaveBeenCalled();
    expect(readme()!.content).toBe(README);
  });

  describe("on the Organization's Projects board, where a project is done by where its card sits", () => {
    const card = (id: string, column: string, project: string): File => ({
      _id: id,
      name: `${project}.md`,
      folder_id: column,
      content: `---\ntitle: ${project}\nproject: /guide1:projects/${project}\n---\n`,
      updated_at: NOW,
      md_versions: [],
    });
    const projects = () => recomputeProjectStatus.mock.calls.map(([project]) => project._id).sort();
    const withCards = (board: VaultFolder) => {
      for (const column of db.folders.filter((f) => f.parent_folder_id === "board")) column.vault_root_key = board.vault_root_key;
      for (const name of ["alpha", "beta", "gamma", "delta"]) db.folders.push(folder(name, name, "projects-root", { folder_type: "project-n02", is_folder_type_root: true }));
      db.files.push(card("k1", "seed", "alpha"), card("k2", "done", "beta"), card("k3", "done", "gamma"), card("k4", "extra", "delta"));
      // A card that points at nothing has no project to work out.
      db.files.push({ _id: "k5", name: "note.md", folder_id: "extra", content: "A note.\n", updated_at: NOW, md_versions: [] });
    };

    it("the projects in the column that stopped being Done, and in the one that became it, have their status worked out again", async () => {
      const orgBoard = { ...BOARD, vault_root_key: "org" } as VaultFolder;
      withCards(orgBoard);
      expect(await setBoardDoneColumn(orgBoard, "extra")).toEqual({ ok: true });
      // beta and gamma were done; delta is now. alpha's column didn't change.
      expect(projects()).toEqual(["beta", "delta", "gamma"]);
    });

    it("choosing none works out again the ones that were done; choosing what it has, none", async () => {
      const orgBoard = { ...BOARD, vault_root_key: "org" } as VaultFolder;
      withCards(orgBoard);
      await setBoardDoneColumn(orgBoard, "done");
      expect(projects()).toEqual([]);
      await setBoardDoneColumn(orgBoard, null);
      expect(projects()).toEqual(["beta", "gamma"]);
    });

    it("on any other board nothing is stored to bring up to date, whatever its cards point at", async () => {
      withCards(BOARD);
      expect(await setBoardDoneColumn(BOARD, "extra")).toEqual({ ok: true });
      expect(recomputeProjectStatus).not.toHaveBeenCalled();
    });
  });
});

describe("starting a board from a preset", () => {
  const BASIC = ["Backlog", "Ready", "In Progress", "Done (end)", "Canceled"];
  const made = () => createVaultFolder.mock.calls.map(([data]) => data.name);

  it("a board with no columns gets the preset's, in its order, with its Done column", async () => {
    expect(await applyBoardPreset(BOARD, "basic")).toEqual({ ok: true });
    expect(made()).toEqual(["Backlog", "Ready", "In Progress", "Done", "Canceled"]);
    expect(createVaultFolder).toHaveBeenCalledWith({ human_id: "guide1", name: "Backlog", parent_folder_id: "board" });
    expect(fields().phases).toEqual([{ name: "Backlog" }, { name: "Ready" }, { name: "In Progress" }, { name: "Done", type: "end" }, { name: "Canceled" }]);
    expect(await shown()).toEqual(BASIC);
    expect(deleteVaultFolderCascade).not.toHaveBeenCalled();
  });

  it("a board whose columns are empty becomes the preset: a column of one of its names is kept, the others go, the rest are made", async () => {
    declaredBoard();
    // `Done` and `seed` and `extra`, all empty. The README says more than the preset will.
    expect(await applyBoardPreset(BOARD, "basic")).toEqual({ ok: true });
    expect(made()).toEqual(["Backlog", "Ready", "In Progress", "Canceled"]);
    expect(deleteVaultFolderCascade.mock.calls.map(([id]) => id).sort()).toEqual(["extra", "seed"]);
    expect(folderNamed("done")).toBe("Done");
    expect(await shown()).toEqual(BASIC);
    // The phases are the preset's and nothing else; the rest of the README stays.
    expect(declared()).toEqual(["Backlog", "Ready", "In Progress", "Done", "Canceled"]);
    expect(fields().phases[3]).toEqual({ name: "Done", type: "end" });
    expect(fields().title).toBe("Projects");
    expect(splitFrontmatter(readme()!.content).body).toBe("\n# Projects\n\nWhat each phase is for.\n");
  });

  it("a column kept keeps its folder's name, however it is written, under the preset's name for it", async () => {
    db.folders.push(folder("lower", "in progress", "board"));
    expect(await applyBoardPreset(BOARD, "basic")).toEqual({ ok: true });
    expect(folderNamed("lower")).toBe("in progress");
    expect(made()).not.toContain("In Progress");
    expect(await shown()).toEqual(BASIC);
  });

  it("is refused a board with anything in a column, a card or a README or a folder, and changes nothing", async () => {
    declaredBoard();
    const things: (() => void)[] = [
      () => db.files.push({ _id: "k1", name: "A card.md", folder_id: "extra", content: "Words.\n", updated_at: NOW, md_versions: [] }),
      () => db.files.push({ _id: "r1", name: "README.md", folder_id: "seed", content: "What this column is for.\n", updated_at: NOW, md_versions: [] }),
      () => db.folders.push(folder("nested", "more", "done")),
    ];
    for (const put of things) {
      const [folders, files] = [[...db.folders], [...db.files]];
      put();
      expect(await columnsHoldNothing(db.folders.filter((f) => f.parent_folder_id === "board"))).toBe(false);
      const result = await applyBoardPreset(BOARD, "basic");
      expect(result).toMatchObject({ ok: false, status: 409 });
      expect(result.ok ? "" : result.error).toContain("has something in it");
      [db.folders, db.files] = [folders, files];
    }
    expect(createVaultFolder).not.toHaveBeenCalled();
    expect(deleteVaultFolderCascade).not.toHaveBeenCalled();
    expect(readme()!.content).toBe(README);
    // Empty again, it would be taken.
    expect(await columnsHoldNothing(db.folders.filter((f) => f.parent_folder_id === "board"))).toBe(true);
  });

  it("a preset there isn't is a bad request", async () => {
    expect(await applyBoardPreset(BOARD, "no-such")).toMatchObject({ ok: false, status: 400 });
    expect(await applyBoardPreset(BOARD, "")).toMatchObject({ ok: false, status: 400 });
    expect(createVaultFolder).not.toHaveBeenCalled();
  });

  it("done again on the board it made, it changes nothing: every column is the preset's already", async () => {
    await applyBoardPreset(BOARD, "basic");
    const after = readme()!.content;
    vi.clearAllMocks();
    expect(await applyBoardPreset(BOARD, "basic")).toEqual({ ok: true });
    expect(createVaultFolder).not.toHaveBeenCalled();
    expect(deleteVaultFolderCascade).not.toHaveBeenCalled();
    expect(readme()!.content).toBe(after);
  });
});

describe("a README's phases", () => {
  it("are set without a README to start from, and over front matter that can't be read", () => {
    expect(withBoardPhases("", [{ name: "To do" }])).toBe("---\nphases:\n  - name: To do\n---\n");
    expect(withBoardPhases("Just words.\n", [{ name: "To do" }])).toBe("---\nphases:\n  - name: To do\n---\nJust words.\n");
    expect(withBoardPhases("---\n: : not yaml [\n---\nWords.\n", [])).toBe("---\nphases: []\n---\nWords.\n");
  });
});

describe("who may change a board's columns", () => {
  const PROJECT = folder("proj", "Hillside House", "projects-root", { folder_type: "project-n03", is_folder_type_root: true });

  it("on a project's board, its Guide: not a Crafter, who writes the project, nor anyone with no role on it", async () => {
    sharing.findOwningProjectFolder.mockResolvedValue(PROJECT);
    sharing.getProjectRole.mockResolvedValueOnce({ role: "Guide", isOwner: true, guiding: true });
    expect(await canEditBoardColumns("guide1", BOARD)).toBe(true);
    sharing.getProjectRole.mockResolvedValueOnce({ role: "Crafter", isOwner: true, guiding: false });
    expect(await canEditBoardColumns("crafter1", BOARD)).toBe(false);
    sharing.getProjectRole.mockResolvedValueOnce(null);
    expect(await canEditBoardColumns("stranger", BOARD)).toBe(false);
    expect(sharing.getProjectRole).toHaveBeenCalledWith(PROJECT, "crafter1");
    // Writing the project's content is not what is asked.
    expect(sharing.canActAsProjectOwner).not.toHaveBeenCalled();
  });

  it("on a board in no project (the Organization's), whoever the Vault lets write there: an org Guide, or its owner", async () => {
    const orgBoard = folder("org-board", "kanban-projects", "org-root", { vault_root_key: "org", is_folder_type_root: true });
    sharing.findOwningProjectFolder.mockResolvedValue(null);
    sharing.canActAsProjectOwner.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await canEditBoardColumns("org-guide", orgBoard)).toBe(true);
    expect(await canEditBoardColumns("member", orgBoard)).toBe(false);
    expect(sharing.canActAsProjectOwner).toHaveBeenCalledWith("org-guide", "guide1", "org-board");
  });

  it("only a board has columns to change: not a column in one, nor any other folder", async () => {
    sharing.findOwningProjectFolder.mockResolvedValue(PROJECT);
    sharing.getProjectRole.mockResolvedValue({ role: "Guide", isOwner: true, guiding: true });
    expect(await canEditBoardColumns("guide1", folder("seed", "seed", "board"))).toBe(false);
    expect(await canEditBoardColumns("guide1", PROJECT)).toBe(false);
  });
});

describe("where a board's setup leads back to", () => {
  it("a project-n03 project's Kanban Garden: the board's own page, by the project", async () => {
    sharing.findOwningProjectFolder.mockResolvedValue(folder("proj", "Hillside House", "projects-root", { folder_type: "project-n03", is_folder_type_root: true }));
    expect(await boardPage(BOARD)).toEqual({ to: "/project-n03/proj/garden", label: "Hillside House: Kanban Garden" });
  });

  it("the Organization's Projects board: All Projects", async () => {
    const orgBoard = folder("org-board", "kanban-projects", "org-root", { vault_root_key: "org", is_folder_type_root: true, organization_id: "org1" });
    db.folders.push(orgBoard);
    getOrganization.mockResolvedValue({ kanban_folder_id: "org-board" });
    expect(await boardPage(orgBoard)).toEqual({ to: "/guide-projects", label: "All Projects" });
    expect(getOrganization).toHaveBeenCalledWith("org1");
  });

  it("any other board has no page yet: its folder in the Vault, by its name", async () => {
    sharing.findOwningProjectFolder.mockResolvedValue(null);
    // Under the Organization's root, but not the board All Projects shows.
    const spare = folder("spare", "ideas", "org-root", { vault_root_key: "org", is_folder_type_root: true, organization_id: "org1" });
    getOrganization.mockResolvedValue({ kanban_folder_id: "org-board" });
    expect(await boardPage(spare)).toEqual({ to: "/vault?folder=spare", label: "ideas" });
    // In a project of the older kind, and standing on its own beside the projects.
    sharing.findOwningProjectFolder.mockResolvedValue(folder("n02", "Coronado", "projects-root", { folder_type: "project-n02", is_folder_type_root: true }));
    expect(await boardPage(folder("roadmap", "roadmap", "n02", { is_folder_type_root: true }))).toEqual({ to: "/vault?folder=roadmap", label: "roadmap" });
    const alone = folder("alone", "Roadmap", "projects-root", { is_folder_type_root: true });
    sharing.findOwningProjectFolder.mockResolvedValue(alone);
    expect(await boardPage(alone)).toEqual({ to: "/vault?folder=alone", label: "Roadmap" });
  });
});
