/**
 * What a reader is told around the letter in front of them, and the one
 * place a mailbox flag comes down (Austin, 2026-11-05; `letterHouses.ts`
 * has the rule).
 *
 * One letter at a time (Austin, 2026-10-29: "it feels like you're
 * physically setting one letter down and switching to the other"): an
 * open letter says who it is from and, to someone on the project, where
 * it went. No thread, no quoted text, nothing listed under it.
 *
 * There is no Reply here, on purpose (Austin, 2026-11-05: "replying to a
 * letter shouldn't be as easy as pushing reply. That feels like an email
 * ... It's not a reply to one email; it's a new, considered letter back
 * to the other person"). Writing back is starting a letter at the desk,
 * with its title, what it is for and who it is for, like any other.
 *
 * What is there instead (Austin, 2026-11-06; `letterReflection.server.ts`):
 * the reader's own talk-through of the letter, shown to them and nobody
 * else. Theirs to keep or drop, and never addressed to the writer.
 *
 * Who decides what. A person: to open the letter, and what to say about
 * it. Code: what is said around it, the flag, and whose reflection the
 * page is handed (the viewer's own, or none).
 */

import { firstName } from "./humanNames";
import { getHumanById, type Human } from "./humans.server";
import { lowerLetterFlag } from "./letterFlags.server";
import { houseMayOpen, houseOf, housesOf, mayReflect, mayStartLetter, type HouseKey } from "./letterHouses";
import { letterKeysFor } from "./letterHouses.server";
import { getReflection, reflectionForPage, type ReflectionForPage } from "./letterReflection.server";
import { letterViewerOf, sentCopyOf } from "./letters.server";
import { getProjectRole } from "./projectSharing.server";
import type { FileRef, VaultFolder } from "./vault.types";

/** What the letter's page says around the letter, for this reader. */
export type LetterReading = {
  /** The first name of who it is from; null for a letter with no house. */
  from: string | null;
  /** The house it went to, told to someone on the project only. */
  toHouse: HouseKey | null;
  /** The viewer's own talk-through of this letter, when they may have
   * one (`mayReflect`, and the caller's `reflects`). Null means no box. */
  reflection: ReflectionForPage | null;
  /** The project a letter can be started in from a kept reflection, for
   * someone who may write letters there; null for everyone else. */
  writeBackIn: string | null;
};

/** Who the letter is from goes to every reader, the public link and the
 * printed page included: a letter says who wrote it. The house it went
 * to is for someone on the project who is shown the letter, by their
 * house. And when that person is the one opening it (`lowers`), their
 * flag for it comes down: this is the only place a flag is lowered, and
 * the mailbox's list never calls it. The caller says when the request is
 * a person's own opening (not a render, not an admin viewing as them).
 *
 * The reflection is looked up before anything about houses, so a letter
 * from before houses gets the box too. `reflects` is the caller saying
 * the viewer is here as themself (signed in, nobody looking as them);
 * a render pass and a preview never ask. Someone the letter isn't shown
 * to, a public-link visitor off the project included, gets none. */
export async function readLetter(
  file: FileRef,
  project: VaultFolder,
  viewer: (Pick<Human, "_id"> & { role?: string | null }) | null,
  /** `role`: the viewer's place on the project, when the caller has
   * already read it (the letter's page does, for its way back to the
   * desk); looked up here otherwise. */
  opts: { lowers: boolean; reflects?: boolean; role?: Awaited<ReturnType<typeof getProjectRole>> },
): Promise<LetterReading> {
  const role = !viewer ? null : opts.role !== undefined ? opts.role : await getProjectRole(project, viewer._id);
  const house = role ? houseOf(role.role) : null;
  // The viewer's houses beyond their side of this project (an
  // Organization, a team in it), among the letter's two.
  const others = { humanId: viewer?._id ?? null, keys: viewer ? await letterKeysFor(file, null, viewer._id) : new Set<string>() };
  const reflects = !!viewer && !!role && opts.reflects && role.features.includes("dailyLog") && mayReflect(file, house, !!sentCopyOf(file), others);
  const reflection = reflects ? reflectionForPage(await getReflection(file._id, viewer._id)) : null;
  // "Write a letter from this": for whoever may start a letter here
  // (`mayStartLetter`: everyone with a group), as the route that starts
  // one asks again.
  const writeBackIn = reflection && viewer && mayStartLetter(letterViewerOf(viewer._id, role)) ? project._id : null;

  const houses = housesOf(file);
  if (!houses) return { from: null, toHouse: null, reflection, writeBackIn };
  const sender = await getHumanById(houses.fromHumanId);
  const from = sender ? firstName(sender) : null;
  if (!viewer || (!role && !others.keys.size) || !houseMayOpen(file, house, others)) return { from, toHouse: null, reflection: null, writeBackIn: null };
  await opening(file, viewer, opts.lowers);
  return { from, toHouse: houses.toHouse, reflection, writeBackIn };
}

/** The one place a mailbox flag comes down: this person, opening this
 * letter's page as themself. */
async function opening(file: Pick<FileRef, "_id">, viewer: Pick<Human, "_id">, lowers: boolean): Promise<void> {
  if (lowers) await lowerLetterFlag(file._id, viewer._id);
}

/** `readLetter`, for a letter that lives with an Organization (2026-12-14).
 * The caller has already let the viewer in (`resolveSentLetterForReader`).
 * Who it is from goes to every reader; where it went to the viewer it is
 * shown to; opening it lowers their flag. No talk-through and no "Write a
 * letter from this": both land on a project's record, and this letter
 * has none. */
export async function readOrgLetter(file: FileRef, viewer: Pick<Human, "_id"> | null, opts: { lowers: boolean }): Promise<LetterReading> {
  const houses = housesOf(file);
  if (!houses) return { from: null, toHouse: null, reflection: null, writeBackIn: null };
  const sender = await getHumanById(houses.fromHumanId);
  const from = sender ? firstName(sender) : null;
  if (!viewer) return { from, toHouse: null, reflection: null, writeBackIn: null };
  await opening(file, viewer, opts.lowers);
  return { from, toHouse: houses.toHouse, reflection: null, writeBackIn: null };
}
