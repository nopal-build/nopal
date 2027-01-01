/**
 * The send moment (Austin, 2026-10-27): a letter is a draft or sent. A
 * draft is read by its writers only (the guides' house for theirs, a
 * client alone for theirs). Sending keeps a copy on the record
 * (`FileRef.sent_*`, `letters.server.ts`'s `sentCopyOf`), which is what
 * the client reads on their project page; the guide keeps working in the
 * draft and nothing reaches the client until they send again, which
 * replaces the copy and tells the client it was updated. Sending is also
 * when the letter's words enter the graph (`letterSync.server.ts`), and
 * when the PDF is remade if the public link is on. The link itself is a
 * second switch (`setLetterShared`), only on a sent letter.
 *
 * Sending is also what puts the talk-through on the record (Austin,
 * 2026-11-05: "Once you send the letter, that is kind of the
 * distinction, that this is something that matters"): what the writer
 * said before writing waits on the letter's row until now, then goes
 * onto its speaker's Card for the send day (`landTalkThrough`).
 *
 * Who decides what. A person: writing, sending, sending again, which
 * house a guide's letter goes to, the link. Code: the copy and its hash,
 * the day, who it is from and its houses, the flags, the projection, the
 * talk-through's Card, the PDF's key. The model: nothing here.
 */

import { merge } from "./generic.server";
import { markDate } from "./graphLogMarks.server";
import { raiseLetterFlags } from "./letterFlags.server";
import { addressedTo, flagRecipients, HOUSE_NOT_CHOSEN, houseAtSend, houseLabel, housesOf, isClientsLetter, isHouse, isHouseKey, letterGoesTo, letterWriterKind, mayWriteLetter, orgHouseKey, projectHasClients, projectHouseKey, sendAsksForHouse, type HouseKey } from "./letterHouses";
import { houseExists, houseMemberIds, houseMembers, houseNames, houseOfActor, letterPlace, mayWriteOrgLetter, orgAddressBook, placeIsClosed, projectChoices, projectOrgChoices, type HouseChoice, type LetterPlace } from "./letterHouses.server";
import { isStaff } from "./humans.server";
import { enqueueLetterPdfIfSent } from "./letterPdf.server";
import { syncLettersProjection } from "./letterSync.server";
import { landTalkThrough } from "./outline.server";
import { contentFingerprint, isMarkdownFileName, namesFileNotTheirs, letterEditedSinceSent, letterSendRefusal, letterViewerOf, sentCopyOf, type LetterRefusal } from "./letters.server";
import { getProjectRole } from "./projectSharing.server";
import type { Human } from "./humans.server";
import type { FileRef, VaultFolder } from "./vault.types";

/** `missed`: what follows a send that did not finish this time (the
 * flags, the graph's copy, the talk-through, the PDF). The letter is
 * sent regardless, and each is done again at the next send. */
export type SendLetterResult = { ok: true; sentAt: string; count: number; toHouse: HouseKey; missed: SendFollowUp[] } | ({ ok: false } & LetterRefusal);
export type SendFollowUp = "flags" | "projection" | "talk" | "pdf";

/** The only writer of a letter's sent fields and its two houses, and of
 * who a guide's letter is from (a client's draft says who it is from
 * from the start, written by the route that starts it; Send keeps it).
 * `merge`, never `updateFileRef`: the draft's `updated_at` stays, so the
 * editor keyed on it doesn't remount and the tab doesn't reorder.
 *
 * Who may send is who may write the letter (`mayWriteLetter`): a Guide
 * on the project for the guides' letters, anyone else for their own, and
 * a letter that is its writer's alone is sent again only by them (Austin,
 * 2026-11-05 and 2027-01-01).
 *
 * The house (Austin, 2026-11-05; `houseAtSend` has the order): a letter
 * that has one keeps it; a draft goes where it was addressed when it was
 * started (the New letter form; a client's is always everyone); only a
 * draft with no address (an upload, or one from before the form asked)
 * has the guide say which at Send (`toHouse`), with no default. The
 * first send that has a house writes `from_human_id`, `from_house` and
 * `to_house` (and `writers_own`, when anyone but a Guide sends it), and no later send touches them: a send again by someone
 * else leaves the letter from whoever first sent it. A letter sent
 * before houses is asked like any other the next time it is sent, and
 * is from whoever last sent it.
 *
 * Since 2026-12-15 the writer may also pick a different house on the
 * editing page's "To:" dropdown and send (again) there (`toHouse`, one of
 * `letterAddressChoices`): the letter goes to that house from then on.
 * Who it is from and the house it came from still never change.
 *
 * Then the flags (`letterFlags.server.ts`): up for everyone in the
 * receiving house now, except whoever is sending and whoever it is from.
 * Every send raises them, so a send again tells its readers. */
export async function sendLetter(actor: Pick<Human, "_id" | "role">, file: FileRef, input: { date?: string; toHouse?: unknown } = {}): Promise<SendLetterResult> {
  const place = await letterPlace(file);
  if (!place || placeIsClosed(place)) return { ok: false, status: 400, error: "Only a file in a Letters folder can be sent" };
  // A house picked on the dropdown wins, when it is one this writer is offered.
  const picked = typeof input.toHouse === "string" && isHouseKey(input.toHouse) && (await letterAddressChoices(actor, file, place)).some((c) => c.key === input.toHouse) ? input.toHouse : null;
  const decision = place.kind === "org" ? await orgSendDecision(actor, file, place, picked) : await projectSendDecision(actor, file, place, input.toHouse, picked);
  if (!decision.ok) return decision;
  if (await namesFileNotTheirs(file, actor._id)) return { ok: false, status: 403, error: LETTER_FILE_NOT_YOURS };
  const { senderHouse, members, toHouse } = decision;
  const kept = housesOf(file);
  const fromHumanId = kept?.fromHumanId ?? file.from_human_id ?? file.sent_by_human_id ?? actor._id;

  const before = sentCopyOf(file);
  // The instant, and apart from it the sender's day (the device's date,
  // clamped the way a mark's is): the projection's file and the client's
  // "Sent <date>" read the day, so no timezone shifts either.
  const sentAt = new Date().toISOString();
  const sent = {
    sent_content: file.content ?? "",
    sent_content_hash: contentFingerprint(file),
    sent_at: sentAt,
    sent_date: markDate(input.date),
    sent_by_human_id: actor._id,
    sent_count: (before?.count ?? 0) + 1,
    // Once: where the letter sits on the desk is where it was first sent
    // (Austin, 2026-11-30). A letter sent before this was kept takes the
    // send it has.
    ...(file.first_sent_at ? {} : { first_sent_at: before?.at ?? sentAt }),
    // Where it goes: where it went, or the house picked this time.
    to_house: toHouse,
    // Once: who it is from and the house it came from never change.
    ...(kept ? {} : { from_human_id: fromHumanId, from_house: senderHouse, ...(decision.writersOwn ? { writers_own: true } : {}) }),
  };
  await merge("file_refs", file._id, sent);
  const after: FileRef = { ...file, ...sent };
  // The record write above is the send. What follows are its
  // consequences, and the letter is sent whichever of them fails: a
  // failure is logged, named to the caller, and done again at the next
  // send (every send raises the flags, syncs the projection and asks for
  // the PDF; a talk that could not land is still waiting). Reporting a
  // failed consequence as a failed send would have the writer send again
  // and every reader see "updated".
  const missed: SendFollowUp[] = [];
  const follow = async (what: SendFollowUp, step: () => Promise<unknown>) => {
    try {
      await step();
    } catch (err) {
      missed.push(what);
      console.error(`[letters] after sending letter ${file._id}, ${what} did not finish:`, err);
    }
  };
  const except = [actor._id, fromHumanId];
  await follow("flags", async () =>
    raiseLetterFlags({
      letterFileId: file._id,
      // Where the letter lives: its project, or its Organization's Letters folder.
      projectFolderId: place.kind === "project" ? place.project._id : place.folder._id,
      humanIds: isHouse(toHouse) ? flagRecipients(members, toHouse, except) : [...new Set(await houseMemberIds(toHouse, place))].filter((id) => !except.includes(id)),
      at: sentAt,
    }),
  );
  // A project's letter goes on that project's record. An Organization's
  // letter has no project graph or daily Card to land on.
  if (place.kind === "project") {
    await follow("projection", () => syncLettersProjection(place.project));
    // What was said toward this letter goes on the record with it, as its
    // speaker's words, once.
    await follow("talk", () => landTalkThrough(place.project, file._id, sent.sent_date));
  }
  // The PDF is of the sent copy, made when the link is on and after each
  // send while it is (`letterPdf.server.ts`).
  await follow("pdf", () => enqueueLetterPdfIfSent(after));
  return { ok: true, sentAt, count: sent.sent_count, toHouse, missed };
}

type SendDecision = { ok: true; senderHouse: HouseKey; writersOwn?: boolean; toHouse: HouseKey; members: { human: string; house: HouseKey }[] } | ({ ok: false } & LetterRefusal);

/** A project's letter: who may send is who may write it (`mayWriteLetter`),
 * and where it goes is `houseAtSend`'s. */
async function projectSendDecision(actor: Pick<Human, "_id" | "role">, file: FileRef, place: Extract<LetterPlace, { kind: "project" }>, asked: unknown, picked: HouseKey | null = null): Promise<SendDecision> {
  const role = await getProjectRole(place.project, actor._id);
  const members = await houseMembers(place.project);
  const refusal = letterSendRefusal({ writes: mayWriteLetter(letterViewerOf(actor._id, role), file, members), inLetters: true, isMarkdown: isMarkdownFileName(file.name) });
  if (refusal) return { ok: false, ...refusal };
  // Whoever may send has a group on the project: a Client's letter comes
  // from the clients' house, anyone else's from the guides'.
  const senderHouse = houseOfActor(actor, role) ?? "guides";
  const writer = letterWriterKind(letterViewerOf(actor._id, role)) ?? "guide";
  const writersOwn = writer !== "guide";
  if (picked) return { ok: true, senderHouse, writersOwn, toHouse: picked, members };
  const decided = houseAtSend({ current: file, writer, projectId: place.project._id, projectHasClients: projectHasClients(members), asked });
  if (!decided.ok) return decided;
  return { ok: true, senderHouse, writersOwn, toHouse: decided.toHouse, members };
}

/** An Organization's letter: sent by the Guide who started it, from the
 * house picked when it was started (the whole org when none was), to the
 * house it was addressed to then. Nothing is asked at Send. */
async function orgSendDecision(actor: Pick<Human, "_id" | "role">, file: FileRef, place: Extract<LetterPlace, { kind: "org" }>, picked: HouseKey | null = null): Promise<SendDecision> {
  const refusal = letterSendRefusal({ writes: await mayWriteOrgLetter(file, place.orgId, actor._id), inLetters: true, isMarkdown: isMarkdownFileName(file.name) });
  if (refusal) return { ok: false, ...refusal };
  const toHouse = picked ?? addressedTo(file);
  if (!toHouse) return { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  const senderHouse = isHouseKey(file.from_house) ? file.from_house : orgHouseKey(place.orgId);
  return { ok: true, senderHouse, toHouse, members: [] };
}

/** Where this writer may send this letter, as the editing page's "To:"
 * dropdown offers it (2026-12-15). A project's letter: the project's
 * sides (the clients when it has some), and for a Guide its Organization
 * and teams; a Crafter's or an Observer's, the team or everyone; a
 * Client's goes to everyone, or stays where it went if it was sent before
 * that was the rule. An Organization's
 * letter: everywhere its Guides may write (`orgAddressBook`). */
export async function letterAddressChoices(actor: Pick<Human, "_id" | "role">, file: FileRef, known?: LetterPlace | null): Promise<HouseChoice[]> {
  const place = known ?? (await letterPlace(file));
  if (!place) return [];
  if (place.kind === "org") return (await orgAddressBook(place.orgId, file.from_human_id ?? actor._id)).to;
  const role = await getProjectRole(place.project, actor._id);
  const members = await houseMembers(place.project);
  const own = ownProjectChoices(place.project, projectHasClients(members));
  switch (letterWriterKind(letterViewerOf(actor._id, role))) {
    case "client": {
      const to = letterGoesTo(file, place.project._id, members);
      return own.filter((c) => c.key === to);
    }
    case "crew":
      return own.filter((c) => c.key !== "clients");
    case "guide":
      return [...own, ...(await projectOrgChoices(place.project))];
    default:
      return own;
  }
}

/** Where a Client's letter goes, said so the other Clients are in it: the
 * project's name alone didn't say that. Null for one sent to the team
 * before a Client's went to everyone. */
function clientsToLabel(project: Pick<VaultFolder, "_id" | "name">, to: HouseKey | null): string | null {
  return to === projectHouseKey(project._id) ? `everyone on ${project.name}` : null;
}

/** A project's own three houses, as its letters store them: the whole
 * project (named absolutely), then its clients and its team ("clients",
 * "guides"), labelled "Crouch Casita", "Crouch Casita → Clients", … */
export function ownProjectChoices(project: Pick<VaultFolder, "_id" | "name">, hasClients: boolean): HouseChoice[] {
  return projectChoices(project.name, hasClients, (side) => side ?? projectHouseKey(project._id));
}

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const LETTER_FILE_NOT_YOURS = "This letter has a picture or a file in it that you can't open. Take it out, then send.";

// ─── Re-addressing a letter whose house is gone ──────────────────────────────

/**
 * A sent letter keeps its houses for good, with one exception (2026-12-15):
 * the house it went to is no longer on the record (a team removed outright,
 * before deleted teams were kept), so it reaches nobody but its sender.
 * Then its sender, or an admin, may point it at a house that exists. The
 * letter's words, its send day and who it is from don't change; the new
 * house's flags go up as if it had just arrived.
 *
 * `readdressChoices` is null when the letter can't be re-addressed by this
 * person (its house still exists, it isn't theirs, it isn't sent).
 */
export async function readdressChoices(actor: Pick<Human, "_id" | "role">, file: FileRef): Promise<HouseChoice[] | null> {
  const houses = housesOf(file);
  if (!houses || !sentCopyOf(file)) return null;
  if (houses.fromHumanId !== actor._id && !isStaff(actor)) return null;
  if (await houseExists(houses.toHouse)) return null;
  const place = await letterPlace(file);
  if (!place || placeIsClosed(place)) return null;
  if (place.kind === "org") {
    // Whoever may write as the Organization: the sender, still a Guide, or
    // an admin, who is offered the Organization's houses as its Guides are.
    const book = await orgAddressBook(place.orgId, houses.fromHumanId);
    return book.to.length ? book.to : null;
  }
  const members = await houseMembers(place.project);
  return [...ownProjectChoices(place.project, projectHasClients(members)), ...(await projectOrgChoices(place.project))];
}

export type ReaddressResult = { ok: true; toHouse: HouseKey } | ({ ok: false } & LetterRefusal);

export async function readdressLetter(actor: Pick<Human, "_id" | "role">, file: FileRef, to: unknown): Promise<ReaddressResult> {
  const choices = await readdressChoices(actor, file);
  if (!choices) return { ok: false, status: 403, error: "This letter's house is still there, or the letter isn't yours to re-address." };
  if (typeof to !== "string" || !choices.some((c) => c.key === to) || !isHouseKey(to)) return { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  const place = (await letterPlace(file))!;
  const houses = housesOf(file)!;
  await merge("file_refs", file._id, { to_house: to });
  const except = [actor._id, houses.fromHumanId];
  const members = place.kind === "project" ? await houseMembers(place.project) : [];
  const humanIds = isHouse(to) ? flagRecipients(members, to, except) : [...new Set(await houseMemberIds(to, place))].filter((id) => !except.includes(id));
  await raiseLetterFlags({ letterFileId: file._id, projectFolderId: place.kind === "project" ? place.project._id : place.folder._id, humanIds, at: new Date().toISOString() });
  console.info(`[letters] ${file._id} re-addressed by ${actor._id}: ${houses.toHouse} -> ${to}`);
  return { ok: true, toHouse: to };
}

/** What the send control on a letter's page is given (`LetterSendControl`):
 * the three send states, and where the letter goes. `toHouse` is set
 * when that is already decided (the letter has a house, its draft was
 * addressed when it was started, or the project has no clients);
 * `asksHouse` when the guide has to say. `toLabel` is where it goes, as
 * a person reads it (a team's or an Organization's name, which the page
 * can't look up). Read in the page's loader: the component can't import
 * this module. */
export async function letterSendStateFor(
  file: FileRef,
  /** The writer: given, the state carries their "To:" choices. */
  actor?: Pick<Human, "_id" | "role">,
): Promise<{ sentDate: string | null; sentAt: string | null; sentCount: number; editedSinceSent: boolean; toHouse: HouseKey | null; toLabel: string | null; asksHouse: boolean; choices: { key: string; label: string }[] }> {
  const place = await letterPlace(file);
  const members = place?.kind === "project" ? await houseMembers(place.project) : [];
  const hasClients = projectHasClients(members);
  // An Organization's letter was addressed when it was started; nothing is asked.
  const clients = isClientsLetter(file, members);
  const asksHouse = place?.kind === "project" && !clients && sendAsksForHouse({ current: file, projectHasClients: hasClients });
  const decided = asksHouse ? null : place?.kind !== "project" ? addressedTo(file) : (() => {
    const at = houseAtSend({ current: file, writer: clients ? "client" : "guide", projectId: place.project._id, projectHasClients: hasClients });
    return at.ok ? at.toHouse : null;
  })();
  return {
    sentDate: sentCopyOf(file)?.date ?? null,
    // The instant of the last send, for "Sent v2 to …, 3 hours ago".
    sentAt: sentCopyOf(file)?.at ?? null,
    sentCount: sentCopyOf(file)?.count ?? 0,
    editedSinceSent: letterEditedSinceSent(file),
    toHouse: decided,
    toLabel: decided ? ((clients && place?.kind === "project" && clientsToLabel(place.project, decided)) || houseLabel(decided, await houseNames([decided]))) : null,
    asksHouse,
    choices: actor ? (await letterAddressChoices(actor, file, place)).map(({ key, label }) => ({ key, label })) : [],
  };
}
