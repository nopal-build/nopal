/**
 * Who is in which house (`letterHouses.ts` has the rule and every pure
 * branch). Read from what already says who a person is: a project's
 * `sharing` list with its creator (`getProjectSharing`), the Guides of the
 * Organization that owns it, and that Organization's teams. Nothing about
 * people is stored for letters.
 *
 * Where a letter lives (2026-12-14: letters go "to and from any house to
 * any house"; a house is a project's side, an Organization, or a team in
 * one): a letter is a markdown file in a Letters folder, and that folder
 * is either a project's (as every letter was before this) or its
 * Organization's own, `org/Letters/` under the Organization's Vault Root
 * (`letterPlace`). Where it lives decides who may write it and which
 * project's record its consequences land on; where it goes is its
 * `to_house`, any house.
 */

import { addressedTo, houseMayOpen, houseMembersFrom, houseOf, housesOf, orgHouseKey, parseHouseKey, projectHouseKey, teamHouseKey, type House, type HouseKey, type LetterHouseFields } from "./letterHouses";
import { isStaff, type Human } from "./humans.server";
import { getOrganization, getOrganizationMembers, liveTeams, NOPAL_ORGANIZATION_ID } from "./organizations.server";
import { findOwningProjectFolder, getProjectRole, getProjectSharing, isProjectFolder, type ResolvedProjectRole } from "./projectSharing.server";
import { getProjectStatus } from "./projectStatus.server";
import { GUIDING_ROLE } from "./sharingRoles.server";
import { createVaultFolder, getFolderById, getOrgRootFolder, listFolderChildren, systemVaultFolderKey } from "./vault.server";
import { query, formatRecord } from "./generic.server";
import { isLettersFolderType, isWebsiteFolder } from "./vaultFolderTypes";
import type { FileRef, VaultFolder } from "./vault.types";

/** Everyone on the project, each with their house. */
export async function houseMembers(project: VaultFolder): Promise<{ human: string; house: House }[]> {
  const sharing = await getProjectSharing(project);
  const orgGuides = project.organization_id ? await organizationGuideIds(project.organization_id) : [];
  return houseMembersFrom(sharing, orgGuides);
}

/** The house of someone whose role on the project is already in hand.
 * Staff with no role read as the guides' house (they manage letters
 * there: the link, Upload, Replace) and hold no mailbox, since the
 * project's page isn't theirs to open; writing takes a role
 * (`mayWriteLetter`). */
export function houseOfActor(actor: Pick<Human, "role"> | { role?: string | null } | null | undefined, role: Pick<ResolvedProjectRole, "role"> | null | undefined): House | null {
  return houseOf(role?.role) ?? (isStaff(actor) ? "guides" : null);
}

// ─── Where a letter lives ───────────────────────────────────────────────

export type LetterPlace =
  | { kind: "project"; folder: VaultFolder; project: VaultFolder; orgId: string }
  | { kind: "org"; folder: VaultFolder; orgId: string };

export const ORG_LETTERS_FOLDER_NAME = "Letters";

function isLettersRoot(folder: Pick<VaultFolder, "folder_type" | "is_folder_type_root"> | null | undefined): folder is VaultFolder {
  return !!folder && isLettersFolderType(folder.folder_type) && !!folder.is_folder_type_root;
}

/** The Letters folder a file is in, and whose it is: a project's or an
 * Organization's. Null for any other file. */
export async function letterPlace(file: Pick<FileRef, "folder_id">): Promise<LetterPlace | null> {
  if (!file.folder_id) return null;
  const folder = await getFolderById(file.folder_id);
  if (!isLettersRoot(folder)) return null;
  if (folder.vault_root_key === "org") return folder.organization_id ? { kind: "org", folder, orgId: folder.organization_id } : null;
  const project = await findOwningProjectFolder(folder);
  return project ? { kind: "project", folder, project, orgId: project.organization_id || NOPAL_ORGANIZATION_ID } : null;
}

/** A place that is closed to everyone: a trashed project. */
export function placeIsClosed(place: LetterPlace): boolean {
  return place.kind === "project" && getProjectStatus(place.project) === "trashed";
}

/** The Organization's Letters folder, or null before its first letter. */
export async function findOrgLettersFolder(orgId: string): Promise<VaultFolder | null> {
  const root = await getOrgRootFolder(orgId);
  if (!root) return null;
  const { folders } = await listFolderChildren(root.human_id, root._id);
  return folders.filter(isLettersRoot).sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null;
}

/** The Organization's Letters folder, made on its first letter, with its
 * `org/` root if there is none yet (owned by whoever started the letter,
 * as the "Ensure Org Kanban Board" script owns it by whoever runs it;
 * nobody's access hangs on that ownership). Deterministic id, as a
 * project's Letters folder is made, so a race makes one folder. */
export async function ensureOrgLettersFolder(orgId: string, actorHumanId: string): Promise<VaultFolder> {
  const existing = await findOrgLettersFolder(orgId);
  if (existing) return existing;
  const root =
    (await getOrgRootFolder(orgId)) ??
    (await createVaultFolder({ human_id: actorHumanId, name: "org", parent_folder_id: null, vault_root_key: "org", organization_id: orgId }));
  if (!root) throw new Error("Could not create the Organization's org/ folder");
  const created = await createVaultFolder({
    human_id: root.human_id,
    name: ORG_LETTERS_FOLDER_NAME,
    parent_folder_id: root._id,
    folder_type: "letters",
    organization_id: orgId,
    id: systemVaultFolderKey(root.human_id, ORG_LETTERS_FOLDER_NAME, root._id),
  });
  if (created) return created;
  const again = await findOrgLettersFolder(orgId);
  if (!again) throw new Error("Could not create the Organization's Letters folder");
  return again;
}

// ─── Who is in a house ──────────────────────────────────────────────────

/** An Organization's Guides: "the whole org" (2026-12-14: Guides and the
 * org's owner; an owner is a Guide here, there is no separate role).
 * Clients and potential clients are not in it. */
export async function organizationGuideIds(orgId: string): Promise<string[]> {
  return (await getOrganizationMembers(orgId)).filter((m) => m.role === GUIDING_ROLE).map((m) => m.human_id);
}

/** Everyone in a house now. A side of the letter's own project needs the
 * place; every other house names what it is. A house that no longer
 * exists (a deleted team, a project gone) has nobody in it. Only Guides
 * are on a team, so someone no longer a Guide drops off it here too. */
export async function houseMemberIds(key: string, place: LetterPlace | null): Promise<string[]> {
  const address = parseHouseKey(key);
  if (!address) return [];
  if (address.kind === "side") {
    if (place?.kind !== "project") return [];
    return (await houseMembers(place.project)).filter((m) => m.house === address.side).map((m) => m.human);
  }
  if (address.kind === "project") {
    const project = await getFolderById(address.projectId);
    if (!project || !(await isProjectFolder(project))) return [];
    // No side: everyone on the project.
    return (await houseMembers(project)).filter((m) => !address.side || m.house === address.side).map((m) => m.human);
  }
  const guides = await organizationGuideIds(address.orgId);
  if (address.kind === "org") return guides;
  const team = (await getOrganization(address.orgId))?.teams?.find((t) => t.id === address.teamId);
  return team ? team.humanIds.filter((id) => guides.includes(id)) : [];
}

/** The houses among a letter's two that `humanId` is in. What the pure
 * rules (`houseMayOpen`, `housesInMailbox`) are handed as the viewer's
 * `keys`, so a letter between any two houses is read the same way. */
export async function letterKeysFor(file: LetterHouseFields, place: LetterPlace | null, humanId: string): Promise<Set<string>> {
  const keys = new Set<string>();
  const houses = housesOf(file);
  const candidates = [...new Set([houses?.fromHouse, houses?.toHouse ?? addressedTo(file)].filter((k): k is HouseKey => !!k))];
  for (const key of candidates) {
    if ((await houseMemberIds(key, place)).includes(humanId)) keys.add(key);
  }
  return keys;
}

/** Whether a sent letter is shown to `humanId` (`houseMayOpen` with their
 * houses among the letter's two). A letter with no house reads as it
 * always did: to anyone on its project, or to the Organization's Guides
 * for one that lives with an Organization. */
export async function mayOpenSentLetter(file: FileRef, place: LetterPlace, humanId: string): Promise<boolean> {
  if (place.kind === "org") {
    if (!housesOf(file)) return (await organizationGuideIds(place.orgId)).includes(humanId);
    return houseMayOpen(file, null, { humanId, keys: await letterKeysFor(file, place, humanId) });
  }
  // A project's letter: the viewer's side of it from their role, as
  // always (no read of the project's whole list), and only the houses
  // beyond its two sides looked up.
  const role = await getProjectRole(place.project, humanId);
  if (!housesOf(file)) return !!role;
  return houseMayOpen(file, houseOf(role?.role), { humanId, keys: await letterKeysFor(file, null, humanId) });
}

/** Who writes an Organization's letter: the Guide who started it, and
 * nobody else (it says so from the start, `from_human_id`), while they
 * are still one of its Guides. */
export async function mayWriteOrgLetter(file: Pick<FileRef, "from_human_id">, orgId: string, humanId: string): Promise<boolean> {
  return !!file.from_human_id && file.from_human_id === humanId && (await organizationGuideIds(orgId)).includes(humanId);
}

/** The Organization-wide houses someone is in: the org (a Guide) and each
 * of its teams they're on. Their side of a project is added by the
 * caller that knows it. */
export async function orgHouseKeysFor(orgId: string, humanId: string): Promise<Set<string>> {
  const keys = new Set<string>();
  if (!(await organizationGuideIds(orgId)).includes(humanId)) return keys;
  keys.add(orgHouseKey(orgId));
  for (const team of (await getOrganization(orgId))?.teams ?? []) {
    if (team.humanIds.includes(humanId)) keys.add(teamHouseKey(orgId, team.id));
  }
  return keys;
}

/** The houses a project viewer is in for that project's desk and
 * mailbox: their side named absolutely too (a letter an Organization sent
 * to the project names it that way), and the Organization's houses. */
export async function projectViewerKeys(project: VaultFolder, humanId: string, side: House | null): Promise<Set<string>> {
  const keys = await orgHouseKeysFor(project.organization_id || NOPAL_ORGANIZATION_ID, humanId);
  if (side) {
    keys.add(projectHouseKey(project._id, side));
    // And the whole project, which everyone on it is in.
    keys.add(projectHouseKey(project._id));
  }
  return keys;
}

// ─── Names, and what a writer may address ───────────────────────────────

/** How a team reads wherever a house is named (2026-12-15): its
 * Organization, an arrow, the team ("Nopal → Leadership"). The whole
 * Organization reads as its name alone ("Nopal"). */
export function teamLabel(orgName: string, teamName: string): string {
  return `${orgName} → ${teamName}`;
}

/** How a project reads wherever a house is named (2026-12-15), the way a
 * team does: the project alone for everyone on it, and with an arrow for
 * a side ("Crouch Casita → Clients", "Crouch Casita → Team"). */
export function projectLabel(projectName: string, side: House | null): string {
  if (!side) return projectName;
  return `${projectName} → ${side === "clients" ? "Clients" : "Team"}`;
}

/** The three ways to address a project (2026-12-15): the whole project,
 * then each side, the clients only when it has some. `keyFor` names each
 * as the caller stores it (a project's own letters keep "clients"/"guides"
 * for its sides). */
export function projectChoices(projectName: string, hasClients: boolean, keyFor: (side: House | null) => string): HouseChoice[] {
  return [
    { key: keyFor(null), label: projectLabel(projectName, null), group: "project" },
    ...(hasClients ? [{ key: keyFor("clients"), label: projectLabel(projectName, "clients"), group: "side" as const }] : []),
    { key: keyFor("guides"), label: projectLabel(projectName, "guides"), group: "side" },
  ];
}

/** How a letter's team reads when the team isn't on the record at all
 * (removed outright before teams were kept when deleted). */
export const TEAM_GONE = "a team that's gone";

/** Whether the house a letter names is still on the record. A side of
 * the letter's own project always is; a deleted team still is (it is
 * kept, `OrganizationTeam.deletedAt`). False for a team removed outright,
 * an Organization or a project that no longer exists: a letter addressed
 * there reaches nobody but its sender. */
export async function houseExists(key: string): Promise<boolean> {
  const address = parseHouseKey(key);
  if (!address) return false;
  if (address.kind === "side") return true;
  if (address.kind === "project") return !!(await getFolderById(address.projectId));
  const org = await getOrganization(address.orgId);
  if (!org) return false;
  return address.kind === "org" || !!org.teams?.some((t) => t.id === address.teamId);
}

/** The Organization's projects: direct children of a `projects` root that
 * belong to it, not websites, not trashed. By name. */
export async function listOrganizationProjects(orgId: string): Promise<VaultFolder[]> {
  const result = await query<[VaultFolder[]]>(
    `SELECT * FROM vault_folders WHERE vault_root_key = "projects" AND organization_id = $orgId ORDER BY name ASC`,
    { orgId },
  );
  const folders = (result?.[0] ?? []).map(formatRecord);
  const ids = new Set(folders.map((f) => f._id));
  const candidates = folders.filter((f) => !!f.parent_folder_id && !ids.has(f.parent_folder_id) && !isWebsiteFolder(f));
  const projects: VaultFolder[] = [];
  for (const f of candidates) if ((await isProjectFolder(f)) && getProjectStatus(f) !== "trashed") projects.push(f);
  return projects;
}

/** How each house reads in a sentence ("Send to Leadership", "From Gerald,
 * to Nopal"). The two sides of the letter's own project aren't here:
 * `houseLabel` already says them ("the team", "the clients"). */
export async function houseNames(keys: Iterable<string | null | undefined>): Promise<Record<string, string>> {
  const names: Record<string, string> = {};
  const orgs = new Map<string, Awaited<ReturnType<typeof getOrganization>>>();
  const orgOf = async (id: string) => {
    if (!orgs.has(id)) orgs.set(id, await getOrganization(id));
    return orgs.get(id);
  };
  for (const key of new Set(keys)) {
    const address = parseHouseKey(key);
    if (!key || !address || address.kind === "side") continue;
    if (address.kind === "org") names[key] = (await orgOf(address.orgId))?.name ?? "the org";
    else if (address.kind === "team") {
      const team = (await orgOf(address.orgId))?.teams?.find((t) => t.id === address.teamId);
      const org = await orgOf(address.orgId);
      names[key] = team ? `${teamLabel(org?.name ?? "the org", team.name)}${team.deletedAt ? " (deleted)" : ""}` : TEAM_GONE;
    }
    else {
      const project = await getFolderById(address.projectId);
      const title = project?.name ?? "a project";
      names[key] = projectLabel(title, address.side);
    }
  }
  return names;
}

/** One house a writer may pick, as the New letter form shows it. */
export type HouseChoice = { key: string; label: string; group: "org" | "team" | "project" | "side" };

/** Where an Organization's Guide may send a letter from the Org page, and
 * where it may come from:
 * - to: the whole org, each team, and each of its projects' two sides;
 * - from: the whole org, or a team they're on.
 * Empty for anyone who isn't one of its Guides. */
export async function orgAddressBook(orgId: string, humanId: string): Promise<{ to: HouseChoice[]; from: HouseChoice[] }> {
  const guides = await organizationGuideIds(orgId);
  if (!guides.includes(humanId)) return { to: [], from: [] };
  const org = await getOrganization(orgId);
  const orgName = org?.name ?? "the org";
  // Only teams that haven't been deleted are offered for a new letter.
  const teams = liveTeams(org);
  const whole: HouseChoice = { key: orgHouseKey(orgId), label: orgName, group: "org" };
  const teamChoices: HouseChoice[] = teams.map((t) => ({ key: teamHouseKey(orgId, t.id), label: teamLabel(orgName, t.name), group: "team" }));
  const projectChoices: HouseChoice[] = (await listOrganizationProjects(orgId)).flatMap((p) => [
    { key: projectHouseKey(p._id), label: projectLabel(p.name, null), group: "project" as const },
    { key: projectHouseKey(p._id, "clients"), label: projectLabel(p.name, "clients"), group: "project" as const },
    { key: projectHouseKey(p._id, "guides"), label: projectLabel(p.name, "guides"), group: "project" as const },
  ]);
  return {
    to: [whole, ...teamChoices, ...projectChoices],
    from: [whole, ...teamChoices.filter((c) => teams.find((t) => teamHouseKey(orgId, t.id) === c.key)?.humanIds.includes(humanId))],
  };
}

/** The houses beyond a project a Guide on it may write to: its
 * Organization, and each of that Organization's teams. */
export async function projectOrgChoices(project: VaultFolder): Promise<HouseChoice[]> {
  const orgId = project.organization_id || NOPAL_ORGANIZATION_ID;
  const org = await getOrganization(orgId);
  if (!org) return [];
  return [{ key: orgHouseKey(orgId), label: org.name, group: "org" }, ...liveTeams(org).map((t) => ({ key: teamHouseKey(orgId, t.id), label: teamLabel(org.name, t.name), group: "team" as const }))];
}

