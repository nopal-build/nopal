/**
 * `project-n03`: a project as a path of camps, kept as folders and files
 * so a downloaded project reads on its own (see `vaultFolderTypes.ts`).
 *
 * ```text
 * projects/<name>/        the project (folder type `project-n03`)
 *   README.md             its people and status, as on any project
 *   0-orient/             a camp; its number is its place on the path
 *     camp.md             title, start, end (front matter), then its summary
 *     project-card-0.md   a card kept in this camp
 *     side-1-a-wander/    a side-quest, branching off this camp
 *       quest.md
 *       project-card-1.md
 *   1-next/
 *   kanban-garden/        the project's one board, if a Guide has added it
 * ```
 *
 * Structure is in the names, so moving a camp renames its folder. What
 * points at a camp from outside the project (a link, a selection) uses
 * the folder's id, which a rename doesn't change. A camp that came out of
 * a side-quest (a fork) says so in its `camp.md`, by number, so it reads
 * in a download too: `from: 2/side-1`.
 *
 * A camp's state is read from its two times and stored nowhere else:
 * `start` alone is the camp in focus, both is a camp that had focus,
 * neither is a camp still ahead.
 *
 * A camp may start a phase (`phase-start: Design`). The phase runs from
 * that camp until the next camp that starts one, or the end of the path,
 * so phases follow one another and never interlace (Gerald, 2026-12-20):
 * phase 1 is camps 0-9, phase 2 is camps 10-19. Camps before the first
 * phase starts are in none (`phaseRuns`).
 *
 * `readProjectN03` reads all of that from the folders and files a project
 * holds. It reads what is there and refuses nothing: a folder or file
 * whose name doesn't fit is passed over, since the Vault lets anyone who
 * may write the project add one.
 *
 * Plain module (no `.server`): the screen reads the same names.
 */

import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { splitFrontmatter } from "./project.types";

/** The file in a camp's folder that describes the camp. */
export const CAMP_FILE = "camp.md";
/** The file in a side-quest's folder that describes the side-quest. */
export const QUEST_FILE = "quest.md";
/** What a side-quest's folder name starts with, before its number. */
export const SIDE_QUEST_PREFIX = "side-";
/** What the folder of the project's Kanban Garden is called when it is
 * added from the project's page. The board is found by its folder type,
 * not by this name, so renaming it in the Vault loses nothing. */
export const KANBAN_GARDEN_FOLDER = "kanban-garden";
/** The camp a new project opens with, in focus. */
export const FIRST_CAMP_TITLE = "Orient";
/** What a camp's folder is called after its number when its title has no
 * letter or digit to make a slug from, and a side-quest's likewise. */
const UNTITLED_CAMP_SLUG = "camp";
const UNTITLED_QUEST_SLUG = "quest";

/** `Some Name, here!` as `some-name-here`: what a folder made for
 * something called `name` is called. */
export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/** Splits a name like `12-some-words` into its number and the rest, or
 * null for a name that doesn't start with a number and a dash. */
export function numbered(name: string): { number: number; slug: string } | null {
  const match = /^(\d+)-(.*)$/.exec(name);
  return match ? { number: Number(match[1]), slug: match[2] } : null;
}

/** The folder of the camp at `number` on the path, called `title`. */
export function campFolderName(number: number, title: string): string {
  return `${number}-${slug(title) || UNTITLED_CAMP_SLUG}`;
}

/** The folder of side-quest `number` of a camp, called `title`. */
export function sideQuestFolderName(number: number, title: string): string {
  return `${SIDE_QUEST_PREFIX}${number}-${slug(title) || UNTITLED_QUEST_SLUG}`;
}

export type CampMeta = {
  title: string;
  /** When the camp took focus. */
  start?: string | null;
  /** When focus moved on from it. */
  end?: string | null;
};

/** The front matter field of a camp that starts a phase: its name. */
export const PHASE_START_FIELD = "phase-start";

/** A `camp.md`: its front matter, then `body`, the camp's summary. A time
 * the camp doesn't have is left out, not written empty. */
export function campFile(meta: CampMeta, body = ""): string {
  const fields: Record<string, string> = { title: meta.title };
  if (meta.start) fields.start = meta.start;
  if (meta.end) fields.end = meta.end;
  return `---\n${stringifyYaml(fields)}---\n${body}`;
}

// ─── Reading a project ───────────────────────────────────────────────────────

/** Where a camp is on the path, read from its times (`campState`). */
export type CampState = "reached" | "focus" | "upcoming";

/** Names a side-quest: the number of its camp, and its number there. */
export type SideQuestRef = { camp: number; sideQuest: number };

/** A card: one markdown file kept in a camp or a side-quest. It is open
 * to whatever is written on it, so it has no title: it goes by its
 * number (Gerald, 2026-12-09). */
export type Card = {
  /** Its file's id. */
  id: string;
  /** Its number, counted across the whole project from 0: a higher one
   * is newer. */
  number: number;
};

/** A side-quest: a wander off one camp. */
export type SideQuest = {
  /** Its folder's id. */
  id: string;
  /** Its folder's name, as it is now: `side-1-a-wander`. */
  folderName: string;
  /** Its number among the side-quests of its camp. */
  number: number;
  title: string;
  /** Its `quest.md`'s id, if it has one. */
  about: string | null;
  /** In number order: the order they were made in. */
  cards: Card[];
  /** The id of the camp that came out of it, if one did (a fork). */
  ledTo: string | null;
};

/** A camp: one stop on the project's path. */
export type Camp = {
  /** Its folder's id. */
  id: string;
  /** Its folder's name, as it is now: `2-schematic-design`. */
  folderName: string;
  /** Its place on the path. Moving the camp changes it. */
  number: number;
  title: string;
  /** Its `camp.md`'s id, if it has one. */
  about: string | null;
  /** When it took focus, as written. */
  start: string | null;
  /** When focus moved on from it, as written. */
  end: string | null;
  state: CampState;
  /** The side-quest this camp came out of, if it was a fork. */
  from: SideQuestRef | null;
  /** The name of the phase that starts at this camp, if one does. */
  phaseStart: string | null;
  /** The phase it is in: the one started by the nearest camp at or
   * before it that starts one; null before the first. */
  phase: string | null;
  /** In number order: the order they were made in. */
  cards: Card[];
  /** In number order. */
  sideQuests: SideQuest[];
};

/** Editable route fields only. New places have local `new:` ids until save.
 * Forks use quest ids, not numbers that change as camps move. */
export type RouteCamp = {
  id: string;
  title: string;
  summary: string;
  phaseStart: string;
  from: string;
  sideQuests: { id: string; title: string }[];
};

export type ProjectN03 = {
  /** In path order. */
  camps: Camp[];
};

/** A folder inside a project, as much of it as reading the project needs. */
export type TreeFolder = { id: string; name: string; parentId: string | null };
/** A file inside a project. `content` is its markdown, when it has any. */
export type TreeFile = { id: string; name: string; folderId: string | null; content: string | null };

/** Where a camp with these times is: in focus with a `start` alone,
 * reached once it has an `end`, still ahead with neither. */
export function campState(start: string | null, end: string | null): CampState {
  if (end) return "reached";
  return start ? "focus" : "upcoming";
}

/** The file of card `number`: `project-card-12.md`. */
export function cardFileName(number: number): string {
  return `project-card-${number}.md`;
}

/** The number of the card whose file is called `fileName`, or null for a
 * file that isn't a card: a card is called `project-card-<number>.md`
 * and nothing else. */
export function cardNumber(fileName: string): number | null {
  const match = /^project-card-(\d+)\.md$/i.exec(fileName);
  return match ? Number(match[1]) : null;
}

/** Reads a reference like `2/side-1` (or `2/1`): a camp's number, then
 * the number of one of its side-quests. */
export function parseSideQuestRef(value: string): SideQuestRef | null {
  const match = /^\s*(\d+)\s*\/\s*(?:side-)?(\d+)\s*$/.exec(value);
  return match ? { camp: Number(match[1]), sideQuest: Number(match[2]) } : null;
}


/** The text of the first `#` heading in `markdown`. */
export function firstHeading(markdown: string): string | null {
  for (const line of markdown.split(/\r?\n/)) {
    if (!line.startsWith("#")) continue;
    const heading = line.replace(/^#+/, "").trim();
    if (heading) return heading;
  }
  return null;
}

/** `some-file-name` as `Some file name`. */
export function humanize(slug: string): string {
  const words = slug.replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A document's front matter as written, and the text after it. Front
 * matter that can't be read is none: the document still has its text. */
function readDocument(content: string | null): { meta: Record<string, unknown>; body: string } {
  const { frontmatter, body } = splitFrontmatter(content ?? "");
  if (frontmatter === null) return { meta: {}, body };
  try {
    const meta: unknown = parseYaml(frontmatter);
    return { meta: meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}, body };
  } catch {
    return { meta: {}, body };
  }
}

/** A front matter value as a line of text, or null if it says nothing. */
function said(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).trim() || null;
}

/** A front matter value as a time, kept as written, or null for one that
 * isn't a date at all. */
function time(value: unknown): string | null {
  const written = said(value);
  return written !== null && !Number.isNaN(Date.parse(written)) ? written : null;
}

/** What to call a document: its front matter `title`, else its first
 * heading, else its file or folder name (`slug`) made readable. */
function titleOf(document: { meta: Record<string, unknown>; body: string } | null, slug: string): string {
  return (document && (said(document.meta.title) ?? firstHeading(document.body))) || humanize(slug);
}

function byName<T extends { name: string }>(named: T[], name: string): T | undefined {
  return named.find((f) => f.name.toLowerCase() === name);
}

/** `named` in name order: what two things with the same number fall back
 * on, so the order they are read in never depends on how they arrived. */
function inNameOrder<T extends { name: string }>(named: T[]): T[] {
  return [...named].sort((a, b) => a.name.localeCompare(b.name));
}

/** The cards among `files` (in name order), in number order, so a new
 * card comes last. Any other file, `camp.md` and `quest.md` among them,
 * is not a card. */
function readCards(files: TreeFile[]): Card[] {
  const cards: Card[] = [];
  for (const file of files) {
    const number = cardNumber(file.name);
    if (number !== null) cards.push({ id: file.id, number });
  }
  return cards.sort((a, b) => a.number - b.number);
}

/**
 * Reads the project whose folder is `projectFolderId` from every folder
 * and file inside it. Camps come back in path order, each with its state,
 * its cards and its side-quests; a side-quest that led to a camp names it.
 */
export function readProjectN03(projectFolderId: string, folders: TreeFolder[], files: TreeFile[]): ProjectN03 {
  const foldersIn = (id: string) => inNameOrder(folders.filter((f) => f.parentId === id));
  const filesIn = (id: string) => inNameOrder(files.filter((f) => f.folderId === id));

  const camps: Camp[] = [];
  for (const folder of foldersIn(projectFolderId)) {
    const camp = numbered(folder.name);
    if (!camp) continue;
    const inside = filesIn(folder.id);
    const about = byName(inside, CAMP_FILE);
    const document = about ? readDocument(about.content) : null;
    const start = time(document?.meta.start);
    const end = time(document?.meta.end);
    const from = said(document?.meta.from);

    const sideQuests: SideQuest[] = [];
    for (const child of foldersIn(folder.id)) {
      if (!child.name.startsWith(SIDE_QUEST_PREFIX)) continue;
      const quest = numbered(child.name.slice(SIDE_QUEST_PREFIX.length));
      if (!quest) continue;
      const questFiles = filesIn(child.id);
      const questAbout = byName(questFiles, QUEST_FILE);
      sideQuests.push({
        id: child.id,
        folderName: child.name,
        number: quest.number,
        title: titleOf(questAbout ? readDocument(questAbout.content) : null, quest.slug),
        about: questAbout?.id ?? null,
        cards: readCards(questFiles),
        ledTo: null,
      });
    }
    sideQuests.sort((a, b) => a.number - b.number);

    camps.push({
      id: folder.id,
      folderName: folder.name,
      number: camp.number,
      title: titleOf(document, camp.slug),
      about: about?.id ?? null,
      start,
      end,
      state: campState(start, end),
      from: from ? parseSideQuestRef(from) : null,
      phaseStart: said(document?.meta[PHASE_START_FIELD]),
      phase: null,
      cards: readCards(inside),
      sideQuests,
    });
  }
  camps.sort((a, b) => a.number - b.number);

  // Each phase runs on from the camp that starts it to the next one.
  let phase: string | null = null;
  for (const camp of camps) {
    phase = camp.phaseStart ?? phase;
    camp.phase = phase;
  }

  // A fork: the camp says which side-quest it came out of; the side-quest
  // is told which camp that was. A reference to nothing joins nothing.
  for (const camp of camps) {
    if (!camp.from) continue;
    const sideQuest = camps
      .find((c) => c.number === camp.from!.camp)
      ?.sideQuests.find((q) => q.number === camp.from!.sideQuest);
    if (sideQuest && !sideQuest.ledTo) sideQuest.ledTo = camp.id;
  }

  return { camps };
}

/** The camp in focus. Only one is meant to be; if the files say more, it
 * is the furthest of them along the path. */
export function focusCamp(project: ProjectN03): Camp | null {
  return [...project.camps].reverse().find((camp) => camp.state === "focus") ?? null;
}

/** The camp a project opens on: the one in focus, else the last one
 * reached, else the first on the path. */
export function openingCamp(project: ProjectN03): Camp | null {
  return (
    focusCamp(project) ?? [...project.camps].reverse().find((camp) => camp.state === "reached") ?? project.camps[0] ?? null
  );
}

/** What is being looked at: a camp, or one of a camp's side-quests. */
export type Place = { camp: Camp; sideQuest: SideQuest | null };

/** The camp or side-quest whose folder is `id`, if the project has one. */
export function findPlace(project: ProjectN03, id: string): Place | null {
  for (const camp of project.camps) {
    if (camp.id === id) return { camp, sideQuest: null };
    const sideQuest = camp.sideQuests.find((q) => q.id === id);
    if (sideQuest) return { camp, sideQuest };
  }
  return null;
}

// ─── Cards ───────────────────────────────────────────────────────────────────

/** A document's text: what is left once its front matter is taken off.
 * The front matter is the document's fields, not part of what it says. */
export function documentBody(content: string | null): string {
  return splitFrontmatter(content ?? "").body;
}

/** Every card in the project: its camps' and their side-quests'. */
function allCards(project: ProjectN03): Card[] {
  return project.camps.flatMap((camp) => [...camp.cards, ...camp.sideQuests.flatMap((sideQuest) => sideQuest.cards)]);
}

/** The card whose file is `id`, if the project has it. */
export function findCard(project: ProjectN03, id: string): Card | null {
  return allCards(project).find((card) => card.id === id) ?? null;
}

/** The number a new card takes: one past the highest in the project,
 * wherever that card is kept. The first card is card 0. A card deleted
 * leaves a gap that isn't filled, unless it was the newest, whose number
 * the next card then takes. */
export function nextCardNumber(project: ProjectN03): number {
  return Math.max(-1, ...allCards(project).map((card) => card.number)) + 1;
}

/** The front matter fields of a card that say who added it: the name
 * they went by then, to be read as it is, and their id. A card added
 * before these were written, or outside the app, has neither. */
export const CARD_AUTHOR_FIELD = "added-by";
export const CARD_AUTHOR_ID_FIELD = "added-by-id";

/** Someone, as a card or a check keeps them: their id, and the name
 * they went by when it was written down. */
export type Person = { id: string; name: string };

/** Who added the card whose file says `content`, as it was written down
 * then; null for a card that doesn't say. */
export function cardAuthor(content: string | null): string | null {
  return said(readDocument(content).meta[CARD_AUTHOR_FIELD]);
}

// ─── Checks ──────────────────────────────────────────────────────────────────
//
// What somebody has deliberately looked at on a camp, meant for before
// its work starts, though nothing here ties a check to when: it can be
// set on a camp already reached, and holds nothing up. Every camp
// carries the same five, in this order, and a side-quest
// carries none. A check is its `key`, not its words: what was set on it
// is kept under the key in the camp's `camp.md`, so its name can be
// rewritten here and nothing set is lost. The order is also where each
// check sits on a camp's dot (`CampStateIcon`), clockwise from the top,
// so moving one here moves it there.
//
//   checks:
//     client-decisions:
//       is: open                  (or clear, or not-looked-at)
//       by: Austin Trautman       who last set where it stands, as they
//                                 were called then
//       by-id: humans:abc
//       at: 2026-12-24T18:00:00.000Z
//
// The first build of this also kept `cards` under a check, the cards it
// pointed at. Nothing reads that list now (a card says what it is filed
// under itself, `CARD_FILED_FIELD`), and a file that still has one opens
// as if it didn't.
//
// A check nobody has set has no entry, and a camp nobody has set one on
// has no `checks` at all: both read as not looked at.

export const CHECKS_FIELD = "checks";

/** The five checks. `covers` says what the name takes in, for a reader
 * who hasn't met it. `short` is the name in one word, for where the five
 * stand side by side on a card: the part of it that matters most, enough
 * to tie it to the name on the camp's strip, which is in the same order
 * (Austin, 2026-12-28: "Client" since that's the key part, "Sequencing"
 * since it's more about timing than outside trades; 2026-12-31: "Drawings
 * and specs" for what was "Information", which could have meant any of
 * the five, and its key went with it while only samples held any). The
 * words are Austin's to change. A key is what a camp's checks and a
 * card's filing are stored under, so changing one orphans what was
 * stored: fine before anybody's project holds any, a migration after. */
export const CHECKS = [
  { key: "drawings-and-specs", name: "Drawings and specs", short: "Specs", covers: "design" },
  { key: "existing-conditions", name: "Existing conditions", short: "Conditions", covers: "" },
  { key: "client-decisions", name: "Client decisions", short: "Client", covers: "" },
  { key: "materials", name: "Materials", short: "Materials", covers: "in hand, or lead time known" },
  {
    key: "trades-and-sequence",
    name: "Trades and sequence",
    short: "Sequencing",
    covers: "who is on site, what has to come first, permits and inspections",
  },
] as const;

export type CheckKey = (typeof CHECKS)[number]["key"];

/** Where a check stands. "Clear" takes in "none apply here": the point
 * is that somebody looked. */
export const CHECK_POSITIONS = ["not-looked-at", "open", "clear"] as const;
export type CheckPosition = (typeof CHECK_POSITIONS)[number];

/** What each position is called on the page. */
export const POSITION_WORDS: Record<CheckPosition, string> = {
  "not-looked-at": "Not looked at",
  open: "Something open",
  clear: "Clear",
};

export function isCheckKey(value: string): value is CheckKey {
  return CHECKS.some((check) => check.key === value);
}

export function isCheckPosition(value: string): value is CheckPosition {
  return (CHECK_POSITIONS as readonly string[]).includes(value);
}

/** One of a camp's five checks, as its `camp.md` has it. */
export type CampCheck = {
  key: CheckKey;
  position: CheckPosition;
  /** Who last set where it stands, and when; null for one nobody has
   * set. Kept, and shown nowhere yet. It is what the page's action
   * wrote, not proof: the file can be edited in the Vault. */
  by: Person | null;
  at: string | null;
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The five checks of the camp whose `camp.md` says `content`, in their
 * order. Whatever the file doesn't say, or says in a way that can't be
 * read, is not looked at. */
export function campChecks(content: string | null): CampCheck[] {
  const written = record(readDocument(content).meta[CHECKS_FIELD]);
  return CHECKS.map(({ key }) => {
    const entry = record(written[key]);
    const is = said(entry.is);
    const name = said(entry.by);
    const id = said(entry["by-id"]);
    return {
      key,
      position: is && isCheckPosition(is) ? is : "not-looked-at",
      by: name ? { id: id ?? "", name } : null,
      at: time(entry.at),
    };
  });
}

/** Which of a camp's five checks are clear, in their order: what its dot
 * draws. Something open and not looked at are both not clear. */
export function clearChecks(content: string | null): boolean[] {
  return campChecks(content).map((check) => check.position === "clear");
}

/**
 * A `camp.md` with one check changed (`changes`: the entry's fields, set
 * or, with null, taken out) and every other check, field and word as it
 * was. An entry left with nothing in it goes, and so does `checks` once
 * it holds none. As with `withFields`, front matter that can't be read
 * at all is replaced by what is set here.
 */
export function withCheck(markdown: string, key: CheckKey, changes: Record<string, unknown>): string {
  const checks = { ...record(readDocument(markdown).meta[CHECKS_FIELD]) };
  const entry = { ...record(checks[key]) };
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) delete entry[name];
    else entry[name] = value;
  }
  if (Object.keys(entry).length) checks[key] = entry;
  else delete checks[key];
  return withFields(markdown, { [CHECKS_FIELD]: Object.keys(checks).length ? checks : null });
}

// ─── Filing a card under a check ─────────────────────────────────────────────
//
// Saying that a card bears on one of its camp's checks, done afterwards
// by whoever works the camp, never while the card is written. A card
// sits under none, one or several, and says so itself, by the checks'
// keys, so it goes wherever the card goes and an edit to the card's
// words leaves it alone:
//
//   filed-under: [client-decisions, materials]
//
// A card under none has no such field, so a card nobody has filed is
// stored as it was. Filing is not a call: it moves no check, and a check
// called moves no card.

export const CARD_FILED_FIELD = "filed-under";

/** The checks the card whose file says `content` is filed under, in the
 * checks' order, each once. A key that isn't a check is passed over. */
export function cardFiling(content: string | null): CheckKey[] {
  const written = readDocument(content).meta[CARD_FILED_FIELD];
  const keys = new Set(Array.isArray(written) ? written : typeof written === "string" ? [written] : []);
  return CHECKS.map((check) => check.key).filter((key) => keys.has(key));
}

/** A card's file filed under `keys` and nothing else, its words and its
 * other fields as they were. Under none, the field goes. */
export function withFiling(markdown: string, keys: readonly CheckKey[]): string {
  const filed = CHECKS.map((check) => check.key).filter((key) => keys.includes(key));
  return withFields(markdown, { [CARD_FILED_FIELD]: filed.length ? filed : null });
}

// ─── What a card is said to be: a need ───────────────────────────────────────
//
// Whoever writes a card can say it is an *I need*, with a chip, as they
// write it or later on their own card (Austin, 2026-12-30). It is the one
// thing a card can be said to be. *I found* and *Progress* were built
// beside it and cut the same day: a tag nobody acts on was clutter. They
// are the architect's to bring back or not, and the list below
// (`CARD_KINDS`) is where one would go.
//
//   need: waiting                 *I need*: it wants an answer. Loud: the
//                                 card is first among its place's cards
//                                 and its place's row on the route shows it.
//
// A need that has been answered keeps the answer on the card, and is
// quiet for everyone:
//
//   need: answered
//   need-answer: Sheet 3 has it.  the latest answer. Typed in a plain box
//                                 and drawn as markdown, as a card's
//                                 words are. Who
//                                 gave it is not written down (Austin,
//                                 2026-12-29: we need the answer, not who
//                                 said it).
//
// Pressing *I need* again on an answered card makes it wait again, with
// the answer that didn't solve it still on the card until a new one takes
// its place. Taking a waiting need off (pressing its chip again) makes an
// ordinary card of one that was never answered,
// and puts one that was back to answered, with its answer: the chip is a
// toggle, so a second press has to undo the first, and an answer is
// somebody else's words (the first build dropped it there; the cold read
// of 2026-12-30 found that two presses lost a Guide's answer). An answer
// only ever goes by a new one taking its place, or with the card. The
// new one may be the writer's own: raised again and answered by them,
// the earlier answer is gone from the card (the file's versions keep it).
//
// A card that says nothing has none of these fields, so a card nobody
// said anything about is stored as it always was. None of this is read
// from the card's words: "I need the faucet model" typed on a card says
// nothing here.

export const CARD_NEED_FIELD = "need";
export const CARD_ANSWER_FIELD = "need-answer";

/** What a card can be said to be, in the order of the chips: one thing,
 * so one chip. The words are Austin's to change, the `key` is what the
 * code goes by. `need` is stored as `need: waiting`, and reads back as
 * the kind `need` only while it waits (`cardSaying`). */
export const CARD_KINDS = [{ key: "need", name: "I need" }] as const;
export type CardKind = (typeof CARD_KINDS)[number]["key"];

export function isCardKind(value: string): value is CardKind {
  return CARD_KINDS.some((kind) => kind.key === value);
}

/** What a card says it is. `kind` is the chip that is pressed: `need`
 * only while the need is waiting. `need` is where a need stands, if the
 * card is or was one, and `answer` the latest answer written on it. */
export type CardSaying = { kind: CardKind | null; need: "waiting" | "answered" | null; answer: string | null };

/** What the card whose file says `content` says it is. A value that
 * isn't one of the ones above reads as nothing said. */
export function cardSaying(content: string | null): CardSaying {
  const meta = readDocument(content).meta;
  const written = meta[CARD_NEED_FIELD];
  const need = written === "waiting" || written === "answered" ? written : null;
  return { kind: need === "waiting" ? "need" : null, need, answer: need ? said(meta[CARD_ANSWER_FIELD]) : null };
}

/** A card's file said to be `kind`, or to be nothing (null); its words
 * and its other fields as they were. See the top of this section for
 * what happens to a need and its answer. */
export function withKind(markdown: string, kind: CardKind | null): string {
  const was = cardSaying(markdown);
  if (kind === "need") return withFields(markdown, { [CARD_NEED_FIELD]: "waiting" });
  // Not waiting: nothing to take off. Waiting: back to answered if it
  // has an answer, else never a need.
  if (was.need !== "waiting") return markdown;
  return withFields(markdown, { [CARD_NEED_FIELD]: was.answer ? "answered" : null });
}

/** A card's file with its need answered by `answer`, in place of any
 * answer before it. */
export function withAnswer(markdown: string, answer: string): string {
  return withFields(markdown, { [CARD_NEED_FIELD]: "answered", [CARD_ANSWER_FIELD]: answer });
}

/** The id of whoever added the card whose file says `content`; null for
 * a card that doesn't say. */
export function cardAuthorId(content: string | null): string | null {
  return said(readDocument(content).meta[CARD_AUTHOR_ID_FIELD]);
}

/** `cards` with the ones whose need is waiting first, each group in the
 * order it came in (number order: `readCards`). The order on the page,
 * not in the project as read, which a Plan route draft compares
 * (`planRevision`). */
export function waitingFirst<T extends { need?: string | null }>(cards: readonly T[]): T[] {
  return [...cards.filter((card) => card.need === "waiting"), ...cards.filter((card) => card.need !== "waiting")];
}

/**
 * What a Plan route draft cares about in a camp's or a card's file, as
 * one line to compare: its fields other than where its checks stand
 * (`CHECKS_FIELD`), what it is filed under (`CARD_FILED_FIELD`) and what
 * a card is said to be (`CARD_NEED_FIELD`,
 * `CARD_ANSWER_FIELD`), then its words. None of those is the route's,
 * and the route's save writes over none of them, so a call, a filing, a
 * chip pressed or an answer given while a draft is open leaves the draft
 * good to save (`planRevision`). The fields are read
 * and written out again here, not cut out of the text, so a file whose
 * front matter was written by hand reads the same before and after the
 * app first rewrites it. Front matter that can't be read is taken as it
 * is, with the rest of the file.
 */
export function routeText(content: string): string {
  const { frontmatter } = splitFrontmatter(content);
  // No fields at all: the same as none left once those are set aside,
  // so a card with no front matter reads the same once it is filed.
  if (frontmatter === null) return JSON.stringify([{}, content]);
  let meta: unknown;
  try {
    meta = parseYaml(frontmatter);
  } catch {
    return JSON.stringify([null, content]);
  }
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return JSON.stringify([null, content]);
  const {
    [CHECKS_FIELD]: _checks,
    [CARD_FILED_FIELD]: _filed,
    [CARD_NEED_FIELD]: _need,
    [CARD_ANSWER_FIELD]: _answer,
    ...fields
  } = meta as Record<string, unknown>;
  return JSON.stringify([fields, documentBody(content)]);
}

// ─── Changing the map ────────────────────────────────────────────────────────
//
// What may be done to the path, worked out here from the project as read,
// so the page offers exactly what the server will do. The path is meant
// to read: the camps reached, the camp in focus, the camps still ahead.
// A camp that has had focus stays where it is; only a camp still ahead
// moves.

/** A reference to a side-quest, as a `camp.md` writes it: `2/side-1`. */
export function sideQuestRef(ref: SideQuestRef): string {
  return `${ref.camp}/${SIDE_QUEST_PREFIX}${ref.sideQuest}`;
}

/**
 * A document with some of its front matter fields set (a value) or
 * taken out (null), every other field and all of its text as they were.
 * Front matter that can't be read is replaced by the fields set here.
 */
export function withFields(markdown: string, changes: Record<string, unknown>): string {
  const { meta, body } = readDocument(markdown);
  const fields: Record<string, unknown> = { ...meta };
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) delete fields[name];
    else fields[name] = value;
  }
  if (Object.keys(fields).length === 0) return body;
  return `---\n${stringifyYaml(fields)}---\n${body}`;
}

export type CampMove = "earlier" | "later";

/** Which ways the camp `campId` can move along the path, one place at a
 * time: only a camp still ahead moves, and never to before a camp that
 * has had focus. */
export function campMoves(project: ProjectN03, campId: string): Record<CampMove, boolean> {
  const index = project.camps.findIndex((camp) => camp.id === campId);
  const camp = project.camps[index];
  if (!camp || camp.state !== "upcoming") return { earlier: false, later: false };
  return {
    earlier: index > 0 && project.camps[index - 1].state === "upcoming",
    later: index < project.camps.length - 1,
  };
}

/** The path, as camp ids, once `campId` has moved one place `direction`;
 * null if it can't (`campMoves`). */
export function orderAfterMove(project: ProjectN03, campId: string, direction: CampMove): string[] | null {
  if (!campMoves(project, campId)[direction]) return null;
  const order = project.camps.map((camp) => camp.id);
  const index = order.indexOf(campId);
  const other = direction === "earlier" ? index - 1 : index + 1;
  [order[index], order[other]] = [order[other], order[index]];
  return order;
}

/** Whether focus can move on to this camp: only to one still ahead.
 * Focus never goes back to a camp that has had it. */
export function canTakeFocus(camp: Camp): boolean {
  return camp.state === "upcoming";
}

/** The camp next in line for focus: the one right after the last camp
 * that has had focus, if it is still ahead (the first camp, when none
 * has had it). Moving focus there changes nothing about the order. */
export function nextCamp(project: ProjectN03): Camp | null {
  const lastWithFocus = project.camps.reduce((last, c, index) => (c.state === "upcoming" ? last : index), -1);
  const next = project.camps[lastWithFocus + 1];
  return next && next.state === "upcoming" ? next : null;
}

/**
 * Whether the camps may stand in `order` (camp ids, every camp once):
 * each camp that has had focus keeps its place, so only camps still
 * ahead move, among the places camps still ahead hold. The same rule
 * `campMoves` keeps one step at a time, for a camp dragged any distance.
 */
export function canReorder(project: ProjectN03, order: string[]): boolean {
  if (order.length !== project.camps.length || new Set(order).size !== order.length) return false;
  return project.camps.every((camp, index) => (camp.state === "upcoming" ? order.includes(camp.id) : order[index] === camp.id));
}

/**
 * The path, as camp ids, once focus has moved on to `campId`: that camp
 * comes to stand right after the last camp that has had focus, so the
 * path still reads reached, in focus, ahead. Null if focus can't move
 * there (`canTakeFocus`).
 */
export function orderAfterFocus(project: ProjectN03, campId: string): string[] | null {
  const camp = project.camps.find((c) => c.id === campId);
  if (!camp || !canTakeFocus(camp)) return null;
  const others = project.camps.filter((c) => c.id !== campId);
  const lastWithFocus = others.reduce((last, c, index) => (c.state === "upcoming" ? last : index), -1);
  const order = others.map((c) => c.id);
  order.splice(lastWithFocus + 1, 0, campId);
  return order;
}

/** What putting the camps in a new order takes: the folders to rename,
 * and the forks to write again. */
export type Renumbering = {
  renames: { id: string; name: string }[];
  forks: { campId: string; from: string }[];
};

/**
 * What it takes for the camps to stand in `order` (camp ids, in path
 * order; a camp left out is one being removed), numbered from 0 with no
 * gaps. A camp whose number changes has its folder renamed, keeping the
 * rest of its name; a camp that came out of a side-quest of such a camp
 * has its `from` written again, since that names the camp by number.
 */
export function planRenumbering(project: ProjectN03, order: string[]): Renumbering {
  const numberOf = new Map(order.map((id, index) => [id, index]));
  const renames: Renumbering["renames"] = [];
  const forks: Renumbering["forks"] = [];
  for (const camp of project.camps) {
    const number = numberOf.get(camp.id);
    if (number === undefined) continue;
    if (number !== camp.number) renames.push({ id: camp.id, name: `${number}-${numbered(camp.folderName)?.slug ?? ""}` });
    if (!camp.from) continue;
    const source = project.camps.find((c) => c.number === camp.from!.camp);
    const sourceNumber = source ? numberOf.get(source.id) : undefined;
    if (source && sourceNumber !== undefined && sourceNumber !== source.number) {
      forks.push({ campId: camp.id, from: sideQuestRef({ camp: sourceNumber, sideQuest: camp.from.sideQuest }) });
    }
  }
  return { renames, forks };
}

/** The number a new camp takes, at the end of the path: one past the
 * highest there is. The first camp is camp 0. */
export function nextCampNumber(project: ProjectN03): number {
  return Math.max(-1, ...project.camps.map((camp) => camp.number)) + 1;
}

/** The number a new side-quest of `camp` takes: one past its highest.
 * A camp's first side-quest is side-quest 1. */
export function nextSideQuestNumber(camp: Camp): number {
  return Math.max(0, ...camp.sideQuests.map((sideQuest) => sideQuest.number)) + 1;
}

/** The side-quests the camp `campId` could be said to have come out of:
 * every other camp's, except one that already led to a different camp. */
export function forkChoices(project: ProjectN03, campId: string): { camp: Camp; sideQuest: SideQuest }[] {
  return project.camps
    .filter((camp) => camp.id !== campId)
    .flatMap((camp) => camp.sideQuests.map((sideQuest) => ({ camp, sideQuest })))
    .filter(({ sideQuest }) => sideQuest.ledTo === null || sideQuest.ledTo === campId);
}

/** The side-quest the camp `campId` came out of, if its `from` names one
 * that is there. */
export function forkOf(project: ProjectN03, campId: string): SideQuest | null {
  return project.camps.flatMap((camp) => camp.sideQuests).find((sideQuest) => sideQuest.ledTo === campId) ?? null;
}

// ─── Phases ──────────────────────────────────────────────────────────────────

/** A stretch of the path: a phase, from the camp that starts it to the
 * camp before the next one that does; or the camps before the first
 * phase (`phase: null`). */
export type PhaseRun = { phase: string | null; camps: Camp[] };

/** The path cut into its phases, in order. A phase is found by the camp
 * that starts it, not by its name: two phases may share a name and are
 * still two. */
export function phaseRuns(project: ProjectN03): PhaseRun[] {
  const runs: PhaseRun[] = [];
  for (const camp of project.camps) {
    const last = runs.at(-1);
    if (last && !camp.phaseStart) last.camps.push(camp);
    else runs.push({ phase: camp.phaseStart, camps: [camp] });
  }
  return runs;
}

/** Why a place can't be deleted from the page, or null if it can: a
 * side-quest with no cards, or a camp still ahead with no cards and no
 * side-quests. A camp that has had focus is part of what happened. */
export function deleteRefusal(place: Place): string | null {
  if (place.sideQuest) return place.sideQuest.cards.length ? "Delete its cards first." : null;
  if (place.camp.state !== "upcoming") return "A camp that has had focus stays on the map.";
  if (place.camp.cards.length) return "Delete its cards first.";
  if (place.camp.sideQuests.length) return "Delete its side-quests first.";
  return null;
}
