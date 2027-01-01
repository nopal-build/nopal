/**
 * Letters on a `project-n03` project (Austin, 2026-12-31: "Let's get
 * letters working well for camps"). They are the app's letters, kept,
 * sent and shown by the rules every letter has; this file holds what is
 * different about the place:
 * - the desk in the backpack (`loadProjectN03Letters`): the older desk's
 *   rows and stacks (`deskForViewer`), each person's own drafts and
 *   nobody else's, and each letter's camp;
 * - which No.3 project a letter is on the desk of (`deskProjectOf`), for
 *   one its Organization sent it, which lives with the Organization;
 * - a reader's thoughts on a letter (`thoughtsOn`). They are the private
 *   draft the older pages save as one types (`letter_reflections`), and
 *   here they stay that: there is no Daily Log for them to be kept on.
 *   They are shown to whoever wrote them, on the letter and beside the
 *   one they write back.
 *
 * Who decides what. A person: writing, sending, the camp, their thoughts.
 * Code: everything here. The model: nothing.
 */
import { getLetterBriefRow, listLetterLinks } from "./brief.server";
import { firstName } from "./humanNames";
import { getHumansById } from "./humans.server";
import { houseLabel, houseOf, parseHouseKey, projectHouseKey, type LetterHouses } from "./letterHouses";
import { houseMembers, houseNames, projectViewerKeys } from "./letterHouses.server";
import { flaggedAmong } from "./letterFlags.server";
import { getReflection } from "./letterReflection.server";
import { deskForViewer, isOwnLetter } from "./letterStacks";
import { lettersOnProject, letterTitle, letterViewerOf, resolveSentLetterForReader, type FoundLetter } from "./letters.server";
import { getProjectRole, type ResolvedProjectRole } from "./projectSharing.server";
import { getFileRefById, getFolderById } from "./vault.server";
import { isProjectN03Folder } from "./vaultFolderTypes";
import type { VaultFolder } from "./vault.types";

/** A sent letter as the desk draws it: what is on its envelope, and the
 * camp it is at when that camp is on the route. */
export type DeskLetter = {
  fileId: string;
  title: string;
  sentDate: string;
  updated: boolean;
  houses: LetterHouses | null;
  from: string | null;
  own: boolean;
  to: string;
  /** The viewer's own flag: sent to them and not opened yet. */
  unread: boolean;
  campId: string | null;
};
export type DeskDraft = { fileId: string; title: string; to: string | null; updatedAt: string };
export type ProjectN03Desk = { stacks: { letters: DeskLetter[]; writerIds: string[] }[]; drafts: DeskDraft[] };

/** Where a letter went, on the project it is on the desk of: everyone
 * there is "everyone", its two sides are the team and the clients, and
 * any other house goes by its name. */
export function toWords(key: string | null | undefined, projectId: string, names: Readonly<Record<string, string>> = {}): string {
  const address = parseHouseKey(key);
  if (address?.kind === "project" && address.projectId === projectId) return address.side ? houseLabel(address.side) : LETTER_EVERYONE;
  return houseLabel(key, names);
}

/** One person's letters on the project. `unread`: one of them waits for
 * them, which is the flag. `campIds`: the camps on the route that have a
 * sent letter they are shown, each once, which is the icon. `desk`: what
 * they are shown, and only when it is out. The browser is handed nothing
 * of a letter this person isn't shown. */
export async function loadProjectN03Letters(
  project: VaultFolder,
  viewer: { humanId: string; role: ResolvedProjectRole },
  camps: readonly { id: string }[],
  withDesk: boolean,
): Promise<{ unread: boolean; campIds: string[]; desk: ProjectN03Desk | null }> {
  const nothing = { unread: false, campIds: [], desk: withDesk ? { stacks: [], drafts: [] } : null };
  if (!viewer.role.features.includes("letters")) return nothing;
  const { rows } = await lettersOnProject(project);
  if (rows.length === 0) return nothing;
  const [keys, members, links] = await Promise.all([
    projectViewerKeys(project, viewer.humanId, houseOf(viewer.role.role)),
    houseMembers(project),
    withDesk ? listLetterLinks(project._id) : [],
  ]);
  const shown = deskForViewer(rows, { ...letterViewerOf(viewer.humanId, viewer.role), keys }, members, links, { projectId: project._id, ownDrafts: true });
  const sent = shown.rows.filter((row) => !!row.sentDate);
  const flagged = await flaggedAmong(viewer.humanId, sent.map((row) => row.fileId));
  const onRoute = new Set(camps.map((camp) => camp.id));
  const campOf = (row: { campId?: string | null }) => (row.campId && onRoute.has(row.campId) ? row.campId : null);
  const campIds = [...new Set(sent.flatMap((row) => campOf(row) ?? []))];
  if (!withDesk) return { unread: flagged.size > 0, campIds, desk: null };

  const writers = [...new Set(sent.flatMap((row) => (row.houses ? [row.houses.fromHumanId] : [])))];
  const [people, names] = await Promise.all([writers.length ? getHumansById(writers) : [], houseNames(shown.rows.map((row) => row.houses?.toHouse ?? row.toHouse))]);
  const nameOf = new Map(people.map((person) => [person._id, firstName(person)]));
  const letters = new Map(
    sent.map((row): [string, DeskLetter] => [
      row.fileId,
      {
        fileId: row.fileId,
        title: row.title,
        sentDate: row.sentDate!,
        updated: row.sentCount > 1,
        houses: row.houses,
        from: row.houses ? (nameOf.get(row.houses.fromHumanId) ?? null) : null,
        own: isOwnLetter(row, viewer),
        to: toWords(row.houses?.toHouse ?? row.toHouse, project._id, names) || LETTER_EVERYONE,
        unread: flagged.has(row.fileId),
        campId: campOf(row),
      },
    ]),
  );
  return {
    unread: flagged.size > 0,
    campIds,
    desk: {
      stacks: shown.desk.stacks.map((stack) => ({ letters: stack.letters.map((id) => letters.get(id)!), writerIds: stack.writerIds })),
      // Every draft of theirs, one written back included: drafts are kept
      // apart here, not at the end of a stack.
      drafts: shown.rows
        .filter((row) => !row.sentDate)
        .map((row) => ({ fileId: row.fileId, title: row.title, to: toWords(row.toHouse, project._id, names) || null, updatedAt: row.updatedAt })),
    },
  };
}

/** The No.3 project a sent letter is on the desk of, for someone with a
 * place on it: the project it was written on, or the one it was sent to
 * when it lives with an Organization. Null for a letter on no such
 * project, and for someone with no place there. It doesn't say whether
 * they are shown the letter: the caller has asked, or asks
 * (`resolveSentLetterForReader`). */
export async function deskProjectOf(found: Pick<FoundLetter, "file" | "project">, humanId: string): Promise<{ project: VaultFolder; role: ResolvedProjectRole } | null> {
  const address = found.project ? null : parseHouseKey(found.file.to_house);
  const project = found.project ?? (address?.kind === "project" ? await getFolderById(address.projectId) : null);
  if (!project || !isProjectN03Folder(project)) return null;
  const role = await getProjectRole(project, humanId);
  return role?.features.includes("letters") ? { project, role } : null;
}

/** What this person has written about this letter, for nobody but them. */
export async function thoughtsOn(letterFileId: string, humanId: string): Promise<string> {
  return (await getReflection(letterFileId, humanId))?.draft ?? "";
}

/** Whether a letter may be written back to this one on this project:
 * they are still shown it, it is on this project's desk, and they have
 * written what they think of it. Asked where the letter is started,
 * whatever the page offered. */
export async function mayWriteBackTo(project: VaultFolder, letterFileId: string, humanId: string): Promise<boolean> {
  const read = await resolveSentLetterForReader(letterFileId, humanId);
  if (!read || (await deskProjectOf(read, humanId))?.project._id !== project._id) return false;
  return !!(await thoughtsOn(letterFileId, humanId)).trim();
}

/** What lies beside a letter being written back: the writer's own
 * thoughts on the one they were reading, and what that one is called.
 * Null when the letter answers none, and for anyone but the person who
 * started it. */
export async function thoughtsBeside(letterFileId: string, humanId: string): Promise<{ text: string; about: string } | null> {
  const row = await getLetterBriefRow(letterFileId);
  if (!row?.reflects_on_letter_file_id || row.talk_through_by_human_id !== humanId) return null;
  const [text, read] = await Promise.all([thoughtsOn(row.reflects_on_letter_file_id, humanId), getFileRefById(row.reflects_on_letter_file_id)]);
  if (!text.trim() || !read) return null;
  return { text, about: letterTitle({ name: read.name, content: read.sent_content ?? "" }) };
}

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const LETTER_EVERYONE = "everyone";
