/**
 * `project-n03` (`vaultFolderTypes.ts`, `projectN03.ts`,
 * `projectN03.server.ts`): who may create one, what its folders are
 * called, what a group gets on one, and what a brand new one is given.
 * The vault reads and writes are stubbed; the rules are what is under
 * test.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import type { VaultFolder } from "robustness-core/data/vault.types";

type StoredFile = { name: string; content: string; folder_id: string };
const store: { folders: VaultFolder[]; files: StoredFile[] } = { folders: [], files: [] };

function folder(id: string, parentId: string | null, overrides: Partial<VaultFolder> = {}): VaultFolder {
  return {
    id: { tb: "vault_folders", id },
    _id: id,
    human_id: "guide1",
    name: id,
    parent_folder_id: parentId,
    shared_with: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as VaultFolder;
}

vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  return {
    ...actual,
    listFolderChildren: vi.fn(async (_humanId: string, folderId: string) => ({
      folders: store.folders.filter((f) => f.parent_folder_id === folderId),
      files: store.files.filter((f) => f.folder_id === folderId),
    })),
    createVaultFolder: vi.fn(async (data: { name: string; parent_folder_id: string }) => {
      const made = folder(`made-${store.folders.length}`, data.parent_folder_id, { name: data.name, folder_type: "project-n03" });
      store.folders.push(made);
      return made;
    }),
    createFileRef: vi.fn(async (data: StoredFile) => {
      store.files.push({ name: data.name, content: data.content, folder_id: data.folder_id });
      return data;
    }),
  };
});

const { applyProjectN03Shape } = await import("robustness-core/data/projectN03.server");
const { campFile, campFolderName, numbered, slug } = await import("robustness-core/data/projectN03");
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const { canCreateFolderType, canWriteToFolderType, isContainerFolderTypeKey, isProjectN03Folder } = await import(
  "robustness-core/data/vaultFolderTypes"
);
const { PROJECT_N03_FEATURES, featuresForProject, featuresOf } = await import("robustness-core/data/features");
const { resolveRole, resolveRoleOn } = await import("robustness-core/data/projectSharing.server");
const { buildDashboard } = await import("robustness-core/data/dashboard.server");

beforeEach(() => {
  store.folders = [];
  store.files = [];
});

describe("the project-n03 folder type", () => {
  it("is a container type that staff create and anyone on it may be allowed to write", () => {
    expect(isContainerFolderTypeKey("project-n03")).toBe(true);
    expect(canCreateFolderType("project-n03", "Super")).toBe(true);
    expect(canCreateFolderType("project-n03", "Admin")).toBe(true);
    expect(canCreateFolderType("project-n03", "Human")).toBe(false);
    expect(canWriteToFolderType("project-n03", "Human")).toBe(true);
  });

  it("leaves who creates the other types as it was", () => {
    expect(canCreateFolderType("website", "Super")).toBe(true);
    expect(canCreateFolderType("website", "Admin")).toBe(false);
    expect(canCreateFolderType("project-n02", "Human")).toBe(true);
    expect(canCreateFolderType("skills", "Human")).toBe(true);
  });

  it("is told apart by its folder type, on the project and inside it", () => {
    expect(isProjectN03Folder({ folder_type: "project-n03" })).toBe(true);
    expect(isProjectN03Folder({ folder_type: "project-n02" })).toBe(false);
    expect(isProjectN03Folder({ folder_type: null })).toBe(false);
  });
});

describe("camp folder and file names", () => {
  it("a slug is the letters and digits of a name, lower case, dashed", () => {
    expect(slug("Some Name, here!")).toBe("some-name-here");
    expect(slug("  Orient ")).toBe("orient");
    expect(slug("Débit & crédit 2")).toBe("débit-crédit-2");
    expect(slug("!!!")).toBe("");
  });

  it("a camp's folder is its number, then its slug", () => {
    expect(campFolderName(0, "Orient")).toBe("0-orient");
    expect(campFolderName(12, "Site Visit")).toBe("12-site-visit");
    expect(campFolderName(3, "!!!")).toBe("3-camp");
  });

  it("a numbered name splits into its number and the rest; any other name doesn't", () => {
    expect(numbered("12-some-words")).toEqual({ number: 12, slug: "some-words" });
    expect(numbered("0-orient")).toEqual({ number: 0, slug: "orient" });
    expect(numbered("side-1-a-wander")).toBeNull();
    expect(numbered("README.md")).toBeNull();
    expect(numbered("12")).toBeNull();
  });

  it("a camp.md carries its title and only the times it has, then its summary", () => {
    const inFocus = splitFrontmatter(campFile({ title: "Orient", start: "2026-12-08T10:00:00.000Z" }, "Where we begin.\n"));
    expect(parseYaml(inFocus.frontmatter!)).toEqual({ title: "Orient", start: "2026-12-08T10:00:00.000Z" });
    expect(inFocus.body).toBe("Where we begin.\n");

    const ahead = splitFrontmatter(campFile({ title: "Build: phase 2", start: null, end: null }));
    expect(parseYaml(ahead.frontmatter!)).toEqual({ title: "Build: phase 2" });
    expect(ahead.body).toBe("");
  });
});

describe("what a group gets on a project-n03", () => {
  it("only what the project has so far; every other kind of project keeps the whole list", () => {
    // The Budget came over on 2026-12-31: everyone reads it, a Guide writes it.
    // Letters on 2027-01-01, for all four.
    expect(featuresForProject(featuresOf("Guide"), "project-n03")).toEqual(["letters", "edit", "people", "budgetSheet", "budget", "campCards"]);
    expect(featuresForProject(featuresOf("Crafter"), "project-n03")).toEqual(["letters", "edit", "budgetSheet", "campCards"]);
    expect(featuresForProject(featuresOf("Observer"), "project-n03")).toEqual(["letters", "budgetSheet"]);
    // A Client writes cards in a camp, reads the Budget, and nothing else of the rest (2026-12-29).
    expect(featuresForProject(featuresOf("Client"), "project-n03")).toEqual(["letters", "budgetSheet", "campCards"]);
    for (const type of ["project-n02", "website", null, undefined]) {
      expect(featuresForProject(featuresOf("Client"), type)).toEqual(featuresOf("Client"));
    }
  });

  it("a role on one still writes and guides as its group does, and reaches nothing not brought over", () => {
    const n03 = { folder_type: "project-n03" } as const;
    expect(resolveRoleOn(n03, "Guide")).toMatchObject({ role: "Guide", isOwner: true, guiding: true });
    expect(resolveRoleOn(n03, "Crafter")).toMatchObject({ isOwner: true, guiding: false });
    expect(resolveRoleOn(n03, "Observer")).toMatchObject({ isOwner: false, guiding: false });
    expect(resolveRoleOn(n03, "Client")).toMatchObject({ isOwner: false, guiding: false });
    for (const group of ["Guide", "Crafter", "Observer", "Client"]) {
      const { features } = resolveRoleOn(n03, group);
      expect(features.every((f) => PROJECT_N03_FEATURES.includes(f))).toBe(true);
      expect(features).not.toContain("dailyLog");
      expect(features).toContain("letters");
      // The Budget is a Guide's to write, as on every other project, and
      // nothing that leans on cost files came with it.
      expect(features.includes("budget")).toBe(group === "Guide");
      expect(features).toContain("budgetSheet");
      expect(features).not.toContain("costs");
    }
  });

  it("a role on any other project is what it was", () => {
    for (const group of ["Guide", "Crafter", "Observer", "Client"]) {
      expect(resolveRoleOn({ folder_type: "project-n02" }, group)).toEqual(resolveRole(group));
      expect(resolveRoleOn({ folder_type: null }, group)).toEqual(resolveRole(group));
    }
  });

  it("the dashboard offers no Steep-o-meter on one, and still does on the others", () => {
    const project = (id: string, folderType: string | null) => ({
      id,
      name: id,
      status: "active" as const,
      statusAt: null,
      archived: false,
      lastAddedAt: null,
      folderType,
      sharing: [{ human: "guide1", role: "Guide" }],
      read: null,
      ask: null,
    });
    const { rows, topMeterProjectId } = buildDashboard({
      viewerId: "guide1",
      projects: [project("camps", "project-n03"), project("house", "project-n02")],
      readings: [],
      names: new Map(),
      filter: "active",
    });
    expect(rows.find((r) => r.id === "camps")?.canTap).toBe(false);
    expect(rows.find((r) => r.id === "house")?.canTap).toBe(true);
    expect(topMeterProjectId).toBe("house");
  });
});

describe("applyProjectN03Shape", () => {
  const now = new Date("2026-12-08T10:00:00.000Z");
  const project = () => folder("proj", "projects-root", { name: "Hillside House", folder_type: "project-n03", is_folder_type_root: true });

  it("gives a new project a README and its first camp, Orient, in focus from now", async () => {
    await applyProjectN03Shape(project(), now);

    expect(store.files.find((f) => f.folder_id === "proj")).toMatchObject({ name: "README.md", content: "# Hillside House\n" });
    const camps = store.folders.filter((f) => f.parent_folder_id === "proj");
    expect(camps.map((f) => f.name)).toEqual(["0-orient"]);
    const campFiles = store.files.filter((f) => f.folder_id === camps[0]._id);
    expect(campFiles.map((f) => f.name)).toEqual(["camp.md"]);
    expect(parseYaml(splitFrontmatter(campFiles[0].content).frontmatter!)).toEqual({ title: "Orient", start: "2026-12-08T10:00:00.000Z" });
  });

  it("adds nothing to a project that already has a README and a camp, whatever the camp is called", async () => {
    store.folders.push(folder("camp3", "proj", { name: "3-build" }));
    store.files.push({ name: "readme.md", content: "---\nsharing: []\n---\n", folder_id: "proj" });

    await applyProjectN03Shape(project(), now);

    expect(store.folders.map((f) => f.name)).toEqual(["3-build"]);
    expect(store.files).toHaveLength(1);
  });

  it("makes the first camp beside folders that aren't camps", async () => {
    store.folders.push(folder("bp", "proj", { name: "_backpack" }));

    await applyProjectN03Shape(project(), now);

    expect(store.folders.map((f) => f.name).sort()).toEqual(["0-orient", "_backpack"]);
  });

  it("does nothing for a folder that isn't a project-n03 project itself", async () => {
    await applyProjectN03Shape(folder("n02", "projects-root", { folder_type: "project-n02", is_folder_type_root: true }), now);
    await applyProjectN03Shape(folder("inside", "proj", { folder_type: "project-n03", is_folder_type_root: false }), now);

    expect(store.folders).toEqual([]);
    expect(store.files).toEqual([]);
  });
});
