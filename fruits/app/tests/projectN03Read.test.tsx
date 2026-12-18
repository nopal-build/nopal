/**
 * Reading a `project-n03` project (`readProjectN03`, `projectN03.ts`) and
 * drawing its map (`mapLayout.ts`, `ProjectMap.tsx`). The project read
 * here is O.No-OS's own test project (`test_project/`, `src/project.rs`),
 * camp for camp, with two differences: which camp is in focus is said by
 * each camp's `start` and `end`, not by a `current` in `project.md`; and
 * a card is a `project-card-<number>.md`, with no title of its own.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
  campState,
  cardFileName,
  cardNumber,
  findPlace,
  firstHeading,
  focusCamp,
  humanize,
  openingCamp,
  parseSideQuestRef,
  readProjectN03,
  type TreeFile,
  type TreeFolder,
} from "robustness-core/data/projectN03";
import { COLUMN, PATH_Y, layoutMap } from "../components/project-n03/mapLayout";
import { ProjectMap } from "../components/project-n03/ProjectMap";

const ROOT = "project";

/** A project's folders and files from `path: content` pairs, the way they
 * would sit on disk. A folder's id is its path, and so is a file's. */
function tree(entries: Record<string, string>): { folders: TreeFolder[]; files: TreeFile[] } {
  const folders = new Map<string, TreeFolder>();
  const files: TreeFile[] = [];
  for (const [path, content] of Object.entries(entries)) {
    const parts = path.split("/");
    const name = parts.pop()!;
    let parentId = ROOT;
    for (let depth = 0; depth < parts.length; depth++) {
      const id = parts.slice(0, depth + 1).join("/");
      if (!folders.has(id)) folders.set(id, { id, name: parts[depth], parentId });
      parentId = id;
    }
    // `.gitkeep` only says the folder is there.
    if (name !== ".gitkeep") files.push({ id: path, name, folderId: parentId, content });
  }
  return { folders: [...folders.values()], files };
}

function read(entries: Record<string, string>) {
  const { folders, files } = tree(entries);
  return readProjectN03(ROOT, folders, files);
}

const camp = (title: string, times = "", extra = "") => `---\ntitle: ${title}\n${times}${extra}---\n`;
const REACHED_0 = "start: 2026-09-01T09:00:00.000Z\nend: 2026-09-10T09:00:00.000Z\n";
const REACHED_1 = "start: 2026-09-10T09:00:00.000Z\nend: 2026-10-02T09:00:00.000Z\n";
const REACHED_2 = "start: 2026-10-02T09:00:00.000Z\nend: 2026-11-15T09:00:00.000Z\n";
const IN_FOCUS = "start: 2026-11-15T09:00:00.000Z\n";

const TEST_PROJECT: Record<string, string> = {
  "README.md": "# Test Project\n",
  "0-base-camp/camp.md": camp("Base camp", REACHED_0) + "Where the project starts.\n",
  "0-base-camp/project-card-1.md": "# Getting set up\n",
  "1-layout/camp.md": camp("Layout basics", REACHED_1) + "Boxes, units and where things go.\n",
  "1-layout/project-card-2.md": "# Grid\nNotes on the grid.\n",
  "1-layout/project-card-3.md": "# Anchor points\n",
  "1-layout/letter-1-the-grid-is-settled.md": "---\ntitle: The grid is settled\n---\nDear everyone,\n",
  "1-layout/side-1-colour-study/quest.md": "---\ntitle: Colour study\n---\n",
  "1-layout/side-1-colour-study/project-card-4.md": "# Palette\n",
  // No title in its front matter: titled by its first heading.
  "2-rails/camp.md": `---\n${REACHED_2}---\n# The rail system\nThis camp's title comes from this heading.\n`,
  "2-rails/side-1-file-layout/quest.md": "---\ntitle: File layout\n---\nHow documents could sit in folders. This is what led to camp 3.\n",
  "2-rails/side-1-file-layout/project-card-5.md": "# Folder naming\n",
  // No `quest.md`: titled by its folder name.
  "2-rails/side-2-font-fallback/.gitkeep": "",
  "3-project-map/camp.md": camp("Project map", IN_FOCUS, "from: 2/side-1\n") + "Draw the path through the camps.\n",
  "3-project-map/project-card-6.md": "---\ntitle: A sketch of the map\n---\n",
  "3-project-map/project-card-7.md": "What is still unknown.\n",
  "3-project-map/project-card-9.md": "# Nodes and lines\n",
  "3-project-map/side-1-map-icons/.gitkeep": "",
  "4-sync/camp.md": camp("Sync") + "Planned, but already being prepared.\n",
  "4-sync/project-card-8.md": "# Early ideas\nWork done before the camp is started.\n",
  "5-export/camp.md": camp("Export"),
};

describe("reading a project's camps", () => {
  it("camps are read in path order with their state", () => {
    const project = read(TEST_PROJECT);
    expect(project.camps.map((c) => [c.number, c.title, c.state])).toEqual([
      [0, "Base camp", "reached"],
      [1, "Layout basics", "reached"],
      [2, "The rail system", "reached"],
      [3, "Project map", "focus"],
      // A camp with neither time is still ahead.
      [4, "Sync", "upcoming"],
      [5, "Export", "upcoming"],
    ]);
    expect(project.camps[3]).toMatchObject({ id: "3-project-map", about: "3-project-map/camp.md", start: "2026-11-15T09:00:00.000Z", end: null });
    expect(project.camps[4].about).toBe("4-sync/camp.md");
  });

  it("the path is in number order, not name order or the order the folders arrive in", () => {
    const project = read({ "10-last/camp.md": "", "9-ninth/camp.md": "", "2-second/camp.md": "", "0-first/camp.md": "" });
    expect(project.camps.map((c) => c.number)).toEqual([0, 2, 9, 10]);
  });

  it("a camp with no camp.md is titled by its folder name and is still ahead", () => {
    const project = read({ "0-first-steps/.gitkeep": "" });
    expect(project.camps[0]).toMatchObject({ title: "First steps", about: null, state: "upcoming", start: null, end: null });
  });

  it("a camp's state is read from its two times", () => {
    expect(campState(null, null)).toBe("upcoming");
    expect(campState("2026-11-15T09:00:00.000Z", null)).toBe("focus");
    expect(campState("2026-11-15T09:00:00.000Z", "2026-12-01T09:00:00.000Z")).toBe("reached");
    // Put on the path already finished: an end is enough.
    expect(campState(null, "2026-12-01T09:00:00.000Z")).toBe("reached");
  });

  it("a time that isn't a date is no time, and front matter that can't be read is none", () => {
    const project = read({
      "0-a/camp.md": "---\ntitle: A\nstart: soon\nend: \n---\n",
      "1-b/camp.md": "---\ntitle: [unclosed\nstart: 2026-11-15\n---\n# Heading of B\n",
      "2-c/camp.md": "---\ntitle: C\nstart: 2026-11-15\n---\n",
    });
    expect(project.camps.map((c) => [c.title, c.state, c.start])).toEqual([
      ["A", "upcoming", null],
      ["Heading of B", "upcoming", null],
      ["C", "focus", "2026-11-15"],
    ]);
  });

  it("what doesn't fit the names is passed over", () => {
    const project = read({
      "README.md": "# A project\n",
      "3-stray.md": "A numbered file beside the camps is not a camp.\n",
      "project-card-0.md": "A card beside the camps is in no camp.\n",
      "_backpack/0.md": "---\ncard: 5\n---\n",
      "notes/camp.md": camp("Not numbered"),
      "side-1-nowhere/quest.md": "A side-quest outside a camp.\n",
      "0-start/camp.md": camp("Start", IN_FOCUS),
      "0-start/side-quest/quest.md": "No number.\n",
      "0-start/drafts/project-card-1.md": "A card in a folder that is not a side-quest.\n",
    });
    expect(project.camps.map((c) => c.title)).toEqual(["Start"]);
    expect(project.camps[0].sideQuests).toEqual([]);
    expect(project.camps[0].cards).toEqual([]);
  });

  it("two camps left with the same number both stay on the path, in name order", () => {
    const project = read({ "1-zebra/camp.md": "", "1-apple/camp.md": "", "0-start/camp.md": "" });
    expect(project.camps.map((c) => c.title)).toEqual(["Start", "Apple", "Zebra"]);
  });
});

describe("reading a project's cards", () => {
  it("cards are listed in the order they were made, each by its number and nothing else", () => {
    const project = read(TEST_PROJECT);
    expect(project.camps[3].cards).toEqual([
      { number: 6, id: "3-project-map/project-card-6.md" },
      { number: 7, id: "3-project-map/project-card-7.md" },
      { number: 9, id: "3-project-map/project-card-9.md" },
    ]);
    // A camp still ahead can already hold cards.
    expect(project.camps[4].cards.map((c) => c.number)).toEqual([8]);
    // `camp.md` is not a card.
    expect(project.camps[0].cards).toHaveLength(1);
    // Nor is a letter.
    expect(project.camps[1].cards.map((c) => c.number)).toEqual([2, 3]);
  });

  it("number order is not name order: card 10 comes after card 9", () => {
    const project = read({ "0-start/project-card-10.md": "", "0-start/project-card-9.md": "", "0-start/project-card-0.md": "" });
    expect(project.camps[0].cards.map((c) => c.number)).toEqual([0, 9, 10]);
  });

  it("a card is a project-card-<number>.md, and no other file is one", () => {
    expect(cardFileName(0)).toBe("project-card-0.md");
    expect(cardFileName(12)).toBe("project-card-12.md");
    expect(cardNumber("project-card-0.md")).toBe(0);
    expect(cardNumber("project-card-12.md")).toBe(12);
    expect(cardNumber(cardFileName(37))).toBe(37);
    for (const name of ["12-some-words.md", "12.md", "camp.md", "quest.md", "letter-1-first.md", "project-card-.md", "project-card-x.md", "project-card-3.txt", "project-card-3", "my-project-card-3.md"]) {
      expect(cardNumber(name)).toBeNull();
    }

    const project = read({
      "0-start/7.md": "A numbered file, as cards once were.\n",
      "0-start/8-notes.md": "# Eight\n",
      "0-start/project-card-9.md": "# Nine\n",
      "0-start/project-card-10.jpg": "",
      "0-start/notes.md": "",
    });
    expect(project.camps[0].cards).toEqual([{ number: 9, id: "0-start/project-card-9.md" }]);
  });

  it("a camp or side-quest is called by its title, else its first heading, else its name made readable", () => {
    expect(firstHeading("Intro\n\n## Second level\n# First level\n")).toBe("Second level");
    expect(firstHeading("#\n#   \n### Real one\n")).toBe("Real one");
    expect(firstHeading("No headings here.\n")).toBeNull();
    expect(humanize("some-file_name")).toBe("Some file name");
    expect(humanize("")).toBe("");
  });
});

describe("reading a project's side-quests", () => {
  it("side-quests belong to the camp whose folder they are in", () => {
    const project = read(TEST_PROJECT);
    const names = (index: number) => project.camps[index].sideQuests.map((q) => [q.number, q.title]);
    expect(names(0)).toEqual([]);
    expect(names(1)).toEqual([[1, "Colour study"]]);
    // The second has no `quest.md`: titled by its folder name.
    expect(names(2)).toEqual([
      [1, "File layout"],
      [2, "Font fallback"],
    ]);
    expect(project.camps[2].sideQuests.map((q) => q.about)).toEqual(["2-rails/side-1-file-layout/quest.md", null]);

    // A side-quest's cards are its own, not its camp's.
    const colourStudy = project.camps[1].sideQuests[0];
    expect(colourStudy.cards.map((c) => c.number)).toEqual([4]);
    expect(project.camps[1].cards).toHaveLength(2);
  });

  it("a fork joins a side-quest to the camp that came out of it", () => {
    const project = read(TEST_PROJECT);
    // Camp 3 says it came from side-quest 1 of camp 2.
    expect(project.camps[3].from).toEqual({ camp: 2, sideQuest: 1 });
    const [fileLayout, fontFallback] = project.camps[2].sideQuests;
    expect(fileLayout.ledTo).toBe("3-project-map");
    expect(fontFallback.ledTo).toBeNull();
    expect(project.camps[1].sideQuests[0].ledTo).toBeNull();
  });

  it("a reference names a camp and one of its side-quests; one to nothing joins nothing", () => {
    expect(parseSideQuestRef("2/side-1")).toEqual({ camp: 2, sideQuest: 1 });
    expect(parseSideQuestRef(" 12 / 3 ")).toEqual({ camp: 12, sideQuest: 3 });
    expect(parseSideQuestRef("2")).toBeNull();
    expect(parseSideQuestRef("two/side-1")).toBeNull();
    expect(parseSideQuestRef("2/side-one")).toBeNull();

    const project = read({
      "0-a/camp.md": camp("A"),
      "0-a/side-1-wander/quest.md": "",
      "1-b/camp.md": camp("B", "", "from: 0/side-9\n"),
      "2-c/camp.md": camp("C", "", "from: 7/side-1\n"),
    });
    expect(project.camps[1].from).toEqual({ camp: 0, sideQuest: 9 });
    expect(project.camps[0].sideQuests[0].ledTo).toBeNull();
  });
});

describe("where a project opens, and finding a place in it", () => {
  it("opens on the camp in focus; with none, the last one reached; with neither, the first", () => {
    expect(openingCamp(read(TEST_PROJECT))?.title).toBe("Project map");
    expect(openingCamp(read({ "0-a/camp.md": camp("A", REACHED_0), "1-b/camp.md": camp("B", REACHED_1), "2-c/camp.md": camp("C") }))?.title).toBe("B");
    expect(openingCamp(read({ "0-a/camp.md": camp("A"), "1-b/camp.md": camp("B") }))?.title).toBe("A");
    expect(openingCamp(read({ "README.md": "" }))).toBeNull();
  });

  it("if the files put two camps in focus, the one further along is it", () => {
    const project = read({ "0-a/camp.md": camp("A", IN_FOCUS), "1-b/camp.md": camp("B", IN_FOCUS), "2-c/camp.md": camp("C") });
    expect(focusCamp(project)?.title).toBe("B");
  });

  it("a place is found by its folder's id: a camp, or a side-quest with its camp", () => {
    const project = read(TEST_PROJECT);
    expect(findPlace(project, "4-sync")).toMatchObject({ camp: { title: "Sync" }, sideQuest: null });
    expect(findPlace(project, "2-rails/side-1-file-layout")).toMatchObject({ camp: { title: "The rail system" }, sideQuest: { title: "File layout" } });
    expect(findPlace(project, "3-project-map/camp.md")).toBeNull();
    expect(findPlace(project, "nowhere")).toBeNull();
  });
});

describe("the map's layout", () => {
  const layout = layoutMap(read(TEST_PROJECT));

  it("camps are a column apart along one line, the one in focus a little larger", () => {
    expect(layout.camps.map((c) => c.x - layout.camps[0].x)).toEqual([0, COLUMN, 2 * COLUMN, 3 * COLUMN, 4 * COLUMN, 5 * COLUMN]);
    const radii = layout.camps.map((c) => c.radius);
    expect(radii[3]).toBeGreaterThan(radii[0]);
    expect(new Set([radii[0], radii[1], radii[2], radii[4], radii[5]]).size).toBe(1);
  });

  it("the path is walked as far as the camp in focus and not beyond", () => {
    expect(layout.segments.map((s) => s.travelled)).toEqual([true, true, true, false, false]);
    expect(layout.segments[0]).toMatchObject({ x1: layout.camps[0].x, x2: layout.camps[1].x });
  });

  it("side-quests hang below their camp, one under another, right of its node", () => {
    const rails = layout.camps[2];
    expect(rails.sideQuests.map((q) => q.sideQuest.title)).toEqual(["File layout", "Font fallback"]);
    expect(rails.sideQuests[0].x).toBeGreaterThan(rails.x);
    expect(rails.sideQuests[0].x).toBe(rails.sideQuests[1].x);
    expect(rails.sideQuests[0].y).toBeGreaterThan(PATH_Y);
    expect(rails.sideQuests[1].y).toBeGreaterThan(rails.sideQuests[0].y);
    // Each branch starts on the path at its camp and ends at its node.
    for (const quest of rails.sideQuests) {
      expect(quest.branch.startsWith(`M${rails.x},${PATH_Y} `)).toBe(true);
      expect(quest.branch.endsWith(`L${quest.x},${quest.y}`)).toBe(true);
    }
  });

  it("a side-quest that led to a camp is joined to it; the others are not", () => {
    const [fileLayout, fontFallback] = layout.camps[2].sideQuests;
    expect(fileLayout.join?.startsWith(`M${fileLayout.x},${fileLayout.y} `)).toBe(true);
    expect(fileLayout.join?.endsWith(`L${layout.camps[3].x},${PATH_Y}`)).toBe(true);
    expect(fontFallback.join).toBeNull();
    expect(layout.camps[1].sideQuests[0].join).toBeNull();
  });

  it("a fork back to a camp that is not further along draws no join", () => {
    // Camp 0 says it came out of camp 1's side-quest.
    const back = layoutMap(read({ "0-a/camp.md": camp("A", "", "from: 1/side-1\n"), "1-b/camp.md": camp("B"), "1-b/side-1-wander/quest.md": "" }));
    expect(back.camps[1].sideQuests[0].sideQuest.ledTo).toBe("0-a");
    expect(back.camps[1].sideQuests[0].join).toBeNull();
  });

  it("is as wide as its camps and as tall as its longest run of side-quests", () => {
    expect(layout.width).toBe(layout.camps[5].x + COLUMN);
    const bare = layoutMap(read({ "0-a/camp.md": camp("A", IN_FOCUS), "1-b/camp.md": camp("B") }));
    expect(bare.width).toBe(bare.camps[1].x + COLUMN);
    expect(bare.height).toBeGreaterThan(PATH_Y);
    expect(layout.height).toBeGreaterThan(layout.camps[2].sideQuests[1].y);
    expect(layout.height).toBeGreaterThan(bare.height);
    // No camps at all: still a size, nothing on it.
    expect(layoutMap({ camps: [] })).toMatchObject({ camps: [], segments: [] });
  });
});

describe("the map as drawn", () => {
  function render(selectedId: string | null) {
    const element = (
      <ProjectMap project={read(TEST_PROJECT)} selectedId={selectedId} campTo={(c) => `/p?camp=${c.id}`} sideQuestTo={(id) => `/p?quest=${id}`} />
    );
    const router = createMemoryRouter([{ path: "/", element }]);
    return renderToStaticMarkup(<RouterProvider router={router} />);
  }

  it("every camp and side-quest is a link to itself, named with where it stands", () => {
    const html = render("3-project-map");
    expect(html).toContain('href="/p?camp=0-base-camp"');
    expect(html).toContain('href="/p?camp=5-export"');
    expect(html).toContain('href="/p?quest=2-rails/side-1-file-layout"');
    expect(html.match(/data-camp=/g)).toHaveLength(6);
    expect(html.match(/data-side-quest=/g)).toHaveLength(4);
    expect(html).toContain('aria-label="Camp 3: Project map, in focus"');
    expect(html).toContain('aria-label="Camp 4: Sync, upcoming"');
    expect(html).toContain('aria-label="Camp 0: Base camp, reached"');
    expect(html).toContain('aria-label="Side-quest of camp 2: File layout"');
    expect(html).toContain("3 · in focus");
    expect(html).toContain("4 · upcoming");
  });

  it("the place being looked at is marked, and only it", () => {
    const onCamp = render("3-project-map");
    expect(onCamp.match(/aria-current="true"/g)).toHaveLength(1);
    expect(onCamp).toMatch(/aria-current="true"[^>]*data-camp="3-project-map"/);
    expect(onCamp.match(/n03-map__ring/g)).toHaveLength(1);

    const onQuest = render("2-rails/side-1-file-layout");
    expect(onQuest.match(/aria-current="true"/g)).toHaveLength(1);
    expect(onQuest).toMatch(/aria-current="true"[^>]*data-side-quest="2-rails\/side-1-file-layout"/);

    expect(render(null)).not.toContain("aria-current");
  });

  it("the path ahead is dashed, the camp in focus and the camps ahead drawn apart, and the fork joined", () => {
    const html = render("3-project-map");
    expect(html.match(/n03-map__path--ahead/g)).toHaveLength(2);
    expect(html.match(/n03-map__node--focus/g)).toHaveLength(1);
    expect(html.match(/n03-map__node--upcoming/g)).toHaveLength(2);
    expect(html.match(/n03-map__node--reached/g)).toHaveLength(3);
    expect(html.match(/data-join=/g)).toHaveLength(1);
    expect(html).toContain('data-join="2-rails/side-1-file-layout"');
  });
});
