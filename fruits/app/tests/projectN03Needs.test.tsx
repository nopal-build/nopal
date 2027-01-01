/**
 * What a card is said to be (*I need*, the one thing: *I found* and
 * *Progress* were built beside it and cut, 2026-12-30) and a need
 * waiting on an answer (the No.3 map's "I need" row, 2026-12-29, with
 * Austin's calls of 2026-12-30): what a card's file keeps (`cardSaying`,
 * `withKind`, `withAnswer`), the writes (`addCard`, `setCardKind`,
 * `answerCard`), who the page's action takes each from, what the loader
 * tells the page, and what a card and a row of the route draw.
 * The database is a small one kept here, a copy of the way
 * `projectN03Checks.test.tsx` keeps its own. The role is not a copy:
 * here it is worked out from the features list for each group
 * (`resolveRoleOn`), so the tests of who may do what follow the list.
 * How a current card is drawn is tested on `Sheet` with what the test
 * hands it; who the page offers the chip to, and what a press sends,
 * is `scripts/camps-walk-needs.cjs`'s, run by hand.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";

type Folder = { _id: string; name: string; parent_folder_id: string | null };
type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[] };
const db: { folders: Folder[]; files: File[] } = { folders: [], files: [] };
let made = 0;
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });
const session = { user: { _id: "humans:gia", name: "Gia Guide", email: "gia@example.com", role: "Human" }, group: "Guide" };

vi.mock("robustness-core/data/generic.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/generic.server")>()),
  query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[]; folderId?: string }) => {
    if (sql.includes("FROM vault_folders")) {
      const parents = params.parentIds ?? [params.folderId!];
      return [db.folders.filter((f) => parents.includes(f.parent_folder_id ?? "")).map((f) => raw("vault_folders", f))];
    }
    // No letter is addressed here.
    if (sql.includes("to_house IN $keys")) return [[]];
    if (sql.includes("FROM file_refs")) return [db.files.filter((f) => (params.folderIds ?? [params.folderId!]).includes(f.folder_id)).map((f) => raw("file_refs", f))];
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
// The role is the features list's own, for a `project-n03`: what a group
// may do here is tested against the list, not against a flag set by hand.
vi.mock("../data/projectN03Page.server", async () => {
  const { resolveRoleOn } = await import("robustness-core/data/projectSharing.server");
  return { openProjectN03: vi.fn(async () => ({ folder: PROJECT, role: resolveRoleOn({ folder_type: "project-n03" }, session.group) })) };
});
vi.mock("../data/nav.server", () => ({ navFor: vi.fn(async () => ({})) }));

const { addCard, answerCard, fileCard, loadProjectN03, planRevision, saveCard, saveRoutePlan, setCardKind, setCheck } = await import(
  "robustness-core/data/projectN03.server"
);
const { campChecks, cardFiling, cardSaying, documentBody, routeText, waitingFirst, withAnswer, withKind } = await import("robustness-core/data/projectN03");
const { PlaceContent, Sheet, savesAsNeed, savesSheet } = await import("../components/project-n03/PlaceContent");
type CardDocument = import("../components/project-n03/PlaceContent").CardDocument;
const { ProjectMap } = await import("../components/project-n03/ProjectMap");
const page = await import("../routes/project-n03.$folderId");

const NOW = new Date().toISOString();
const PROJECT = { _id: "proj", human_id: "owner", name: "Hillside House" } as never;
const GIA = { id: "humans:gia", name: "Gia Guide" };
const CAL = { id: "humans:cal", name: "Cal Crafter" };
const ANA = { id: "humans:ana", name: "Ana Client" };

const file = (_id: string, name: string, folder_id: string, content: string): File => ({ _id, name, folder_id, content, updated_at: NOW, md_versions: [] });
const stored = (id: string) => db.files.find((f) => f._id === id)!.content;
const by = (person: { id: string; name: string }) => `---\nadded-by: ${person.name}\nadded-by-id: ${person.id}\n---\n`;
const DESIGN = "---\ntitle: Design\nstart: 2026-09-20T09:00:00.000Z\n---\nDrawing the house.\n";

function as(person: { id: string; name: string }, group: string) {
  session.user = { _id: person.id, name: person.name, email: "x@example.com", role: "Human" };
  session.group = group;
}

beforeEach(() => {
  as(GIA, "Guide");
  db.folders = [
    { _id: "orient", name: "0-orient", parent_folder_id: "proj" },
    { _id: "design", name: "1-design", parent_folder_id: "proj" },
    { _id: "soils", name: "side-1-soils", parent_folder_id: "design" },
    { _id: "build", name: "2-build", parent_folder_id: "proj" },
  ];
  db.files = [
    file("orient-camp", "camp.md", "orient", "---\ntitle: Orient\nstart: 2026-09-01T09:00:00.000Z\nend: 2026-09-20T09:00:00.000Z\n---\n"),
    file("design-camp", "camp.md", "design", DESIGN),
    // Words that say "need" make nothing a need.
    file("c5", "project-card-5.md", "design", `${by(GIA)}I need the faucet model, still waiting.\n`),
    file("c6", "project-card-6.md", "design", `${by(CAL)}Which tile goes in the hall bath?\n`),
    file("c7", "project-card-7.md", "design", `${by(CAL)}Framing is square.\n`),
    file("soils-quest", "quest.md", "soils", "---\ntitle: Soils\n---\n"),
    file("c8", "project-card-8.md", "soils", `${by(CAL)}Six cores, all clay.\n`),
    file("build-camp", "camp.md", "build", "---\ntitle: Build\n---\n"),
  ];
});

async function open(search = "?camp=design") {
  const answer = await page.loader({ request: new Request(`http://x/project-n03/proj${search}`), params: { folderId: "proj" }, context: {} } as never);
  return answer as Exclude<typeof answer, Response>;
}
async function act(fields: Record<string, string>) {
  const body = new URLSearchParams(fields);
  return page.action({ request: new Request("http://x/project-n03/proj", { method: "POST", body }), params: { folderId: "proj" }, context: {} } as never);
}
const refused403 = { init: { status: 403 } };

describe("what a card's file keeps", () => {
  it("a card nobody said anything about is stored as it always was: the writer and the words", async () => {
    const written = await addCard(PROJECT, "design", "Plain words.\n", CAL);
    expect(written.ok && stored(written.cardId)).toBe(`${by(CAL)}Plain words.\n`);
    const bare = await addCard(PROJECT, "design", "No writer.\n");
    expect(bare.ok && stored(bare.cardId)).toBe("No writer.\n");
  });

  it("said as it is written: a need starts out waiting", async () => {
    const need = await addCard(PROJECT, "design", "Does the ceiling get insulated?\n", CAL, "need");
    expect(need.ok && cardSaying(stored(need.cardId))).toEqual({ kind: "need", need: "waiting", answer: null });
    expect(need.ok && stored(need.cardId)).toBe(`---\nadded-by: Cal Crafter\nadded-by-id: humans:cal\nneed: waiting\n---\nDoes the ceiling get insulated?\n`);
  });

  it("nothing typed on a card makes it a need, and nothing typed on a need stops it being one", async () => {
    expect(cardSaying(stored("c5"))).toEqual({ kind: null, need: null, answer: null });
    const plain = await addCard(PROJECT, "design", "I need the faucet model.\n", CAL);
    expect(plain.ok && cardSaying(stored(plain.cardId)).need).toBeNull();
    const need = await addCard(PROJECT, "design", "Hall bath ceiling?\n", CAL, "need");
    expect(need.ok && cardSaying(stored(need.cardId)).need).toBe("waiting");
    // A value nobody wrote here reads as nothing said.
    expect(cardSaying("---\nneed: urgent\nkind: cost\n---\nWords.\n")).toEqual({ kind: null, need: null, answer: null });
  });

  it("an answered need keeps its answer; pressed again it waits with the answer that didn't solve it still there", () => {
    const answered = withAnswer(withKind(stored("c6"), "need"), "Sheet 3 has it.");
    expect(cardSaying(answered)).toEqual({ kind: null, need: "answered", answer: "Sheet 3 has it." });
    const again = withKind(answered, "need");
    expect(cardSaying(again)).toEqual({ kind: "need", need: "waiting", answer: "Sheet 3 has it." });
    expect(cardSaying(withAnswer(again, "Sheet 4, sorry."))).toEqual({ kind: null, need: "answered", answer: "Sheet 4, sorry." });
  });

  it("a waiting need taken off is an ordinary card again if it was never answered, and answered again, with its answer, if it was", () => {
    const waiting = withKind(stored("c6"), "need");
    expect(withKind(waiting, null)).toBe(stored("c6"));
    // Raised again and then the chip pressed once more: the second press
    // undoes the first, and the answer somebody gave is still there.
    const answered = withAnswer(waiting, "Sheet 3.");
    const raised = withKind(answered, "need");
    expect(withKind(raised, null)).toBe(answered);
    // Taking it off a card that isn't waiting changes nothing: not an answered one, not an ordinary one.
    expect(withKind(answered, null)).toBe(answered);
    expect(withKind(stored("c7"), null)).toBe(stored("c7"));
    // A field this doesn't know is nothing said, and a press leaves it in the file.
    expect(cardSaying("---\nkind: found\n---\nWords.\n")).toEqual({ kind: null, need: null, answer: null });
    expect(withKind(withKind("---\nkind: found\n---\nWords.\n", "need"), null)).toBe("---\nkind: found\n---\nWords.\n");
  });

  it("the needs waiting come first, each group in the order it came in", () => {
    const cards = [{ n: 1, need: null }, { n: 2, need: "waiting" }, { n: 3, need: "answered" }, { n: 4, need: "waiting" }];
    expect(waitingFirst(cards).map((card) => card.n)).toEqual([2, 4, 1, 3]);
  });
});

describe("answering, and saying what a card is", () => {
  beforeEach(async () => {
    await setCardKind(PROJECT, "c6", "need", CAL.id);
  });

  it("an answer is written on the card, quiets it, and says nothing of who gave it", async () => {
    expect(await answerCard(PROJECT, "c6", "  Sheet 3 has it.\n", GIA.id, true)).toEqual({ ok: true });
    expect(cardSaying(stored("c6"))).toEqual({ kind: null, need: "answered", answer: "Sheet 3 has it." });
    expect(stored("c6")).not.toContain("Gia");
    expect(stored("c6")).not.toContain(GIA.id);
    expect(documentBody(stored("c6"))).toBe("Which tile goes in the hall bath?\n");
  });

  it("a need is not quieted with nothing said", async () => {
    const before = stored("c6");
    for (const nothing of ["", "   ", "\n\n"]) expect(await answerCard(PROJECT, "c6", nothing, GIA.id, true)).toMatchObject({ ok: false, status: 400 });
    expect(stored("c6")).toBe(before);
  });

  it("only a need that is waiting is answered: not one answered already, one taken off, or a card that never was one", async () => {
    await answerCard(PROJECT, "c6", "First.", GIA.id, true);
    expect(await answerCard(PROJECT, "c6", "Second, from an old page.", GIA.id, true)).toMatchObject({ ok: false, status: 409 });
    expect(cardSaying(stored("c6")).answer).toBe("First.");
    expect(await answerCard(PROJECT, "c7", "Not a need.", GIA.id, true)).toMatchObject({ ok: false, status: 409 });
    await setCardKind(PROJECT, "c8", "need", CAL.id);
    await setCardKind(PROJECT, "c8", null, CAL.id);
    expect(await answerCard(PROJECT, "c8", "Taken off before this landed.", GIA.id, true)).toMatchObject({ ok: false, status: 409 });
    expect(await answerCard(PROJECT, "gone", "Words.", GIA.id, true)).toMatchObject({ ok: false, status: 404 });
  });

  it("someone who only writes cards answers their own and nobody else's", async () => {
    expect(await answerCard(PROJECT, "c6", "Mine to give?", ANA.id, false)).toMatchObject({ ok: false, status: 403 });
    expect(cardSaying(stored("c6")).need).toBe("waiting");
    expect(await answerCard(PROJECT, "c6", "Found it on sheet 3.", CAL.id, false)).toEqual({ ok: true });
  });

  it("a card that doesn't say who added it is nobody's to reword or re-say, for someone held to their own", async () => {
    db.files.push(file("c9", "project-card-9.md", "design", "From before cards said who.\n"));
    expect(await saveCard(PROJECT, "c9", "Mine now.\n", ANA.id)).toMatchObject({ ok: false, status: 403 });
    expect(await setCardKind(PROJECT, "c9", "need", ANA.id)).toMatchObject({ ok: false, status: 403 });
    expect(stored("c9")).toBe("From before cards said who.\n");
    // Whoever writes the project still rewords it.
    expect(await saveCard(PROJECT, "c9", "Reworded.\n")).toEqual({ ok: true });
  });

  it("saying what a card already says writes nothing, however its front matter was written", async () => {
    const hand = '---\nadded-by:   "Cal Crafter"\nadded-by-id: humans:cal   # by hand\nneed: waiting\n---\nWords.\n';
    db.files.push(file("c9", "project-card-9.md", "design", hand));
    expect(await setCardKind(PROJECT, "c9", "need", CAL.id)).toEqual({ ok: true });
    expect(stored("c9")).toBe(hand);
  });

  it("only whoever added a card says what it is", async () => {
    const before = stored("c6");
    expect(await setCardKind(PROJECT, "c6", null, GIA.id)).toMatchObject({ ok: false, status: 403 });
    expect(await setCardKind(PROJECT, "c7", "need", GIA.id)).toMatchObject({ ok: false, status: 403 });
    expect(stored("c6")).toBe(before);
    expect(await setCardKind(PROJECT, "c6", null, CAL.id)).toEqual({ ok: true });
    expect(stored("c6")).toBe(`${by(CAL)}Which tile goes in the hall bath?\n`);
  });

  it("a need changes no check, and filing it or calling a check changes nothing about the need", async () => {
    expect(stored("design-camp")).toBe(DESIGN);
    await fileCard(PROJECT, "c6", "materials", true);
    await setCheck(PROJECT, "design", "materials", "clear", GIA);
    expect(cardSaying(stored("c6")).need).toBe("waiting");
    expect(cardFiling(stored("c6"))).toEqual(["materials"]);
    const checks = campChecks(stored("design-camp")).map((check) => check.position);
    await answerCard(PROJECT, "c6", "Sheet 3.", GIA.id, true);
    expect(campChecks(stored("design-camp")).map((check) => check.position)).toEqual(checks);
    expect(cardFiling(stored("c6"))).toEqual(["materials"]);
  });

  it("words saved from a page opened before the answer keep the answer", async () => {
    await answerCard(PROJECT, "c6", "Sheet 3.", GIA.id, true);
    expect(await saveCard(PROJECT, "c6", "Which tile goes in the hall bath, and which grout?\n")).toEqual({ ok: true });
    expect(cardSaying(stored("c6"))).toEqual({ kind: null, need: "answered", answer: "Sheet 3." });
    expect(documentBody(stored("c6"))).toBe("Which tile goes in the hall bath, and which grout?\n");
  });

  it("a Plan route draft open while a need is said, answered or raised still saves, and all of it is there afterwards", async () => {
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
    await answerCard(PROJECT, "c6", "Sheet 3.", GIA.id, true);
    await setCardKind(PROJECT, "c7", "need", CAL.id);
    await answerCard(PROJECT, "c7", "Yes.", CAL.id, false);
    await setCardKind(PROJECT, "c7", "need", CAL.id);
    await setCardKind(PROJECT, "c8", "need", CAL.id);
    expect(routeText(stored("c6"))).toBe(routeText(`${by(CAL)}Which tile goes in the hall bath?\n`));
    expect(await saveRoutePlan(PROJECT, revision, JSON.stringify(route))).toEqual({ ok: true });
    expect(documentBody(stored("build-camp"))).toBe("Framing first.\n");
    expect(cardSaying(stored("c6")).answer).toBe("Sheet 3.");
    expect(cardSaying(stored("c7"))).toEqual({ kind: "need", need: "waiting", answer: "Yes." });
    expect(cardSaying(stored("c8")).need).toBe("waiting");
  });
});

describe("who the page's action takes what from", () => {
  const need = { intent: "add-card", place: "design", body: "Can we move the walkthrough to Friday?\n", kind: "need" };

  it("a Client writes a card and a need under their own name, rewords their own, takes the need off and puts it back, and answers their own", async () => {
    as(ANA, "Client");
    const plain = (await act({ intent: "add-card", place: "design", body: "Looks great.\n" })) as { ok: true; cardId: string };
    const asked = (await act(need)) as { ok: true; cardId: string };
    expect(stored(plain.cardId)).toBe(`${by(ANA)}Looks great.\n`);
    expect(cardSaying(stored(asked.cardId)).need).toBe("waiting");
    expect(await act({ intent: "save-card", card: asked.cardId, body: "Can we move the walkthrough to Thursday?\n" })).toEqual({ ok: true });
    expect(await act({ intent: "set-kind", card: asked.cardId, kind: "" })).toEqual({ ok: true });
    expect(cardSaying(stored(asked.cardId)).need).toBeNull();
    expect(await act({ intent: "set-kind", card: asked.cardId, kind: "need" })).toEqual({ ok: true });
    expect(await act({ intent: "answer-card", card: asked.cardId, answer: "Never mind, Friday works." })).toEqual({ ok: true });
    expect(cardSaying(stored(asked.cardId))).toMatchObject({ need: "answered", answer: "Never mind, Friday works." });
  });

  it("a Client does not answer someone else's need, reword or re-say someone else's card, delete, file, call a check or touch the route", async () => {
    await setCardKind(PROJECT, "c6", "need", CAL.id);
    as(ANA, "Client");
    const before = db.files.map((f) => f.content).join("\u0000");
    expect(await act({ intent: "answer-card", card: "c6", answer: "Mine?" })).toMatchObject({ ok: false });
    expect(await act({ intent: "save-card", card: "c6", body: "Mine now.\n" })).toMatchObject({ ok: false });
    expect(await act({ intent: "set-kind", card: "c6", kind: "" })).toMatchObject({ ok: false });
    for (const fields of [
      { intent: "delete-card", card: "c6" },
      { intent: "file-card", card: "c6", check: "materials", filed: "1" },
      { intent: "set-check", camp: "design", check: "materials", position: "clear" },
      { intent: "save-summary", place: "design", body: "Mine.\n" },
      { intent: "save-route", revision: "x", route: "[]" },
      { intent: "move-focus", camp: "build" },
      { intent: "add-camp", title: "Mine" },
      { intent: "delete-place", place: "soils" },
    ] as Record<string, string>[]) {
      await expect(act(fields)).rejects.toMatchObject(refused403);
    }
    expect(db.files.map((f) => f.content).join("\u0000")).toBe(before);
  });

  it("an Observer is refused every write, the four a Client has among them", async () => {
    await setCardKind(PROJECT, "c6", "need", CAL.id);
    as({ id: "humans:obi", name: "Obi Observer" }, "Observer");
    const before = db.files.map((f) => f.content).join("\u0000");
    for (const fields of [
      need,
      { intent: "save-card", card: "c6", body: "Mine.\n" },
      { intent: "set-kind", card: "c6", kind: "" },
      { intent: "answer-card", card: "c6", answer: "Mine." },
      { intent: "delete-card", card: "c6" },
      { intent: "file-card", card: "c6", check: "materials", filed: "1" },
      { intent: "set-check", camp: "design", check: "materials", position: "clear" },
      { intent: "save-summary", place: "design", body: "Mine.\n" },
    ] as Record<string, string>[]) {
      await expect(act(fields)).rejects.toMatchObject(refused403);
    }
    expect(db.files.map((f) => f.content).join("\u0000")).toBe(before);
    expect(db.files).toHaveLength(8);
  });

  it("a Guide answers a Crafter's need and the other way round, a Crafter answers their own, and the action does not take a Guide's word for what a Crafter's card is", async () => {
    await setCardKind(PROJECT, "c6", "need", CAL.id);
    expect(await act({ intent: "set-kind", card: "c6", kind: "" })).toMatchObject({ ok: false });
    expect(await act({ intent: "set-kind", card: "c7", kind: "need" })).toMatchObject({ ok: false });
    expect(cardSaying(stored("c7")).need).toBeNull();
    expect(cardSaying(stored("c6")).need).toBe("waiting");
    expect(await act({ intent: "answer-card", card: "c6", answer: "Sheet 3." })).toEqual({ ok: true });
    expect(await act({ intent: "set-kind", card: "c5", kind: "need" })).toEqual({ ok: true });
    as(CAL, "Crafter");
    expect(await act({ intent: "answer-card", card: "c5", answer: "Delta 2538." })).toEqual({ ok: true });
    expect(await act({ intent: "set-kind", card: "c6", kind: "need" })).toEqual({ ok: true });
    expect(await act({ intent: "answer-card", card: "c6", answer: "Found it myself." })).toEqual({ ok: true });
    expect(cardSaying(stored("c6")).answer).toBe("Found it myself.");
  });

  it("a kind there isn't is refused", async () => {
    await expect(act({ ...need, kind: "cost" })).rejects.toMatchObject({ init: { status: 400 } });
    await expect(act({ intent: "set-kind", card: "c6", kind: "urgent" })).rejects.toMatchObject({ init: { status: 400 } });
  });
});

describe("what the page is told", () => {
  it("the needs waiting are first among their place's cards; the place they wait in is named, a side-quest's its own and not its camp's", async () => {
    expect((await open()).cards.map((card) => card.number)).toEqual([5, 6, 7]);
    expect((await open()).waiting).toEqual([]);
    await setCardKind(PROJECT, "c7", "need", CAL.id);
    const design = await open();
    expect(design.cards.map((card) => card.number)).toEqual([7, 5, 6]);
    expect(design.cards.map((card) => card.kind)).toEqual(["need", null, null]);
    expect(design.waiting).toEqual(["design"]);
    await answerCard(PROJECT, "c7", "Yes.", GIA.id, true);
    await setCardKind(PROJECT, "c8", "need", CAL.id);
    const after = await open();
    expect(after.cards.map((card) => card.number)).toEqual([5, 6, 7]);
    expect(after.cards[2]).toMatchObject({ need: "answered", answer: "Yes." });
    expect(after.waiting).toEqual(["soils"]);
  });

  it("each card says whether it is the viewer's, and nobody's id; who writes cards is told apart from who writes the project", async () => {
    const guide = await open();
    expect(guide.cards.map((card) => card.mine)).toEqual([true, false, false]);
    expect(guide).toMatchObject({ canEdit: true, canWrite: true });
    expect(JSON.stringify(guide.cards)).not.toContain("humans:");
    as(ANA, "Client");
    expect(await open()).toMatchObject({ canEdit: false, canWrite: true, plan: null });
    as({ id: "humans:obi", name: "Obi Observer" }, "Observer");
    expect(await open()).toMatchObject({ canEdit: false, canWrite: false });
  });
});

describe("a card and a row, as drawn", () => {
  const inRouter = (element: JSX.Element) => renderToStaticMarkup(<RouterProvider router={createMemoryRouter([{ path: "/", element }])} />);
  const cards: CardDocument[] = [
    { id: "c9", number: 9, body: "Hall bath ceiling?", author: "Cal Crafter", kind: "need" as const, need: "waiting" as const, mine: false },
    { id: "c5", number: 5, body: "Plain.", author: "Gia Guide", mine: true },
    { id: "c6", number: 6, body: "Knob and tube.", author: "Cal Crafter" },
    { id: "c7", number: 7, body: "Tile layout?", author: "Cal Crafter", need: "answered" as const, answer: "Sheet 3 has it." },
  ];
  const place = (who: { canEdit: boolean; canWrite?: boolean }, shown = cards) => inRouter(<PlaceContent placeId="design" summary="" cards={shown} {...who} />);
  const card = (html: string, id: string) => html.split(`data-n03-card="${id}"`)[1].split("data-n03-card=")[0];

  it("at rest a waiting need has its tag and, for someone who may answer it, Answer; an ordinary card has neither", () => {
    const html = place({ canEdit: true });
    expect(card(html, "c9")).toMatch(/>I need</);
    expect([...card(html, "c9").matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].trim())).toEqual(["Answer"]);
    expect(card(html, "c6")).not.toContain("data-n03-saying");
    expect(card(html, "c5")).not.toContain("data-n03-saying");
    expect(card(html, "c5")).not.toContain("<button");
    // No chips on a page nobody has pressed.
    expect(html).not.toContain("data-n03-kinds");
  });

  it("an answered need has an ordinary head and its answer under its words", () => {
    const html = card(place({ canEdit: true }), "c7");
    expect(html).not.toContain("data-n03-saying");
    expect(html).toContain("I need · answered");
    expect(html).toContain("Sheet 3 has it.");
    expect(html.indexOf("Tile layout?")).toBeLessThan(html.indexOf("Sheet 3 has it."));
    expect(html).not.toContain("<button");
  });

  it("a Client and an Observer read the tags and the answer; neither is offered Answer on someone else's need", () => {
    for (const who of [{ canEdit: false, canWrite: true }, { canEdit: false, canWrite: false }]) {
      const html = place(who);
      expect(card(html, "c9")).toMatch(/>I need</);
      expect(html).toContain("Sheet 3 has it.");
      expect(html).not.toContain("data-n03-answer");
      expect(html.split("data-n03-card=").slice(1).join("")).not.toContain("<button");
    }
    // Their own waiting need: a Client is offered Answer, an Observer has none of their own to be.
    const own = [{ ...cards[0], mine: true }];
    expect(place({ canEdit: false, canWrite: true }, own)).toContain("data-n03-answer");
    expect(place({ canEdit: false, canWrite: false }, own)).not.toContain("data-n03-answer");
  });

  const sheet = (props: Partial<Parameters<typeof Sheet>[0]>) =>
    renderToStaticMarkup(<Sheet label="Card 9" body="Hall bath ceiling?" canEdit editing={false} busy={false} error={null} current onEdit={() => {}} onCancel={() => {}} onSave={() => {}} {...props} />);

  it("the current card, for whoever added it, has the one chip in its tag's place, pressed in while the need waits", () => {
    const html = sheet({ saying: { kind: "need", need: "waiting", answer: null }, onKind: () => {}, onAnswering: () => {} });
    const chips = [...html.split("data-n03-kinds")[1].matchAll(/aria-pressed="(true|false)"[^>]*>([^<]*)</g)].map((m) => `${m[2]}:${m[1]}`);
    expect(chips).toEqual(["I need:true"]);
    // A card of theirs that says nothing has the chip too, not pressed: that is how an older card is made a need.
    expect(sheet({ saying: { kind: null, need: null, answer: null }, onKind: () => {} }).split("data-n03-kinds")[1]).toMatch(/aria-pressed="false"[^>]*>I need</);
    expect(html).toContain("data-n03-answer");
    // An answered need: none pressed, so pressing I need makes it wait again.
    const answered = sheet({ saying: { kind: null, need: "answered", answer: "Sheet 3." }, onKind: () => {} });
    expect(answered.match(/aria-pressed="true"/g)).toBeNull();
    expect(answered).toContain("I need · answered");
    // A need raised again says the answer on it is the last one.
    expect(sheet({ saying: { kind: "need", need: "waiting", answer: "Sheet 3." }, onKind: () => {} })).toContain("Last answer");
  });

  it("the current card, for someone who didn't add it, keeps the tag and gets no chips", () => {
    const html = sheet({ saying: { kind: "need", need: "waiting", answer: null }, onAnswering: () => {}, onDelete: () => {} });
    expect(html).not.toContain("data-n03-kinds");
    expect([...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1].trim())).toEqual(["Answer", "Edit", "Delete"]);
  });

  it("a card being written has the chip over Save, not pressed", () => {
    const html = sheet({ editing: true, kinds: true, body: "" });
    expect(html.split("data-n03-kinds")[1].match(/aria-pressed="false"/g)).toHaveLength(1);
    expect(html.indexOf("data-n03-kinds")).toBeLessThan(html.indexOf(">Save<"));
    // A card's words being edited: no chips in the sheet.
    expect(sheet({ editing: true })).not.toContain("data-n03-kinds");
  });

  it("Command or Control with Shift and Enter says I need and saves; without Shift it only saves", () => {
    const press = (keys: Partial<KeyboardEvent>) => ({ key: "Enter", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...keys });
    expect(savesAsNeed(press({ metaKey: true, shiftKey: true }))).toBe(true);
    expect(savesAsNeed(press({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(savesAsNeed(press({ metaKey: true }))).toBe(false);
    expect(savesAsNeed(press({ shiftKey: true }))).toBe(false);
    expect(savesSheet(press({ metaKey: true, shiftKey: true }))).toBe(false);
  });

  it("a row of the route shows one mark where a need waits and says so; a row with none is drawn as it was", async () => {
    const { map, clear } = await open();
    const rail = (waiting?: string[]) =>
      inRouter(<ProjectMap project={map} selectedId={null} clear={clear} waiting={waiting} campTo={() => "/"} sideQuestTo={() => "/"} />);
    expect(rail([])).toBe(rail());
    const html = rail(["soils", "orient"]);
    expect(html.match(/data-n03-need-waiting/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Side-quest of camp 1: Soils, a need waiting"');
    expect(html).toContain('aria-label="Camp 0: Orient, reached, a need waiting"');
    const row = (id: string, from: string) => from.split(`data-camp="${id}"`)[1].split("</a>")[0];
    expect(row("design", html)).toBe(row("design", rail()));
    expect(row("design", html)).not.toContain("data-n03-need-waiting");
  });
});
