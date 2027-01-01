// A No.3 project that reads like a job partway through, to walk each
// camps change on by hand on the dev stack (camps readiness round,
// stage 1, 2026-12-24). Pulled data is not a fixture for this: it has no
// No.3 project with a route behind it.
//
// It makes "Camps walk": a kitchen and hall bath remodel with ten
// camps: Orient, then two phases. Six camps are behind the focus, Rough-in has it, three
// are ahead. One side-quest (Crawlspace moisture) led to a camp of its
// own (Crawlspace repair), so a fork is on the route.
//
// The checks row (2026-12-24) adds two things, to a walk already there
// too, each only where it is missing, so no check called by hand and no
// author is undone (filing, below, is the one thing a run can redo):
//   - Checks, called as a Guide calls them (`setCheck`), each only where
//     nobody has called that check. Rough-in, in focus, has four clear
//     and Client decisions open. Of the camps ahead, Insulation and
//     drywall has nothing looked at; Tile and cabinets has two clear that
//     aren't neighbours, two open and one not looked at; Closeout has all
//     five clear. Demo, reached, has one left open, to show its tick
//     doesn't change.
//   - Who added each card: Austin, or the Crafter for the ones a trade
//     would write. A card of this file's that has no author is given one.
//
// The second pass (2026-12-26) files a few cards under checks
// (`fileCard`, `FILED`), each only while it is filed under nothing: one
// under two checks, one of a side-quest under its camp's check, the
// three the first pass's checks pointed at. Most cards stay unfiled, so
// a walk has filing to do, and Trades and sequence on Tile and cabinets
// is open with no card under it. A sample card taken out from under
// everything by hand is filed again by the next run: a card keeps no
// trace of having been filed. The lists of cards the first pass wrote
// under a check in a `camp.md` are left where they are; nothing reads
// them.
//
// The "I need" row (2026-12-29) adds, to a walk already there too:
//   - An Observer among its people, who reads and is offered nothing.
//   - Cards that say what they are (`SAID`), each added only while no
//     card in the project says the same words: a need waiting on a camp
//     ahead (Insulation and drywall), one answered (Tile and cabinets),
//     one waiting in the side-quest, one still waiting on a camp already
//     reached (Demo). None is on Rough-in,
//     so the first cards of the camp in focus are the ones they were.
//     One of these answered or taken off by hand stays as it was left.
//     One deleted or reworded by hand is added again by the next run
//     (it is found by its words), the reworded one staying beside it.
//
// `--copy` does all of the above to a second project, "Camps walk
// (driven)", for a script to drive and spend (`camps-walk-needs.cjs`),
// so the walk a person judges is as seeded. `--copy --remove` takes the
// copy away.
//
// The Budget and Backpack row (2026-12-31) adds, to a walk already there
// too, each only where it is missing:
//   - A Kanban Garden, added as a Guide adds it (`addKanbanGarden`),
//     its board left empty.
//   - A Budget, started as a Guide starts one (`startBudget`) and then
//     filled by the Budget's own writes, but for two kinds of row
//     nothing writes that way any more, which go straight in the table
//     (`carried`): a group's own number, and a cost typed on the taxes
//     line. ADDING IT CAN'T BE TAKEN BACK short of `--remove`: a run of
//     this file on a walk judged by hand puts a Budget on it for good. Its figures are This Healthy
//     House's current ones when a copy of them is on this machine
//     (`FIGURES`, a file outside the repo: a client's live numbers,
//     copied once on Austin's word, never committed), written oldest
//     first so each line's history and the timeline read as they do
//     there; every row is the sample Guide's, and no document is linked.
//     With no copy it is April's estimate (`aprilEstimate.ts`). A Budget
//     already started is left exactly as it is: nothing is added to it.
//
// `--bare=1`, `--bare=2` and `--bare=yours` make a second kind of
// sample, "Camps walk (no tools 1)" and so on: the same route and
// people with neither tool added, because adding one can't be undone.
// A script drives the numbered ones and spends them
// (`camps-walk-backpack.cjs`); the one called yours is left for Austin
// to add a Budget on by hand. Each takes `--remove`.
//
// `--older` makes "Budget compare (driven)": a project of the older
// type with the same people and nothing on it, for the script to start a
// Budget on and do the same steps as on a camps project, so the two can
// be compared without writing to "Budget walk". It takes `--remove`.
//
// The letters row (2027-01-01) adds, to a walk already there too:
//   - Two people: Gwen, a Guide who is not staff (austin@seed.local is),
//     and Ben, a second Client. On every sample, `--older` included.
//   - Letters, on "Camps walk" and its copy, where it has none
//     (`campsWalkLetters.ts` says which and why). The samples with
//     nothing in their backpack have none, so the flag can be seen going
//     up from nothing there.
// `--waiting` (with `--copy` for the copy) puts the last letter back on
// everyone's pack but its writer's, after they have opened it, and does
// nothing else.
//
// `--remove` also takes a project's Budget rows away, which removing its
// folder does not (they are kept beside the project, not in it).
//
// Everything is made by the steps a person goes through, with the
// server's own functions: the project is started (`startProject`), its
// people are written by the writer the invite flow ends in
// (`writeProjectSharing`), the route is saved as Plan route saves it
// (`saveRoutePlan`), cards are added (`addCard`), and focus is moved on
// camp by camp (`moveFocus`, which takes the time it happened).
//
// One thing is set up directly, because the app can't make it today:
//   - The day Orient took focus. A new project's first camp starts the
//     moment the project does, so its `start` is moved back to the day
//     the job began; otherwise it would end before it started.
// And one more on a walk made before the checks row, because the app
// only writes an author when a card is added:
//   - The author of a card already there, written onto its file.
//
// austin@seed.local (local admin_1) is the Guide. The Crafter stands in
// for the GC (there is no GC group; a GC is a Crafter). The Client reads
// the page and writes cards of their own (2026-12-29); the Observer reads. The Crafter and the Client are the
// Letters walk's people, made here if they aren't there, and they stay.
//
// Run again, it finds the project and changes nothing: what has been set
// on it by hand during a walk is kept. `--remove` takes the project away,
// with everything added to it by hand, for a fresh one on the next run.
// A run killed partway leaves a half project that the next run takes for
// a whole one; `--remove`, then run again.
//
// Only the camps' times are in the past. Every card and file was made
// the moment this ran, so nothing here can stand in for a card's age.
//
// The words on the camps and cards are a builder's draft for Austin to
// rewrite. They are his voice and his trade.
//
// Local only: it refuses a database that is not on this machine.
//
// From fruits/, with the dev stack up:
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts [--copy] [--remove | --waiting]
import { createHash } from "node:crypto";
import { createHuman, getHumanByEmail, getHumanById, type Human } from "robustness-core/data/humans.server";
import {
  CARD_AUTHOR_FIELD,
  CARD_AUTHOR_ID_FIELD,
  CHECKS,
  campChecks,
  cardAuthor,
  cardFiling,
  documentBody,
  withFields,
  type CardKind,
  type CheckKey,
  type CheckPosition,
  type Person,
  type ProjectN03,
  type RouteCamp,
} from "robustness-core/data/projectN03";
import { addCard, addKanbanGarden, answerCard, fileCard, loadProjectN03, moveFocus, planRevision, saveRoutePlan, setCheck } from "robustness-core/data/projectN03.server";
import { addLine, addPayment, closeOutLine, hideLine, loadBudget, markBeyondBuild, markThroughGc, saveEntry, setTaxRate, startBudget, type BudgetResult } from "robustness-core/data/budget.server";
import { findLine } from "robustness-core/data/budgetSheet";
import type { Basis } from "robustness-core/data/budgetLines";
import { query } from "robustness-core/data/generic.server";
import { getProjectSharing, writeProjectSharing } from "robustness-core/data/projectSharing.server";
import { createVaultFolder, deleteVaultFolderCascade, ensureVaultRootFolders, getFileRefById, listFolderChildren, updateFileRef } from "robustness-core/data/vault.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { startProject } from "../app/data/startProject.server";
import { APRIL_DAY, APRIL_ESTIMATE } from "./aprilEstimate";
import { putLetterBack, removeLetters, seedLetters, type LetterPeople } from "./campsWalkLetters";

const COPY = process.argv.includes("--copy");
// A sample with neither tool in its backpack: `--bare=1`, `--bare=2`, `--bare=yours`.
const BARE = process.argv.find((arg) => arg.startsWith("--bare="))?.slice("--bare=".length) ?? null;
if (BARE !== null && !["1", "2", "yours"].includes(BARE)) {
  console.error("--bare takes 1, 2 or yours. Nothing was done.");
  process.exit(2);
}
// A project of the older type, empty, to compare a Budget against.
const OLDER = process.argv.includes("--older");
const NAME = OLDER ? "Budget compare (driven)" : BARE ? `Camps walk (no tools${BARE === "yours" ? ", yours" : ` ${BARE}`})` : COPY ? "Camps walk (driven)" : "Camps walk";
// This Healthy House's current Budget, copied to this machine and kept
// out of the repo. Somewhere else with `BUDGET_FIGURES`.
const FIGURES = process.env.BUDGET_FIGURES ?? path.join(homedir(), ".local/share/nopal/thh-budget.json");
const APP = "http://localhost:3001";
const PEOPLE = [
  { email: "walk-crafter@example.com", name: "Cal Crafter", role: "Crafter" },
  { email: "walk-client-a@example.com", name: "Ana Client", role: "Client" },
  { email: "walk-observer@example.com", name: "Obi Observer", role: "Observer" },
  { email: "walk-guide@example.com", name: "Gwen Guide", role: "Guide" },
  { email: "walk-client-b@example.com", name: "Ben Client", role: "Client" },
] as const;

// The cards that say what they are, where each is written (a camp's
// title, or the side-quest's), who writes it, and the answer to the one
// that has been answered.
const SAID: { in: string; by: "guide" | "crafter"; kind: CardKind; body: string; answer?: string }[] = [
  { in: "Insulation and drywall", by: "crafter", kind: "need", body: "Does the hall bath ceiling get insulated? The drawings don't say and I'm ordering Friday." },
  {
    in: "Tile and cabinets",
    by: "crafter",
    kind: "need",
    body: "Need the tile layout before we set the pan.",
    answer: "Sheet 3 of the bath drawings has it. Start full tile at the window wall and cut at the door.",
  },
  { in: "Crawlspace moisture", by: "guide", kind: "need", body: "Who pulls the old vapor barrier, us or the crawlspace crew?" },
  { in: "Demo", by: "crafter", kind: "need", body: "Where does the old range go? It is still in the garage." },
];

type SampleCamp = {
  title: string;
  /** The phase that starts at this camp, if one does. */
  phase?: string;
  summary: string;
  /** How many days ago it took focus. Left out for a camp still ahead. */
  daysAgo?: number;
  cards: string[];
  sideQuest?: { title: string; cards: string[] };
  /** The title of the side-quest this camp came out of (a fork). */
  from?: string;
  /** Where its checks stand; one left out is not looked at. */
  checks?: Partial<Record<CheckKey, { is: CheckPosition }>>;
};

// The cards that are filed, by how each starts, and the checks each is
// filed under. Every other card is under none.
const FILED: [string, CheckKey[]][] = [
  ["Kitchen is out.", ["existing-conditions"]],
  // A side-quest's card, under a check of the side-quest's camp.
  ["The tub drain has been leaking", ["existing-conditions"]],
  // One card under two.
  ["Plumber has the bath", ["client-decisions", "materials"]],
  ["Cabinets are due", ["materials"]],
];

const CLEAR = { is: "clear" } as const;
const ALL_CLEAR = Object.fromEntries(CHECKS.map((check) => [check.key, CLEAR])) as NonNullable<SampleCamp["checks"]>;

// How the cards the Crafter added start. Every other card is Austin's.
const CRAFTERS = [
  "Panel is 100 amp",
  "Kitchen is out.",
  "Temporary wall is up",
  "Hall bath is down to studs",
  "Sistered the two joists",
  "New vapor barrier",
  "Beam is in",
  "Plumber has the bath",
  "The new panel is in",
  "The range hood duct",
  "The drywall crew wants",
];

// In route order. The camps that have had focus come first, each later
// than the one before; the last of them is the one in focus
// (`checkRoute`). Titles are told apart by name, so each is used once.
const ROUTE: SampleCamp[] = [
  {
    title: "Orient",
    daysAgo: 100,
    summary: "Meet the owners, walk the house, agree on what this job is.",
    cards: [
      "Walked the house with Ana and Sam. The scope is the kitchen and the hall bath. They want to stay in the house through the work.",
      "They asked whether the wall between the kitchen and the dining room can come out. Told them we need to see the attic before anyone answers that.",
      "Agreed to price it in two steps. Design and a look at what's there first, then the build.",
    ],
  },
  {
    title: "Existing conditions",
    phase: "Preconstruction",
    daysAgo: 86,
    summary: "Look at what is there before anything is drawn or priced.",
    cards: [
      "Attic: the kitchen wall carries ceiling joists from both sides. It can come out with a beam. Sent photos to the engineer.",
      "Panel is 100 amp and full. The new kitchen circuits won't fit. The electrician is pricing a 200 amp upgrade.",
      "Hall bath floor is soft by the tub. Can't tell how far it goes without getting under it.",
      "Paid the engineer for the site visit. $450.",
    ],
    sideQuest: {
      title: "Crawlspace moisture",
      cards: [
        "Went under the hall bath. Standing water along the north wall and the vapor barrier is torn in three places.",
        "The tub drain has been leaking for a long time. Two joists are black and soft for about four feet.",
        "This is its own piece of work and has to happen before the bath goes back together. Adding a camp for it.",
      ],
    },
  },
  {
    title: "Design and selections",
    daysAgo: 72,
    summary: "Drawings, and the owners' picks for everything that has a lead time.",
    cards: [
      "Layout is settled. The sink stays on the window wall, the range moves to the old wall line, and there's a peninsula where the wall was.",
      "Cabinets are ordered. Fourteen weeks from the shop, so they land about when drywall finishes.",
      "Ana asked if the bath tile can run to the ceiling. Yes. It adds about 40 square feet and a day of setting. She said go.",
      "Still waiting on the pick for the kitchen faucet. Plumbing rough-in needs it.",
    ],
  },
  {
    title: "Permit",
    daysAgo: 51,
    summary: "One permit for the whole job: structural, electrical, plumbing and mechanical.",
    cards: [
      "Submitted with the engineer's beam letter.",
      "The city asked for a load calculation for the panel upgrade. The electrician sent it the same day.",
      "Permit issued. Fee was $1,280.",
    ],
  },
  {
    title: "Demo",
    phase: "Construction",
    daysAgo: 37,
    summary: "Take out the kitchen, the hall bath and the wall between the kitchen and dining room.",
    checks: { ...ALL_CLEAR, "existing-conditions": { is: "open" } },
    cards: [
      "Kitchen is out. Found a second layer of flooring under the vinyl. It tested clean.",
      "Temporary wall is up and the kitchen wall is out. The beam goes in during framing.",
      "Dumpster, two pulls. $640.",
      "Hall bath is down to studs. The subfloor by the tub is gone, as expected.",
    ],
  },
  {
    title: "Crawlspace repair",
    daysAgo: 30,
    from: "Crawlspace moisture",
    summary: "Fix what the crawlspace turned up before the bath is rebuilt on top of it.",
    cards: [
      "Sistered the two joists and replaced the subfloor under the tub.",
      "New vapor barrier on the north half. Regraded outside the north wall so water runs away from it.",
      "Lumber and barrier, $410. A day and a half of labor.",
      "Ana asked if this changes the schedule. About a week. Told her the same day.",
    ],
  },
  {
    title: "Rough-in",
    daysAgo: 16,
    summary: "Framing for the beam, then plumbing, electrical and mechanical before the walls close.",
    checks: { ...ALL_CLEAR, "client-decisions": { is: "open" } },
    cards: [
      "Beam is in and the temporary wall is down. The engineer has seen photos.",
      "Plumber has the bath roughed in. He needs the kitchen faucet model before he sets the kitchen.",
      "The new panel is in. Power was off for four hours on Tuesday and the owners knew ahead.",
      "The range hood duct can't go straight up. There's a joist in the way. Looking at running it out the side wall.",
      "Framing inspection is booked for Thursday.",
      "Plumbing fixtures and valves, $1,870. Receipt is in the truck.",
    ],
  },
  {
    title: "Insulation and drywall",
    summary: "Close the walls once every rough inspection has passed.",
    cards: [
      "Need all three rough inspections signed off before any insulation goes in.",
      "The drywall crew wants a week of notice. The bath gets cement board, not drywall, behind the tile.",
    ],
  },
  {
    title: "Tile and cabinets",
    summary: "Bath tile, kitchen cabinets and counters.",
    checks: { "drawings-and-specs": CLEAR, "client-decisions": CLEAR, materials: { is: "open" }, "trades-and-sequence": { is: "open" } },
    cards: ["Cabinets are due in about four weeks."],
  },
  {
    title: "Closeout",
    summary: "",
    checks: ALL_CLEAR,
    cards: [],
  },
];

const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000);

/** The camp called `title`, which the route has exactly one of. */
function campCalled(project: ProjectN03, title: string) {
  const camp = project.camps.find((c) => c.title === title);
  if (!camp) throw new Error(`The route has no camp called ${title}`);
  return camp;
}

/** Refuses a `ROUTE` the steps below would quietly build wrong: moving
 * focus to a camp past one that hasn't had it pulls that camp up the
 * route, and a later camp dated earlier ends a camp before it starts. */
function checkRoute(): void {
  const titles = [...ROUTE.map((c) => c.title), ...ROUTE.flatMap((c) => (c.sideQuest ? [c.sideQuest.title] : []))];
  if (new Set(titles).size !== titles.length) throw new Error("Every camp and side-quest in ROUTE needs its own title.");
  let last = Infinity;
  let ahead = false;
  for (const camp of ROUTE) {
    if (camp.daysAgo === undefined) ahead = true;
    else if (ahead || camp.daysAgo >= last) throw new Error(`${camp.title}: camps that have had focus come first, each later than the one before.`);
    else last = camp.daysAgo;
  }
  if (ROUTE[0].daysAgo === undefined) throw new Error("The first camp has focus from the start, so it needs its day.");
}

/** Makes the route, its cards and its history on a project just started,
 * which holds Orient and nothing else. */
async function seedRoute(folder: VaultFolder, people: People): Promise<void> {
  checkRoute();
  // The route, saved in one go as Plan route saves it. New places go by
  // ids of the plan's own (`new:`) until the save gives them folders.
  const started = await loadProjectN03(folder);
  const orient = campCalled(started.project, ROUTE[0].title);
  const questId = (title: string) => `new:quest:${title}`;
  const plan: RouteCamp[] = ROUTE.map((camp, index) => ({
    id: index === 0 ? orient.id : `new:camp:${index}`,
    title: camp.title,
    summary: camp.summary,
    phaseStart: camp.phase ?? "",
    from: camp.from ? questId(camp.from) : "",
    sideQuests: camp.sideQuest ? [{ id: questId(camp.sideQuest.title), title: camp.sideQuest.title }] : [],
  }));
  const saved = await saveRoutePlan(folder, planRevision(started.project, started.content), JSON.stringify(plan));
  if (!saved.ok) throw new Error(`The route didn't save: ${saved.error}`);

  // Cards, in route order, so a later camp's cards have higher numbers.
  const { project } = await loadProjectN03(folder);
  for (const sample of ROUTE) {
    const camp = campCalled(project, sample.title);
    const places = [{ id: camp.id, cards: sample.cards }];
    if (sample.sideQuest) {
      const quest = camp.sideQuests.find((q) => q.title === sample.sideQuest!.title);
      if (!quest) throw new Error(`${sample.title} has no side-quest called ${sample.sideQuest.title}`);
      places.push({ id: quest.id, cards: sample.sideQuest.cards });
    }
    for (const place of places) {
      for (const body of place.cards) {
        const added = await addCard(folder, place.id, body, authorOf(body, people));
        if (!added.ok) throw new Error(`A card didn't save in ${sample.title}: ${added.error}`);
      }
    }
  }

  // The day Orient took focus, moved back (see the top of this file),
  // before focus moves on from it and writes the day it ended.
  const about = orient.about ? await getFileRefById(orient.about) : null;
  if (!about) throw new Error("Orient has no camp.md to date");
  const content = withFields(about.content ?? "", { start: day(ROUTE[0].daysAgo!).toISOString() });
  await updateFileRef(about._id, { content, content_hash: createHash("sha256").update(content, "utf8").digest("hex") });

  // Focus moved on, camp by camp, each on its day.
  for (const sample of ROUTE.slice(1)) {
    if (sample.daysAgo === undefined) continue;
    const moved = await moveFocus(folder, campCalled(project, sample.title).id, day(sample.daysAgo));
    if (!moved.ok) throw new Error(`Focus didn't move to ${sample.title}: ${moved.error}`);
  }
}

type People = { guide: Person; crafter: Person };

/** Who added the sample card that says `body`. */
function authorOf(body: string, people: People): Person {
  return CRAFTERS.some((start) => body.startsWith(start)) ? people.crafter : people.guide;
}

/** Every card this file made, by what it says. */
const SAMPLE_CARDS = new Set(ROUTE.flatMap((camp) => [...camp.cards, ...(camp.sideQuest?.cards ?? [])]));

/** Writes who added it onto each of this file's cards that doesn't say:
 * a walk made before the checks row. A card added by hand, or reworded,
 * is left as it is. Comes back with how many it wrote. */
async function seedAuthors(folder: VaultFolder, people: People): Promise<number> {
  const { project, content } = await loadProjectN03(folder);
  let written = 0;
  for (const card of project.camps.flatMap((camp) => [...camp.cards, ...camp.sideQuests.flatMap((quest) => quest.cards)])) {
    const was = content.get(card.id) ?? "";
    const body = documentBody(was).trim();
    if (cardAuthor(was) || !SAMPLE_CARDS.has(body)) continue;
    const by = authorOf(body, people);
    const now = withFields(was, { [CARD_AUTHOR_FIELD]: by.name, [CARD_AUTHOR_ID_FIELD]: by.id });
    await updateFileRef(card.id, { content: now, content_hash: createHash("sha256").update(now, "utf8").digest("hex") });
    written++;
  }
  return written;
}

/** Sets the sample's checks, as the Guide, each only where nobody has
 * called that check: one touched by hand on a walk, set back to not
 * looked at included, is left as it is. Comes back with how many it
 * set. */
async function seedChecks(folder: VaultFolder, guide: Person): Promise<number> {
  const { project, content } = await loadProjectN03(folder);
  let set = 0;
  for (const sample of ROUTE) {
    const camp = project.camps.find((c) => c.title === sample.title);
    if (!camp) continue; // Renamed or removed by hand.
    const now = campChecks(camp.about ? (content.get(camp.about) ?? null) : null);
    for (const [key, check] of Object.entries(sample.checks ?? {}) as [CheckKey, { is: CheckPosition }][]) {
      const has = now.find((c) => c.key === key)!;
      if (has.by || has.at || has.position !== "not-looked-at") continue;
      // Looked at a few days into the camp, or a few days ago for one still ahead.
      const done = await setCheck(folder, camp.id, key, check.is, guide, day(Math.max(1, (sample.daysAgo ?? 6) - 3)));
      if (!done.ok) throw new Error(`${sample.title}: ${key} didn't set: ${done.error}`);
      set++;
    }
  }
  return set;
}

/** Files the sample's cards (`FILED`), as someone working a camp does,
 * each only while it is filed under nothing, so a card filed by hand on
 * a walk keeps where it was put (and one of these unfiled by hand is
 * filed again). Comes back with how many it filed. */
async function seedFiling(folder: VaultFolder): Promise<number> {
  const { project, content } = await loadProjectN03(folder);
  let filed = 0;
  for (const camp of project.camps) {
    for (const card of [...camp.cards, ...camp.sideQuests.flatMap((quest) => quest.cards)]) {
      const was = content.get(card.id) ?? "";
      const under = FILED.find(([starts]) => documentBody(was).startsWith(starts))?.[1];
      // Reworded by hand, not one of the sample's, or filed already.
      if (!under || cardFiling(was).length) continue;
      for (const key of under) {
        const done = await fileCard(folder, card.id, key, true);
        if (!done.ok) throw new Error(`Card ${card.number}: ${key} didn't file: ${done.error}`);
      }
      filed++;
    }
  }
  return filed;
}

/** Adds the cards that say what they are (`SAID`), as their writers do,
 * each only while no card in the project says the same words, and
 * answers the one that has an answer, as the Guide. Comes back with how
 * many it added. */
async function seedSaid(folder: VaultFolder, people: People): Promise<number> {
  const { project, content } = await loadProjectN03(folder);
  const places = project.camps.flatMap((camp) => [camp, ...camp.sideQuests]);
  const there = new Set(places.flatMap((place) => place.cards.map((card) => documentBody(content.get(card.id) ?? "").trim())));
  let added = 0;
  for (const said of SAID) {
    const place = places.find((p) => p.title === said.in);
    // Renamed or removed by hand, or the card is there already.
    if (!place || there.has(said.body)) continue;
    const card = await addCard(folder, place.id, `${said.body}\n`, people[said.by], said.kind);
    if (!card.ok) throw new Error(`${said.in}: a card didn't save: ${card.error}`);
    if (said.answer) {
      const answered = await answerCard(folder, card.cardId, said.answer, people.guide.id, true);
      if (!answered.ok) throw new Error(`${said.in}: the answer didn't save: ${answered.error}`);
    }
    added++;
  }
  return added;
}

/** A copied Budget, flat: a line (`L`: id, name, and five flags: added,
 * hidden, beyond the build, closed out, through the GC), then its costs
 * newest first (`E`: line, day, amount, how sure, basis, note) and its
 * payments (`P`: line, day, amount, route, note); a group's own number
 * from before it was split is a `G` row (group, day, amount, how sure,
 * basis, note). */
type CopiedRow =
  | ["L", string, string, string, number | null]
  | ["E" | "G", string, string, number, number, Basis, string, number]
  | ["P", string, string, number, string, string];
type Copied = { taxRate: number | null; rows: CopiedRow[] };

/** The backpack's two tools on a walk: each only where the project has
 * none. Says what it did. */
async function seedBackpack(folder: VaultFolder, guide: Human): Promise<string> {
  const said: string[] = [];
  const { kanbanGarden } = await loadProjectN03(folder);
  if (kanbanGarden) said.push("The Kanban Garden was already there.");
  else {
    const added = await addKanbanGarden(folder, guide.role);
    if (!added.ok) throw new Error(`The Kanban Garden wasn't added: ${added.error}`);
    said.push("Added a Kanban Garden, its board empty.");
  }
  if (await loadBudget(folder._id)) said.push("The Budget was already there and was left as it is.");
  else if (existsSync(FIGURES)) said.push(await seedCopiedBudget(folder, guide, JSON.parse(readFileSync(FIGURES, "utf8")) as Copied));
  else said.push(await seedAprilBudget(folder, guide));
  return said.join(" ");
}

/** A row nothing writes through the Budget's acts any more (a group's
 * own number, the taxes line's typed cost), straight in the table,
 * shaped as `budget.server.ts` appends one. */
async function carried(folder: VaultFolder, guide: Human, row: { target: string; amount: number; confidence: number; basis: Basis; date: string; note?: string }): Promise<void> {
  const { note, ...rest } = row;
  await query(`CREATE budget_changes CONTENT $row`, {
    row: { project_folder_id: folder._id, author_human_id: guide._id, created_at: new Date().toISOString(), kind: "entry", ...rest, ...(note ? { note } : {}) },
  });
}

async function seedAprilBudget(folder: VaultFolder, guide: Human): Promise<string> {
  const who = { projectFolderId: folder._id, authorHumanId: guide._id, today: new Date().toISOString().slice(0, 10) };
  const must = (what: string, result: BudgetResult) => {
    if (!result.ok) throw new Error(`${what}: ${result.error}`);
  };
  must("start", await startBudget(who));
  for (const figure of APRIL_ESTIMATE) {
    const row = { target: figure.target, amount: figure.amount, confidence: figure.confidence, basis: (figure.basis ?? "guess") as Basis, date: APRIL_DAY, note: figure.note };
    if (figure.carried) await carried(folder, guide, row);
    else must(figure.target, await saveEntry({ ...who, ...row }));
  }
  return `Started a Budget on April's estimate (no copied figures at ${FIGURES}).`;
}

/** The copied Budget, by the Budget's own writes, in the order they
 * would have been made: lines added, every cost oldest first, payments,
 * then the marks, the tax rate, the closes and last the hides (a hidden
 * line takes nothing). Two kinds of row go straight in the table, and
 * are counted: a group's own number, and a cost typed on the taxes line,
 * which the Budget's acts refuse today because the rule came later. Any
 * other refusal stops the seed: it is a fault in the copy, not a rule. */
async function seedCopiedBudget(folder: VaultFolder, guide: Human, copied: Copied): Promise<string> {
  const who = { projectFolderId: folder._id, authorHumanId: guide._id, today: new Date().toISOString().slice(0, 10) };
  const must = (what: string, result: BudgetResult) => {
    if (!result.ok) throw new Error(`${what}: ${result.error}`);
  };
  must("start", await startBudget(who));

  const lines = copied.rows.filter((row): row is Extract<CopiedRow, ["L", ...unknown[]]> => row[0] === "L");
  // A line the project added gets a new id here: found again by its name.
  const idOf = new Map<string, string>();
  for (const [, id, name, flags] of lines) {
    if (flags[0] !== "1") {
      idOf.set(id, id);
      continue;
    }
    const groupId = id.slice(0, id.indexOf("."));
    must(`add ${name}`, await addLine({ ...who, groupId, name }));
    const made = (await loadBudget(folder._id))!.groups.find((g) => g.id === groupId)!.lines.find((l) => l.added && l.name === name);
    if (!made) throw new Error(`The added line ${name} isn't on the sheet.`);
    idOf.set(id, made.id);
  }

  // Costs, oldest first: by day, and within a day in the order saved
  // (the copy lists each line's newest first).
  const costs = copied.rows
    .map((row, at) => ({ row, at }))
    .filter((x): x is { row: Extract<CopiedRow, ["E" | "G", ...unknown[]]>; at: number } => x.row[0] === "E" || x.row[0] === "G")
    .sort((a, b) => a.row[2].localeCompare(b.row[2]) || b.at - a.at);
  let direct = 0;
  for (const { row } of costs) {
    const [kind, id, date, amount, confidence, basis, note] = row;
    const target = kind === "G" ? id : idOf.get(id);
    if (!target) throw new Error(`The copy has a cost on ${id}, which is not one of its lines.`);
    const values = { target, amount, confidence, basis, date, note: note || undefined };
    const written = kind === "G" ? null : await saveEntry({ ...who, ...values });
    if (written?.ok) continue;
    if (written && target !== "taxes.taxes") throw new Error(`The cost on ${id} dated ${date} was refused: ${written.error}`);
    await carried(folder, guide, values);
    direct++;
  }
  let paid = 0;
  for (const row of copied.rows) {
    if (row[0] !== "P") continue;
    const [, id, date, amount, route, note] = row;
    must(`payment on ${id}`, await addPayment({ ...who, lineId: idOf.get(id)!, amount, date, route, note: note || undefined }));
    paid++;
  }
  // Marks that differ from what the list says of the line.
  for (const [, id, , flags] of lines) {
    const lineId = idOf.get(id)!;
    const line = findLine((await loadBudget(folder._id))!, lineId)!;
    if (line.beyondBuild !== (flags[2] === "1")) must(`beyond ${id}`, await markBeyondBuild({ ...who, lineId, beyondBuild: flags[2] === "1" }));
    if (line.gc !== (flags[4] === "1")) must(`gc ${id}`, await markThroughGc({ ...who, lineId, gc: flags[4] === "1" }));
  }
  if (copied.taxRate) must("tax rate", await setTaxRate({ ...who, rate: copied.taxRate }));
  for (const [, id, , flags] of lines) if (flags[3] === "1") must(`close ${id}`, await closeOutLine({ ...who, lineId: idOf.get(id)!, closedOut: true }));
  for (const [, id, , flags] of lines) if (flags[1] === "1") must(`hide ${id}`, await hideLine({ ...who, lineId: idOf.get(id)!, hidden: true, linkedCount: 0 }));
  return `Started a Budget on the copied figures (${FIGURES}): ${costs.length} costs, ${paid} payments${direct ? `, ${direct} of the costs written straight to the table` : ""}. Not in the repo; keep it that way.`;
}

/** The people a project was made with, and anyone this file has gained
 * since (the Observer, Gwen, Ben): added, nobody taken off or changed. */
async function withMissing(folder: VaultFolder, humans: Human[]) {
  const sharing = await getProjectSharing(folder);
  return [...sharing, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role as string })).filter((p) => !sharing.some((e) => e.human === p.human))];
}

async function main() {
  // A fake job with fake people: never anywhere but a database on this
  // machine.
  const db = process.env.DATABASE_URL ?? "http://localhost:8080/rpc";
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(db)) {
    console.error(`This seeds a local walk only; DATABASE_URL is ${db}. Nothing was done.`);
    process.exit(1);
  }
  const austin = (await getHumanById("admin_1")) as Human | undefined;
  if (!austin) {
    console.error("No local admin_1 to be the Guide. Nothing was done.");
    process.exit(1);
  }
  const root = (await ensureVaultRootFolders(austin._id)).find((r) => r.vault_root_key === "projects")!;
  const named = (await listFolderChildren(austin._id, root._id)).folders.find((f) => f.name === NAME);
  if (named && !OLDER && named.folder_type !== "project-n03") {
    console.error(`There is a project called ${NAME} that isn't a camps project. Rename it first. Nothing was done.`);
    process.exit(1);
  }
  const existing = named;

  if (process.argv.includes("--remove")) {
    if (existing) {
      // The Budget is kept beside the project, not in it: its rows go too.
      await query(`DELETE budget_changes WHERE project_folder_id = $id; DELETE budget_links WHERE project_folder_id = $id`, { id: existing._id });
      // So do its letters' flags, thoughts and links.
      await removeLetters(existing);
      await deleteVaultFolderCascade(existing._id);
    }
    console.log(existing ? `Removed ${NAME}, its Budget and letters included. Its people stay.` : `There was no ${NAME} to remove.`);
    process.exit(0);
  }

  const humans: Human[] = [];
  for (const person of PEOPLE) {
    humans.push((await getHumanByEmail(person.email)) ?? (await createHuman({ email: person.email, name: person.name, role: "Human" }))!);
  }
  const people: People = {
    guide: { id: austin._id, name: austin.name?.trim() || austin.email.split("@")[0] },
    crafter: { id: humans[0]._id, name: humans[0].name?.trim() || PEOPLE[0].name },
  };

  const [cal, ana, obi, gwen, ben] = humans;
  const writers: LetterPeople = { austin, gwen, cal, obi, ana, ben };

  if (process.argv.includes("--waiting")) {
    const back = existing ? await putLetterBack(existing, writers) : false;
    console.log(back ? `A letter is waiting on ${NAME} again, for everyone but Ben, who wrote it.` : `${NAME} has no letter of this file's to put back. Run this with no flag first.`);
    process.exit(back ? 0 : 1);
  }

  if (OLDER) {
    const made = existing ?? (await createVaultFolder({ human_id: austin._id, name: NAME, parent_folder_id: root._id }))!;
    await writeProjectSharing(made, existing ? await withMissing(made, humans) : [{ human: austin._id, role: "Guide" }, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role }))]);
    console.log(`${NAME} ${existing ? "is already there" : "ready"}, a project of the older type with no Budget started: ${APP}/newspaper/${made._id}`);
    process.exit(0);
  }

  let folder = existing;
  if (folder) {
    await writeProjectSharing(folder, await withMissing(folder, humans));
    console.log(`${NAME} is already there; its route and the cards it had were not changed, so what was set on it by hand is kept.\nRun with --remove, then again, for a fresh one.\n`);
  } else {
    const started = await startProject(austin, NAME, "project-n03");
    if (!started.ok) {
      console.error(`The project didn't start: ${started.error}`);
      process.exit(1);
    }
    folder = started.folder;
    try {
      await writeProjectSharing(folder, [{ human: austin._id, role: "Guide" }, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role }))]);
      await seedRoute(folder, people);
    } catch (err) {
      // A half route would be taken for a whole one by the next run.
      console.error("The seed stopped partway. Removing what it had made; if that fails too, run with --remove.");
      await deleteVaultFolderCascade(folder._id).catch(() => undefined);
      throw err;
    }
  }

  // A sample with neither tool is the route and its people, and stops here.
  if (BARE) {
    // One already there may have been spent: say so, not "nothing in it".
    if ((await loadBudget(folder._id)) || (await loadProjectN03(folder)).kanbanGarden) {
      console.log(`${NAME} is there but a tool has been added to it, which can't be undone: ${APP}/project-n03/${folder._id}\nRun with --bare=${BARE} --remove, then again, for one with nothing in its backpack.`);
      process.exit(0);
    }
    console.log(`${NAME} ready, with nothing in its backpack: ${APP}/project-n03/${folder._id}\n${BARE === "yours" ? "This one is yours to add a Budget on by hand; no script touches it." : "A script drives this one and spends it (camps-walk-backpack.cjs)."}`);
    process.exit(0);
  }

  // The checks row's two additions, on a walk from before it as well.
  const authored = await seedAuthors(folder, people);
  const checked = await seedChecks(folder, people.guide);
  const filed = await seedFiling(folder);
  const said = await seedSaid(folder, people);
  console.log(said ? `Added ${said} card${said === 1 ? "" : "s"} that say what they are.` : "The cards that say what they are were already there.");
  console.log(
    `${authored ? `Wrote who added ${authored} card${authored === 1 ? "" : "s"}.` : "Every sample card already says who added it."} ${
      checked ? `Set ${checked} of the sample's checks; any set by hand were left as they are.` : "The sample's checks are already set, or were set by hand, and were left as they are."
    } ${filed ? `Filed ${filed} card${filed === 1 ? "" : "s"} under checks.` : "The sample's filed cards are already filed."}\n`,
  );

  console.log(`${await seedBackpack(folder, austin)}\n`);
  console.log(`${await seedLetters(folder, (await loadProjectN03(folder)).project, writers)}\n`);

  console.log(`${NAME} ready: ${APP}/project-n03/${folder._id}

  Sign in as each in its own private window; the code is in Mailpit (http://localhost:8025).
    Guide, staff (you):  ${austin.email}
${PEOPLE.map((p) => `    ${`${p.role}:`.padEnd(20)} ${p.email}`).join("\n")}

  What is on it: ${ROUTE.length} camps. ${ROUTE.filter((c) => c.daysAgo !== undefined).length - 1} are behind the focus, ${ROUTE.filter((c) => c.daysAgo !== undefined).at(-1)!.title} has it, ${ROUTE.filter((c) => c.daysAgo === undefined).length} are ahead.
  Crawlspace moisture is a side-quest of Existing conditions that led to the camp Crawlspace repair.
  Checks: Rough-in has four clear and one open; ahead, Insulation and drywall has none looked at,
  Tile and cabinets has two clear and two open (one with no card under it), Closeout has all five clear.
  Demo, reached, has one left open.
  Filed: four cards, one of them under two checks and one a side-quest's. The rest are yours to file.
  Said: a need waiting on Insulation and drywall, in Crawlspace moisture and on Demo (reached); one answered on
  Tile and cabinets. None on Rough-in.
  Letters: eight. A stack of three that started at Design and selections, two at Tile and cabinets, one at Rough-in,
  the rest about the whole project, one of those from the Organization. Ben's is waiting for everyone else;
  --waiting puts it back.
  The Crafter stands in for the GC and can file and call. The Client writes cards and needs of their own.
  The Observer reads. All of them write letters.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
