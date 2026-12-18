import type { ActionFunctionArgs } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { buildDictationContext, type TermsProject } from "../modules/dictationTerms";
import { peopleOnMany } from "../data/projectPeople.server";
import { letterForWriter } from "../data/letterWriter.server";
import { letterForReader } from "../data/letterReader.server";
import { getDailyLogCards } from "robustness-core/data/dailyLog.server";
import { getFolderById } from "robustness-core/data/vault.server";
import { getProjectRole, getProjectSharing, listProjectsFor } from "robustness-core/data/projectSharing.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
// Plain JS shared with the socket relay beside server.js.
import { signTicket } from "../../dictation/ticket.js";

/**
 * POST /api/dictation/start
 * Body (JSON): { date, cardFile? } or { letterFile } or { reflectOn }
 * Returns: { ticket }
 *
 * The dictate button's first step (record-in-daily-log seed). The socket
 * relay at /ws/dictation runs outside the app build and can't read the
 * session or the vault, so this route does both checks and hands back a
 * short-lived signed ticket carrying the terms for Soniox.
 *
 * In a Card (`cardFile` is the `::card{file}` name): only one of this
 * person's own Cards for that day, on a project where they still have
 * `dailyLog` -- the same checks the Card save makes, so dictating can't
 * reach anything typing couldn't. The Card's project's terms go first.
 * In the day's own prose: the projects of that day's Cards, or every
 * project the person is on when there are none yet.
 *
 * For a letter's talk box (`letterFile`, the letter's file id): only who
 * may write that letter (`letterForWriter`, the talk-through route's own
 * check), with the letter's project's terms.
 *
 * For a reader's talk-through of a letter (`reflectOn`, the letter's
 * file id): only who that sent letter is shown to (`letterForReader`,
 * the reflection route's own check), with the same terms.
 */
export async function action({ request }: ActionFunctionArgs) {
  const user = await getUser(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { date?: string; cardFile?: string; letterFile?: string; reflectOn?: string };

  if (body.reflectOn) {
    const got = await letterForReader(request, body.reflectOn);
    if (got instanceof Response) return got;
    return Response.json({ ticket: signTicket({ humanId: user._id, context: await termsFor([got.project]) }) });
  }

  if (body.letterFile) {
    const found = await letterForWriter(request, body.letterFile);
    if (found instanceof Response) return found;
    // Its words land on a project's record: an Organization's letter has none.
    if (!found.project) return Response.json({ error: "Not found" }, { status: 404 });
    const got = { ...found, project: found.project };
    return Response.json({ ticket: signTicket({ humanId: user._id, context: await termsFor([got.project]) }) });
  }

  const date = body.date ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: "Invalid or missing date" }, { status: 400 });
  }

  const cards = await getDailyLogCards(user._id, date);
  let folders: VaultFolder[];
  if (body.cardFile) {
    const card = cards.find((c) => c.fileName === body.cardFile);
    if (!card) return Response.json({ error: "Not found" }, { status: 404 });
    const project = await getFolderById(card.projectFolderId);
    const features = project ? (await getProjectRole(project, user._id))?.features ?? [] : [];
    if (!project || !features.includes("dailyLog")) {
      return Response.json({ error: "You're not writing to that project anymore." }, { status: 403 });
    }
    folders = [project];
  } else if (cards.length) {
    const found = await Promise.all(cards.map((c) => getFolderById(c.projectFolderId)));
    folders = found.filter((f): f is VaultFolder => !!f);
  } else {
    folders = (await listProjectsFor(user._id)).map((m) => m.folder);
  }

  return Response.json({ ticket: signTicket({ humanId: user._id, context: await termsFor(folders) }) });
}

async function termsFor(folders: VaultFolder[]) {
  const people = await peopleOnMany(
    await Promise.all(folders.map(async (folder) => ({ folder, sharing: await getProjectSharing(folder) }))),
  );
  const projects: TermsProject[] = people.map((p) => ({ name: p.name, people: p.members.map((m) => m.name) }));
  return buildDictationContext(projects);
}
