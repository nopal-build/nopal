/**
 * A letter's camp (Austin, 2027-01-01: "A letters camp should be selected
 * by the writer"). A letter on a `project-n03` project can be about one of
 * its camps, or about the whole project.
 *
 * It starts on the camp its writer was in and is theirs to change while
 * the letter is a draft. Once the letter is sent it stays: a send again
 * changes nothing about it, and a letter sent with none is given none
 * later.
 *
 * It is kept on the letter's record (`FileRef.letter_camp_id`) by the
 * camp's folder id, which a rename or a move doesn't change, and never in
 * the camp: a letter changes nothing that Plan route saves. Nothing tidies
 * up after a camp that is removed; its letters read as about the whole
 * project, since every reader checks the id against the camps there are.
 *
 * Who decides what. A person, the letter's writer: which camp. Code: that
 * it is one of this project's, and that it stays once sent.
 */
import { merge } from "./generic.server";
import { letterPlace } from "./letterHouses.server";
import { sentCopyOf } from "./letters.server";
import { loadProjectN03 } from "./projectN03.server";
import { isProjectN03Folder } from "./vaultFolderTypes";
import type { FileRef, VaultFolder } from "./vault.types";

/** `asked` if it is a camp on this project's route, else null: the whole
 * project. A side-quest is not a camp. */
export async function campOn(project: VaultFolder, asked: unknown): Promise<string | null> {
  if (typeof asked !== "string" || !asked || !isProjectN03Folder(project)) return null;
  const { project: route } = await loadProjectN03(project);
  return route.camps.some((camp) => camp.id === asked) ? asked : null;
}

export type LetterCampResult = { ok: true; campId: string | null } | { ok: false; status: 400; error: string };

/** The writer's pick. The caller has asked whether they may write the
 * letter. `asked` empty is the whole project. `merge`, as an address is
 * written: the letter's words didn't change, so neither does its day. */
export async function setLetterCamp(file: FileRef, asked: string): Promise<LetterCampResult> {
  const place = await letterPlace(file);
  if (place?.kind !== "project" || !isProjectN03Folder(place.project)) return { ok: false, status: 400, error: LETTER_NO_CAMPS };
  if (sentCopyOf(file)) return { ok: false, status: 400, error: LETTER_CAMP_STAYS };
  const campId = await campOn(place.project, asked);
  if (asked && !campId) return { ok: false, status: 400, error: LETTER_CAMP_GONE };
  await merge("file_refs", file._id, { letter_camp_id: campId });
  return { ok: true, campId };
}

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const LETTER_NO_CAMPS = "This letter's project has no camps.";
export const LETTER_CAMP_STAYS = "This letter was sent, so it stays at its camp.";
export const LETTER_CAMP_GONE = "That camp isn't on the route anymore. Pick another.";
