/**
 * Starting a project by its kind (`startProject`): a `project-n03` is
 * only for who may create one, is made as that folder type, and opens
 * with no seeding round or board card; the default kind starts as it
 * always did. The vault and the two follow-ups are stubbed.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const created: Record<string, unknown>[] = [];
let existing: { name: string }[] = [];

vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  return {
    ...actual,
    ensureVaultRootFolders: vi.fn(async () => [{ _id: "projects-root", vault_root_key: "projects" }]),
    listFolderChildren: vi.fn(async () => ({ folders: existing, files: [] })),
    createVaultFolder: vi.fn(async (data: Record<string, unknown>) => {
      created.push(data);
      return { _id: "new-project", ...data };
    }),
  };
});
const canStart = vi.fn(async () => true);
vi.mock("robustness-core/data/projectSharing.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/projectSharing.server")>();
  return { ...actual, canStartProject: canStart };
});
const openSeedRound = vi.fn(async () => undefined);
vi.mock("robustness-core/data/seedPackets.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/seedPackets.server")>();
  return { ...actual, openSeedRound };
});
const createBoardCardForNewProject = vi.fn(async () => undefined);
vi.mock("robustness-core/data/guideProjectsBoard.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/guideProjectsBoard.server")>();
  return { ...actual, createBoardCardForNewProject };
});

const { isStartableProjectType, startProject } = await import("../data/startProject.server");

const admin = { _id: "admin1", role: "Admin" as const };
const guide = { _id: "guide1", role: "Human" as const };

beforeEach(() => {
  created.length = 0;
  existing = [];
  canStart.mockClear();
  canStart.mockResolvedValue(true);
  openSeedRound.mockClear();
  createBoardCardForNewProject.mockClear();
});

describe("starting a project-n03", () => {
  it("staff start one: made as that folder type, with no seeding round and no board card", async () => {
    const result = await startProject(admin, "  Hillside House ", "project-n03");

    expect(result.ok).toBe(true);
    expect(created).toEqual([{ human_id: "admin1", name: "Hillside House", parent_folder_id: "projects-root", folder_type: "project-n03" }]);
    expect(openSeedRound).not.toHaveBeenCalled();
    expect(createBoardCardForNewProject).not.toHaveBeenCalled();
  });

  it("a Guide who isn't staff is refused, and nothing is made", async () => {
    const result = await startProject(guide, "Hillside House", "project-n03");

    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(created).toEqual([]);
  });

  it("the name rules hold for it too", async () => {
    existing = [{ name: "hillside house" }];
    expect(await startProject(admin, "Hillside House", "project-n03")).toMatchObject({ ok: false, status: 409 });
    expect(await startProject(admin, "   ", "project-n03")).toMatchObject({ ok: false, status: 400 });
    expect(created).toEqual([]);
  });
});

describe("starting a project of the default kind", () => {
  it("is as it was: no folder type said, a seeding round opened, a board card made", async () => {
    const result = await startProject(guide, "Coronado");

    expect(result.ok).toBe(true);
    expect(created).toEqual([{ human_id: "guide1", name: "Coronado", parent_folder_id: "projects-root", folder_type: undefined }]);
    expect(openSeedRound).toHaveBeenCalledWith("new-project", "guide1");
    expect(createBoardCardForNewProject).toHaveBeenCalledTimes(1);
  });

  it("someone who may not start a project is refused whatever the kind", async () => {
    canStart.mockResolvedValue(false);
    expect(await startProject(guide, "Coronado")).toMatchObject({ ok: false, status: 403 });
    expect(await startProject(admin, "Coronado", "project-n03")).toMatchObject({ ok: false, status: 403 });
    expect(created).toEqual([]);
  });
});

describe("the kinds a project starts as", () => {
  it("are project-n02 and project-n03; a website is not started this way", () => {
    expect(isStartableProjectType("project-n02")).toBe(true);
    expect(isStartableProjectType("project-n03")).toBe(true);
    expect(isStartableProjectType("website")).toBe(false);
    expect(isStartableProjectType("")).toBe(false);
    expect(isStartableProjectType(null)).toBe(false);
  });
});
