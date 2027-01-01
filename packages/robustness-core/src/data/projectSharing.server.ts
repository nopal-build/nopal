/**
 * Project Sharing — PhyLog's Sharing Roles. Supersedes the old plain
 * `shared_with: string[] | "everyone"` model entirely (see the `vault`
 * skill's Sharing section): sharing a project now means giving a specific
 * human a named Role (see `sharingRoles.server.ts` for role DEFINITIONS —
 * `name` + `is_owner`), and "everyone" is gone as a concept altogether.
 *
 * The role ASSIGNMENTS themselves (who has which role on THIS project) are
 * stored directly in the project's own README.md front matter — a
 * `sharing` list, `[{ human: humanId, role: roleName }]` — never in a
 * separate database table. That's deliberate: a project's collaborator
 * list should travel with the project's own file, the same way its
 * `title`/`type`/`layout` already do (see `project.types.ts`), so it's
 * visible/portable/diffable just by reading the file, not hidden in a row
 * only the app can see.
 *
 * `vault_folders.shared_with` (a plain array of human ids, see
 * `vault.types.ts`) is a DERIVED CACHE of this list: everyone on it but a
 * Client (ADR-023), cascaded to every descendant folder by
 * `writeProjectSharing`, its only writer. The O(1) view checks
 * (`canViewFolder`, `canViewFileRef`, the Vault's "Shared with me") read
 * it, which is what refuses a client every Vault folder, file and project
 * page. Never write `shared_with` directly for a project folder.
 */

import {
  cascadeShareVaultFolder,
  createFileRef,
  getFolderAncestry,
  getFolderById,
  getReadmeFileForFolder,
  isOrgGuideForFolder,
  updateFileRef,
  type VaultFolder,
} from "./vault.server";
import type { FileRef } from "./vault.types";
import { parseCreatorRemoved, parseProjectSharing, withProjectSharing, type ProjectSharingEntry } from "./project.types";
import { CLIENT_ROLE, GUIDING_ROLE, reachesProjectWork } from "./sharingRoles.server";
import { featuresForProject, featuresOf, groupOf, type Feature } from "./features";
import { isLettersFolderType, isWebsiteFolder } from "./vaultFolderTypes";
import { projectOnHold } from "./planHold.server";
import { query, formatRecord } from "./generic.server";
import { getHumanById, getHumansById, isStaff, type Human } from "./humans.server";
import { getOrganizationIdsWhereGuide, getOrganizationRole } from "./organizations.server";

export type { ProjectSharingEntry };

async function getOrCreateReadme(
  ownerId: string,
  folderId: string,
): Promise<FileRef> {
  const existing = await getReadmeFileForFolder(ownerId, folderId);
  if (existing) return existing;
  const created = await createFileRef({
    human_id: ownerId,
    name: "README.md",
    content: "",
    content_type: "text/markdown",
    folder_id: folderId,
  });
  if (!created) throw new Error("Failed to create README.md");
  return created;
}

/** Whether `folder` is itself a project — a direct child of its OWNER's
 * `projects` vault root. Sharing Roles only ever apply at this level (a
 * role is a project-wide grant); a plain subfolder deep inside a project
 * is never independently shareable/role-bearing. */
export async function isProjectFolder(folder: VaultFolder): Promise<boolean> {
  if (folder.vault_root_key !== "projects" || !folder.parent_folder_id) return false;
  if (projectsRoots.has(folder.parent_folder_id)) return true;
  // A read, never `ensureVaultRootFolders`: this runs on every access
  // check, and that one re-seeds the owner's Vault (about twenty queries)
  // each time it's called.
  const parent = await getFolderById(folder.parent_folder_id);
  const isRoot = !!parent && !parent.parent_folder_id && parent.vault_root_key === "projects";
  if (isRoot) projectsRoots.add(parent._id);
  return isRoot;
}

/** `projects` root folder ids seen so far. A root stays a root. */
const projectsRoots = new Set<string>();

/** Walks up from any folder to the top-level PROJECT folder that owns it
 * (e.g. resolves a project's `skills` subfolder, or a file's containing
 * folder, back to the project itself) — `null` when `folder` isn't under
 * `projects` at all (e.g. `personal`). */
export async function findOwningProjectFolder(
  folder: VaultFolder,
): Promise<VaultFolder | null> {
  if (folder.vault_root_key !== "projects") return null;
  if (await isProjectFolder(folder)) return folder;
  const ancestry = await getFolderAncestry(folder._id);
  // `ancestry` runs root container → … → `folder` itself; the project is
  // whichever ancestor is a direct child of the root container (index 1),
  // since a folder that isn't itself the project (checked above) is
  // necessarily nested one level deeper than that.
  return ancestry.length > 1 ? ancestry[1] : null;
}

/** A project's people: its README.md `sharing` list, with the creator as
 * Guide when the list doesn't name them (`withCreator`). */
export async function getProjectSharing(
  projectFolder: VaultFolder,
): Promise<ProjectSharingEntry[]> {
  const readme = await getReadmeFileForFolder(projectFolder.human_id, projectFolder._id);
  const content = readme?.content ?? "";
  return withCreator(projectFolder, parseProjectSharing(content), parseCreatorRemoved(content));
}

/** The list overrides the assumption (Austin, 2026-09-24): a creator the
 * list doesn't name is the project's Guide, as always; a creator the list
 * does name holds the role it gives them, so an admin can be an Observer
 * on a project they made. Nothing has to be written for existing
 * projects. A creator taken off (`creatorRemoved`, only once someone
 * else is its Guide: `setProjectSharing`) holds nothing. */
export function withCreator(
  projectFolder: Pick<VaultFolder, "human_id">,
  sharing: ProjectSharingEntry[],
  creatorRemoved = false,
): ProjectSharingEntry[] {
  if (creatorRemoved || sharing.some((e) => e.human === projectFolder.human_id)) return sharing;
  return [{ human: projectFolder.human_id, role: GUIDING_ROLE }, ...sharing];
}

export type ResolvedProjectRole = {
  role: string;
  /** What the group gets, from the features list (`features.ts`). The
   * two flags below are read from it, so the ~60 checks that read them
   * read the list. */
  features: Feature[];
  /** Writes the project's content: `edit` (Guide and Crafter). */
  isOwner: boolean;
  /** Runs its people side, name, status and deletion: `people` (Guide). */
  guiding: boolean;
};

/** A role name resolved against the features list. */
export function resolveRole(role: string): ResolvedProjectRole {
  const features = featuresOf(role);
  return { role, features, isOwner: features.includes("edit"), guiding: features.includes("people") };
}

/**
 * Resolves `humanId`'s role on `projectFolder` from the README's `sharing`
 * list, or `null` when they hold none. A creator the list doesn't name is
 * Owner (`withCreator`).
 *
 * Phase C (garden/3-growing/organizations.md): when the list names them
 * nothing, an org Guide on the Organization that owns this project (its
 * `organization_id`) reaches it anyway, exactly as if `sharing` held a
 * `Guide` entry for them — no entry needed. Sharing Roles themselves
 * don't change; this is a fallback checked only once the list has
 * nothing to say.
 */
export async function getProjectRole(
  projectFolder: VaultFolder,
  humanId: string,
): Promise<ResolvedProjectRole | null> {
  const entry = (await getProjectSharing(projectFolder)).find((e) => e.human === humanId);
  // A name that isn't a group is no role at all.
  if (entry && groupOf(entry.role)) {
    const role = resolveRoleOn(projectFolder, entry.role);
    // Work on hold for money past due: a Client keeps the role (the pay
    // pages and the hold notice read it) but reaches none of the project.
    if (entry.role === CLIENT_ROLE && (await projectOnHold(projectFolder._id))) return { ...role, features: [] };
    return role;
  }
  if (projectFolder.organization_id) {
    const orgRole = await getOrganizationRole(humanId, projectFolder.organization_id);
    if (orgRole === GUIDING_ROLE) return resolveRoleOn(projectFolder, GUIDING_ROLE);
  }
  return null;
}

/** A role name resolved for one project: the group's features there
 * (`featuresForProject`: a `project-n03` has only some of them so far),
 * and the two flags read from those. */
export function resolveRoleOn(projectFolder: Pick<VaultFolder, "folder_type">, role: string): ResolvedProjectRole {
  const features = featuresForProject(featuresOf(role), projectFolder.folder_type);
  return { role, features, isOwner: features.includes("edit"), guiding: features.includes("people") };
}

/** The role name `humanId` holds in a sharing list already in hand. */
export function roleIn(sharing: ProjectSharingEntry[], humanId: string): string | null {
  return sharing.find((e) => e.human === humanId)?.role ?? null;
}

/** Convenience wrapper for callers that only have a folder ID (e.g. a
 * skills-folder file whose OWN folder isn't the project folder) — resolves
 * the owning project first, then the human's role on it. `null` when
 * there's no owning project (e.g. `personal`) or no role at all. */
export async function getProjectRoleForFolderId(
  folderId: string,
  humanId: string,
): Promise<ResolvedProjectRole | null> {
  const folder = await getFolderById(folderId);
  if (!folder) return null;
  const project = await findOwningProjectFolder(folder);
  if (!project) return null;
  return getProjectRole(project, humanId);
}

/** Whether a role writes in a folder of a project: `edit` (a Guide or a
 * Crafter) everywhere but the Letters folder, where it is a Guide alone
 * (Austin, 2026-11-05: Crafters and Observers are in the guides' house,
 * "reading only"; they write their own letters since 2027-01-01,
 * through the letter's own routes and never as files here). Before that day a Crafter could edit, replace,
 * rename, move and delete a letter, upload into the folder, and start a
 * letter by putting a markdown file there, around the letters route's
 * own refusal; this takes all of that away in the one function every
 * write route already asks. Pure. */
export function writesInFolder(
  role: Pick<ResolvedProjectRole, "isOwner" | "guiding"> | null | undefined,
  folder: Pick<VaultFolder, "folder_type">,
): boolean {
  if (!role) return false;
  return isLettersFolderType(folder.folder_type) ? role.guiding : role.isOwner;
}

/**
 * Whether `actingHumanId` may change content (upload, create, rename,
 * move, delete, replace, publish) living in `folderId`, owned by
 * `ownerHumanId`. Inside a project it is the role: Owner or Crafter, and
 * in its Letters folder a Guide alone (`writesInFolder`).
 * Outside any project (someone's own `personal`, the `projects` root
 * itself) it is ownership.
 *
 * Not used for the project ANCHOR's own lifecycle (renaming, deleting,
 * publishing the whole project): that is the Owner role alone, like
 * status (see `api.vault.folders.$folderId.tsx`).
 */
export async function canActAsProjectOwner(
  actingHumanId: string,
  ownerHumanId: string,
  folderId: string | null | undefined,
): Promise<boolean> {
  if (folderId) {
    const folder = await getFolderById(folderId);
    const project = folder ? await findOwningProjectFolder(folder) : null;
    if (project) return writesInFolder(await getProjectRole(project, actingHumanId), folder!);
    // Not a project at all — the other case this same "act as owner"
    // grant needs to cover: a folder/file under the `org` Vault Root
    // (e.g. `org/kanban-projects/`, garden/3-growing/
    // guide-projects-phases.md), where an org Guide plays the same role
    // an owner-tier Sharing Role plays on a project. See
    // `isOrgGuideForFolder`'s own doc for why `findOwningProjectFolder`
    // above never matches this case at all.
    if (folder && (await isOrgGuideForFolder(actingHumanId, folder))) return true;
  }
  return actingHumanId === ownerHumanId;
}

/** Writes a project's list and rebuilds `shared_with` from it: everyone
 * but a Client, on the project folder and every folder under it. The
 * only writer of a project's cache. Checks nothing; `setProjectSharing`
 * is the checked path. */
export async function writeProjectSharing(
  projectFolder: VaultFolder,
  entries: ProjectSharingEntry[],
  creatorRemoved = false,
): Promise<void> {
  const readme = await getOrCreateReadme(projectFolder.human_id, projectFolder._id);
  await updateFileRef(readme._id, { content: withProjectSharing(readme.content ?? "", entries, creatorRemoved) });
  await cascadeShareVaultFolder(
    projectFolder._id,
    withCreator(projectFolder, entries, creatorRemoved).filter((e) => reachesProjectWork(e.role)).map((e) => e.human),
  );
}

export type SetProjectSharingResult =
  | { ok: true; sharing: ProjectSharingEntry[] }
  | { ok: false; error: string };

/**
 * Replaces a project's whole list of people. The acting person must be
 * its Guide, or an admin (the deliberate way an admin gives themselves a
 * role on a project they aren't on). Every role must be a group on the
 * features list, and the project keeps at least one Guide, so nobody can
 * lock a project out of its own people list. A name already on the list
 * that isn't a group (an old role) is kept as written and reaches
 * nothing; only a new or changed one is refused.
 *
 * A list without the creator takes them off (every caller starts from
 * `getProjectSharing`, which names them). That is refused until someone
 * else is the project's Guide (Austin, 2026-09-27).
 *
 * Only an admin makes a Guide (Austin, 2026-09-24/25): a Guide who isn't
 * an admin changes nobody who is or becomes a Guide, and nobody whose
 * human role is Admin or Super (`promotionRefusal`).
 */
export async function setProjectSharing(
  actingHumanId: string,
  projectFolder: VaultFolder,
  entries: ProjectSharingEntry[],
): Promise<SetProjectSharingResult> {
  if (!(await isProjectFolder(projectFolder))) {
    return { ok: false, error: "Sharing roles only apply to project folders" };
  }

  const actor = await getHumanById(actingHumanId);
  const actingRole = await getProjectRole(projectFolder, actingHumanId);
  const isAdmin = isStaff(actor);
  if (!actingRole?.guiding && !isAdmin) {
    return { ok: false, error: "You don't have permission to change sharing on this project" };
  }

  const before = await getProjectSharing(projectFolder);
  const stored = new Map(before.map((e) => [e.human, e.role]));
  const seen = new Set<string>();
  const cleaned: ProjectSharingEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.human)) continue;
    seen.add(entry.human);
    const group = groupOf(entry.role);
    if (!group && stored.get(entry.human) !== entry.role) return { ok: false, error: `Unknown role "${entry.role}"` };
    cleaned.push({ human: entry.human, role: group ?? entry.role });
  }
  const creatorRemoved = !cleaned.some((e) => e.human === projectFolder.human_id);
  const after = withCreator(projectFolder, cleaned, creatorRemoved);
  if (!after.some((e) => e.role === GUIDING_ROLE)) {
    return {
      ok: false,
      error: creatorRemoved
        ? "Make someone else the Guide before taking the project's creator off."
        : "A project needs at least one Guide",
    };
  }
  if (!isAdmin) {
    const changed = changedHumans(before, after);
    const staff = new Set(
      (await getHumansById(changed.map((c) => c.human)))
        .filter((h) => h.role === "Admin" || h.role === "Super")
        .map((h) => h._id),
    );
    const refusal = promotionRefusal(changed, staff);
    if (refusal) return { ok: false, error: refusal };
  }

  await writeProjectSharing(projectFolder, cleaned, creatorRemoved);
  // Whoever came off loses what they wrote on it in the last day
  // (`removalScrap.server.ts`). Imported here, not at the top: it reaches
  // the daily log and the moves, which reach this file.
  const removed = changedHumans(before, after).filter((c) => c.to === null);
  if (removed.length > 0) {
    const { scrapRecentWriting } = await import("./removalScrap.server");
    for (const { human } of removed) await scrapRecentWriting(projectFolder._id, human);
  }
  return { ok: true, sharing: cleaned };
}

export type SharingChange = { human: string; from: string | null; to: string | null };

/** Everyone whose group differs between two lists, added and removed
 * included. */
export function changedHumans(before: ProjectSharingEntry[], after: ProjectSharingEntry[]): SharingChange[] {
  const was = new Map(before.map((e) => [e.human, e.role]));
  const now = new Map(after.map((e) => [e.human, e.role]));
  const out: SharingChange[] = [];
  for (const human of new Set([...was.keys(), ...now.keys()])) {
    const from = was.get(human) ?? null;
    const to = now.get(human) ?? null;
    if (from !== to) out.push({ human, from, to });
  }
  return out;
}

/** Why a Guide who isn't an admin can't make these changes, or null when
 * they can: nobody is made a Guide or taken off Guide, and nobody whose
 * human role is Admin or Super (`staff`) is touched. */
export function promotionRefusal(changes: SharingChange[], staff: Set<string>): string | null {
  for (const c of changes) {
    if (c.to === GUIDING_ROLE) return "Only an admin can make someone a Guide";
    if (c.from === GUIDING_ROLE) return "Only an admin can change a Guide";
    if (staff.has(c.human)) return "Only an admin can change an admin";
  }
  return null;
}

// ─── Reads across projects ────────────────────────────────────────────────────

export type ProjectMembership = { folder: VaultFolder; sharing: ProjectSharingEntry[]; role: string };

/** Every project `humanId` holds a role on, Client included, in name
 * order: what the dashboard, the Daily Log's "Add a card" and the
 * Steep-o-meter work from. A project they created is theirs as Guide
 * unless its list says otherwise, README or not. A role name that isn't a
 * group is no membership. Phase C (garden/3-growing/organizations.md):
 * also includes every project belonging to an Organization they're a
 * Guide on, with no `sharing` entry needed (`readProjectLists`). */
export async function listProjectsFor(humanId: string): Promise<ProjectMembership[]> {
  const out: ProjectMembership[] = [];
  for (const { folder, sharing } of await readProjectLists(humanId)) {
    // A website is shared like a project but isn't one to anyone's
    // dashboard, nav or daily log (Austin, 2026-09-28). The Maker's list
    // (`listEveryProject`) keeps it, so people can be given access.
    if (isWebsiteFolder(folder)) continue;
    const role = roleIn(sharing, humanId);
    if (role && groupOf(role)) out.push({ folder, sharing, role });
  }
  return out;
}

/** Every project and its people, for the Maker's list of everyone. */
export async function listEveryProject(): Promise<{ folder: VaultFolder; sharing: ProjectSharingEntry[] }[]> {
  return readProjectLists();
}

/** Projects and their lists in three queries whatever the count: the
 * roots, the projects, their READMEs. Membership lives in each README, so
 * there is no index to ask. Given `humanId`, only the READMEs that
 * mention them or belong to their own projects are read, and only those
 * projects come back — PLUS (Phase C, garden/3-growing/organizations.md)
 * every project belonging to an Organization `humanId` is a Guide on,
 * README or not, with a synthetic Guide entry added to its list so
 * `listProjectsFor`'s `roleIn` finds them without one ever being written. */
async function readProjectLists(
  humanId?: string,
): Promise<{ folder: VaultFolder; sharing: ProjectSharingEntry[] }[]> {
  const roots = await query<[{ id: unknown }[]]>(
    `SELECT id FROM vault_folders WHERE vault_root_key = "projects" AND (parent_folder_id = NONE OR parent_folder_id = NULL)`,
  );
  const rootIds = (roots?.[0] ?? []).map((r) => recordKey(r.id));
  if (rootIds.length === 0) return [];
  const folders = (
    (await query<[VaultFolder[]]>(`SELECT * FROM vault_folders WHERE parent_folder_id IN $rootIds`, { rootIds }))?.[0] ?? []
  ).map(formatRecord);
  if (folders.length === 0) return [];
  const readmes = await query<[{ folder_id: string; human_id: string; content?: string }[]]>(
    `SELECT folder_id, human_id, content FROM file_refs
     WHERE folder_id IN $ids AND string::lowercase(name) = "readme.md"
       ${humanId ? `AND (human_id = $humanId OR string::contains(content ?? "", $humanId))` : ""}`,
    { ids: folders.map((f) => f._id), humanId },
  );
  const guideOrgIds = humanId ? await getOrganizationIdsWhereGuide(humanId) : [];
  const byFolder = new Map(folders.map((f) => [f._id, f]));
  const lists = new Map<string, { sharing: ProjectSharingEntry[]; creatorRemoved: boolean }>();
  for (const row of readmes?.[0] ?? []) {
    const folder = byFolder.get(row.folder_id);
    const content = row.content ?? "";
    if (folder && folder.human_id === row.human_id) {
      lists.set(folder._id, { sharing: parseProjectSharing(content), creatorRemoved: parseCreatorRemoved(content) });
    }
  }
  return folders
    .filter(
      (folder) =>
        !humanId ||
        lists.has(folder._id) ||
        folder.human_id === humanId ||
        (folder.organization_id && guideOrgIds.includes(folder.organization_id)),
    )
    .map((folder) => {
      const list = lists.get(folder._id);
      const sharing = withCreator(folder, list?.sharing ?? [], list?.creatorRemoved);
      const isOrgGuide =
        !!humanId && !!folder.organization_id && guideOrgIds.includes(folder.organization_id);
      return {
        folder,
        sharing: isOrgGuide && !sharing.some((e) => e.human === humanId) ? [...sharing, { human: humanId!, role: GUIDING_ROLE }] : sharing,
      };
    })
    .sort((x, y) => x.folder.name.localeCompare(y.folder.name));
}

/** Whether every role this person holds is Client: they get the client
 * screen and no Vault. Someone on no project isn't a client anywhere. */
export function isClientEverywhere(memberships: ProjectMembership[]): boolean {
  return memberships.length > 0 && memberships.every((m) => m.role === CLIENT_ROLE);
}

/** Whether any of these memberships guides its project (`people`). */
export function guidesAny(memberships: readonly Pick<ProjectMembership, "role">[]): boolean {
  return memberships.some((m) => resolveRole(m.role).guiding);
}

/** Who may start a project (Austin, 2026-09-28, ADR-026): an admin, or
 * someone already guiding one. A brand-new guide gets their first project
 * from an admin, who starts it and makes them its Guide. The Maker is the
 * place; the Vault's "+ New folder" at the projects root points there. */
export async function canStartProject(
  human: Pick<Human, "_id" | "role">,
  memberships?: ProjectMembership[],
): Promise<boolean> {
  if (isStaff(human)) return true;
  return guidesAny(memberships ?? (await listProjectsFor(human._id)));
}

/** A SurrealDB record id as the bare key the rest of the app stores. */
function recordKey(id: unknown): string {
  if (id && typeof id === "object" && "id" in id) return String((id as { id: unknown }).id);
  const s = String(id);
  return s.includes(":") ? s.slice(s.indexOf(":") + 1) : s;
}
