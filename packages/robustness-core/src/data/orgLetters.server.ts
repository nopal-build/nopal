/**
 * The Organization's Letters section, at the top of the Org page
 * (2026-12-14): the letters that went to the Organization or a team in it
 * from anywhere (a project's Guide writing to Leadership, say), the
 * letters the Organization sent, and the viewer's own drafts there (the
 * page lists the sent ones and keeps drafts behind "My drafts",
 * 2026-12-15, with a filter by the teams the viewer is on). Each
 * shown only to whom `houseMayOpen` shows it, and each saying whether the
 * viewer's flag is still up for it (unread).
 *
 * What is decided here: which rows the viewer gets, and nothing that
 * isn't theirs to see leaves the server (a draft is its writer's alone; a
 * team's letter is the team's and its sender's).
 */

import { firstName } from "./humanNames";
import { getHumansById } from "./humans.server";
import { flaggedAmong } from "./letterFlags.server";
import { houseLabel, houseMayOpen, orgHouseKey, teamHouseKey } from "./letterHouses";
import { findOrgLettersFolder, houseNames, orgHouseKeysFor } from "./letterHouses.server";
import { letterPublicPath, listLettersAddressedTo, listLettersInFolder, type LetterRow } from "./letters.server";
import { getOrganization, liveTeams } from "./organizations.server";

/** One letter in the section, as the page draws it. */
export type OrgLetterLine = {
  fileId: string;
  title: string;
  /** Where the paper opens: the letter's page once sent, its desk while a draft. */
  href: string;
  draft: boolean;
  /** The sender's day of the last send; null for a draft. */
  sentDate: string | null;
  updated: boolean;
  /** Who it is from, by first name; null for a draft. */
  from: string | null;
  own: boolean;
  /** Where it went (or is going), as a person reads it. */
  to: string | null;
  /** The project it was written in, for a letter that came from one. */
  fromProject: string | null;
  /** The viewer's flag is up for it: sent to their house and not yet opened. */
  unread: boolean;
  /** Its two houses, for the page's filter by team. */
  toHouse: string | null;
  fromHouse: string | null;
  /** When the file last changed: what a draft is ordered and dated by. */
  updatedAt: string;
};

/** The houses the section's filter offers: each team of the
 * Organization's that the viewer is on, by the team's own name
 * ("Leadership"; 2026-12-16: the Org page is already the Organization's,
 * so "Nopal → Leadership" said the org twice). Empty for someone on no
 * team, who gets no filter. */
export async function orgLetterFilters(orgId: string, humanId: string): Promise<{ key: string; label: string }[]> {
  const keys = [...(await orgHouseKeysFor(orgId, humanId))].filter((k) => k.startsWith("team:"));
  // Only teams that haven't been deleted.
  const live = new Map<string, string>(liveTeams(await getOrganization(orgId)).map((t) => [teamHouseKey(orgId, t.id), t.name]));
  return keys.filter((k) => live.has(k)).map((key) => ({ key, label: live.get(key)! }));
}

/** The section's letters for one viewer, drafts first, then newest send. */
export async function orgLettersFor(orgId: string, humanId: string, deskPath: (fileId: string) => string): Promise<OrgLetterLine[]> {
  const org = await getOrganization(orgId);
  const keys = await orgHouseKeysFor(orgId, humanId);
  const folder = await findOrgLettersFolder(orgId);
  const own = folder ? await listLettersInFolder(folder) : [];
  const arrived = await listLettersAddressedTo([orgHouseKey(orgId), ...(org?.teams ?? []).map((t) => teamHouseKey(orgId, t.id))]);
  const fromProject = new Map(arrived.flatMap((a) => (a.place.kind === "project" ? [[a.row.fileId, a.place.project.name] as const] : [])));

  const rows = new Map<string, LetterRow>();
  for (const r of [...own, ...arrived.map((a) => a.row)]) rows.set(r.fileId, r);
  const shown = [...rows.values()].filter((r) => {
    // A draft of the Organization's is its writer's alone.
    if (!r.sentDate) return !fromProject.has(r.fileId) && r.fromHumanId === humanId;
    const fields = { from_human_id: r.houses?.fromHumanId, from_house: r.houses?.fromHouse, to_house: r.houses?.toHouse ?? r.toHouse };
    // A letter with no house here is one sent before houses: none of these are.
    return !!r.houses && houseMayOpen(fields, null, { humanId, keys });
  });

  const fromIds = [...new Set(shown.flatMap((r) => (r.houses ? [r.houses.fromHumanId] : [])))];
  const names = new Map((await getHumansById(fromIds)).map((h) => [h._id, firstName(h)]));
  const labels = await houseNames(shown.map((r) => r.houses?.toHouse ?? r.toHouse));
  const flagged = await flaggedAmong(humanId, shown.map((r) => r.fileId));

  return shown
    .map((r) => ({
      fileId: r.fileId,
      title: r.title,
      href: r.sentDate ? letterPublicPath(r.fileId) : deskPath(r.fileId),
      draft: !r.sentDate,
      sentDate: r.sentDate,
      updated: r.sentCount > 1,
      from: r.houses ? (r.houses.fromHumanId === humanId ? "you" : (names.get(r.houses.fromHumanId) ?? null)) : null,
      own: !!r.houses && r.houses.fromHumanId === humanId,
      to: houseLabel(r.houses?.toHouse ?? r.toHouse, labels) || null,
      fromProject: fromProject.get(r.fileId) ?? null,
      unread: flagged.has(r.fileId),
      toHouse: r.houses?.toHouse ?? r.toHouse ?? null,
      fromHouse: r.houses?.fromHouse ?? null,
      updatedAt: r.updatedAt,
    }))
    .sort((a, b) => Number(b.draft) - Number(a.draft) || (b.sentDate ?? "").localeCompare(a.sentDate ?? ""));
}
