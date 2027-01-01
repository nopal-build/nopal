/**
 * Letters on a `project-n03` project (`projectN03Letters.server.ts`,
 * 2027-01-01): where they are kept, which of them each person is handed,
 * the flag, the camps with one, a letter's camp, and what the rail and the
 * letter's own pages draw. Who writes and who is shown a letter are the
 * rules every letter has, tested with them (`clientsWrite.test.tsx`,
 * `letterHouses.test.ts`).
 */
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FileRef, VaultFolder } from "robustness-core/data/vault.types";

const db: { folders: VaultFolder[]; files: FileRef[] } = { folders: [], files: [] };
const flags = new Set<string>();
let links: { letterFileId: string; readLetterFileId: string; startedByHumanId: string }[] = [];
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });

vi.mock("robustness-core/data/generic.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/generic.server")>()),
  merge: vi.fn(async (_table: string, id: string, patch: Partial<FileRef>) => Object.assign(db.files.find((f) => f._id === id)!, patch)),
  query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[]; folderId?: string; keys?: string[]; rid?: { id: unknown } }) => {
    if (sql.includes("to_house IN $keys")) return [db.files.filter((f) => f.sent_at && params.keys!.includes(f.to_house ?? "")).map((f) => raw("file_refs", f))];
    if (sql.includes("FROM vault_folders")) {
      if (params.rid) return [db.folders.filter((f) => f._id === params.rid!.id).map((f) => raw("vault_folders", f))];
      const parents = params.parentIds ?? [params.folderId!];
      return [db.folders.filter((f) => parents.includes(f.parent_folder_id ?? "")).map((f) => raw("vault_folders", f))];
    }
    if (sql.includes("FROM file_refs")) {
      const folders = params.folderIds ?? [params.folderId!];
      return [db.files.filter((f) => folders.includes(f.folder_id ?? "")).map((f) => raw("file_refs", f))];
    }
    throw new Error(`unexpected query: ${sql}`);
  }),
}));
vi.mock("robustness-core/data/vault.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/vault.server")>()),
  getFolderById: vi.fn(async (id: string) => db.folders.find((f) => f._id === id)),
  getFileRefsByFolderIds: vi.fn(async (ids: string[]) => db.files.filter((f) => ids.includes(f.folder_id ?? ""))),
}));
const MEMBERS = [
  { human: "gia", house: "guides" as const, role: "Guide" },
  { human: "max", house: "guides" as const, role: "Guide" },
  { human: "cal", house: "guides" as const, role: "Crafter" },
  { human: "obi", house: "guides" as const, role: "Observer" },
  { human: "ana", house: "clients" as const, role: "Client" },
  { human: "ben", house: "clients" as const, role: "Client" },
];
vi.mock("robustness-core/data/letterHouses.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/letterHouses.server")>()),
  houseMembers: vi.fn(async () => MEMBERS),
  projectViewerKeys: vi.fn(async (project: { _id: string }, _human: string, house: string | null) => new Set([`project:${project._id}`, `project:${project._id}:${house}`])),
  houseNames: vi.fn(async () => ({ "org:nopal": "Nopal" })),
  letterPlace: vi.fn(async (file: FileRef) =>
    file.folder_id === "letters" ? { kind: "project", folder: LETTERS, project: PROJECT, orgId: "nopal" } : file.folder_id === "org-letters" ? { kind: "org", folder: ORG_LETTERS, orgId: "nopal" } : null,
  ),
}));
vi.mock("robustness-core/data/letterFlags.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/letterFlags.server")>()),
  flaggedAmong: vi.fn(async (human: string, ids: string[]) => new Set(ids.filter((id) => flags.has(`${human}:${id}`)))),
}));
vi.mock("robustness-core/data/brief.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/brief.server")>()),
  listLetterLinks: vi.fn(async () => links),
}));
vi.mock("robustness-core/data/humans.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/humans.server")>()),
  getHumansById: vi.fn(async (ids: string[]) => ids.map((id) => ({ _id: id, name: `${id[0].toUpperCase()}${id.slice(1)} Person`, email: `${id}@example.com` }))),
}));

const { validateFolderTypeForParent } = await import("robustness-core/data/vault.server");
const { loadProjectN03, planRevision } = await import("robustness-core/data/projectN03.server");
const { loadProjectN03Letters, toWords } = await import("robustness-core/data/projectN03Letters.server");
const { campOn, setLetterCamp, LETTER_CAMP_GONE, LETTER_CAMP_STAYS, LETTER_NO_CAMPS } = await import("robustness-core/data/letterCamp.server");
const { resolveRoleOn } = await import("robustness-core/data/projectSharing.server");
const { carriedPlace } = await import("../data/projectN03Page.server");
const { lettersQuery } = await import("../components/project-n03/backpackTools");
const { ProjectMap, RouteRail } = await import("../components/project-n03/ProjectMap");
const { LetterCamp } = await import("../components/project-n03/LetterCamp");
const { ThoughtsSheet, WRITE_BACK } = await import("../components/project-n03/LetterThoughts");

function folder(_id: string, name: string, parent: string | null, over: Partial<VaultFolder> = {}): VaultFolder {
  return { _id, human_id: "gia", name, parent_folder_id: parent, shared_with: [], vault_root_key: "projects", folder_type: "project-n03", is_folder_type_root: false, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", ...over } as VaultFolder;
}
const PROJECT = folder("proj", "Hillside House", "root", { is_folder_type_root: true });
const LETTERS = folder("letters", "Letters", "proj", { folder_type: "letters", is_folder_type_root: true });
const ORG_LETTERS = folder("org-letters", "Letters", "org", { vault_root_key: "org", folder_type: "letters", is_folder_type_root: true });
const CAMPS = [{ id: "orient" }, { id: "design" }];

const file = (_id: string, folder_id: string, content: string, over: Partial<FileRef> = {}): FileRef =>
  ({ _id, human_id: "gia", name: `${_id}.md`, folder_id, content, updated_at: "2026-12-20T00:00:00Z", ...over }) as FileRef;
const sent = (id: string, from: string, to: string, over: Partial<FileRef> = {}) =>
  file(id, "letters", `# ${id}\n`, {
    sent_content: `# ${id}\n`,
    sent_content_hash: "h",
    sent_at: "2026-12-20T10:00:00Z",
    first_sent_at: "2026-12-20T10:00:00Z",
    sent_date: "2026-12-20",
    sent_count: 1,
    from_human_id: from,
    from_house: ["ana", "ben"].includes(from) ? "clients" : "guides",
    to_house: to,
    ...over,
  });
const draft = (id: string, from: string, over: Partial<FileRef> = {}) => file(id, "letters", `# ${id}\n`, { from_human_id: from, to_house: "project:proj", ...over });

const roleOf = (who: string) => resolveRoleOn({ folder_type: "project-n03" }, MEMBERS.find((m) => m.human === who)!.role);
const desk = (who: string, out = true) => loadProjectN03Letters(PROJECT, { humanId: who, role: roleOf(who) }, CAMPS, out);
const onDesk = async (who: string) => (await desk(who)).desk!.stacks.flatMap((s) => s.letters.map((l) => l.fileId)).sort();

beforeEach(() => {
  flags.clear();
  links = [];
  db.folders = [PROJECT, folder("orient", "0-orient", "proj"), folder("design", "1-design", "proj"), folder("soils", "side-1-soils", "design"), LETTERS, ORG_LETTERS];
  db.files = [
    file("orient-camp", "orient", "---\ntitle: Orient\nstart: 2026-12-01T09:00:00.000Z\n---\n", { name: "camp.md" }),
    file("design-camp", "design", "---\ntitle: Design\n---\n", { name: "camp.md" }),
    file("soils-quest", "soils", "---\ntitle: Soils\n---\n", { name: "quest.md" }),
  ];
});

describe("where a camps project keeps its letters", () => {
  it("one Letters folder, directly in the project, and no other kind of space", async () => {
    expect(await validateFolderTypeForParent(PROJECT, "letters", "Human")).toMatch(/already/i);
    db.folders = db.folders.filter((f) => f !== LETTERS);
    expect(await validateFolderTypeForParent(PROJECT, "letters", "Human")).toBeNull();
    expect(await validateFolderTypeForParent(db.folders.find((f) => f._id === "orient")!, "letters", "Human")).not.toBeNull();
    for (const type of ["skills", "syncs", "graph"] as const) expect(await validateFolderTypeForParent(PROJECT, type, "Human"), type).not.toBeNull();
  });

  it("is no camp, and nothing that happens to a letter disturbs a route being planned", async () => {
    const before = await loadProjectN03(PROJECT);
    expect(before.project.camps.map((c) => c.id)).toEqual(["orient", "design"]);
    db.files.push(sent("one", "gia", "project:proj", { letter_camp_id: "design" }), draft("two", "cal", { letter_camp_id: "orient" }));
    const after = await loadProjectN03(PROJECT);
    expect(planRevision(after.project, after.content)).toBe(planRevision(before.project, before.content));
    expect(after.project).toEqual(before.project);
  });
});

describe("the desk each person is handed", () => {
  beforeEach(() => {
    db.files.push(
      sent("everyone", "gia", "project:proj", { letter_camp_id: "design" }),
      sent("team", "obi", "guides", { writers_own: true, letter_camp_id: "orient" }),
      sent("old-client", "ana", "guides"),
      sent("client", "ana", "project:proj"),
      draft("gia-draft", "gia"),
      draft("max-draft", "max"),
      draft("cal-draft", "cal", { writers_own: true, letter_camp_id: "design" }),
      draft("ana-draft", "ana", { to_house: "guides" }),
      // Sent by the Organization, and living there.
      sent("from-org", "max", "project:proj", { folder_id: "org-letters", from_house: "org:nopal" }),
      sent("elsewhere", "max", "project:other", { folder_id: "org-letters", from_house: "org:nopal" }),
    );
  });

  it("the letters each is shown: the team's to the team stay there, a Client's goes to the other Client, one from before that day doesn't", async () => {
    for (const who of ["gia", "max", "cal", "obi"]) expect(await onDesk(who), who).toEqual(["client", "everyone", "from-org", "old-client", "team"]);
    expect(await onDesk("ana")).toEqual(["client", "everyone", "from-org", "old-client"]);
    // The house it came from still sees it, as before.
    expect(await onDesk("ben")).toEqual(["client", "everyone", "from-org", "old-client"]);
  });

  it("their own drafts and nobody else's, a Guide's included, each saying where it goes", async () => {
    const drafts = async (who: string) => (await desk(who)).desk!.drafts.map((d) => [d.fileId, d.to]);
    expect(await drafts("gia")).toEqual([["gia-draft", "everyone"]]);
    expect(await drafts("max")).toEqual([["max-draft", "everyone"]]);
    expect(await drafts("cal")).toEqual([["cal-draft", "everyone"]]);
    expect(await drafts("obi")).toEqual([]);
    // Started when a Client's went to the team.
    expect(await drafts("ana")).toEqual([["ana-draft", "everyone"]]);
    // Nothing of anyone else's draft leaves the server by any other way.
    expect(JSON.stringify(await desk("ben"))).not.toMatch(/-draft|obi|"team"/);
  });

  it("the camps with a letter are the ones with a sent letter this person is shown, each once; a draft and a camp that is gone are none", async () => {
    db.files.push(sent("again", "gia", "project:proj", { letter_camp_id: "design" }), sent("gone", "gia", "project:proj", { letter_camp_id: "removed" }));
    expect((await desk("cal", false)).campIds.sort()).toEqual(["design", "orient"]);
    // The letter at Orient went to the team.
    expect((await desk("ana", false)).campIds).toEqual(["design"]);
    const gone = (await desk("gia")).desk!.stacks.flatMap((s) => s.letters).find((l) => l.fileId === "gone")!;
    expect(gone.campId).toBeNull();
  });

  it("the flag is one person's, for a letter on this desk; the desk itself is sent only when it is out", async () => {
    flags.add("cal:everyone");
    expect(await desk("cal", false)).toMatchObject({ unread: true, desk: null });
    expect((await desk("obi", false)).unread).toBe(false);
    const letters = (await desk("cal")).desk!.stacks.flatMap((s) => s.letters);
    expect(letters.filter((l) => l.unread).map((l) => l.fileId)).toEqual(["everyone"]);
    // Waiting on another project's desk, or not shown to them: no flag here.
    flags.clear();
    flags.add("cal:elsewhere").add("ana:team");
    expect((await desk("cal", false)).unread).toBe(false);
    expect((await desk("ana", false)).unread).toBe(false);
  });

  it("a letter written back lies with the one it answers, for whoever is shown both", async () => {
    links = [{ letterFileId: "team", readLetterFileId: "everyone", startedByHumanId: "obi" }];
    const stacks = async (who: string) => (await desk(who)).desk!.stacks.map((s) => s.letters.map((l) => l.fileId).sort()).filter((s) => s.length > 1);
    expect(await stacks("cal")).toEqual([["everyone", "team"]]);
    expect(await stacks("ana")).toEqual([]);
  });

  it("says where a letter went in this project's words, and another house by its name", () => {
    expect(toWords("project:proj", "proj")).toBe("everyone");
    expect(toWords("guides", "proj")).toBe("the team");
    expect(toWords("project:proj:clients", "proj")).toBe("the clients");
    expect(toWords("org:nopal", "proj", { "org:nopal": "Nopal" })).toBe("Nopal");
    expect(toWords(null, "proj")).toBe("");
  });
});

describe("a letter's camp", () => {
  const get = (id: string) => db.files.find((f) => f._id === id)!;

  it("is any camp on the route or none: not a side-quest, not a made-up one, and nothing on another kind of project", async () => {
    expect(await campOn(PROJECT, "design")).toBe("design");
    for (const asked of ["soils", "nowhere", "", null, 3]) expect(await campOn(PROJECT, asked), String(asked)).toBeNull();
    expect(await campOn({ ...PROJECT, folder_type: "project-n02" } as VaultFolder, "design")).toBeNull();
  });

  it("a draft's can be changed and cleared; a sent letter's stays, one with none included", async () => {
    db.files.push(draft("d", "cal", { letter_camp_id: "orient" }), sent("s", "cal", "guides", { letter_camp_id: "orient" }), sent("none", "cal", "guides"));
    expect(await setLetterCamp(get("d"), "design")).toEqual({ ok: true, campId: "design" });
    expect(get("d").letter_camp_id).toBe("design");
    expect(await setLetterCamp(get("d"), "soils")).toEqual({ ok: false, status: 400, error: LETTER_CAMP_GONE });
    expect(get("d").letter_camp_id).toBe("design");
    expect(await setLetterCamp(get("d"), "")).toEqual({ ok: true, campId: null });
    for (const id of ["s", "none"]) expect(await setLetterCamp(get(id), "design"), id).toEqual({ ok: false, status: 400, error: LETTER_CAMP_STAYS });
    expect(get("s").letter_camp_id).toBe("orient");
    db.files.push(sent("org", "gia", "project:proj", { folder_id: "org-letters" }));
    expect(await setLetterCamp(get("org"), "design")).toEqual({ ok: false, status: 400, error: LETTER_NO_CAMPS });
  });

  it("is offered beside Send while it is a draft, and only said once it is sent", () => {
    const camps = [{ id: "design", title: "Design" }];
    const open = renderToStaticMarkup(<LetterCamp fileId="l" campId="design" camps={camps} sent={false} />);
    expect(open).toContain("data-chip-picker");
    const closed = renderToStaticMarkup(<LetterCamp fileId="l" campId="design" camps={camps} sent />);
    expect(closed).not.toContain("data-chip-picker");
    expect(closed).toContain("Design");
    expect(renderToStaticMarkup(<LetterCamp fileId="l" campId={null} camps={camps} sent />)).toContain("The whole project");
  });
});

describe("the place a letter's address carries", () => {
  it("only what the project has; the camp a letter starts on is the one whose letters were out, else the one they were in, a side-quest's its camp", async () => {
    const { project: map } = await loadProjectN03(PROJECT);
    const carried = (query: string) => carriedPlace(map, new URLSearchParams(query));
    expect(carried("camp=design&check=trades&of=orient").campId).toBe("orient");
    expect(carried("camp=design&of=orient").query).toBe("camp=design&of=orient");
    expect(carried("quest=soils")).toEqual({ query: "quest=soils", campId: "design" });
    expect(carried("camp=%22%3E&check=x&of=y")).toEqual({ query: "", campId: null });
    expect(carried("")).toEqual({ query: "", campId: null });
    expect(lettersQuery("camp=design&check=materials", null)).toBe("camp=design&check=materials");
  });
});

describe("what is drawn", () => {
  it("a camp with letters has one icon, its own link beside the row's; a camp without is drawn as it was, and Plan route's rail has none", async () => {
    const { project: map } = await loadProjectN03(PROJECT);
    const rail = (letters: string[]) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <ProjectMap project={map} selectedId={null} letters={letters} lettersTo={(id) => `/p?tool=letters&of=${id}`} campTo={(c) => `/p?camp=${c.id}`} sideQuestTo={() => "/"} />
        </MemoryRouter>,
      );
    const html = rail(["design"]);
    expect(html.match(/data-n03-letters=/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Letters from Design"');
    expect(html).toContain('href="/p?tool=letters&amp;of=design"');
    // Not inside the row's own link.
    expect(html).not.toMatch(/<a [^>]*>(?:(?!<\/a>).)*<a /);
    const row = (from: string, id: string) => from.split(`data-camp="${id}"`)[1].split("</a>")[0];
    for (const id of ["orient", "design"]) expect(row(html, id)).toBe(row(rail([]), id));
    expect(renderToStaticMarkup(<RouteRail camps={map.camps} stateOf={() => "upcoming"} selectedId={null} onSelect={() => {}} />)).not.toContain("data-n03-letters");
  });

  it("the sheet beside a letter asks for thoughts first; writing back comes once there are some", () => {
    const sheet = (initial: string) => renderToStaticMarkup(<ThoughtsSheet fileId="l" initial={initial} projectId="proj" campId={null} carry="" />);
    expect(sheet("")).toContain("<textarea");
    expect(sheet("")).not.toContain(WRITE_BACK);
    expect(sheet("  ")).not.toContain(WRITE_BACK);
    expect(sheet("Sunday mornings.")).toContain(WRITE_BACK);
    expect(sheet("Sunday mornings.")).not.toMatch(/Reply|Keep it/);
  });
});
