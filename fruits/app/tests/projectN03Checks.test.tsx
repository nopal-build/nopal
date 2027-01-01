/**
 * A camp's five checks, a card filed under them, and a card's author
 * (camps readiness, the checks row, 2026-12-24 and its second pass,
 * 2026-12-26): what `camp.md` keeps (`campChecks`, `setCheck`), what a
 * card keeps of where it is filed (`cardFiling`, `fileCard`), what the
 * dot draws (`CampStateIcon`), what the page shows and to whom (the
 * strip `CampChecks`, the line `CheckLine`, a card's head and foot in
 * `PlaceContent`, the page's loader), who the page's action takes a
 * call or a filing from, and who added a card (`addCard`).
 * The database is a small one kept here, a copy of the way
 * `projectN03Cards.test.tsx` keeps its own.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { parse as parseYaml } from "yaml";

type Folder = { _id: string; name: string; parent_folder_id: string | null };
type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[] };
const db: { folders: Folder[]; files: File[] } = { folders: [], files: [] };
let made = 0;
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });
/** Who is signed in, and what they are on the project, for the page. */
const session = { user: { _id: "humans:gia", name: "Gia Guide", email: "gia@example.com", role: "Human" }, role: { isOwner: true, guiding: true, features: ["edit", "people", "campCards"] } as { isOwner: boolean; guiding: boolean; features: string[] } };

vi.mock("robustness-core/data/generic.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/generic.server")>()),
  query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[] }) => {
    if (sql.includes("FROM vault_folders")) {
      return [db.folders.filter((f) => params.parentIds!.includes(f.parent_folder_id ?? "")).map((f) => raw("vault_folders", f))];
    }
    if (sql.includes("FROM file_refs")) return [db.files.filter((f) => params.folderIds!.includes(f.folder_id)).map((f) => raw("file_refs", f))];
    throw new Error(`unexpected query: ${sql}`);
  }),
}));
vi.mock("robustness-core/data/vault.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/vault.server")>()),
  getFileRefById: vi.fn(async (id: string) => db.files.find((f) => f._id === id)),
  createFileRef: vi.fn(async (data: { name: string; content: string; folder_id: string }) => {
    const file = { _id: `new-${made++}`, name: data.name, content: data.content, folder_id: data.folder_id, updated_at: NOW, md_versions: [] };
    db.files.push(file);
    return file;
  }),
  updateFileRef: vi.fn(async (id: string, updates: Partial<File>) => {
    const file = db.files.find((f) => f._id === id);
    if (!file) return undefined;
    Object.assign(file, updates);
    return file;
  }),
  deleteFileRef: vi.fn(async (id: string) => {
    db.files = db.files.filter((f) => f._id !== id);
  }),
}));
vi.mock("../modules/auth/auth.server", () => ({ getUser: vi.fn(async () => session.user) }));
vi.mock("../data/projectN03Page.server", () => ({ openProjectN03: vi.fn(async () => ({ folder: PROJECT, role: session.role })) }));
vi.mock("../data/nav.server", () => ({ navFor: vi.fn(async () => ({})) }));

const { addCard, deleteCard, fileCard, loadProjectN03, planRevision, saveCard, saveRoutePlan, saveSummary, setCheck } = await import(
  "robustness-core/data/projectN03.server"
);
const { CHECKS, POSITION_WORDS, campChecks, cardAuthor, cardFiling, clearChecks, documentBody, routeText, withCheck } = await import(
  "robustness-core/data/projectN03"
);
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const vault = await import("robustness-core/data/vault.server");
const { CampStateIcon } = await import("../components/project-n03/PlaceTools");
const { CampChecks, CheckLine } = await import("../components/project-n03/CampChecks");
const { PlaceContent, FilingKeys, Sheet, actsOnCards, cardKeyFor, filedAfter, isTyping } = await import("../components/project-n03/PlaceContent");
const { askToSend } = await import("../components/project-n03/useFilingQueue");
const { ProjectMap } = await import("../components/project-n03/ProjectMap");
const page = await import("../routes/project-n03.$folderId");

const NOW = new Date().toISOString();
const PROJECT = { _id: "proj", human_id: "owner", name: "Hillside House" } as never;
const GIA = { id: "humans:gia", name: "Gia Guide" };
const GUS = { id: "humans:gus", name: "Gus Guide" };
const CAL = { id: "humans:cal", name: "Cal Crafter" };

const file = (_id: string, name: string, folder_id: string, content: string): File => ({ _id, name, folder_id, content, updated_at: NOW, md_versions: [] });
const stored = (id: string) => db.files.find((f) => f._id === id)!.content;
const meta = (content: string) => parseYaml(splitFrontmatter(content).frontmatter ?? "") as Record<string, any>;

// A project made before checks existed: nothing in it says anything of them.
const ORIENT = "---\ntitle: Orient\nstart: 2026-09-01T09:00:00.000Z\nend: 2026-09-20T09:00:00.000Z\n---\nWhere the project starts.\n";
const DESIGN = "---\ntitle: Design\nstart: 2026-09-20T09:00:00.000Z\n---\nDrawing the house.\n";
const BUILD = "---\ntitle: Build\n---\n";

beforeEach(() => {
  session.user = { _id: "humans:gia", name: "Gia Guide", email: "gia@example.com", role: "Human" };
  session.role = { isOwner: true, guiding: true, features: ["edit", "people", "campCards"] };
  vi.mocked(vault.updateFileRef).mockClear();
  db.folders = [
    { _id: "orient", name: "0-orient", parent_folder_id: "proj" },
    { _id: "design", name: "1-design", parent_folder_id: "proj" },
    { _id: "soils", name: "side-1-soils", parent_folder_id: "design" },
    { _id: "build", name: "2-build", parent_folder_id: "proj" },
  ];
  db.files = [
    file("orient-camp", "camp.md", "orient", ORIENT),
    file("c1", "project-card-1.md", "orient", "First notes.\n"),
    file("design-camp", "camp.md", "design", DESIGN),
    file("c7", "project-card-7.md", "design", "The owners haven't picked a faucet.\n"),
    file("soils-quest", "quest.md", "soils", "---\ntitle: Soils\n---\n"),
    file("c8", "project-card-8.md", "soils", "# Six cores\n\nAll clay.\n"),
    file("build-camp", "camp.md", "build", BUILD),
  ];
});

const KEYS = ["drawings-and-specs", "existing-conditions", "client-decisions", "materials", "trades-and-sequence"];
const positions = (id: string) => campChecks(stored(id)).map((check) => check.position);

describe("a camp's five checks", () => {
  it("every camp has the same five, each not looked at, on a project made before there were any", () => {
    for (const camp of ["orient-camp", "design-camp", "build-camp"]) {
      expect(campChecks(stored(camp)).map((check) => check.key)).toEqual(KEYS);
      expect(positions(camp)).toEqual(Array(5).fill("not-looked-at"));
    }
    expect(campChecks(null)).toHaveLength(5);
  });

  it("a camp nobody has set a check on is stored as it was: opening the page writes nothing", async () => {
    await page.loader({ request: new Request("http://x/project-n03/proj"), params: { folderId: "proj" }, context: {} } as never);
    expect(stored("design-camp")).toBe(DESIGN);
    expect(stored("build-camp")).toBe(BUILD);
    expect(vault.updateFileRef).not.toHaveBeenCalled();
  });

  it("a check is set to any of the three, back to not looked at too, and the rest of the camp.md stays", async () => {
    expect(await setCheck(PROJECT, "design", "materials", "open", GIA)).toEqual({ ok: true });
    expect(positions("design-camp")).toEqual(["not-looked-at", "not-looked-at", "not-looked-at", "open", "not-looked-at"]);
    await setCheck(PROJECT, "design", "materials", "clear", GIA);
    expect(positions("design-camp")[3]).toBe("clear");
    await setCheck(PROJECT, "design", "materials", "not-looked-at", GIA);
    expect(positions("design-camp")[3]).toBe("not-looked-at");
    expect(meta(stored("design-camp"))).toMatchObject({ title: "Design", start: "2026-09-20T09:00:00.000Z" });
    expect(stored("design-camp")).toContain("Drawing the house.");
  });

  it("setting one writes down who and when, and setting it again replaces both", async () => {
    await setCheck(PROJECT, "design", "drawings-and-specs", "open", GIA, new Date("2026-12-01T10:00:00Z"));
    expect(campChecks(stored("design-camp"))[0]).toMatchObject({ by: GIA, at: "2026-12-01T10:00:00.000Z" });
    await setCheck(PROJECT, "design", "drawings-and-specs", "clear", GUS, new Date("2026-12-05T10:00:00Z"));
    expect(campChecks(stored("design-camp"))[0]).toMatchObject({ position: "clear", by: GUS, at: "2026-12-05T10:00:00.000Z" });
    expect(stored("design-camp")).not.toContain("Gia");
    // A check nobody set says nobody did.
    expect(campChecks(stored("design-camp"))[1]).toMatchObject({ by: null, at: null });
  });

  it("a check is not its words: the file keeps the key, so renaming one keeps what was set", async () => {
    await setCheck(PROJECT, "design", "client-decisions", "clear", GIA);
    expect(Object.keys(meta(stored("design-camp")).checks)).toEqual(["client-decisions"]);
    for (const { name } of CHECKS) expect(stored("design-camp")).not.toContain(name);
    // These are what files hold. Change a check's words freely; not its key.
    expect(CHECKS.map((check) => check.key)).toEqual(KEYS);
  });

  it("a side-quest has no checks, and only a camp of this project takes one", async () => {
    expect(await setCheck(PROJECT, "soils", "materials", "clear", GIA)).toMatchObject({ ok: false, status: 404 });
    expect(await setCheck(PROJECT, "nowhere", "materials", "clear", GIA)).toMatchObject({ ok: false, status: 404 });
    expect(stored("soils-quest")).toBe("---\ntitle: Soils\n---\n");
  });

  it("adding or removing cards changes nothing about a camp's checks", async () => {
    await setCheck(PROJECT, "design", "materials", "clear", GIA);
    const before = stored("design-camp");
    const added = await addCard(PROJECT, "design", "Another card.", CAL);
    await addCard(PROJECT, "soils", "And one in the side-quest.");
    if (added.ok) await deleteCard(PROJECT, added.cardId);
    await deleteCard(PROJECT, "c7");
    expect(stored("design-camp")).toBe(before);
    expect(clearChecks(stored("design-camp"))).toEqual([false, false, false, true, false]);
  });

  it("saving the camp's summary keeps its checks", async () => {
    await setCheck(PROJECT, "design", "materials", "clear", GIA);
    await saveSummary(PROJECT, "design", "New words.\n");
    expect(positions("design-camp")[3]).toBe("clear");
  });

  it("checks written in a way that can't be read are not looked at, and the camp still reads", () => {
    expect(campChecks("---\ntitle: X\nchecks: nonsense\n---\n").map((c) => c.position)).toEqual(Array(5).fill("not-looked-at"));
    expect(campChecks("---\ntitle: X\nchecks:\n  materials:\n    is: maybe\n---\n")[3]).toMatchObject({ position: "not-looked-at" });
    expect(withCheck("---\ntitle: X\n---\n", "materials", { is: null })).toBe("---\ntitle: X\n---\n");
  });
});

/** The camp.md the first pass wrote: a check that points at cards. */
const POINTED = "---\ntitle: Design\nstart: 2026-09-20T09:00:00.000Z\nchecks:\n  materials:\n    is: open\n    by: Gia Guide\n    by-id: humans:gia\n    at: 2026-12-24T18:00:00.000Z\n    cards:\n      - c7\n      - gone\n---\nDrawing the house.\n";

describe("a camp made by hand", () => {
  it("a camp made by hand, with no camp.md, is given one when a check is called", async () => {
    db.folders.push({ _id: "permits", name: "3-permits", parent_folder_id: "proj" });
    expect(await setCheck(PROJECT, "permits", "materials", "clear", GIA)).toEqual({ ok: true });
    const made = db.files.find((f) => f.folder_id === "permits")!;
    expect(made.name).toBe("camp.md");
    expect(meta(made.content)).toMatchObject({ title: "Permits", checks: { materials: { is: "clear" } } });
  });
});

describe("a camp.md from the first pass, with cards listed under a check", () => {
  it("still opens, where the check stands is read, and the list is ignored", async () => {
    db.files.find((f) => f._id === "design-camp")!.content = POINTED;
    const data = await open("?camp=design");
    expect(data.checks![3]).toEqual({ key: "materials", position: "open" });
    expect(data.cards.map((card) => card.id)).toEqual(["c7"]);
    expect(data.cards[0].filed).toEqual([]);
    expect((await open("?camp=design&check=materials")).cards).toEqual([]);
    expect(stored("design-camp")).toBe(POINTED);
  });

});

describe("filing a card under a check", () => {
  it("under none, one or several, in the checks' order, and out again; with no check, out from under all", async () => {
    expect(cardFiling(stored("c7"))).toEqual([]);
    expect(await fileCard(PROJECT, "c7", "materials", true)).toEqual({ ok: true });
    expect(await fileCard(PROJECT, "c7", "client-decisions", true)).toEqual({ ok: true });
    expect(cardFiling(stored("c7"))).toEqual(["client-decisions", "materials"]);
    await fileCard(PROJECT, "c7", "materials", false);
    expect(cardFiling(stored("c7"))).toEqual(["client-decisions"]);
    await fileCard(PROJECT, "c7", "materials", true);
    await fileCard(PROJECT, "c7", null, false);
    expect(cardFiling(stored("c7"))).toEqual([]);
    // Under none, it is stored as it was before anyone filed it.
    expect(stored("c7")).toBe("The owners haven't picked a faucet.\n");
  });

  it("changes only what the card is filed under: not its words, not who added it, no check, no dot, nothing about who called one", async () => {
    await setCheck(PROJECT, "design", "materials", "open", GUS, new Date("2026-12-01T10:00:00Z"));
    const added = await addCard(PROJECT, "design", "Tile is on a six week lead.", CAL);
    if (!added.ok) throw new Error("not added");
    const camp = stored("design-camp");
    const before = await open("?camp=design");
    await fileCard(PROJECT, added.cardId, "materials", true);
    await fileCard(PROJECT, "c8", "materials", true);
    expect(stored("design-camp")).toBe(camp);
    expect(campChecks(stored("design-camp"))[3]).toMatchObject({ position: "open", by: GUS, at: "2026-12-01T10:00:00.000Z" });
    expect((await open("?camp=design")).clear).toEqual(before.clear);
    expect(meta(stored(added.cardId))).toEqual({ "added-by": "Cal Crafter", "added-by-id": "humans:cal", "filed-under": ["materials"] });
    // The whole of its fields: nothing says who filed it, or when.
    expect(documentBody(stored(added.cardId))).toBe("Tile is on a six week lead.");
    await fileCard(PROJECT, added.cardId, "materials", false);
    expect(stored("design-camp")).toBe(camp);
  });

  it("filing it where it already is writes nothing", async () => {
    await fileCard(PROJECT, "c7", "materials", true);
    vi.mocked(vault.updateFileRef).mockClear();
    expect(await fileCard(PROJECT, "c7", "materials", true)).toEqual({ ok: true });
    expect(await fileCard(PROJECT, "c1", "materials", false)).toEqual({ ok: true });
    expect(await fileCard(PROJECT, "c1", null, false)).toEqual({ ok: true });
    expect(vault.updateFileRef).not.toHaveBeenCalled();
  });

  it("only a card of this project", async () => {
    db.files.push(file("elsewhere", "project-card-3.md", "another-project", "Not ours.\n"));
    expect(await fileCard(PROJECT, "elsewhere", "materials", true)).toMatchObject({ ok: false, status: 404 });
    expect(await fileCard(PROJECT, "design-camp", "materials", true)).toMatchObject({ ok: false, status: 404 });
    expect(stored("elsewhere")).toBe("Not ours.\n");
    expect(stored("design-camp")).toBe(DESIGN);
  });

  it("survives someone else editing the card, an edit saved from a page read before the filing too", async () => {
    // Cal opens the card to edit it; the page has its words as they were.
    const cal = (await open("?camp=design")).cards.find((card) => card.id === "c7")!;
    await fileCard(PROJECT, "c7", "client-decisions", true);
    // Cal saves: the action is sent the words alone.
    expect(await act({ intent: "save-card", card: "c7", body: `${cal.body}They picked one.\n` })).toEqual({ ok: true });
    expect(cardFiling(stored("c7"))).toEqual(["client-decisions"]);
    expect(documentBody(stored("c7"))).toBe("The owners haven't picked a faucet.\nThey picked one.\n");
  });

  it("calling a check changes no card", async () => {
    await fileCard(PROJECT, "c7", "materials", true);
    const cards = ["c1", "c7", "c8"].map(stored);
    await setCheck(PROJECT, "design", "materials", "clear", GIA);
    await setCheck(PROJECT, "design", "client-decisions", "open", GIA);
    expect(["c1", "c7", "c8"].map(stored)).toEqual(cards);
  });

  it("adding a card stores nothing about checks: the action takes none, whatever the page was looking at", async () => {
    const answer = (await act({ intent: "add-card", place: "design", body: "1 2 3 4 5 0 are only digits here.", check: "materials" })) as { cardId: string };
    expect(meta(stored(answer.cardId))).toEqual({ "added-by": "Gia Guide", "added-by-id": "humans:gia" });
    expect(cardFiling(stored(answer.cardId))).toEqual([]);
    expect(stored("design-camp")).toBe(DESIGN);
  });

  it("a card from before keeps its words, and a camp nobody has called or filed on is stored as it was", async () => {
    await open("?camp=design");
    await open("?camp=design&check=materials");
    expect(stored("c7")).toBe("The owners haven't picked a faucet.\n");
    expect(stored("c8")).toBe("# Six cores\n\nAll clay.\n");
    expect(stored("design-camp")).toBe(DESIGN);
    expect(vault.updateFileRef).not.toHaveBeenCalled();
  });
});

describe("what the page shows of the cards", () => {
  it("with no check pressed, each card of the place once, and a side-quest's cards stay in the side-quest", async () => {
    await fileCard(PROJECT, "c7", "materials", true);
    await fileCard(PROJECT, "c7", "client-decisions", true);
    await fileCard(PROJECT, "c8", "materials", true);
    const camp = await open("?camp=design");
    expect(camp.pressed).toBeNull();
    expect(camp.cards.map((card) => card.id)).toEqual(["c7"]);
    expect(camp.cards[0].filed).toEqual(["client-decisions", "materials"]);
    expect((await open("?quest=soils")).cards.map((card) => [card.id, card.filed])).toEqual([["c8", ["materials"]]]);
  });

  it("with a check pressed, the cards filed under it and no others, a side-quest's among them and said to be", async () => {
    await addCard(PROJECT, "design", "Not filed anywhere.", CAL);
    await fileCard(PROJECT, "c7", "client-decisions", true);
    await fileCard(PROJECT, "c8", "materials", true);
    await fileCard(PROJECT, "c1", "materials", true);
    const materials = await open("?camp=design&check=materials");
    expect(materials.pressed).toBe("materials");
    // Not c1: it is another camp's.
    expect(materials.cards.map((card) => [card.id, card.where])).toEqual([["c8", "Soils"]]);
    expect((await open("?camp=design&check=client-decisions")).cards.map((card) => [card.id, card.where])).toEqual([["c7", null]]);
    expect((await open("?camp=design&check=drawings-and-specs")).cards).toEqual([]);
    // A check there isn't, and a side-quest, which has none: all the cards.
    expect((await open("?camp=design&check=weather")).pressed).toBeNull();
    expect((await open("?quest=soils&check=materials")).pressed).toBeNull();
  });
});

// Pages gone stale, one write after the other: what each sends is its
// own part, and the server reads the file again. Two writes to one file
// that overlap on the server are not held apart, and the later one wins.
describe("two people at once, each on a page read before the other wrote", () => {
  it("two different checks called from two pages both land", async () => {
    expect(await act({ intent: "set-check", camp: "design", check: "materials", position: "clear" })).toEqual({ ok: true });
    session.user = { _id: "humans:cal", name: "Cal Crafter", email: "cal@example.com", role: "Human" };
    session.role = { isOwner: true, guiding: false, features: ["edit", "campCards"] };
    expect(await act({ intent: "set-check", camp: "design", check: "drawings-and-specs", position: "open" })).toEqual({ ok: true });
    expect(positions("design-camp")).toEqual(["open", "not-looked-at", "not-looked-at", "clear", "not-looked-at"]);
    expect(campChecks(stored("design-camp"))[3].by).toEqual(GIA);
    expect(campChecks(stored("design-camp"))[0].by).toEqual(CAL);
  });

  it("a card filed while a check is called, two cards filed, and a summary saved: all land", async () => {
    await open("?camp=design");
    expect(await act({ intent: "file-card", card: "c7", check: "materials", filed: "1" })).toEqual({ ok: true });
    expect(await act({ intent: "set-check", camp: "design", check: "materials", position: "open" })).toEqual({ ok: true });
    expect(await act({ intent: "file-card", card: "c8", check: "materials", filed: "1" })).toEqual({ ok: true });
    expect(await act({ intent: "save-summary", place: "design", body: "New words.\n" })).toEqual({ ok: true });
    expect(cardFiling(stored("c7"))).toEqual(["materials"]);
    expect(cardFiling(stored("c8"))).toEqual(["materials"]);
    expect(positions("design-camp")[3]).toBe("open");
    expect(documentBody(stored("design-camp"))).toBe("New words.\n");
  });

  it("a call or a filing made while a Plan route draft is open does not stop the draft saving, and is still there afterwards", async () => {
    const drafted = await loadProjectN03(PROJECT);
    const revision = planRevision(drafted.project, drafted.content);
    const route = drafted.project.camps.map((camp) => ({
      id: camp.id,
      title: camp.title,
      summary: camp.id === "build" ? "Framing first.\n" : camp.about ? documentBody(drafted.content.get(camp.about) ?? "") : "",
      phaseStart: camp.phaseStart ?? "",
      from: "",
      sideQuests: camp.sideQuests.map((quest) => ({ id: quest.id, title: quest.title })),
    }));
    await setCheck(PROJECT, "build", "materials", "clear", GIA);
    await setCheck(PROJECT, "design", "drawings-and-specs", "open", GIA);
    await fileCard(PROJECT, "c7", "client-decisions", true);
    expect(await saveRoutePlan(PROJECT, revision, JSON.stringify(route))).toEqual({ ok: true });
    const after = await loadProjectN03(PROJECT);
    expect(documentBody(stored("build-camp"))).toBe("Framing first.\n");
    expect(positions("build-camp")[3]).toBe("clear");
    expect(positions("design-camp")[0]).toBe("open");
    expect(cardFiling(stored("c7"))).toEqual(["client-decisions"]);
    // A file whose front matter was written by hand reads the same to a
    // draft before and after the app first rewrites it.
    const hand = '---\ntitle: "Design"   # by hand\nstart: 2026-09-20T09:00:00.000Z\n---\nWords.\n';
    expect(routeText(withCheck(hand, "materials", { is: "open" }))).toBe(routeText(hand));
    expect(routeText(hand)).not.toBe(routeText(hand.replace("Words.", "Other words.")));
    expect(routeText(hand)).not.toBe(routeText(hand.replace("Design", "Build")));
    // What the draft does care about still refuses it: a card's words.
    const again = planRevision(after.project, after.content);
    await saveCard(PROJECT, "c7", "Other words.\n");
    expect(await saveRoutePlan(PROJECT, again, JSON.stringify(route))).toMatchObject({ ok: false, status: 409 });
  });
});

async function open(search = "") {
  const answer = await page.loader({ request: new Request(`http://x/project-n03/proj${search}`), params: { folderId: "proj" }, context: {} } as never);
  return answer as Exclude<typeof answer, Response>;
}
async function act(fields: Record<string, string>) {
  const body = new URLSearchParams(fields);
  return page.action({ request: new Request("http://x/project-n03/proj", { method: "POST", body }), params: { folderId: "proj" }, context: {} } as never);
}

describe("who calls a check and who files a card", () => {
  const set = { intent: "set-check", camp: "design", check: "materials", position: "clear" };
  const fileIt = { intent: "file-card", card: "c7", check: "materials", filed: "1" };

  it("a Guide and a Crafter each do both, and the one who called is written down", async () => {
    expect(await act(set)).toEqual({ ok: true });
    expect(await act(fileIt)).toEqual({ ok: true });
    expect(campChecks(stored("design-camp"))[3]).toMatchObject({ position: "clear", by: GIA });
    session.user = { _id: "humans:cal", name: "Cal Crafter", email: "cal@example.com", role: "Human" };
    session.role = { isOwner: true, guiding: false, features: ["edit", "campCards"] };
    expect(await act({ ...set, position: "open" })).toEqual({ ok: true });
    expect(await act({ ...fileIt, card: "c8", check: "drawings-and-specs" })).toEqual({ ok: true });
    expect(await act({ ...fileIt, check: "", filed: "0" })).toEqual({ ok: true });
    expect(campChecks(stored("design-camp"))[3]).toMatchObject({ position: "open", by: CAL });
    expect(cardFiling(stored("c8"))).toEqual(["drawings-and-specs"]);
    expect(cardFiling(stored("c7"))).toEqual([]);
  });

  it("anyone else is refused both by the action, and nothing is written", async () => {
    session.role = { isOwner: false, guiding: false, features: [] };
    await expect(act(set)).rejects.toMatchObject({ init: { status: 403 } });
    await expect(act(fileIt)).rejects.toMatchObject({ init: { status: 403 } });
    await expect(act({ ...fileIt, check: "", filed: "0" })).rejects.toMatchObject({ init: { status: 403 } });
    expect(stored("design-camp")).toBe(DESIGN);
    expect(stored("c7")).toBe("The owners haven't picked a faucet.\n");
  });

  it("a check or a position there isn't is refused", async () => {
    await expect(act({ ...set, check: "weather" })).rejects.toMatchObject({ init: { status: 400 } });
    await expect(act({ ...set, position: "done" })).rejects.toMatchObject({ init: { status: 400 } });
    await expect(act({ ...fileIt, check: "weather" })).rejects.toMatchObject({ init: { status: 400 } });
    // No check means out from under all: it can't be asked to file.
    await expect(act({ ...fileIt, check: "", filed: "1" })).rejects.toMatchObject({ init: { status: 400 } });
    await expect(act({ ...fileIt, filed: "yes" })).rejects.toMatchObject({ init: { status: 400 } });
    expect(stored("design-camp")).toBe(DESIGN);
    expect(stored("c7")).toBe("The owners haven't picked a faucet.\n");
  });

  it("the page offers both to whoever writes the project, and tells everyone the checks and the filing", async () => {
    await setCheck(PROJECT, "design", "materials", "clear", GUS);
    await fileCard(PROJECT, "c7", "materials", true);
    session.role = { isOwner: true, guiding: false, features: ["edit", "campCards"] };
    const crafter = await open("?camp=design");
    expect(crafter.canEdit).toBe(true);
    expect(JSON.stringify(crafter)).not.toContain("Gus Guide");
    session.role = { isOwner: false, guiding: false, features: [] };
    // Someone with nothing on a No.3 project: an Observer. (A Client writes cards since 2026-12-29.)
    const reader = await open("?camp=design");
    expect(reader.canEdit).toBe(false);
    expect(reader.checks!.map((check) => check.position)).toEqual(["not-looked-at", "not-looked-at", "not-looked-at", "clear", "not-looked-at"]);
    expect(reader.cards[0].filed).toEqual(["materials"]);
    expect(reader.clear.design).toEqual([false, false, false, true, false]);
    // Who called it is kept, and told to nobody yet.
    expect(JSON.stringify(reader)).not.toContain("Gus Guide");
    // A side-quest has none to tell.
    expect((await open("?quest=soils")).checks).toBeNull();
  });
});

describe("the strip, the line and a card, as drawn", () => {
  const inRouter = (element: JSX.Element) => renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
  const checks = [
    { key: "client-decisions" as const, position: "open" as const },
    { key: "materials" as const, position: "clear" as const },
  ];
  const strip = (pressed: (typeof checks)[number]["key"] | null = null, list = checks) =>
    inRouter(<CampChecks checks={list} pressed={pressed} to={(key) => (key ? `/?check=${key}` : "/")} />);

  it("the strip shows five checks in their order and where each stands, and no count, no card and nothing that calls", () => {
    const html = strip();
    expect([...html.matchAll(/data-n03-check="([^"]+)"/g)].map((m) => m[1])).toEqual(KEYS);
    for (const { name } of CHECKS) expect(html).toContain(`>${name}<`);
    expect(html.match(/data-position="not-looked-at"/g)).toHaveLength(3);
    expect(html).toContain(POSITION_WORDS.open);
    expect(html.match(new RegExp(POSITION_WORDS["not-looked-at"], "g"))).toHaveLength(3);
    // No count of anything, and no card.
    expect(html.replace(/<[^>]*>/g, " ")).not.toMatch(/\d/);
    expect(html).not.toContain("Card");
    expect(html).not.toContain('role="button"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<input");
  });

  it("an untouched camp shows all five too", () => {
    expect(strip(null, []).match(/data-position="not-looked-at"/g)).toHaveLength(5);
  });

  it("while a sheet is being written on, the names and the way back are words and not links", () => {
    const html = inRouter(<CampChecks checks={checks} pressed="materials" held to={() => "/"} />);
    expect(html).not.toContain("<a ");
    expect(html.match(/data-n03-check="/g)).toHaveLength(5);
    const line = inRouter(<CheckLine campId="design" check={checks[0]} canCall held all="/all" />);
    expect(line).not.toContain("<a ");
    expect(line).toContain("All cards");
  });

  it("a check's name goes to its cards, and the one pressed goes back to all of them", () => {
    const html = strip("materials");
    expect(html).toMatch(/data-n03-check="client-decisions"[^>]*href="\/\?check=client-decisions"/);
    expect(html).toMatch(/aria-current="true"[^>]*data-n03-check="materials"[^>]*href="\/"/);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it("the line over a check's cards gives whoever works the camp the three to choose from, and everyone the way back", () => {
    const line = (canCall: boolean) => inRouter(<CheckLine campId="design" check={checks[0]} canCall={canCall} all="/all" />);
    expect(line(true).match(/role="button"/g)).toHaveLength(3);
    expect(line(true).match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(line(true)).toMatch(/aria-pressed="true"[^>]*>Something open</);
    expect(line(false)).not.toContain('role="button"');
    for (const html of [line(true), line(false)]) expect(html).toMatch(/href="\/all"[^>]*>All cards</);
  });

  const cards = [
    { id: "c7", number: 7, body: "Words.", author: "Cal Crafter", filed: ["client-decisions" as const, "materials" as const] },
    { id: "c9", number: 9, body: "More words.", author: null, filed: [] },
  ];
  const place = (canEdit: boolean) => inRouter(<PlaceContent placeId="design" summary="The camp's own words." cards={cards} canEdit={canEdit} />);

  it("what a card is filed under is said in the checks' words at its foot, to everyone, and a card under none says nothing", () => {
    for (const html of [place(true), place(false)]) {
      expect(html).toMatch(/data-n03-filed="true"[^>]*>Client decisions · Materials</);
      expect(html.match(/data-n03-filed/g)).toHaveLength(1);
    }
  });

  // These cards say nothing about themselves. A waiting need at rest has Answer: `projectN03Needs.test.tsx`.
  it("an ordinary card at rest has nothing to press, whoever looks, and there is no menu; a reader gets nothing to press anywhere", () => {
    const head = (html: string) => html.split('data-n03-card="c7"')[1].split('data-n03-card="c9"')[0];
    expect(head(place(true))).not.toContain("<button");
    expect(place(true)).not.toContain('aria-haspopup="menu"');
    expect(place(false)).not.toContain("<button");
  });

  it("the current card gives someone who writes Edit and Delete in plain words on its head, Delete in red", () => {
    const html = renderToStaticMarkup(
      <Sheet label="Card 7" body="Words." canEdit editing={false} busy={false} error={null} current onEdit={() => {}} onCancel={() => {}} onSave={() => {}} onDelete={() => {}} />,
    );
    expect([...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1])).toEqual(["Edit", "Delete"]);
    expect(html).toMatch(/<button[^>]*style="color:[^"]*danger[^"]*"[^>]*>Delete</);
    expect(html).not.toMatch(/<button[^>]*style="color:[^>]*>Edit</);
  });

  it("a card can hold the keyboard and says which card it is, whoever looks", () => {
    for (const html of [place(true), place(false)]) {
      const card = html.split('data-n03-card="c7"')[0].split("<div").pop()! + html.split('data-n03-card="c7"')[1].split(">")[0];
      for (const said of ['tabindex="0"', 'role="group"', 'aria-label="Card 7 · Cal Crafter"']) expect(card).toContain(said);
      expect(html.match(/role="status"/g)).toHaveLength(1);
    }
  });

  // Which card is the current one is the page's to hold, and a browser's
  // to show: no card is current on a page nobody has pressed.
  it("until a card is chosen the page has no filing keys on it, whoever looks", () => {
    for (const html of [place(true), place(false)]) expect(html).not.toContain("data-n03-filing");
  });

  it("the current card's filing keys: the five checks in order, each in one word with its key, the ones it is under pressed in", () => {
    const html = renderToStaticMarkup(<FilingKeys filed={["client-decisions", "materials"]} onFile={() => {}} />);
    const keys = [...html.matchAll(/role="button"[^>]*aria-pressed="(true|false)"[^>]*>(.*?)<\/span><\/span>/g)].map((m) => [m[2].replace(/<[^>]+>/g, ""), m[1]]);
    expect(keys).toEqual([
      ["Specs 1", "false"],
      ["Conditions 2", "false"],
      ["Client 3", "true"],
      ["Materials 4", "true"],
      ["Sequencing 5", "false"],
    ]);
    // 0 is said while there is something to clear, in plain words, not as a sixth key.
    expect(html).toMatch(/<button[^>]*aria-keyshortcuts="0"[^>]*>Clear 0<\/button>/);
    expect(renderToStaticMarkup(<FilingKeys filed={[]} onFile={() => {}} />)).not.toContain("Clear");
    // The arrows are not on the card: they are keys to be found.
    expect(html).not.toMatch(/←|→/);
    // One word each. Which word is Austin's: not always one of the name's own.
    for (const check of CHECKS) expect(check.short).toMatch(/^[A-Z][a-z]+$/);
  });

  it("the summary is the camp's own words: no sheet under it and no name over it", () => {
    const html = place(false);
    const summary = html.split("data-n03-summary")[1].split("n03-sheet")[0];
    expect(summary).toContain("The camp&#x27;s own words.");
    expect(html).not.toMatch(/n03-sheet[^>]*data-n03-summary/);
    expect(html).not.toContain(">Summary<");
    // Each card once, on a sheet.
    expect(html.match(/class="[^"]*n03-sheet[ "]/g)).toHaveLength(2);
  });
});

// What a key press asks for, and what a press toggles from. The handler
// that listens on the page (which card is current, a key held down, a
// dialog open, the asks going one at a time) is a browser's to show.
describe("the keys on a card", () => {
  const press = (key: string, over: Partial<Parameters<typeof cardKeyFor>[0]> = {}) =>
    cardKeyFor({ key, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false, ...over });

  it("1 to 5 are the five checks in their order, and 0 is none of them", () => {
    expect(["1", "2", "3", "4", "5"].map((key) => press(key))).toEqual(KEYS.map((check) => ({ check })));
    expect(press("0")).toEqual({ none: true });
    for (const key of ["6", "7", "8", "9"]) expect(press(key)).toBeNull();
  });

  it("the right arrow is the next card and the left arrow the one before, and so are j and k", () => {
    expect(press("ArrowRight")).toEqual({ move: 1 });
    expect(press("ArrowLeft")).toEqual({ move: -1 });
    expect(press("j")).toEqual({ move: 1 });
    expect(press("k")).toEqual({ move: -1 });
    // With Caps Lock on too.
    expect(press("J")).toEqual({ move: 1 });
    expect(press("K")).toEqual({ move: -1 });
    // Up and down are the page's, to scroll; with Shift an arrow selects text.
    for (const key of ["ArrowUp", "ArrowDown"]) expect(press(key)).toBeNull();
    expect(press("ArrowRight", { shiftKey: true })).toBeNull();
  });

  it("no key edits or deletes a card", () => {
    for (const key of ["e", "d", "x", "Delete", "Backspace", "Enter", " ", "Escape", "n"]) expect(press(key)).toBeNull();
  });

  it("held with Command, Control or Alt a key is the browser's or the system's", () => {
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { defaultPrevented: true }]) {
      expect(press("1", over)).toBeNull();
      expect(press("j", over)).toBeNull();
    }
  });

  it("a press toggles from what the card will be under once the asks before it have landed, the one on its way too", () => {
    const ask = (check: "materials" | "drawings-and-specs" | null, filed: boolean, card = "c7") => ({ card, check, filed });
    expect(filedAfter([], [], "c7", "materials")).toBe(false);
    expect(filedAfter(["materials"], [], "c7", "materials")).toBe(true);
    // Pressed twice before the page has read again: the second undoes the first.
    expect(filedAfter([], [ask("materials", true)], "c7", "materials")).toBe(true);
    expect(filedAfter([], [ask("materials", true), ask("materials", false)], "c7", "materials")).toBe(false);
    // Out from under all, then under one again.
    expect(filedAfter(["materials"], [ask(null, false)], "c7", "materials")).toBe(false);
    expect(filedAfter(["materials"], [ask(null, false), ask("materials", true)], "c7", "materials")).toBe(true);
    // Another check's ask, and another card's, change nothing here.
    expect(filedAfter([], [ask("drawings-and-specs", true), ask("materials", true, "c8")], "c7", "materials")).toBe(false);
  });

  it("asks go one at a time, and one for the card being edited waits with those behind it", () => {
    const a = { card: "c7", check: "materials" as const, filed: true };
    const b = { card: "c9", check: "drawings-and-specs" as const, filed: true };
    expect(askToSend([], false, null)).toBeNull();
    expect(askToSend([a, b], false, null)).toBe(a);
    // One is on its way.
    expect(askToSend([a, b], true, null)).toBeNull();
    // c7's words are being edited: its ask waits, and c9's behind it.
    expect(askToSend([a, b], false, "c7")).toBeNull();
    expect(askToSend([b, a], false, "c7")).toBe(b);
  });

  it("the keys are the cards' from the body of the page and the map, not from a sheet being written on or the backpack", () => {
    const inside = (selector: string | null) => ({ isContentEditable: false, tagName: "BUTTON", closest: (asked: string) => (selector && asked.includes(selector) ? {} : null) });
    expect(actsOnCards({ isContentEditable: false, tagName: "BODY", closest: () => null })).toBe(true);
    expect(actsOnCards(inside(null))).toBe(true);
    expect(actsOnCards(inside("[data-n03-writing]"))).toBe(false);
    expect(actsOnCards(inside("[data-n03-backpack]"))).toBe(false);
    expect(actsOnCards({ isContentEditable: true, tagName: "DIV", closest: () => null })).toBe(false);
    expect(actsOnCards(null)).toBe(true);
  });

  it("a digit typed while writing is a digit: in a field or an editor a key asks nothing", () => {
    expect(isTyping({ isContentEditable: true, tagName: "DIV" })).toBe(true);
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(isTyping({ isContentEditable: false, tagName })).toBe(true);
    // A player's arrows are its own; a link or a button is not typing.
    for (const tagName of ["VIDEO", "AUDIO"]) expect(isTyping({ isContentEditable: false, tagName })).toBe(true);
    for (const tagName of ["BODY", "A", "BUTTON", "SPAN"]) expect(isTyping({ isContentEditable: false, tagName })).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});

describe("the dot", () => {
  const dot = (state: "reached" | "focus" | "upcoming", clear?: boolean[]) => renderToStaticMarkup(<CampStateIcon state={state} clear={clear} />);
  const cleared = (html: string) => [...html.matchAll(/data-n03-check="([^"]+)" data-clear="true"/g)].map((m) => m[1]);

  it("on the focus and on a camp ahead, draws five sections, and the clear ones are the checks that are clear", () => {
    for (const state of ["focus", "upcoming"] as const) {
      expect(dot(state).match(/data-n03-check=/g)).toHaveLength(5);
      expect(cleared(dot(state))).toEqual([]);
      expect(cleared(dot(state, [true, false, true, false, false]))).toEqual(["drawings-and-specs", "client-decisions"]);
      expect(cleared(dot(state, [true, true, true, true, true]))).toHaveLength(5);
    }
  });

  it("each check keeps its own place on the ring, whatever the others are", () => {
    const place = (html: string, key: string) => new RegExp(`d="M ([\\d.]+ [\\d.]+)[^"]*" data-n03-check="${key}"`).exec(html)![1];
    const alone = dot("upcoming", [false, false, true, false, false]);
    const among = dot("upcoming", [true, true, true, true, true]);
    expect(place(alone, "client-decisions")).toBe(place(among, "client-decisions"));
    // And one not yet clear is drawn the same whatever the others are.
    const mark = (html: string, key: string) => new RegExp(`<path[^>]*d="([^"]+)" data-n03-check="${key}"`).exec(html)![1];
    expect(mark(dot("upcoming"), "materials")).toBe(mark(alone, "materials"));
  });

  it("a camp reached keeps its tick, the same whatever its checks say", () => {
    expect(dot("reached", [true, true, false, false, false])).toBe(dot("reached"));
    expect(dot("reached")).not.toContain("data-n03-check");
  });

  it("a camp ahead with all five clear is still not drawn as reached", () => {
    const html = dot("upcoming", [true, true, true, true, true]);
    expect(html).toContain("n03-state-icon--upcoming");
    expect(html).not.toContain("n03-state-icon--reached");
  });

  it("the rail gives each camp its own, says the count once any is clear, and gives a side-quest none", async () => {
    await setCheck(PROJECT, "build", "materials", "clear", GIA);
    await setCheck(PROJECT, "orient", "materials", "clear", GIA);
    const { map, clear } = await open();
    const html = renderToStaticMarkup(
      <RouterProvider router={createMemoryRouter([{ path: "/", element: <ProjectMap project={map} selectedId={null} clear={clear} campTo={() => "/"} sideQuestTo={() => "/"} /> }])} />,
    );
    expect(html).toContain('aria-label="Camp 2: Build, upcoming, 1 of 5 checks clear"');
    expect(html).toContain('aria-label="Camp 1: Design, in focus"');
    expect(html).toContain('aria-label="Camp 0: Orient, reached"');
    expect(html.match(/data-clear="true"/g)).toHaveLength(1);
    expect(html.match(/data-n03-check=/g)).toHaveLength(10);
  });
});

describe("who added a card", () => {
  it("a card added in the app carries the person who added it, and says just what was written", async () => {
    session.user = { _id: "humans:cal", name: "Cal Crafter", email: "cal@example.com", role: "Human" };
    session.role = { isOwner: true, guiding: false, features: ["edit", "campCards"] };
    const answer = (await act({ intent: "add-card", place: "design", body: "Duct can't go straight up." })) as { cardId: string };
    expect(meta(stored(answer.cardId))).toEqual({ "added-by": "Cal Crafter", "added-by-id": "humans:cal" });
    expect(splitFrontmatter(stored(answer.cardId)).body).toBe("Duct can't go straight up.");
    expect(cardAuthor(stored(answer.cardId))).toBe("Cal Crafter");
    const shown = (await open("?camp=design")).cards.find((card) => card.id === answer.cardId)!;
    expect(shown).toMatchObject({ body: "Duct can't go straight up.", author: "Cal Crafter" });
  });

  it("someone with no name goes by the front of their email", async () => {
    session.user = { _id: "humans:x", name: "", email: "pat@example.com", role: "Human" };
    const answer = (await act({ intent: "add-card", place: "design", body: "Hello." })) as { cardId: string };
    expect(cardAuthor(stored(answer.cardId))).toBe("pat");
  });

  it("another person editing it does not change who added it", async () => {
    const added = await addCard(PROJECT, "design", "First words.", CAL);
    if (!added.ok) throw new Error("not added");
    expect(await act({ intent: "save-card", card: added.cardId, body: "Gia's words." })).toEqual({ ok: true });
    expect(meta(stored(added.cardId))).toEqual({ "added-by": "Cal Crafter", "added-by-id": "humans:cal" });
    expect(splitFrontmatter(stored(added.cardId)).body).toBe("Gia's words.");
  });

  it("a card from before has none, is stored as it was, and draws as it did", async () => {
    expect(cardAuthor(stored("c7"))).toBeNull();
    const data = await open("?camp=design");
    expect(data.cards.find((card) => card.id === "c7")!.author).toBeNull();
    expect(stored("c7")).toBe("The owners haven't picked a faucet.\n");
    const sheet = (author: string | null) =>
      renderToStaticMarkup(
        <RouterProvider
          router={createMemoryRouter([{ path: "/", element: <PlaceContent placeId="design" summary="" cards={[{ id: "c7", number: 7, body: "Words.", author }]} canEdit={false} /> }])}
        />,
      );
    expect(sheet(null)).toContain(">Card 7<");
    expect(sheet("Cal Crafter")).toContain(">Card 7 · Cal Crafter<");
  });
});
