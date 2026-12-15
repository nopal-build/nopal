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
import { addressedTo, flagRecipients, HOUSE_NOT_CHOSEN, houseAtSend, houseLabel, housesOf, isHouse, isHouseKey, mayWriteLetter, orgHouseKey, projectHasClients, sendAsksForHouse, type HouseKey } from "./letterHouses";
import { houseMemberIds, houseMembers, houseNames, houseOfActor, letterPlace, mayWriteOrgLetter, placeIsClosed, type LetterPlace } from "./letterHouses.server";
import { enqueueLetterPdfIfSent } from "./letterPdf.server";
import { syncLettersProjection } from "./letterSync.server";
import { landTalkThrough } from "./outline.server";
import { contentFingerprint, isMarkdownFileName, letterEditedSinceSent, letterSendRefusal, letterViewerOf, sentCopyOf, type LetterRefusal } from "./letters.server";
import { getProjectRole } from "./projectSharing.server";
import type { Human } from "./humans.server";
import type { FileRef } from "./vault.types";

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
 * on the project for the guides' letters, a client for their own, and a
 * client's letter is sent again only by that client (Austin,
 * 2026-11-05).
 *
 * The house (Austin, 2026-11-05; `houseAtSend` has the order): a letter
 * that has one keeps it; a draft goes where it was addressed when it was
 * started (the New letter form; a client's is always the team); only a
 * draft with no address (an upload, or one from before the form asked)
 * has the guide say which at Send (`toHouse`), with no default. The
 * first send that has a house writes `from_human_id`, `from_house` and
 * `to_house`, and no later send touches them: a send again by someone
 * else leaves the letter from whoever first sent it. A letter sent
 * before houses is asked like any other the next time it is sent, and
 * is from whoever last sent it.
 *
 * Then the flags (`letterFlags.server.ts`): up for everyone in the
 * receiving house now, except whoever is sending and whoever it is from.
 * Every send raises them, so a send again tells its readers. */
export async function sendLetter(actor: Pick<Human, "_id" | "role">, file: FileRef, input: { date?: string; toHouse?: unknown } = {}): Promise<SendLetterResult> {
  const place = await letterPlace(file);
  if (!place || placeIsClosed(place)) return { ok: false, status: 400, error: "Only a file in a Letters folder can be sent" };
  const decision = place.kind === "org" ? await orgSendDecision(actor, file, place) : await projectSendDecision(actor, file, place, input.toHouse);
  if (!decision.ok) return decision;
  const { senderHouse, toHouse, members } = decision;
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
    // Once: a letter that has its houses is sent again without them.
    ...(kept ? {} : { from_human_id: fromHumanId, from_house: senderHouse, to_house: toHouse }),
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

type SendDecision = { ok: true; senderHouse: HouseKey; toHouse: HouseKey; members: { human: string; house: HouseKey }[] } | ({ ok: false } & LetterRefusal);

/** A project's letter: who may send is who may write it (`mayWriteLetter`),
 * and where it goes is `houseAtSend`'s. */
async function projectSendDecision(actor: Pick<Human, "_id" | "role">, file: FileRef, place: Extract<LetterPlace, { kind: "project" }>, asked: unknown): Promise<SendDecision> {
  const role = await getProjectRole(place.project, actor._id);
  const members = await houseMembers(place.project);
  const refusal = letterSendRefusal({ writes: mayWriteLetter(letterViewerOf(actor._id, role), file, members), inLetters: true, isMarkdown: isMarkdownFileName(file.name) });
  if (refusal) return { ok: false, ...refusal };
  // Whoever may send is a Guide on the project (the guides' house) or a
  // client (theirs).
  const senderHouse = houseOfActor(actor, role) ?? "guides";
  const decided = houseAtSend({ current: file, senderHouse, projectHasClients: projectHasClients(members), asked });
  if (!decided.ok) return decided;
  return { ok: true, senderHouse, toHouse: decided.toHouse, members };
}

/** An Organization's letter: sent by the Guide who started it, from the
 * house picked when it was started (the whole org when none was), to the
 * house it was addressed to then. Nothing is asked at Send. */
async function orgSendDecision(actor: Pick<Human, "_id" | "role">, file: FileRef, place: Extract<LetterPlace, { kind: "org" }>): Promise<SendDecision> {
  const refusal = letterSendRefusal({ writes: await mayWriteOrgLetter(file, place.orgId, actor._id), inLetters: true, isMarkdown: isMarkdownFileName(file.name) });
  if (refusal) return { ok: false, ...refusal };
  const toHouse = addressedTo(file);
  if (!toHouse) return { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  const senderHouse = isHouseKey(file.from_house) ? file.from_house : orgHouseKey(place.orgId);
  return { ok: true, senderHouse, toHouse, members: [] };
}

/** What the send control on a letter's page is given (`LetterSendControl`):
 * the three send states, and where the letter goes. `toHouse` is set
 * when that is already decided (the letter has a house, its draft was
 * addressed when it was started, or the project has no clients);
 * `asksHouse` when the guide has to say. `toLabel` is where it goes, as
 * a person reads it (a team's or an Organization's name, which the page
 * can't look up). Read in the page's loader: the component can't import
 * this module. */
export async function letterSendStateFor(file: FileRef): Promise<{ sentDate: string | null; sentCount: number; editedSinceSent: boolean; toHouse: HouseKey | null; toLabel: string | null; asksHouse: boolean }> {
  const place = await letterPlace(file);
  const members = place?.kind === "project" ? await houseMembers(place.project) : [];
  const hasClients = projectHasClients(members);
  // An Organization's letter was addressed when it was started; nothing is asked.
  const asksHouse = place?.kind === "project" && sendAsksForHouse({ current: file, projectHasClients: hasClients });
  const decided = asksHouse ? null : place?.kind === "org" ? addressedTo(file) : (() => {
    const at = houseAtSend({ current: file, senderHouse: "guides", projectHasClients: hasClients });
    return at.ok ? at.toHouse : null;
  })();
  return {
    sentDate: sentCopyOf(file)?.date ?? null,
    sentCount: sentCopyOf(file)?.count ?? 0,
    editedSinceSent: letterEditedSinceSent(file),
    toHouse: decided,
    toLabel: decided ? houseLabel(decided, await houseNames([decided])) : null,
    asksHouse,
  };
}
