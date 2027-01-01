/**
 * What makes a letter "written from" another (Austin, 2026-11-06: a kept
 * talk-through starts a new letter; no Reply). The one write that links
 * two letters, so the route that starts a letter and the walk's seed
 * script (`fruits/scripts/letters-walk.ts`) make the same shape.
 *
 * The new letter is an ordinary draft, made by the caller. This puts the
 * writer's kept reflection on its workings as its talk-through (already
 * on the record: its Card and day come with it, so Send lands nothing
 * twice) and remembers which letter was read. The letter's own record
 * still names no other letter.
 *
 * Its own module, not a function in `brief.server.ts`: the tests stand
 * in for `writeLetterBriefRow` on that module's exports, and a call from
 * inside the module would go round them.
 *
 * Whether this person may start a letter, and that the reflection is
 * theirs, kept, and on a letter they may still open in this project
 * (`reflectionToStartFrom`), is the caller's to ask first.
 */
import { writeLetterBriefRow } from "./brief.server";

/** A letter written back on a No.3 project (2027-01-01): which letter its
 * writer was reading, and who they are, which is all a stack is built
 * from (`listLetterLinks`). Their thoughts stay where they wrote them
 * (`letter_reflections`, theirs alone) and are not a talk-through: a
 * No.3 project has no record for one to land on at Send. */
export async function startedFromReading(input: { letterFileId: string; projectFolderId: string; humanId: string; readLetterFileId: string }): Promise<void> {
  await writeLetterBriefRow(input.letterFileId, {
    letter_file_id: input.letterFileId,
    project_folder_id: input.projectFolderId,
    talk_through_by_human_id: input.humanId,
    reflects_on_letter_file_id: input.readLetterFileId,
  });
}

export async function carryReflectionIntoLetter(input: {
  /** The new draft. */
  letterFileId: string;
  projectFolderId: string;
  /** Whose reflection it is, and so who started this letter. */
  humanId: string;
  reflection: { text: string; kept_at?: string | null; kept_date?: string | null; card_file_id?: string | null };
  /** The letter they were reading. */
  readLetterFileId: string;
}): Promise<void> {
  await writeLetterBriefRow(input.letterFileId, {
    letter_file_id: input.letterFileId,
    project_folder_id: input.projectFolderId,
    talk_through: input.reflection.text,
    talk_through_at: input.reflection.kept_at ?? new Date().toISOString(),
    talk_through_by_human_id: input.humanId,
    talk_through_date: input.reflection.kept_date ?? null,
    talk_through_card_file_id: input.reflection.card_file_id ?? null,
    reflects_on_letter_file_id: input.readLetterFileId,
  });
}
