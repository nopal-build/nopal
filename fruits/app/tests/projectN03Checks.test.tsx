/**
 * A camp's five checks and a card's author (camps readiness, the checks
 * row, 2026-12-24): what `camp.md` keeps (`campChecks`, `setCheck`,
 * `pointCheck`), what the dot draws of it (`CampStateIcon`), what the
 * page shows and to whom (`CampChecks`, the page's loader), who the
 * page's action takes a check from, and who added a card (`addCard`).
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
const session = { user: { _id: "humans:gia", name: "Gia Guide", email: "gia@example.com", role: "Human" }, role: { isOwner: true, guiding: true } };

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

const { addCard, deleteCard, pointCheck, saveCard, saveSummary, setCheck } = await import("robustness-core/data/projectN03.server");
const { CHECKS, POSITION_WORDS, campChecks, cardAuthor, clearChecks, firstLine, withCheck } = await import("robustness-core/data/projectN03");
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const vault = await import("robustness-core/data/vault.server");
const { CampStateIcon } = await import("../components/project-n03/PlaceTools");
const { CampChecks } = await import("../components/project-n03/CampChecks");
const { PlaceContent } = await import("../components/project-n03/PlaceContent");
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
  session.role = { isOwner: true, guiding: true };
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

const KEYS = ["information", "existing-conditions", "client-decisions", "materials", "trades-and-sequence"];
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
    await setCheck(PROJECT, "design", "information", "open", GIA, new Date("2026-12-01T10:00:00Z"));
    expect(campChecks(stored("design-camp"))[0]).toMatchObject({ by: GIA, at: "2026-12-01T10:00:00.000Z" });
    await setCheck(PROJECT, "design", "information", "clear", GUS, new Date("2026-12-05T10:00:00Z"));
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
    expect(campChecks("---\ntitle: X\nchecks:\n  materials:\n    is: maybe\n    cards: nope\n---\n")[3]).toMatchObject({ position: "not-looked-at", cards: [] });
    expect(withCheck("---\ntitle: X\n---\n", "materials", { cards: null })).toBe("---\ntitle: X\n---\n");
  });
});

describe("pointing a check at cards", () => {
  it("takes cards of the camp and of its side-quests, whatever the check is set to, and changes nothing else about it", async () => {
    expect(await pointCheck(PROJECT, "design", "client-decisions", ["c7", "c8"])).toEqual({ ok: true });
    expect(campChecks(stored("design-camp"))[2]).toMatchObject({ position: "not-looked-at", by: null, cards: ["c7", "c8"] });
    await setCheck(PROJECT, "design", "client-decisions", "open", GIA);
    expect(campChecks(stored("design-camp"))[2]).toMatchObject({ position: "open", cards: ["c7", "c8"] });
    await pointCheck(PROJECT, "design", "client-decisions", []);
    expect(campChecks(stored("design-camp"))[2]).toMatchObject({ position: "open", by: GIA, cards: [] });
  });

  it("not at another camp's card, or one that isn't there", async () => {
    expect(await pointCheck(PROJECT, "design", "materials", ["c1"])).toMatchObject({ ok: false });
    expect(await pointCheck(PROJECT, "design", "materials", ["gone"])).toMatchObject({ ok: false });
    expect(stored("design-camp")).toBe(DESIGN);
  });

  it("a camp made by hand, with no camp.md, is given one when a check is set, and not by a pointing that is refused", async () => {
    db.folders.push({ _id: "permits", name: "3-permits", parent_folder_id: "proj" });
    expect(await pointCheck(PROJECT, "permits", "materials", ["c7"])).toMatchObject({ ok: false });
    expect(db.files.some((f) => f.folder_id === "permits")).toBe(false);
    expect(await setCheck(PROJECT, "permits", "materials", "clear", GIA)).toEqual({ ok: true });
    const made = db.files.find((f) => f.folder_id === "permits")!;
    expect(made.name).toBe("camp.md");
    expect(meta(made.content)).toMatchObject({ title: "Permits", checks: { materials: { is: "clear" } } });
  });

  it("a card is named by its whole first line, and a number or a mark that is part of the words stays", () => {
    expect(firstLine("# Six cores\n\nAll clay.")).toBe("Six cores");
    expect(firstLine("\n- Buy tile\n")).toBe("Buy tile");
    expect(firstLine("1. First thing")).toBe("First thing");
    expect(firstLine("3.5 inch drain line")).toBe("3.5 inch drain line");
    expect(firstLine("#4 rebar")).toBe("#4 rebar");
    expect(firstLine("-10 overnight")).toBe("-10 overnight");
    expect(firstLine("**Note** this")).toBe("**Note** this");
    expect(firstLine("")).toBe("");
  });

  it("the pointer is the card's file, so editing the card keeps it", async () => {
    await pointCheck(PROJECT, "design", "materials", ["c7"]);
    await saveCard(PROJECT, "c7", "They picked one.\n");
    const data = await open("?camp=design");
    expect(data.checks!.list[3].cards).toEqual(["c7"]);
    expect(data.checks!.cards.find((card) => card.id === "c7")!.line).toBe("They picked one.");
  });

  it("a camp whose check points at a card that has been removed still opens, and the pointer is not shown", async () => {
    await pointCheck(PROJECT, "design", "materials", ["c7", "c8"]);
    await deleteCard(PROJECT, "c7");
    const data = await open("?camp=design");
    expect(data.checks!.list[3].cards).toEqual(["c8"]);
    expect(data.checks!.cards).toEqual([{ id: "c8", number: 8, line: "Six cores", where: "Soils" }]);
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

describe("who sets a check", () => {
  const set = { intent: "set-check", camp: "design", check: "materials", position: "clear" };
  const point = { intent: "point-check", camp: "design", check: "materials", cards: "c7" };

  it("a Guide does, and is written down as the one who did", async () => {
    expect(await act(set)).toEqual({ ok: true });
    expect(await act(point)).toEqual({ ok: true });
    expect(campChecks(stored("design-camp"))[3]).toMatchObject({ position: "clear", by: GIA, cards: ["c7"] });
    expect(await act({ ...point, cards: "c7,c8" })).toEqual({ ok: true });
    expect(campChecks(stored("design-camp"))[3].cards).toEqual(["c7", "c8"]);
  });

  it("anyone who is not a Guide is refused by the action, and nothing is written: a Crafter, and someone who only reads", async () => {
    for (const role of [{ isOwner: true, guiding: false }, { isOwner: false, guiding: false }]) {
      session.role = role;
      await expect(act(set)).rejects.toMatchObject({ init: { status: 403 } });
      await expect(act(point)).rejects.toMatchObject({ init: { status: 403 } });
    }
    expect(stored("design-camp")).toBe(DESIGN);
  });

  it("a check or a position there isn't is refused", async () => {
    await expect(act({ ...set, check: "weather" })).rejects.toMatchObject({ init: { status: 400 } });
    await expect(act({ ...set, position: "done" })).rejects.toMatchObject({ init: { status: 400 } });
    expect(stored("design-camp")).toBe(DESIGN);
  });

  it("the page offers setting to a Guide alone, and tells everyone the checks", async () => {
    await setCheck(PROJECT, "design", "materials", "clear", GUS);
    const guide = await open("?camp=design");
    expect(guide.canCheck).toBe(true);
    expect(JSON.stringify(guide)).not.toContain("Gus Guide");
    session.role = { isOwner: false, guiding: false };
    const client = await open("?camp=design");
    expect(client.canCheck).toBe(false);
    expect(client.checks!.list.map((check) => check.position)).toEqual(["not-looked-at", "not-looked-at", "not-looked-at", "clear", "not-looked-at"]);
    expect(client.clear.design).toEqual([false, false, false, true, false]);
    // Who set it is kept, and told to nobody yet.
    expect(JSON.stringify(client)).not.toContain("Gus Guide");
    // A side-quest has none to tell.
    expect((await open("?quest=soils")).checks).toBeNull();
  });
});

describe("the checks as drawn", () => {
  const inRouter = (element: JSX.Element) => renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
  const cards = [
    { id: "c7", number: 7, line: "The owners haven't picked a faucet.", where: null },
    { id: "c8", number: 8, line: "Six cores", where: "Soils" },
  ];
  const checks = [
    { key: "client-decisions" as const, position: "open" as const, cards: ["c8"] },
    { key: "materials" as const, position: "clear" as const, cards: [] },
  ];
  const sheet = (canSet: boolean, list = checks) => inRouter(<CampChecks campId="design" checks={list} cards={cards} canSet={canSet} />);

  it("someone who only reads sees all five, where each stands, and the cards one points at; and nothing to press", () => {
    const html = sheet(false);
    for (const { name } of CHECKS) expect(html).toContain(name);
    expect(html.match(/data-n03-check="/g)).toHaveLength(5);
    expect(html.match(/data-position="not-looked-at"/g)).toHaveLength(3);
    expect(html).toContain(POSITION_WORDS.open);
    expect(html).toContain("1 of 5 clear");
    expect(html).toContain("Card 8 · Six cores (in Soils)");
    expect(html).not.toContain("<details");
    expect(html).not.toContain('role="button"');
    expect(html).not.toContain("<input");
  });

  it("an untouched camp shows all five too", () => {
    const html = sheet(false, []);
    expect(html.match(/data-position="not-looked-at"/g)).toHaveLength(5);
    expect(html).toContain("0 of 5 clear");
  });

  it("a Guide gets the three to choose from on each, the one it stands at pressed, and the cards to point at", () => {
    const html = sheet(true);
    expect(html.match(/<details/g)).toHaveLength(5);
    expect(html.match(/role="button"/g)).toHaveLength(15);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(5);
    expect(html.match(/type="checkbox"/g)).toHaveLength(10);
    expect(html.match(/<input[^>]*\bchecked=""/g)).toHaveLength(1);
  });
});

describe("the dot", () => {
  const dot = (state: "reached" | "focus" | "upcoming", clear?: boolean[]) => renderToStaticMarkup(<CampStateIcon state={state} clear={clear} />);
  const cleared = (html: string) => [...html.matchAll(/data-n03-check="([^"]+)" data-clear="true"/g)].map((m) => m[1]);

  it("on the focus and on a camp ahead, draws five sections, and the clear ones are the checks that are clear", () => {
    for (const state of ["focus", "upcoming"] as const) {
      expect(dot(state).match(/data-n03-check=/g)).toHaveLength(5);
      expect(cleared(dot(state))).toEqual([]);
      expect(cleared(dot(state, [true, false, true, false, false]))).toEqual(["information", "client-decisions"]);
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
    session.role = { isOwner: true, guiding: false };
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
