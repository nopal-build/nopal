// The letters on "Camps walk" and its driven copy (the letters row,
// 2027-01-01), made by `camps-walk.ts`, which is the script to run.
//
// What the desk and the rail have to show on a walk: letters by more than
// one group, to the team and to everyone; one stack of three; a camp
// ahead of the focus with two (Tile and cabinets); camps reached with one
// (Design and selections, and Rough-in, in focus); letters about the
// whole project; one sent from the Organization; and one waiting for each
// person but its writer, which is the last one sent (`WAITING`).
//
// Made by the steps a person's go through, with the server's own
// functions: a draft as the route makes one, the thoughts box
// (`saveReflectionDraft`), a letter written back (`startedFromReading`),
// Send (`sendLetter`). Three things are set directly, because the app
// can't make them today:
//   - Sent days. `sendLetter` stamps today, so each letter's day is moved
//     back after its send, in the order they were sent.
//   - Opened letters. Every letter but the last has its flags taken down
//     (`lowerLetterFlag`, what opening one does), so one waits and not
//     eight.
//   - A letter's camp, on the draft (`merge`), as the route writes it.
//
// The Organization's letter needs a Guide of the Organization to send it,
// and a dev database starts with none: Austin is made one, as the People
// page makes one, and stays one after `--remove`.
//
// Seeded once: a project with any letter in it, one written by hand
// included, is left as it is.
//
// The words are a builder's draft for Austin to rewrite.
import crypto from "node:crypto";
import { merge, query } from "robustness-core/data/generic.server";
import type { Human } from "robustness-core/data/humans.server";
import { lowerLetterFlag, raiseLetterFlags } from "robustness-core/data/letterFlags.server";
import { letterWriterKind, projectHouseKey } from "robustness-core/data/letterHouses";
import { ensureOrgLettersFolder, letterPlace } from "robustness-core/data/letterHouses.server";
import { saveReflectionDraft } from "robustness-core/data/letterReflection.server";
import { sendLetter } from "robustness-core/data/letterSend.server";
import { startedFromReading } from "robustness-core/data/letterStart.server";
import { ensureLettersFolder, findLettersFolder, letterFileName, letterTitle, letterViewerOf, listLettersAddressedTo, newLetterContent } from "robustness-core/data/letters.server";
import type { ProjectN03 } from "robustness-core/data/projectN03";
import { getOrganizationRole, setOrganizationMemberRole } from "robustness-core/data/organizations.server";
import { getProjectRole } from "robustness-core/data/projectSharing.server";
import { createFileRef, deleteFileRef, getFileRefById, getFileRefsByFolderIds } from "robustness-core/data/vault.server";
import type { FileRef, VaultFolder } from "robustness-core/data/vault.types";

export type LetterPeople = { austin: Human; gwen: Human; cal: Human; obi: Human; ana: Human; ben: Human };

/** The last one sent, which is waiting for everyone but Ben. */
const WAITING = "Before we go away in March";
const FROM_THE_ORG = "How we close out a house";

type Sample = {
  by: keyof LetterPeople;
  title: string;
  to: "everyone" | "team";
  daysAgo: number;
  /** A camp's title; none is the whole project. */
  camp?: string;
  /** The letter it is written back to, and the thoughts it came from. */
  back?: { to: string; thoughts: string };
  body: string;
};

const LETTERS: Sample[] = [
  {
    by: "gwen",
    title: "What we settled on",
    to: "everyone",
    daysAgo: 58,
    camp: "Design and selections",
    body: "We spent three weeks on drawings and this is where they landed.\n\nThe sink stays on the window wall. The range moves to where the wall was, and a peninsula takes its place. You lose one upper cabinet and gain a place for two people to stand.\n\nThe bath is simpler than it was. One tile, floor to ceiling, and a pan instead of a curb.",
  },
  {
    by: "ana",
    title: "What the kitchen is for",
    to: "everyone",
    daysAgo: 55,
    back: { to: "What we settled on", thoughts: "The peninsula is right. I never said why we wanted the wall gone. It was Sunday mornings." },
    body: "Thank you for writing it all down in one place.\n\nI don't think we ever said why we wanted the wall gone. It's Sunday mornings. One of us cooks and the other reads, and right now we do it in two rooms.",
  },
  {
    by: "gwen",
    title: "Sunday mornings",
    to: "everyone",
    daysAgo: 53,
    back: { to: "What the kitchen is for", thoughts: "That changes where the seat goes. Turn the peninsula so the stool faces the window." },
    body: "That helps more than the drawings did.\n\nWe turned the peninsula so the seat faces the window and the range has its back to nobody. It costs nothing to change now.",
  },
  { by: "austin", title: FROM_THE_ORG, to: "everyone", daysAgo: 30, body: "" },
  {
    by: "obi",
    title: "Three days of watching rough-in",
    to: "team",
    daysAgo: 9,
    camp: "Rough-in",
    body: "I came by three days in a row and mostly stood in the dining room.\n\nThe plumber and the electrician each waited on the other twice. Neither of them knew the other was waiting. A note on the wall would have saved a morning.",
  },
  {
    by: "cal",
    title: "Getting ready for tile",
    to: "team",
    daysAgo: 6,
    camp: "Tile and cabinets",
    body: "Tile is four weeks out and I'd like us to agree on the order now.\n\nPan first, then walls, then floor. Cabinets land the same week, so one of the two has to wait in the garage. I'd rather it was the cabinets.",
  },
  {
    by: "gwen",
    title: "What the next month looks like",
    to: "everyone",
    daysAgo: 4,
    camp: "Tile and cabinets",
    body: "The walls close soon, and after that it starts to look like a house again.\n\nFor about a week there will be tile in the hall and cabinets in the garage, and it will feel like more of a mess than it did last month. It isn't. It's the last one.",
  },
  {
    by: "ben",
    title: WAITING,
    to: "everyone",
    daysAgo: 1,
    body: "We're away for the first two weeks of March and the phone won't always work.\n\nAnything that needs both of us, could it come before then? We'd rather decide early than be the reason you stop.",
  },
];

/** What a letter's file is, as the routes make one. */
function fileOf(title: string, body: string, folder: VaultFolder) {
  const content = `${newLetterContent(title)}${body}\n`;
  return {
    human_id: folder.human_id,
    name: letterFileName(title),
    content,
    content_type: "text/markdown",
    content_hash: crypto.createHash("sha256").update(content, "utf8").digest("hex"),
    size: Buffer.byteLength(content, "utf8"),
    folder_id: folder._id,
  };
}

/** The sent letters on the project's desk: its own, and the ones sent to
 * it from elsewhere. */
async function onTheDesk(project: VaultFolder): Promise<FileRef[]> {
  const folder = await findLettersFolder(project);
  const own = folder ? await getFileRefsByFolderIds([folder._id]) : [];
  return [...own, ...(await listLettersAddressedTo([projectHouseKey(project._id)])).map((l) => l.file).filter((f) => f.folder_id !== folder?._id)];
}
const titleOf = (file: FileRef) => letterTitle({ name: file.name, content: file.content ?? "" });

/** Makes the letters, where the project has none. Says what it did. */
export async function seedLetters(project: VaultFolder, route: ProjectN03, people: LetterPeople): Promise<string> {
  if ((await onTheDesk(project)).length > 0) return "The letters were already there, or some were written by hand, and were left as they are.";
  const folder = await ensureLettersFolder(project);
  const campId = (title?: string) => route.camps.find((c) => c.title === title)?.id ?? null;
  const made = new Map<string, FileRef>();
  const files: string[] = [];
  try {
    await sendAll(project, folder, campId, people, made, files);
  } catch (err) {
    // Half a desk would be taken for a whole one by the next run.
    console.error("The letters stopped partway. Removing the ones made.");
    await query(`DELETE letter_flags WHERE letter_file_id IN $ids; DELETE letter_reflections WHERE letter_file_id IN $ids; DELETE letter_briefs WHERE letter_file_id IN $ids`, { ids: files }).catch(() => undefined);
    for (const id of files) await deleteFileRef(id);
    throw err;
  }
  return `Sent ${made.size} letters, the last of them waiting for everyone but Ben, who wrote it.`;
}

async function sendAll(project: VaultFolder, folder: VaultFolder, campId: (title?: string) => string | null, people: LetterPeople, made: Map<string, FileRef>, files: string[]) {
  for (const [n, sample] of LETTERS.entries()) {
    const writer = people[sample.by];
    let file: FileRef;
    if (sample.title === FROM_THE_ORG) {
      const place = await letterPlace({ folder_id: folder._id });
      const orgId = place?.orgId;
      if (!orgId) throw new Error("No Organization owns the project, so there is nothing to send one of its letters from.");
      if (!(await getOrganizationRole(writer._id, orgId))) await setOrganizationMemberRole(writer._id, "Guide", orgId);
      const orgFolder = await ensureOrgLettersFolder(orgId, writer._id);
      file = (await createFileRef(
        fileOf(sample.title, "We write this same letter near the end of every house.\n\nThe last tenth of the work takes a third of the patience. Small things stay open longer than they should, and each one is easy to put off.\n\nSo we walk the house together before anyone says it is done, and write down what we see.", orgFolder),
      ))!;
      files.push(file._id);
      await merge("file_refs", file._id, { to_house: projectHouseKey(project._id), from_house: `org:${orgId}`, from_human_id: writer._id });
    } else {
      const kind = letterWriterKind(letterViewerOf(writer._id, await getProjectRole(project, writer._id)));
      if (!kind) throw new Error(`${writer.name} has no place on the project to write from.`);
      file = (await createFileRef(fileOf(sample.title, sample.body, folder)))!;
      files.push(file._id);
      await merge("file_refs", file._id, {
        to_house: sample.to === "team" ? "guides" : projectHouseKey(project._id),
        from_human_id: writer._id,
        ...(kind !== "guide" ? { writers_own: true } : {}),
        letter_camp_id: campId(sample.camp),
      });
      if (sample.back) {
        const read = made.get(sample.back.to)!;
        const thought = await saveReflectionDraft(project, read, writer._id, sample.back.thoughts);
        if (!thought.ok) throw new Error(`${writer.name}'s thoughts on "${sample.back.to}" didn't save: ${thought.error}`);
        await startedFromReading({ letterFileId: file._id, projectFolderId: project._id, humanId: writer._id, readLetterFileId: read._id });
      }
    }
    const sent = await sendLetter(writer, (await getFileRefById(file._id))!);
    if (!sent.ok) throw new Error(`"${sample.title}" wasn't sent: ${sent.error}`);
    const day = new Date(Date.now() - sample.daysAgo * 86_400_000).toISOString().slice(0, 10);
    const at = `${day}T17:${String(n).padStart(2, "0")}:00.000Z`;
    await merge("file_refs", file._id, { sent_at: at, first_sent_at: at, sent_date: day });
    made.set(sample.title, (await getFileRefById(file._id))!);
    if (sample.title !== WAITING) for (const person of Object.values(people)) await lowerLetterFlag(file._id, person._id);
  }
}

/** The last letter waits again for everyone but its writer, after they
 * have opened it. Nothing else changes. */
export async function putLetterBack(project: VaultFolder, people: LetterPeople): Promise<boolean> {
  const letter = (await onTheDesk(project)).find((f) => f.sent_at && titleOf(f) === WAITING);
  if (!letter) return false;
  await raiseLetterFlags({
    letterFileId: letter._id,
    projectFolderId: project._id,
    humanIds: Object.values(people)
      .map((h) => h._id)
      .filter((id) => id !== letter.from_human_id),
    at: new Date().toISOString(),
  });
  return true;
}

/** What letters keep outside the project's folder: their flags, thoughts
 * and links, and this file's one letter in the Organization's folder (any
 * other sent from there is somebody's, and stays). */
export async function removeLetters(project: VaultFolder): Promise<void> {
  const folder = await findLettersFolder(project);
  const fromOrg = (await onTheDesk(project)).filter((f) => f.folder_id !== folder?._id && titleOf(f) === FROM_THE_ORG);
  // Each table exists only once something has been written to it.
  for (const table of ["letter_flags", "letter_reflections", "letter_briefs"]) {
    await query(`DELETE ${table} WHERE project_folder_id = $f OR letter_file_id IN $ids`, { f: project._id, ids: fromOrg.map((f) => f._id) }).catch(() => undefined);
  }
  for (const file of fromOrg) await deleteFileRef(file._id);
}
