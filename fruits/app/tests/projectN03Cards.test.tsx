/**
 * A `project-n03` project's content area: the summary and cards of the
 * place being looked at (`PlaceContent.tsx`), and the writes behind it
 * (`addCard`, `saveCard`, `deleteCard`, `saveSummary` in
 * `projectN03.server.ts`). The database is a small one kept here: the two
 * queries `loadProjectN03` makes and the vault's file writes are stubbed
 * over it; the rules are what is under test.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { parse as parseYaml } from "yaml";

type Folder = { _id: string; name: string; parent_folder_id: string | null };
type File = { _id: string; name: string; folder_id: string; content: string; updated_at: string; md_versions: unknown[]; archived_at?: string | null };
const db: { folders: Folder[]; files: File[] } = { folders: [], files: [] };
const raw = <T extends { _id: string }>(tb: string, record: T) => ({ ...record, id: { tb, id: record._id } });

vi.mock("robustness-core/data/generic.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/generic.server")>();
  return {
    ...actual,
    query: vi.fn(async (sql: string, params: { parentIds?: string[]; folderIds?: string[] }) => {
      if (sql.includes("FROM vault_folders")) {
        return [db.folders.filter((f) => params.parentIds!.includes(f.parent_folder_id ?? "")).map((f) => raw("vault_folders", f))];
      }
      if (sql.includes("FROM file_refs")) {
        return [db.files.filter((f) => params.folderIds!.includes(f.folder_id) && !f.archived_at).map((f) => raw("file_refs", f))];
      }
      throw new Error(`unexpected query: ${sql}`);
    }),
  };
});
vi.mock("robustness-core/data/vault.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("robustness-core/data/vault.server")>();
  return {
    ...actual,
    getFileRefById: vi.fn(async (id: string) => db.files.find((f) => f._id === id)),
    createFileRef: vi.fn(async (data: { name: string; content: string; folder_id: string }) => {
      const file = { _id: `new-${db.files.length}`, name: data.name, content: data.content, folder_id: data.folder_id, updated_at: NOW, md_versions: [] };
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
  };
});

const { addCard, deleteCard, loadProjectN03, saveCard, saveSummary } = await import("robustness-core/data/projectN03.server");
const { cardFileName, documentBody, findCard, newCardContent, nextCardNumber, readProjectN03 } = await import("robustness-core/data/projectN03");
const { splitFrontmatter } = await import("robustness-core/data/project.types");
const { PlaceContent } = await import("../components/project-n03/PlaceContent");

const NOW = new Date().toISOString();
const PROJECT = { _id: "proj", human_id: "guide1", name: "Hillside House" } as never;

function folder(_id: string, name: string, parent_folder_id: string): Folder {
  return { _id, name, parent_folder_id };
}
function file(_id: string, name: string, folder_id: string, content: string, over: Partial<File> = {}): File {
  return { _id, name, folder_id, content, updated_at: NOW, md_versions: [], ...over };
}
const stored = (id: string) => db.files.find((f) => f._id === id);
const meta = (content: string) => parseYaml(splitFrontmatter(content).frontmatter ?? "") as Record<string, unknown>;

const ORIENT_CAMP = "---\ntitle: Orient\nstart: 2026-09-01T09:00:00.000Z\nend: 2026-09-20T09:00:00.000Z\n---\nWhere the project starts.\n";
const DESIGN_CAMP = "---\ntitle: Design\nstart: 2026-09-20T09:00:00.000Z\nfrom: 0/side-1\n---\n";

beforeEach(() => {
  db.folders = [
    folder("orient", "0-orient", "proj"),
    folder("wander", "side-1-a-wander", "orient"),
    folder("design", "1-design", "proj"),
    // Made by hand in the Vault: no camp.md, no quest.md.
    folder("permits", "2-permits", "proj"),
    folder("fees", "side-1-fees", "permits"),
    // Another project's camp, with a card of its own.
    folder("elsewhere", "0-elsewhere", "other-project"),
  ];
  db.files = [
    file("orient-camp", "camp.md", "orient", ORIENT_CAMP),
    file("c1", "1-getting-set-up.md", "orient", "# Getting set up\n\nFirst notes.\n"),
    file("c4", "4-samples.md", "wander", "---\ntitle: Soil samples\nkind: field\n---\nSix cores.\n"),
    file("wander-quest", "quest.md", "wander", "---\ntitle: A wander\n---\n"),
    file("design-camp", "camp.md", "design", DESIGN_CAMP),
    file("c7", "7-open-questions.md", "design", "What is still unknown.\n"),
    file("c9", "9-gone.md", "design", "# Archived\n", { archived_at: NOW }),
    file("x1", "30-theirs.md", "elsewhere", "# Theirs\n"),
  ];
});

describe("what loadProjectN03 hands back", () => {
  it("the project, and what each of its files says; an archived file is not read", async () => {
    const { project, content } = await loadProjectN03(PROJECT);
    expect(project.camps.map((c) => c.title)).toEqual(["Orient", "Design", "Permits"]);
    expect(project.camps[1].cards.map((c) => c.id)).toEqual(["c7"]);
    expect(content.get("orient-camp")).toBe(ORIENT_CAMP);
    expect(content.get("c4")).toContain("Six cores.");
    expect(content.has("c9")).toBe(false);
    expect(content.has("x1")).toBe(false);
  });
});

describe("a card's number, name and first words", () => {
  it("a new card is one past the highest in the project, wherever that card is kept", async () => {
    const { project } = await loadProjectN03(PROJECT);
    // 7 in a camp, 4 in a side-quest, 1 in another camp.
    expect(nextCardNumber(project)).toBe(8);
    expect(nextCardNumber(readProjectN03("p", [{ id: "a", name: "0-a", parentId: "p" }], []))).toBe(1);
    expect(nextCardNumber({ camps: [] })).toBe(1);
  });

  it("its file is its number and its title's slug; it opens with its title as a heading", () => {
    expect(cardFileName(12, "Site Photos, north side")).toBe("12-site-photos-north-side.md");
    expect(cardFileName(3, "???")).toBe("3.md");
    expect(newCardContent("Site photos")).toBe("# Site photos\n");
  });

  it("a document's body is what is left without its front matter", () => {
    expect(documentBody("---\ntitle: Soil samples\n---\nSix cores.\n")).toBe("Six cores.\n");
    expect(documentBody("# Just words\n")).toBe("# Just words\n");
    expect(documentBody(null)).toBe("");
  });

  it("a card is found by its file's id, in a camp or a side-quest; a camp.md is not a card", async () => {
    const { project } = await loadProjectN03(PROJECT);
    expect(findCard(project, "c7")?.title).toBe("Open questions");
    expect(findCard(project, "c4")?.title).toBe("Soil samples");
    expect(findCard(project, "orient-camp")).toBeNull();
    expect(findCard(project, "x1")).toBeNull();
  });
});

describe("addCard", () => {
  it("puts a numbered card in the camp, named and opened with its title", async () => {
    const result = await addCard(PROJECT, "design", "  Window suppliers ");
    expect(result).toMatchObject({ ok: true });
    const made = stored((result as { cardId: string }).cardId)!;
    expect(made).toMatchObject({ name: "8-window-suppliers.md", folder_id: "design", content: "# Window suppliers\n" });

    const { project } = await loadProjectN03(PROJECT);
    expect(project.camps[1].cards.map((c) => [c.number, c.title])).toEqual([
      [8, "Window suppliers"],
      [7, "Open questions"],
    ]);
  });

  it("puts it in the side-quest when that is the place, and the next one is numbered after it", async () => {
    const first = await addCard(PROJECT, "wander", "Creek crossing");
    expect(stored((first as { cardId: string }).cardId)).toMatchObject({ name: "8-creek-crossing.md", folder_id: "wander" });
    const second = await addCard(PROJECT, "orient", "Next");
    expect(stored((second as { cardId: string }).cardId)).toMatchObject({ name: "9-next.md", folder_id: "orient" });
  });

  it("wants a title, and a place that is in this project", async () => {
    const before = db.files.length;
    expect(await addCard(PROJECT, "design", "   ")).toMatchObject({ ok: false, status: 400 });
    expect(await addCard(PROJECT, "elsewhere", "Sneaky")).toMatchObject({ ok: false, status: 404 });
    expect(await addCard(PROJECT, "c7", "On a card")).toMatchObject({ ok: false, status: 404 });
    expect(await addCard(PROJECT, "proj", "On the project")).toMatchObject({ ok: false, status: 404 });
    expect(db.files).toHaveLength(before);
  });
});

describe("saveCard", () => {
  it("rewrites what the card says and keeps its front matter", async () => {
    expect(await saveCard(PROJECT, "c4", "Eight cores now.\n")).toEqual({ ok: true });
    const saved = stored("c4")!;
    expect(meta(saved.content)).toEqual({ title: "Soil samples", kind: "field" });
    expect(documentBody(saved.content)).toBe("Eight cores now.\n");
    expect((saved as unknown as { content_hash: string }).content_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a card with no front matter is just its new words", async () => {
    expect(await saveCard(PROJECT, "c7", "# Open questions\n\nFewer now.\n")).toEqual({ ok: true });
    expect(stored("c7")!.content).toBe("# Open questions\n\nFewer now.\n");
  });

  it("keeps yesterday's words as a version", async () => {
    stored("c7")!.updated_at = "2026-01-05T10:00:00.000Z";
    await saveCard(PROJECT, "c7", "New words.\n");
    expect(stored("c7")!.md_versions).toEqual([{ content: "What is still unknown.\n", date: "2026-01-05" }]);
  });

  it("only a card of this project is saved: not a camp.md, another project's card, or one that is gone", async () => {
    expect(await saveCard(PROJECT, "orient-camp", "Overwritten")).toMatchObject({ ok: false, status: 404 });
    expect(await saveCard(PROJECT, "x1", "Overwritten")).toMatchObject({ ok: false, status: 404 });
    expect(await saveCard(PROJECT, "c9", "Back from the archive")).toMatchObject({ ok: false, status: 404 });
    expect(await saveCard(PROJECT, "nothing", "Words")).toMatchObject({ ok: false, status: 404 });
    expect(stored("orient-camp")!.content).toBe(ORIENT_CAMP);
    expect(stored("x1")!.content).toBe("# Theirs\n");
  });
});

describe("deleteCard", () => {
  it("removes the card, and only a card of this project", async () => {
    expect(await deleteCard(PROJECT, "c1")).toEqual({ ok: true });
    expect(stored("c1")).toBeUndefined();

    expect(await deleteCard(PROJECT, "orient-camp")).toMatchObject({ ok: false, status: 404 });
    expect(await deleteCard(PROJECT, "wander-quest")).toMatchObject({ ok: false, status: 404 });
    expect(await deleteCard(PROJECT, "x1")).toMatchObject({ ok: false, status: 404 });
    expect(stored("orient-camp")).toBeDefined();
    expect(stored("wander-quest")).toBeDefined();
    expect(stored("x1")).toBeDefined();
  });
});

describe("saveSummary", () => {
  it("rewrites what a camp.md says and keeps its title, its times and its fork", async () => {
    expect(await saveSummary(PROJECT, "design", "Drawing the house.\n")).toEqual({ ok: true });
    expect(meta(stored("design-camp")!.content)).toEqual({ title: "Design", start: "2026-09-20T09:00:00.000Z", from: "0/side-1" });
    expect(documentBody(stored("design-camp")!.content)).toBe("Drawing the house.\n");

    await saveSummary(PROJECT, "orient", "");
    expect(meta(stored("orient-camp")!.content)).toMatchObject({ start: "2026-09-01T09:00:00.000Z", end: "2026-09-20T09:00:00.000Z" });
    const { project } = await loadProjectN03(PROJECT);
    expect(project.camps.map((c) => c.state)).toEqual(["reached", "focus", "upcoming"]);
  });

  it("a side-quest's summary is its quest.md", async () => {
    expect(await saveSummary(PROJECT, "wander", "Down to the creek.\n")).toEqual({ ok: true });
    expect(stored("wander-quest")!.content).toBe("---\ntitle: A wander\n---\nDown to the creek.\n");
  });

  it("a place with no file yet is given one, with the title it goes by written down", async () => {
    expect(await saveSummary(PROJECT, "permits", "# Paperwork\n\nWhat the city wants.\n")).toEqual({ ok: true });
    const campFile = db.files.find((f) => f.folder_id === "permits" && f.name === "camp.md")!;
    expect(meta(campFile.content)).toEqual({ title: "Permits" });
    expect(documentBody(campFile.content)).toBe("# Paperwork\n\nWhat the city wants.\n");

    expect(await saveSummary(PROJECT, "fees", "What it costs.\n")).toEqual({ ok: true });
    const questFile = db.files.find((f) => f.folder_id === "fees" && f.name === "quest.md")!;
    expect(meta(questFile.content)).toEqual({ title: "Fees" });

    // The heading in the summary didn't rename the camp.
    const { project } = await loadProjectN03(PROJECT);
    expect(project.camps[2].title).toBe("Permits");
    expect(project.camps[2].sideQuests[0].title).toBe("Fees");
    expect(project.camps[2].state).toBe("upcoming");
  });

  it("only a place in this project has a summary to save", async () => {
    const before = db.files.length;
    expect(await saveSummary(PROJECT, "elsewhere", "Words")).toMatchObject({ ok: false, status: 404 });
    expect(await saveSummary(PROJECT, "c7", "Words")).toMatchObject({ ok: false, status: 404 });
    expect(db.files).toHaveLength(before);
  });
});

describe("the content area as drawn", () => {
  const cards = [
    { id: "c7", number: 7, heading: "Open questions", body: "What is still unknown.\n" },
    { id: "c6", number: 6, heading: null, body: "# A sketch of the plan\n\nPencil on trace.\n" },
    { id: "c5", number: 5, heading: null, body: "" },
  ];
  function render(props: { summary?: string; cards?: typeof cards; canEdit: boolean }) {
    const element = <PlaceContent placeId="design" summary={props.summary ?? "Drawing the **house**.\n"} cards={props.cards ?? cards} canEdit={props.canEdit} />;
    const router = createMemoryRouter([{ path: "/", element }]);
    return renderToStaticMarkup(<RouterProvider router={router} />);
  }

  it("the summary comes first, then each card on a sheet of its own, in the order given", () => {
    const html = render({ canEdit: false });
    expect(html).toContain("<strong>house</strong>");
    expect(html.indexOf("data-n03-summary")).toBeLessThan(html.indexOf('data-n03-card="c7"'));
    expect(html.indexOf('data-n03-card="c7"')).toBeLessThan(html.indexOf('data-n03-card="c6"'));
    expect(html.indexOf('data-n03-card="c6"')).toBeLessThan(html.indexOf('data-n03-card="c5"'));
    expect(html).toContain("Card 7");
    expect(html).toContain("What is still unknown.");
    expect(html).toContain("Pencil on trace.");
  });

  it("a card's title is over it only when its own words don't open with it", () => {
    const html = render({ canEdit: false });
    expect(html).toMatch(/<h3[^>]*>Open questions<\/h3>/);
    expect(html).not.toMatch(/<h3[^>]*>A sketch of the plan<\/h3>/);
    expect(html).toContain("A sketch of the plan");
  });

  it("an empty summary, an empty card and a place with no cards each say so", () => {
    expect(render({ canEdit: false })).toContain("Nothing written on this card yet.");
    const bare = render({ summary: "", cards: [], canEdit: false });
    expect(bare).toContain("No summary yet.");
    expect(bare).toContain("No cards here yet.");
  });

  it("someone who writes the project gets Edit on every sheet, Delete on a card, and the new-card form", () => {
    const html = render({ canEdit: true });
    expect(html.match(/>Edit</g)).toHaveLength(4);
    expect(html.match(/>Delete</g)).toHaveLength(3);
    expect(html).toContain("data-n03-add-card");
    expect(html).toContain("Add card");
  });

  it("someone who only reads gets none of them", () => {
    const html = render({ canEdit: false });
    expect(html).not.toContain(">Edit<");
    expect(html).not.toContain(">Delete<");
    expect(html).not.toContain("data-n03-add-card");
  });
});
