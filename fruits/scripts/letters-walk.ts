// A project to walk letters between houses by hand on the dev stack
// (letter-mailbox seed, 2026-11-05). Pulled data is not a fixture for
// this: it has no second client, and its access cache comes back empty.
// This makes a "Letters walk" project with two guides, a crafter and two
// clients, through `writeProjectSharing`, the same writer the invite flow
// ends in, so the cache the Vault's gates read is built with the list.
//
// austin@seed.local (local admin_1) is the first Guide and staff. The
// second Guide is a plain Human, so a guide who is not staff is walked
// too. Everyone else signs in by code through Mailpit, each in their own
// private window. Run again, it finds what it made; `--remove` takes the
// project and its letters' flags, reflections and workings away. The
// people stay: the 2026-11-05 "Letters walk" project, with the hand tests
// of the rounds since, is theirs too and this script leaves it alone.
//
// The desk round (2026-11-30) made this its own project ("Letters desk
// walk") and fills it with fake letters, so the desk and
// the pack have every case on screen: stacks of one, two, four and six, a
// stack the team wrote each other in the middle of, a branch, drafts on a
// stack and alone, a long title, a writer whose account is gone, and a
// letter from before houses. Letters in a stack are made by the steps a
// person's go through, with the server's own functions: sent
// (`sendLetter`), read and talked through and kept (`keepReflection`), a
// new letter started from that (`reflectionToStartFrom`, then
// `carryReflectionIntoLetter`, the write the route makes), sent.
//
// Three things are set up directly, because the app can't make them
// today:
//   - Sent days. `sendLetter` stamps today (a day either side at most),
//     so each letter's `sent_at`, `first_sent_at` and `sent_date` are
//     moved back after its send, in the order they were sent.
//   - The letter from before houses: a record with a sent copy and no
//     from or to.
//   - The writer who is gone: her account is deleted after her letter.
//     (Coming off a project is not enough; the desk still names her.)
//
// `--waiting` puts a letter back on the pack for the two walkers (Austin
// and Ana) after they have opened theirs. It changes nothing else: it
// makes no project and leaves who is on it alone.
//
// What it leaves outside the project, and takes back. Keeping a
// reflection puts the speaker's words on their own daily-log Card for
// the day, in their own folder, mounted on their day page (Austin's
// local account among them). `--remove` deletes those Cards and their
// lines on the day pages along with the project, and a seed that fails
// partway removes what it made, so a half desk is never taken for a
// whole one. Who is on the project is written when the project is made
// and not again, so someone added by hand to walk a desk stays.
//
// Local only: it refuses a database that is not on this machine.
//
// From fruits/, with the dev stack up:
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/letters-walk.ts [--remove | --waiting]
import crypto from "node:crypto";
import { cardFileName, removeCardDirectiveMarkdown } from "oxmarkdown-core";
import { getDailyLogByDate, saveDailyLog } from "robustness-core/data/dailyLog.server";
import { merge, query } from "robustness-core/data/generic.server";
import { createHuman, deleteHuman, getHumanByEmail, getHumanById, type Human } from "robustness-core/data/humans.server";
import { projectHouseKey } from "robustness-core/data/letterHouses";
import { raiseLetterFlags } from "robustness-core/data/letterFlags.server";
import { keepReflection, reflectionToStartFrom } from "robustness-core/data/letterReflection.server";
import { sendLetter } from "robustness-core/data/letterSend.server";
import { carryReflectionIntoLetter } from "robustness-core/data/letterStart.server";
import { syncLettersProjection } from "robustness-core/data/letterSync.server";
import { ensureLettersFolder, findLettersFolder, letterFileName, newLetterContent } from "robustness-core/data/letters.server";
import { getProjectRole, getProjectSharing, writeProjectSharing } from "robustness-core/data/projectSharing.server";
import { createFileRef, createVaultFolder, deleteFileRef, deleteVaultFolderCascade, ensureVaultRootFolders, getFileRefById, getFileRefsByFolderIds, listFolderChildren, updateFileRef } from "robustness-core/data/vault.server";
import type { FileRef, VaultFolder } from "robustness-core/data/vault.types";

const NAME = "Letters desk walk";
const APP = "http://localhost:3001";
const PEOPLE = [
  { email: "walk-guide@example.com", name: "Gwen Guide", role: "Guide" },
  { email: "walk-crafter@example.com", name: "Cal Crafter", role: "Crafter" },
  { email: "walk-client-a@example.com", name: "Ana Client", role: "Client" },
  { email: "walk-client-b@example.com", name: "Ben Client", role: "Client" },
] as const;
// A guide who writes one letter and whose account is then deleted.
const GONE = { email: "walk-gone@example.com", name: "Dee Departed", role: "Guide" } as const;

type House = "clients" | "guides";

/** The project and everything the seed left for it elsewhere: each
 * speaker's Card for it (in their own Daily Logs, not in the project)
 * and its line on their day page, the flags, the reflections and the
 * workings, then the project's folder, and the writer whose account the
 * seed deletes. */
async function removeWalk(project: VaultFolder): Promise<void> {
  // Read before the rows go: they name each Card and whose day it is on.
  const kept = await query<[{ human_id: string; kept_date?: string | null; card_file_id?: string | null }[]]>(`SELECT human_id, kept_date, card_file_id FROM letter_reflections WHERE project_folder_id = $f`, { f: project._id }).catch(() => undefined);
  const file = cardFileName(project._id);
  const cards = new Set<string>();
  const days = new Set<string>();
  for (const row of kept?.[0] ?? []) {
    if (row.card_file_id) cards.add(row.card_file_id);
    if (row.kept_date) days.add(`${row.human_id} ${row.kept_date}`);
  }
  for (const id of cards) await deleteFileRef(id).catch(() => undefined);
  for (const key of days) {
    const [humanId, date] = key.split(" ");
    const day = await getDailyLogByDate(humanId, date);
    if (day?.content?.includes(file)) await saveDailyLog(humanId, date, removeCardDirectiveMarkdown(day.content, file));
  }
  // Each table exists only once something has been written to it.
  for (const table of ["letter_flags", "letter_reflections", "letter_briefs"]) {
    await query(`DELETE ${table} WHERE project_folder_id = $f`, { f: project._id }).catch(() => undefined);
  }
  await deleteVaultFolderCascade(project._id);
  const gone = await getHumanByEmail(GONE.email);
  if (gone) await deleteHuman(gone._id);
}

async function main() {
  // Fake people, fake letters and words on real daily-log Cards: never
  // anywhere but a database on this machine.
  const db = process.env.DATABASE_URL ?? "http://localhost:8080/rpc";
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(db)) {
    console.error(`This seeds a local walk only; DATABASE_URL is ${db}. Nothing was done.`);
    process.exit(1);
  }
  const austin = (await getHumanById("admin_1")) as Human | undefined;
  if (!austin) {
    console.error("No local admin_1 to be the first Guide. Nothing was done.");
    process.exit(1);
  }
  const root = (await ensureVaultRootFolders(austin._id)).find((r) => r.vault_root_key === "projects")!;
  const existing = (await listFolderChildren(austin._id, root._id)).folders.find((f) => f.name === NAME);

  if (process.argv.includes("--remove")) {
    if (existing) await removeWalk(existing);
    console.log("Removed the letters desk walk, with the Cards it left on its people's days. The people stay, for the earlier Letters walk project.");
    process.exit(0);
  }

  if (process.argv.includes("--waiting")) {
    const ana = await getHumanByEmail(PEOPLE[2].email);
    if (!existing || !ana) {
      console.error("There is no letters desk walk yet. Run this with no flag first.");
      process.exit(1);
    }
    await putLettersBack(existing, austin, ana);
    console.log("A letter is waiting on the pack again, for Austin and for Ana.");
    process.exit(0);
  }

  const humans: Human[] = [];
  for (const person of PEOPLE) {
    humans.push((await getHumanByEmail(person.email)) ?? (await createHuman({ email: person.email, name: person.name, role: "Human" }))!);
  }
  const folder = existing ?? (await createVaultFolder({ human_id: austin._id, name: NAME, parent_folder_id: root._id }))!;
  // Who is on it, once: when the project is made.
  if (!existing) await writeProjectSharing(folder, [{ human: austin._id, role: "Guide" }, ...humans.map((h, i) => ({ human: h._id, role: PEOPLE[i].role }))]);
  const [gwen, , ana, ben] = humans;

  const lettersFolder = await findLettersFolder(folder);
  const already = lettersFolder ? (await getFileRefsByFolderIds([lettersFolder._id])).length : 0;
  if (already > 0) {
    console.log(`The walk already holds ${already} files in Letters; nothing seeded. Run with --remove, then again, for a fresh desk.`);
  } else {
    try {
      await seedLetters(folder, { austin, gwen, ana, ben });
    } catch (err) {
      // A half desk would be taken for a whole one by the next run.
      await removeWalk(folder);
      console.error("The seed stopped partway. What it had made is removed; run it again.");
      throw err;
    }
  }

  console.log(`Letters walk ready: ${APP}/newspaper/${folder._id}
  Letters tab (the desk): ${APP}/newspaper/${folder._id}?tab=letters

  Sign in as each in its own private window; the code is in Mailpit (http://localhost:8025).
    Guide, staff (you):  ${austin.email}
${PEOPLE.map((p) => `    ${`${p.role}:`.padEnd(20)} ${p.email}`).join("\n")}

  The desk walk (2026-11-30), as a guide (${austin.email}) and as a client (${PEOPLE[2].email}):
    1. The project page: a letter is waiting on the pack. Open the pack, open a letter; that one is no longer
       waiting. \`--waiting\` on this script puts one back.
    2. The Letters tab: envelopes with who each is from and where it went; yours told apart; stacks of one, two,
       four and six with who wrote in them; a stack with a branch; drafts as open paper, one of them on a stack.
    3. As a guide, "The schedule slipped" is a stack of three. As a client it is two letters apart, and nothing
       on the desk says a letter sits between them.
    4. As a guide, Gwen's draft "Back to Ana about the windows" is with the drafts, not on a stack: it is hers.
    5. One letter is from someone whose account is gone, and one is from before letters went to a group.`);
  process.exit(0);
}

/** The fake letters. In the order they are sent, so each stack reads the
 * way it was written. */
async function seedLetters(project: VaultFolder, who: { austin: Human; gwen: Human; ana: Human; ben: Human }) {
  const { austin, gwen, ana, ben } = who;
  const isClient = (h: Human) => h._id === ana._id || h._id === ben._id;
  const folder = await ensureLettersFolder(project);
  // Days run forward from four weeks back to yesterday, one step a
  // letter: TOTAL is how many letters the seed sends below.
  let sentSoFar = 0;
  const TOTAL = 21;
  const dayFor = (n: number) => new Date(Date.now() - (1 + Math.round(((TOTAL - n) * 27) / TOTAL)) * 86_400_000).toISOString().slice(0, 10);

  /** A draft, as the route makes one: the file, where it is going (a
   * client's is everyone's, whatever `to` says), and for a client who it
   * is from. Started from what its writer kept about
   * `from`, when given. */
  const draft = async (by: Human, title: string, to: House, body: string, opts: { from?: FileRef; purpose?: string } = {}): Promise<FileRef> => {
    const startFrom = opts.from ? await reflectionToStartFrom(project, opts.from._id, by._id) : null;
    if (opts.from && !startFrom) throw new Error(`${by.name} has no kept reflection on "${opts.from.name}" to start "${title}" from`);
    const content = `${newLetterContent(title)}${body}\n`;
    const file = (await createFileRef({
      human_id: folder.human_id,
      name: letterFileName(title),
      content,
      content_type: "text/markdown",
      content_hash: crypto.createHash("sha256").update(content, "utf8").digest("hex"),
      size: Buffer.byteLength(content, "utf8"),
      folder_id: folder._id,
    }))!;
    await merge("file_refs", file._id, { to_house: isClient(by) ? projectHouseKey(project._id) : to, ...(isClient(by) ? { from_human_id: by._id, writers_own: true } : {}) });
    if (opts.purpose && !isClient(by)) await updateFileRef(file._id, { purpose: opts.purpose });
    if (startFrom && opts.from) await carryReflectionIntoLetter({ letterFileId: file._id, projectFolderId: project._id, humanId: by._id, reflection: startFrom.row, readLetterFileId: opts.from._id });
    return (await getFileRefById(file._id))!;
  };

  /** Sent by its writer, then its day moved back (set up directly; see
   * the header). */
  const send = async (by: Human, file: FileRef): Promise<FileRef> => {
    const result = await sendLetter(by, (await getFileRefById(file._id))!);
    if (!result.ok) throw new Error(`"${file.name}" was not sent: ${result.error}`);
    sentSoFar += 1;
    const day = dayFor(sentSoFar);
    const at = `${day}T17:${String(sentSoFar % 60).padStart(2, "0")}:00.000Z`;
    await merge("file_refs", file._id, { sent_at: at, first_sent_at: at, sent_date: day });
    return (await getFileRefById(file._id))!;
  };

  /** Read, talked through and kept: the reflection a letter back starts from. */
  const keep = async (by: Human, letter: FileRef, text: string) => {
    const role = await getProjectRole(project, by._id);
    const kept = await keepReflection(project, letter, { humanId: by._id, features: role?.features ?? [] }, { text });
    if (!kept.ok) throw new Error(`${by.name} could not keep a reflection on "${letter.name}": ${kept.error}`);
  };

  /** A letter written back to `read`: kept reflection, draft from it, sent. */
  const back = async (by: Human, read: FileRef, title: string, to: House, body: string): Promise<FileRef> => {
    await keep(by, read, `Reading this, what stays with me: ${body.slice(0, 80)}`);
    return send(by, await draft(by, title, to, body, { from: read, purpose: `To answer "${read.name.replace(/\.md$/, "")}".` }));
  };

  // A stack of one, and a long title on another.
  const framing = await send(gwen, await draft(gwen, "Where the framing stands", "clients", "The second floor is framed and the roof trusses land next week.", { purpose: "So they know what the next two weeks look like." }));
  await send(ben, await draft(ben, "A long one about the back porch, the steps down to the yard, and whether the railing we picked still makes sense now that the grade changed", "guides", "We walked it last night and the steps feel steeper than the drawing."));

  // A stack of two.
  const windows = await send(austin, await draft(austin, "The window order", "clients", "The windows are ordered. Two of them changed size and here is why.", { purpose: "To explain the two windows that changed." }));
  const aboutWindows = await back(ana, windows, "About the windows", "guides", "Thank you for saying why. The smaller one in the kitchen worries me a little.");

  // A stack of four, three writers.
  const worried = await send(ana, await draft(ana, "What we're worried about", "guides", "It's the budget, mostly, and not knowing what we don't know."));
  const worried2 = await back(austin, worried, "What I heard in your letter", "clients", "You are not behind, and the unknowns are fewer than they feel.");
  const worried3 = await back(ben, worried2, "That helped", "guides", "It did. One more thing about the contingency, though.");
  const worried4 = await back(gwen, worried3, "On the contingency", "clients", "Here is how it has been spent so far and what is left.");

  // The team writes each other partway through: one stack for the team,
  // two letters apart for the clients.
  const slipped = await send(gwen, await draft(gwen, "The schedule slipped", "clients", "We lost a week to the inspection. I'm sorry for it.", { purpose: "To say plainly that we are a week late." }));
  const slippedTeam = await back(austin, slipped, "What I think happened with the schedule", "guides", "We booked the inspection late. Next time it goes on the calendar at framing.");
  await back(gwen, slippedTeam, "A new schedule", "clients", "Here is the schedule from today, with the inspection already booked.");

  // A branch: two letters written back to the same one.
  const tile = await send(austin, await draft(austin, "Choosing the tile", "clients", "Three options, and what each one costs to live with.", { purpose: "To lay out the tile choice without picking for them." }));
  await back(ana, tile, "Ana on the tile", "guides", "I keep coming back to the second one.");
  await back(ben, tile, "Ben on the tile", "guides", "The third, if we can wait for it.");

  // A stack of six, four writers.
  const move = await send(austin, await draft(austin, "Thinking about the move-in date", "clients", "I want to talk about what the date means to you before we fix it.", { purpose: "To open the move-in conversation early." }));
  const move2 = await back(ana, move, "What the date means", "guides", "School starts on the 3rd. That is the whole of it.");
  const move3 = await back(gwen, move2, "Working back from the 3rd", "clients", "If the 3rd is fixed, here is what has to be true by July.");
  const move4 = await back(ben, move3, "July is tight", "guides", "We are away for two weeks of it. Can decisions wait for us?");
  const move5 = await back(austin, move4, "What can wait and what can't", "clients", "Paint can wait. The stair rail can't.");
  await back(ana, move5, "We'll pick the rail before we go", "guides", "Send us the two you would choose between.");

  // A writer whose account is gone. On the project for her letter, then
  // off it, then deleted.
  const dee = (await getHumanByEmail(GONE.email)) ?? (await createHuman({ email: GONE.email, name: GONE.name, role: "Human" }))!;
  const sharing = await getProjectSharing(project);
  await writeProjectSharing(project, [...sharing, { human: dee._id, role: GONE.role }]);
  await send(dee, await draft(dee, "Before I hand this over", "clients", "Gwen picks this up from Monday. Here is where everything is.", { purpose: "A handover the clients can keep." }));
  await writeProjectSharing(project, sharing);
  await deleteHuman(dee._id);

  // From before houses: a sent copy and nobody it is from or to. Set up
  // directly; `sendLetter` would give it both.
  const beforeContent = `${newLetterContent("The first letter")}This one was sent before letters went to the team or the clients.\n`;
  const before = (await createFileRef({
    human_id: folder.human_id,
    name: letterFileName("The first letter"),
    content: beforeContent,
    content_type: "text/markdown",
    content_hash: crypto.createHash("sha256").update(beforeContent, "utf8").digest("hex"),
    size: Buffer.byteLength(beforeContent, "utf8"),
    folder_id: folder._id,
  }))!;
  const beforeDay = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 10);
  await merge("file_refs", before._id, { sent_content: beforeContent, sent_content_hash: before.content_hash, sent_at: `${beforeDay}T17:00:00.000Z`, sent_date: beforeDay, sent_by_human_id: austin._id, sent_count: 1 });

  // Drafts. On a stack: started from what its writer kept. Alone: not.
  await keep(austin, worried4, "Gwen's numbers are right. I want to say what they mean for the fall.");
  await draft(austin, "What the contingency means for the fall", "clients", "Not finished.", { from: worried4, purpose: "To follow Gwen's letter with what comes next." });
  await draft(austin, "Notes for the walkthrough", "clients", "A list so far.", { purpose: "So the walkthrough has an order." });
  await keep(ana, framing, "Good to see it going up. I want to ask about the trusses.");
  await draft(ana, "A question about the trusses", "guides", "Half a thought.", { from: framing });
  await draft(ana, "Something I keep meaning to say", "guides", "Started twice now.");
  // A teammate's draft started from a reflection: on her stack, and with
  // the drafts for the rest of the team.
  await keep(gwen, aboutWindows, "Ana is right to worry about the kitchen one.");
  await draft(gwen, "Back to Ana about the windows", "clients", "Gwen's, in progress.", { from: aboutWindows, purpose: "To answer the kitchen window." });

  await syncLettersProjection(project);
  if (sentSoFar !== TOTAL) throw new Error(`The seed sent ${sentSoFar} letters and its days are laid out for ${TOTAL}; set TOTAL to match.`);
  console.log(`Seeded ${sentSoFar + 1} sent letters and 5 drafts.`);
}

/** A letter waiting again for each walker: the newest letter that came to
 * their group from someone else. */
async function putLettersBack(project: VaultFolder, austin: Human, ana: Human) {
  const folder = await findLettersFolder(project);
  const files = folder ? await getFileRefsByFolderIds([folder._id]) : [];
  const newestTo = (house: House, notFrom: string) =>
    files
      .filter((f) => (f.to_house === house || f.to_house === projectHouseKey(project._id)) && f.from_house && f.from_human_id !== notFrom && f.sent_at)
      .sort((a, b) => String(b.sent_at).localeCompare(String(a.sent_at)))[0];
  for (const [human, house] of [[austin, "guides"], [ana, "clients"]] as const) {
    const letter = newestTo(house, human._id);
    if (letter) await raiseLetterFlags({ letterFileId: letter._id, projectFolderId: project._id, humanIds: [human._id], at: new Date().toISOString() });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
