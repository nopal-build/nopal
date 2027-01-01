/**
 * Letters between houses (Austin, 2026-11-05): "think of it as a letter
 * that shows up at someone's house. You would assume both members, or all
 * members, of the house could open and read the letter." A letter is
 * written by a person and delivered to a house. Everyone in the receiving
 * house can open it; everyone in the house it came from sees it at the
 * desk (the Letters tab); nobody else is shown the letter.
 *
 * Two houses on a project, read from the group a person already holds
 * (`features.ts`), nothing stored about people:
 * - the clients' house: everyone in the Client group;
 * - the guides' house: Guides, plus Crafters and Observers.
 *
 * A sent letter keeps who it is from and its two houses on its record
 * (`FileRef.from_human_id`, `from_house`, `to_house`). Where it is going
 * is picked when the letter is started, with its title and what it is
 * for (Austin, 2026-11-05: "when you sit down to write a letter, it's:
 * what is it, what's the title, why are you writing it, and who are you
 * writing it to"): the letters route writes `to_house` on the draft
 * (`houseAtStart`), and `from_human_id` too when a client starts one.
 * `sendLetter` writes what is still missing the first time it is sent,
 * and from then none of the three changes. A draft that has only
 * `to_house`, or that and `from_human_id`, is addressed, not housed:
 * `housesOf` reads it as having no house, so it refuses and flags
 * nobody. A letter sent before
 * 2026-11-05 has none of the three: nothing can tell who it was for, so
 * it is outside every rule here and shows to everyone, as it did.
 *
 * On screen the guides' house is "the team".
 *
 * Who writes which letter (`mayWriteLetter`, Austin 2026-11-05/06, and
 * 2027-01-01: "Crafters should be able to write letters. Observers
 * probably also"): everyone with a group on the project writes. A Guide
 * writes any letter that isn't its writer's alone. A Client's, a
 * Crafter's and an Observer's are theirs alone: nobody else changes or
 * removes one. Staff with no role on the project write nothing ("staff
 * join the project to write there").
 *
 * How a letter is known to be its writer's alone (`isWritersAlone`):
 * - a Client's: it came from the clients' house or, for a draft, the
 *   person it is from is in that house now;
 * - a Crafter's or an Observer's: `writers_own` on the letter. It can't
 *   be read off the houses: theirs come from the guides' house, as a
 *   Guide's do.
 * `writers_own` is written when anyone but a Guide starts a letter, a
 * Client included, so it stays theirs if they change group; and at its
 * first send by anyone but a Guide, for one that hadn't it.
 * Both say who they are from (`from_human_id`) from the start. A draft
 * whose writer has left the project is a Guide's to write, so it isn't
 * stuck; a sent one stays as it was sent. A Guide who becomes
 * a Crafter or an Observer goes on writing the drafts that say they are
 * from them, which the other Guides may write too until it is sent.
 *
 * Where each may send one (`houseAtStart`, `houseAtSend`): a Guide
 * anywhere they are offered; a Crafter or an Observer to the team or to
 * everyone; a Client to everyone, with nothing to pick ("A clients letter
 * goes to everyone, including other clients", 2027-01-01). A Client's
 * letter sent before that day went to the team and stays there, sent
 * again or not; one not yet sent goes to everyone, whatever its draft
 * says (`letterGoesTo`).
 *
 * Plain module, pure: the tests read every branch without a database.
 * Who is in a house on a given project is `letterHouses.server.ts`.
 */

import { groupOf } from "./features";

export const HOUSES = ["guides", "clients"] as const;
export type House = (typeof HOUSES)[number];

export function isHouse(value: unknown): value is House {
  return typeof value === "string" && (HOUSES as readonly string[]).includes(value);
}

/**
 * Any house a letter can go to or come from (2026-12-14: "a house is a
 * project, an org or a team within an org"), as stored in `from_house`
 * and `to_house`:
 * - `guides` / `clients`: a side of the letter's OWN project, as every
 *   letter before this was addressed, so nothing stored has to change;
 * - `project:<folderId>`: everyone on a named project, both sides
 *   (2026-12-15);
 * - `project:<folderId>:guides|clients`: a side of a named project (a
 *   letter from an Organization to one of its projects);
 * - `org:<orgId>`: an Organization's Guides ("the whole org");
 * - `team:<orgId>:<teamId>`: one team inside it (`OrganizationTeam`).
 * Who is in one is `letterPlaces.server.ts`'s `isInHouse`.
 */
export type HouseKey = House | `project:${string}` | `org:${string}` | `team:${string}`;

export type HouseAddress =
  | { kind: "side"; side: House }
  /** `side` null: the whole project, both sides. */
  | { kind: "project"; projectId: string; side: House | null }
  | { kind: "org"; orgId: string }
  | { kind: "team"; orgId: string; teamId: string };

export function orgHouseKey(orgId: string): HouseKey {
  return `org:${orgId}`;
}
export function teamHouseKey(orgId: string, teamId: string): HouseKey {
  return `team:${orgId}:${teamId}`;
}
/** A project's side, or with no side the whole project. */
export function projectHouseKey(projectId: string, side?: House | null): HouseKey {
  return side ? `project:${projectId}:${side}` : `project:${projectId}`;
}

/** A stored house read back, or null for anything that isn't one. */
export function parseHouseKey(value: unknown): HouseAddress | null {
  if (typeof value !== "string") return null;
  if (isHouse(value)) return { kind: "side", side: value };
  const [kind, a, b, ...rest] = value.split(":");
  if (rest.length > 0 || !a) return null;
  if (kind === "org" && b === undefined) return { kind: "org", orgId: a };
  if (kind === "team" && b) return { kind: "team", orgId: a, teamId: b };
  if (kind === "project" && b === undefined) return { kind: "project", projectId: a, side: null };
  if (kind === "project" && isHouse(b)) return { kind: "project", projectId: a, side: b };
  return null;
}

export function isHouseKey(value: unknown): value is HouseKey {
  return parseHouseKey(value) !== null;
}

/** A team's letter is for the team (2026-12-14: "if we specify a team we
 * only show it to those people on the team"): the house it came from
 * isn't shown it, only its sender. */
export function isTeamHouseKey(key: string | null | undefined): boolean {
  return parseHouseKey(key)?.kind === "team";
}

/** A house as a person reads it. The two sides of a project read as they
 * always have; any other house reads by the name the server looked up
 * for it (`houseNames`), else a plain word for its kind. */
export function houseLabel(key: string | null | undefined, names: Readonly<Record<string, string>> = {}): string {
  const address = parseHouseKey(key);
  if (!address || !key) return "";
  if (names[key]) return names[key];
  if (address.kind === "side") return HOUSE_LABEL[address.side];
  if (address.kind === "org") return "the org";
  if (address.kind === "team") return "a team";
  if (!address.side) return "a project";
  return address.side === "clients" ? "a project's clients" : "a project's team";
}

/** The house a stored role name puts someone in, or null for a name
 * nobody knows. Through `groupOf`, so an old "Owner" reads as a Guide. */
export function houseOf(roleName: string | null | undefined): House | null {
  const group = roleName ? groupOf(roleName) : null;
  if (!group) return null;
  return group === "Client" ? "clients" : "guides";
}

/** The three fields as stored. */
export type LetterHouseFields = {
  from_human_id?: string | null;
  from_house?: string | null;
  to_house?: string | null;
  /** Started, or first sent, by anyone but a Guide: its writer's alone. */
  writers_own?: boolean | null;
};

export type LetterHouses = { fromHumanId: string; fromHouse: HouseKey; toHouse: HouseKey };

/** A letter's houses, or null for one that has none (sent before houses,
 * or not sent). All three or nothing: a record with only some is read as
 * houseless, so a half-written one can never refuse or flag anybody. */
export function housesOf(file: LetterHouseFields): LetterHouses | null {
  if (!file.from_human_id || !isHouseKey(file.from_house) || !isHouseKey(file.to_house)) return null;
  return { fromHumanId: file.from_human_id, fromHouse: file.from_house, toHouse: file.to_house };
}

/** Where a letter is going: its house once sent, else the house its
 * draft was addressed to when it was started, else null (an upload, a
 * reply, a draft from before letters were addressed). */
export function addressedTo(file: LetterHouseFields): HouseKey | null {
  return housesOf(file)?.toHouse ?? (isHouseKey(file.to_house) ? file.to_house : null);
}

/** Where a letter on a project is going, as `addressedTo` says it, except
 * that a Client's goes to everyone until it is sent (Austin, 2027-01-01),
 * whatever a draft started before that day was addressed to. */
export function letterGoesTo(file: LetterHouseFields, projectId: string, members: readonly { human: string; house: House | null }[]): HouseKey | null {
  if (!housesOf(file) && isClientsLetter(file, members)) return projectHouseKey(projectId);
  return addressedTo(file);
}

/** Where a new letter is going, picked on the form that starts it. A
 * Client's goes to everyone on the project, whatever the form says. A
 * Crafter or an Observer picks the team or everyone, and there is no
 * default. A guide, on a project with clients, says which house, and
 * there is no default; with no clients there is nothing to pick and it
 * is the guides'. */
export function houseAtStart(input: {
  writer: LetterWriterKind;
  projectId: string;
  projectHasClients: boolean;
  asked?: unknown;
  others?: readonly string[];
}): { ok: true; toHouse: HouseKey } | ({ ok: false } & HouseRefusal) {
  const everyone = projectHouseKey(input.projectId);
  if (input.writer === "client") return { ok: true, toHouse: everyone };
  if (input.writer === "crew") {
    const toHouse = [everyone, "guides" as const].find((house) => house === input.asked);
    return toHouse ? { ok: true, toHouse } : { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  }
  // A house beyond the project (its Organization, a team in it): only one
  // the form was offered (`others`, worked out on the server).
  if (typeof input.asked === "string" && !isHouse(input.asked) && input.others?.includes(input.asked) && isHouseKey(input.asked)) return { ok: true, toHouse: input.asked };
  if (!input.projectHasClients) return { ok: true, toHouse: "guides" };
  if (!isHouse(input.asked)) return { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  return { ok: true, toHouse: input.asked };
}

/** The houses a viewer is in, beyond their side of the project they're
 * on: the same side named absolutely, the Organization and its teams
 * (`viewerHouseKeys`, server-side). And who they are, since a letter's
 * sender is always shown it. */
export type HouseViewer = { humanId?: string | null; keys?: ReadonlySet<string> };

/** Whether someone in `viewerHouse` (and any `viewer.keys`) is shown this
 * letter at all. A houseless letter shows to everyone, as before. A
 * housed one shows to its sender, to the house it went to, and to the
 * house it came from unless it went to a team (`isTeamHouseKey`). */
export function houseMayOpen(file: LetterHouseFields, viewerHouse: HouseKey | null, viewer: HouseViewer = {}): boolean {
  const houses = housesOf(file);
  if (!houses) return true;
  if (viewer.humanId && houses.fromHumanId === viewer.humanId) return true;
  const inHouse = (key: string) => key === viewerHouse || !!viewer.keys?.has(key);
  if (inHouse(houses.toHouse)) return true;
  if (isTeamHouseKey(houses.toHouse)) return false;
  return inHouse(houses.fromHouse);
}

/** Whether someone may talk a letter through on its page (Austin,
 * 2026-11-06: "an option to talk through the letter while you are
 * viewing it"): anyone the letter is shown to, once it is sent. Both
 * houses of a letter between them, so a writer may reflect on their own
 * side's letter; a letter with no house, anyone on the project. The
 * caller has already found the viewer on the project. */
export function mayReflect(file: LetterHouseFields, viewerHouse: House | null, sent: boolean, viewer: HouseViewer = {}): boolean {
  return sent && !!viewerHouse && houseMayOpen(file, viewerHouse, viewer);
}

/** Someone looking at a letter, as the write rules see them: who, which
 * house, and whether they guide the project (`ResolvedProjectRole.guiding`,
 * a Guide there). Staff with no role on the project have no house and
 * do not guide: they write nothing here. */
export type LetterViewer = { humanId: string; house: House | null; guiding: boolean; keys?: ReadonlySet<string> };

/** Whether a letter is a client's: it came from the clients' house once
 * sent, or its draft is from someone in that house now. */
export function isClientsLetter(file: LetterHouseFields, members: readonly { human: string; house: House | null }[]): boolean {
  if (file.from_house === "clients") return true;
  if (!file.from_human_id) return false;
  return members.some((m) => m.human === file.from_human_id && m.house === "clients");
}

/** Whether a letter is its writer's alone: a Client's, or a Crafter's or
 * an Observer's (`writers_own`). A draft of either whose writer is no
 * longer on the project is not, so a Guide can pick it up. */
export function isWritersAlone(file: LetterHouseFields, members: readonly { human: string; house: House | null }[]): boolean {
  if (isClientsLetter(file, members)) return true;
  if (!file.writers_own || !file.from_human_id) return false;
  return housesOf(file) !== null || members.some((m) => m.human === file.from_human_id);
}

/** Who someone is as a letter's writer: a Guide; `crew`, a Crafter or an
 * Observer; a Client. Null for anyone with no role on the project, who
 * writes nothing. */
export type LetterWriterKind = "guide" | "crew" | "client";
export function letterWriterKind(viewer: Pick<LetterViewer, "house" | "guiding">): LetterWriterKind | null {
  if (viewer.house === "clients") return "client";
  if (viewer.guiding) return "guide";
  return viewer.house === "guides" ? "crew" : null;
}

/** Whether `viewer` may write this letter: its words, its talk-through
 * and outline, its pictures and recording, its send, and its delete
 * while a draft. See the header. */
export function mayWriteLetter(viewer: LetterViewer, file: LetterHouseFields, members: readonly { human: string; house: House | null }[]): boolean {
  const mine = !!file.from_human_id && file.from_human_id === viewer.humanId;
  switch (letterWriterKind(viewer)) {
    case "client":
      return mine;
    case "crew":
      // Or one not sent yet that says it is from them: started as a Guide
      // or a Client, whose group changed since.
      return mine && (!!file.writers_own || !housesOf(file));
    case "guide":
      // A Crafter who became a Guide still has the letters they wrote.
      return !isWritersAlone(file, members) || (mine && !!file.writers_own);
    default:
      return false;
  }
}

/** Whether `viewer` may start a letter on the project: everyone with a
 * group there (Austin, 2027-01-01). Staff with no role start none. */
export function mayStartLetter(viewer: Pick<LetterViewer, "house" | "guiding">): boolean {
  return letterWriterKind(viewer) !== null;
}

/** A tab row as the desk filter reads it (`LetterRow` has all of it). */
export type DeskRowFields = {
  sentDate: string | null;
  houses: LetterHouses | null;
  fromHumanId: string | null;
  toHouse: HouseKey | null;
  /** `writers_own`, as stored. */
  writersOwn?: boolean;
  editedSinceSent: boolean;
  purpose: string | null;
};

/** The desk's rows for one viewer (Austin, 2026-11-05: "The desk holds
 * what you are writing, what your house has sent and what your house has
 * received"; a client's desk is "the same place with less on it"):
 * - a draft shows to whoever may write it, and to the rest of the guides'
 *   house as it always did; one that is its writer's alone (a Client's, a
 *   Crafter's, an Observer's) shows to that person and nobody else. With
 *   `ownDrafts` (a No.3 project's desk, Austin 2027-01-01: hidden, not
 *   locked) every draft shows to its own writer alone, and one nobody on
 *   the project is writing to whoever may take it up;
 * - a sent letter shows to both of its houses (`houseMayOpen`), and a
 *   letter with no house to everyone, as before;
 * - each row says whether the viewer may write it (`writes`: Edit,
 *   Delete, the preview link), and "edited since sent" is told to a
 *   letter's writers only, since a client's unsent edits are theirs
 *   alone;
 * - a client is told no purpose line: it is the guide's own line, kept
 *   off the letter's page on purpose, and a client's letters have none.
 * - a draft says where it will go (`letterGoesTo`), which for a Client's
 *   is everyone.
 * Pure. */
export function deskRows<R extends DeskRowFields>(rows: readonly R[], viewer: LetterViewer, members: readonly { human: string; house: House | null }[], desk: { projectId: string; ownDrafts?: boolean }): (R & { writes: boolean })[] {
  const asClient = viewer.house === "clients";
  const out: (R & { writes: boolean })[] = [];
  for (const row of rows) {
    const fields: LetterHouseFields = { from_human_id: row.fromHumanId, from_house: row.houses?.fromHouse ?? null, to_house: row.houses?.toHouse ?? row.toHouse, writers_own: row.writersOwn };
    const writes = mayWriteLetter(viewer, fields, members);
    const draftShown = () => {
      if (desk.ownDrafts) return writes && (row.fromHumanId === viewer.humanId || !members.some((m) => m.human === row.fromHumanId));
      return writes || (!asClient && !isWritersAlone(fields, members));
    };
    const shown = row.sentDate ? houseMayOpen(fields, viewer.house, { humanId: viewer.humanId, keys: viewer.keys }) : draftShown();
    if (!shown) continue;
    out.push({ ...row, writes, toHouse: row.sentDate ? row.toHouse : letterGoesTo(fields, desk.projectId, members), editedSinceSent: writes && row.editedSinceSent, purpose: asClient ? null : row.purpose });
  }
  return out;
}

/** Whether the letter is in this person's mailbox: sent to their house by
 * someone other than them. A houseless letter is in every mailbox, the
 * way it was on every tile. The caller passes sent letters only. */
export function inMailbox(file: LetterHouseFields, viewer: { humanId: string; house: House | null; keys?: ReadonlySet<string> }): boolean {
  return housesInMailbox(housesOf(file), viewer);
}

/** `inMailbox`, for a caller that has already read the houses. `keys` are
 * the viewer's other houses (the Organization, its teams). */
export function housesInMailbox(houses: LetterHouses | null, viewer: { humanId: string; house: House | null; keys?: ReadonlySet<string> }): boolean {
  if (!houses) return true;
  const inTo = (!!viewer.house && houses.toHouse === viewer.house) || !!viewer.keys?.has(houses.toHouse);
  return inTo && houses.fromHumanId !== viewer.humanId;
}

/** Everyone on a project with the house they are in, from the project's
 * list and the Guides of the Organization that owns it. The precedence is
 * `getProjectRole`'s: a person's entry on the list decides when its role
 * is a group anyone knows (so an org Guide the list names a Client is in
 * the clients' house); an org Guide the list says nothing usable about
 * is in the guides' house. Pure. */
export function houseMembersFrom(sharing: readonly { human: string; role: string }[], orgGuideIds: readonly string[]): { human: string; house: House }[] {
  const houses = new Map<string, House | null>();
  for (const entry of sharing) {
    if (!houses.has(entry.human)) houses.set(entry.human, houseOf(entry.role));
  }
  for (const id of orgGuideIds) {
    if (!houses.get(id)) houses.set(id, "guides");
  }
  return [...houses.entries()].flatMap(([human, house]) => (house ? [{ human, house }] : []));
}

/** Whether the project has a clients' house to write to: what decides
 * whether a guide is asked who a letter is for. */
export function projectHasClients(members: readonly { house: House | null }[]): boolean {
  return members.some((m) => m.house === "clients");
}

/** Whose flag goes up when a letter is sent to `toHouse`: everyone in
 * that house now, except the person sending and the person it is from
 * (a letter is never in its writer's own mailbox). Decided at the send,
 * which is how "only mail that arrives after you join" holds with no
 * join date kept: someone who joins later was never on this list. */
export function flagRecipients(members: readonly { human: string; house: HouseKey | null }[], toHouse: HouseKey, except: readonly string[]): string[] {
  return [...new Set(members.filter((m) => m.house === toHouse && !except.includes(m.human)).map((m) => m.human))];
}

export type HouseRefusal = { status: 400; error: string };

/** Where a letter goes at Send. In order:
 * - a letter that has a house keeps it, whoever sends it again and
 *   whatever they ask for;
 * - a client's letter goes to everyone on the project, always;
 * - a draft addressed when it was started goes where it was addressed;
 * - any other goes to the guides when the project has no clients;
 * - otherwise (an upload, or a draft from before letters were addressed
 *   at the start) the guide says which at Send, and there is no default.
 *   A Crafter or an Observer can't say the clients: that is not one of
 *   their two (`letterAddressChoices` offers them).
 * Writing back to a letter is none of these: it is a new letter, started
 * and addressed like any other (Austin, 2026-11-05). */
export function houseAtSend(input: {
  current: LetterHouseFields;
  writer: LetterWriterKind;
  projectId: string;
  projectHasClients: boolean;
  asked?: unknown;
}): { ok: true; toHouse: HouseKey } | ({ ok: false } & HouseRefusal) {
  const kept = housesOf(input.current);
  if (kept) return { ok: true, toHouse: kept.toHouse };
  if (input.writer === "client") return { ok: true, toHouse: projectHouseKey(input.projectId) };
  const addressed = addressedTo(input.current);
  // A Crafter's or an Observer's two, for a draft addressed elsewhere when
  // its writer was a Guide.
  const decided = input.writer === "crew" && addressed !== "guides" && addressed !== projectHouseKey(input.projectId) ? null : addressed;
  if (decided) return { ok: true, toHouse: decided };
  if (!input.projectHasClients) return { ok: true, toHouse: "guides" };
  if (!isHouse(input.asked) || (input.writer === "crew" && input.asked === "clients")) return { ok: false, status: 400, error: HOUSE_NOT_CHOSEN };
  return { ok: true, toHouse: input.asked };
}

/** Whether Send has to ask: a guide, a project with clients, and a letter
 * that has no house and was not addressed when it was started. */
export function sendAsksForHouse(input: { current: LetterHouseFields; projectHasClients: boolean }): boolean {
  if (addressedTo(input.current)) return false;
  return input.projectHasClients;
}

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const HOUSE_NOT_CHOSEN = "Pick who this letter is for first.";
// The guides' house reads as "the team": it is the Guides with the
// Crafters and Observers (Austin, 2026-11-05).
export const HOUSE_LABEL: Record<House, string> = { guides: "the team", clients: "the clients" };
