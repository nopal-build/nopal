// A No.3 project that reads like a job partway through, to walk each
// camps change on by hand on the dev stack (camps readiness round,
// stage 1, 2026-12-24). Pulled data is not a fixture for this: it has no
// No.3 project with a route behind it.
//
// It makes "Camps walk": a kitchen and hall bath remodel with ten
// camps: Orient, then two phases. Six camps are behind the focus, Rough-in has it, three
// are ahead. One side-quest (Crawlspace moisture) led to a camp of its
// own (Crawlspace repair), so a fork is on the route. The cards are
// plain cards, as No.3 has them today: nothing here is new to No.3.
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
//
// austin@seed.local (local admin_1) is the Guide. The Crafter stands in
// for the GC (there is no GC group; a GC is a Crafter). The Client reads
// the page and writes nothing on it. The Crafter and the Client are the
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
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/camps-walk.ts [--remove]
import { createHash } from "node:crypto";
import { createHuman, getHumanByEmail, getHumanById, type Human } from "robustness-core/data/humans.server";
import { withFields, type ProjectN03, type RouteCamp } from "robustness-core/data/projectN03";
import { addCard, loadProjectN03, moveFocus, planRevision, saveRoutePlan } from "robustness-core/data/projectN03.server";
import { writeProjectSharing } from "robustness-core/data/projectSharing.server";
import { deleteVaultFolderCascade, ensureVaultRootFolders, getFileRefById, listFolderChildren, updateFileRef } from "robustness-core/data/vault.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { startProject } from "../app/data/startProject.server";

const NAME = "Camps walk";
const APP = "http://localhost:3001";
const PEOPLE = [
  { email: "walk-crafter@example.com", name: "Cal Crafter", role: "Crafter" },
  { email: "walk-client-a@example.com", name: "Ana Client", role: "Client" },
] as const;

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
};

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
    cards: ["Cabinets are due in about four weeks."],
  },
  {
    title: "Closeout",
    summary: "",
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
async function seedRoute(folder: VaultFolder): Promise<void> {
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
        const added = await addCard(folder, place.id, body);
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
  if (named && named.folder_type !== "project-n03") {
    console.error(`There is a project called ${NAME} that isn't a camps project. Rename it first. Nothing was done.`);
    process.exit(1);
  }
  const existing = named;

  if (process.argv.includes("--remove")) {
    if (existing) await deleteVaultFolderCascade(existing._id);
    console.log(existing ? "Removed the camps walk. Its people stay." : "There was no camps walk to remove.");
    process.exit(0);
  }

  let folder = existing;
  if (folder) {
    console.log("The camps walk is already there; nothing was changed, so what was set on it by hand is kept.\nRun with --remove, then again, for a fresh one.\n");
  } else {
    const humans: Human[] = [];
    for (const person of PEOPLE) {
      humans.push((await getHumanByEmail(person.email)) ?? (await createHuman({ email: person.email, name: person.name, role: "Human" }))!);
    }
    const started = await startProject(austin, NAME, "project-n03");
    if (!started.ok) {
      console.error(`The project didn't start: ${started.error}`);
      process.exit(1);
    }
    folder = started.folder;
    try {
      await writeProjectSharing(folder, [{ human: austin._id, role: "Guide" }, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role }))]);
      await seedRoute(folder);
    } catch (err) {
      // A half route would be taken for a whole one by the next run.
      console.error("The seed stopped partway. Removing what it had made; if that fails too, run with --remove.");
      await deleteVaultFolderCascade(folder._id).catch(() => undefined);
      throw err;
    }
  }

  console.log(`Camps walk ready: ${APP}/project-n03/${folder._id}

  Sign in as each in its own private window; the code is in Mailpit (http://localhost:8025).
    Guide, staff (you):  ${austin.email}
${PEOPLE.map((p) => `    ${`${p.role}:`.padEnd(20)} ${p.email}`).join("\n")}

  What is on it: ${ROUTE.length} camps. ${ROUTE.filter((c) => c.daysAgo !== undefined).length - 1} are behind the focus, ${ROUTE.filter((c) => c.daysAgo !== undefined).at(-1)!.title} has it, ${ROUTE.filter((c) => c.daysAgo === undefined).length} are ahead.
  Crawlspace moisture is a side-quest of Existing conditions that led to the camp Crawlspace repair.
  The Crafter stands in for the GC. The Client opens the page and can't write on it.`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
