import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteCamp } from "robustness-core/data/projectN03";
import type { VaultFolder } from "robustness-core/data/vault.server";

type Folder = { _id: string; name: string; parent_folder_id: string };
type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[] };
const db: { folders: Folder[]; files: File[] } = { folders: [], files: [] };
const raw = (tb: string, row: Folder | File) => ({ ...row, id: { tb, id: row._id } });
const folder = (_id: string, name: string, parent_folder_id = "proj") => ({ _id, name, parent_folder_id });
const file = (_id: string, folder_id: string, content: string, name = "camp.md"): File =>
  ({ _id, name, folder_id, content, updated_at: "2020-01-01T00:00:00Z", md_versions: [] });
const stored = (id: string) => db.files.find((f) => f._id === id)!;
const find = (id: string) => db.folders.find((f) => f._id === id)!;

vi.mock("robustness-core/data/generic.server", async (importOriginal) => ({
  ...await importOriginal<typeof import("robustness-core/data/generic.server")>(),
  query: async (sql: string, params: { parentIds: string[]; folderIds: string[] }) => {
    if (sql.includes("FROM vault_folders")) return [db.folders.filter((f) => params.parentIds.includes(f.parent_folder_id)).map((f) => raw("vault_folders", f))];
    if (sql.includes("FROM file_refs")) return [db.files.filter((f) => params.folderIds.includes(f.folder_id)).map((f) => raw("file_refs", f))];
    throw new Error(sql);
  },
}));
vi.mock("robustness-core/data/vault.server", async (importOriginal) => ({
  ...await importOriginal<typeof import("robustness-core/data/vault.server")>(),
  getFolderById: async (id: string) => find(id),
  getFileRefById: async (id: string) => stored(id),
  createVaultFolder: vi.fn(async (data: Folder) => {
    const made = folder(`folder-${db.folders.length}`, data.name, data.parent_folder_id);
    db.folders.push(made);
    return made;
  }),
  createFileRef: vi.fn(async (data: File) => {
    const made = file(`file-${db.files.length}`, data.folder_id, data.content, data.name);
    db.files.push(made);
    return made;
  }),
  updateFileRef: vi.fn(async (id: string, changes: Partial<File>) => Object.assign(stored(id), changes)),
  updateVaultFolder: vi.fn(async (id: string, changes: Partial<Folder>) => Object.assign(find(id), changes)),
  moveVaultFolder: vi.fn(async (quest: Folder, parent: Folder) => Object.assign(quest, { parent_folder_id: parent._id })),
  deleteVaultFolderCascade: vi.fn(async (id: string) => {
    db.folders = db.folders.filter((f) => f._id !== id);
    db.files = db.files.filter((f) => f.folder_id !== id);
  }),
}));

const vault = await import("robustness-core/data/vault.server");
const { loadProjectN03, planRevision, saveRoutePlan } = await import("robustness-core/data/projectN03.server");
const { documentBody, forkOf } = await import("robustness-core/data/projectN03");
const projectFolder = { _id: "proj", human_id: "owner" } as VaultFolder;
const load = () => loadProjectN03(projectFolder);
const revision = async () => {
  const { project, content } = await load();
  return planRevision(project, content);
};
const camp = (id: string, title: string): RouteCamp => ({ id, title, summary: "", phaseStart: "", from: "", sideQuests: [] });
let plan: RouteCamp[];
let rev: string;
const save = () => saveRoutePlan(projectFolder, rev, JSON.stringify(plan));
function noWrites() {
  for (const write of [vault.createVaultFolder, vault.createFileRef, vault.updateVaultFolder, vault.updateFileRef, vault.moveVaultFolder, vault.deleteVaultFolderCascade]) {
    expect(write).not.toHaveBeenCalled();
  }
}

beforeEach(async () => {
  vi.clearAllMocks();
  db.folders = [folder("a", "0-base"), folder("b", "1-now"), folder("c", "2-next"), folder("d", "3-end"), folder("q", "side-4-trip", "c")];
  db.files = [
    file("ma", "a", "---\ntitle: Base\nstart: 2026-01-01T00:00:00Z\nend: 2026-01-02T00:00:00Z\n---\n"),
    file("mb", "b", "---\ntitle: Now\nstart: 2026-01-02T00:00:00Z\nphase-start: Design\ncustom: yes\n---\n**notes**\n"),
    file("mc", "c", "---\ntitle: Next\n---\n"),
    file("md", "d", "---\ntitle: End\nfrom: 2/side-4\n---\n"),
    file("mq", "q", "---\ntitle: Trip\n---\n# Keep me\n", "quest.md"),
    file("card", "q", "card text", "project-card-0.md"),
  ];
  plan = [camp("a", "Base"), { ...camp("b", "Now"), phaseStart: "Design", summary: "**notes**\n" },
    { ...camp("c", "Next"), sideQuests: [{ id: "q", title: "Trip" }] }, { ...camp("d", "End"), from: "q" }];
  rev = await revision();
});

describe("saveRoutePlan", () => {
  it("ignores query order and writes nothing on an unchanged save", async () => {
    db.files.reverse();
    db.folders.reverse();
    expect(await revision()).toBe(rev);
    expect(await save()).toEqual({ ok: true });
    noWrites();
  });

  it.each(["mb", "card", "mq"])("refuses a stale plan after %s changed", async (id) => {
    stored(id).content += "new text";
    expect(await save()).toMatchObject({ ok: false, status: 409 });
    noWrites();
  });

  it("validates the full payload, identities, locks and forks before writing", async () => {
    const [a, b, c, d] = plan;
    const extra = camp("new:x", "Extra");
    const patches = [
      { summary: undefined }, { phaseStart: null }, { from: 1 }, { title: " " }, { extra: true }, { id: "foreign" }, { id: "q" },
      { sideQuests: [null] }, { sideQuests: [{ id: "new:q" }] }, { sideQuests: [{ id: "outside", title: "Quest" }] },
      { from: "missing" }, { from: "q" }, { sideQuests: c.sideQuests },
    ];
    for (const invalid of [
      null, {}, [null], [b, a, c, d], [a, extra, b, c, d], [...plan, c], [...plan, extra, extra],
      [a, b, { ...d, from: "" }], [a, b, { ...c, sideQuests: [] }, { ...d, from: "" }],
      [a, b, { ...c, from: "q" }, { ...d, from: "" }],
      ...patches.map((patch) => [...plan, { ...extra, ...patch }]),
    ]) {
      expect(await saveRoutePlan(projectFolder, rev, JSON.stringify(invalid)), JSON.stringify(invalid)).toMatchObject({ ok: false });
    }
    expect(await saveRoutePlan(projectFolder, rev, "[")).toMatchObject({ ok: false, status: 400 });
    noWrites();
  });

  it("combines metadata and summary in one versioned write without losing times or other fields", async () => {
    const original = stored("mb").content;
    Object.assign(plan[1], { title: " Today ", phaseStart: "", summary: "\n# Markdown\n\n" });
    expect(await save()).toEqual({ ok: true });
    expect(vault.updateFileRef).toHaveBeenCalledTimes(1);
    expect(stored("mb").md_versions).toEqual([{ content: original, date: "2020-01-01" }]);
    expect(stored("mb").content).toContain("custom: yes");
    expect(documentBody(stored("mb").content)).toBe(plan[1].summary);
    expect((await load()).project.camps[1]).toMatchObject({ title: "Today", folderName: "1-today", start: "2026-01-02T00:00:00Z", phaseStart: null });
  });

  it("renumbers forks even when the source title and quest don't change", async () => {
    plan.splice(2, 0, camp("new:camp", "Extra"));
    expect(await save()).toEqual({ ok: true });
    expect(stored("md").content).toContain("from: 3/side-4");
    expect(vault.updateFileRef).toHaveBeenCalledTimes(1);
    expect(vault.moveVaultFolder).not.toHaveBeenCalled();
  });

  it("moves a quest with its cards to a new camp and resolves both kinds of draft id", async () => {
    plan[2].sideQuests = [];
    plan[2].from = "new:q";
    plan.push({ ...camp("new:c", "Hill"), phaseStart: "Build", summary: "Up\n", sideQuests: [{ id: "new:q", title: "View" }, { id: "q", title: "Walk" }] });
    expect(await save()).toEqual({ ok: true });
    const { project, content } = await load();
    const hill = project.camps[4];
    expect(hill.id).not.toMatch(/^new:/);
    expect(hill.phaseStart).toBe("Build");
    expect(documentBody(content.get(hill.about!)!)).toBe("Up\n");
    expect(forkOf(project, "c")).toMatchObject({ title: "View", number: 1 });
    expect(forkOf(project, "d")).toMatchObject({ id: "q", title: "Walk", number: 2, cards: [{ id: "card", number: 0 }] });
    expect(find("q").parent_folder_id).toBe(hill.id);
    expect(documentBody(stored("mq").content)).toBe("# Keep me\n");
    expect(stored("card").content).toBe("card text");
  });

  it("deletes an empty quest and clears the fork", async () => {
    db.files.pop();
    rev = await revision();
    plan[2].sideQuests = [];
    plan[3].from = "";
    expect(await save()).toEqual({ ok: true });
    expect(find("q")).toBeUndefined();
    expect(stored("md").content).not.toContain("from:");
  });

  it("stops before destructive writes on a partial failure and rejects a stale retry", async () => {
    plan.pop();
    plan[1].summary = "saved";
    plan[2].title = "Rename";
    vi.mocked(vault.updateVaultFolder).mockRejectedValueOnce(new Error("offline"));
    expect(await save()).toMatchObject({ ok: false, status: 500 });
    expect(vault.deleteVaultFolderCascade).not.toHaveBeenCalled();
    expect(await save()).toMatchObject({ ok: false, status: 409 });
  });
});
