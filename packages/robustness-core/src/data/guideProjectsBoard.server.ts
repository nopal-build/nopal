/**
 * Guide Projects board — reading (and creating cards for) the "All
 * Projects" Kanban view's real data (garden/3-growing/
 * guide-projects-phases.md). The board itself is a `kanban-garden`
 * folder (`org/kanban-projects/`, provisioned by the "Ensure Org Kanban
 * Board" admin script) — this module is the one place that knows how to
 * interpret that folder's README front matter (the ordered phase list)
 * and each phase subfolder's card files, so nothing else has to
 * reimplement that shape.
 *
 * A card is a LIGHTWEIGHT POINTER FILE, never the real project — the
 * real project keeps living at its ordinary `projects/<name>/` path,
 * untouched. A card's own front matter carries just enough to render the
 * board (title/target finish/guide) plus a `project:` field (a
 * `/humanId:path` string, same format a mention's own href uses — see
 * `fileReferences.server.ts`'s `"frontmatter-field"` reference kind) so
 * the pointer survives the real project being renamed or moved.
 *
 * Reading a board's columns and their cards (`listBoardColumns`,
 * `listPhaseCards`) is the same for any `kanban-garden` board, and a
 * `project-n03` project's own Kanban Garden is read with them too
 * (`routes/project-n03.$folderId_.garden.tsx`): its cards are plain
 * files, which read as a title and nothing else.
 */

import { parse as parseYaml } from "yaml";
import { splitFrontmatter } from "./project.types";
import { getOrganization, NOPAL_ORGANIZATION_ID } from "./organizations.server";
import {
  createFileRef,
  getFileRefById,
  getFolderById,
  listFolderChildren,
  type VaultFolder,
} from "./vault.server";
import type { FileRef } from "./vault.types";
import { computeCurrentMentionTarget, resolveVaultPath } from "./fileReferences.server";

export type BoardPhaseType = "start" | "normal" | "end";

export type BoardPhase = {
  name: string;
  type: BoardPhaseType;
  folder: VaultFolder;
};

export type BoardCard = {
  file: FileRef;
  title: string;
  targetFinish: string | null;
  guideHumanId: string | null;
  /** The real project's current vault_folders id — `null` if the
   * `project:` field is missing/unresolvable (e.g. the real project was
   * deleted; the stale field itself is left untouched, see
   * `fileReferences.server.ts`'s own deletion doc). Resolved fresh on
   * every read (not just echoed from the stored string), so the link
   * target is always real right now. */
  projectFolderId: string | null;
};

type FrontmatterPhaseDef = { name: string; type: string };

function isPhaseDef(value: unknown): value is FrontmatterPhaseDef {
  return !!value && typeof value === "object" && typeof (value as { name?: unknown }).name === "string";
}

/** Reads `org/kanban-projects/README.md`'s front matter for the ordered
 * phase list it declares, matched against the anchor's real direct
 * subfolders by name (case-insensitive). A phase declared in the README
 * with no matching folder is skipped — same "don't fail closed on bad
 * front matter" philosophy `parseProjectManifest` already uses for a
 * project's own README. */
async function readPhaseDefs(files: { _id: string; name: string }[]): Promise<FrontmatterPhaseDef[]> {
  const readmeListing = files.find((f) => f.name.toLowerCase() === "readme.md");
  if (!readmeListing) return [];
  const readme = await getFileRefById(readmeListing._id);
  const { frontmatter } = splitFrontmatter(readme?.content ?? "");
  if (!frontmatter) return [];
  let data: unknown;
  try {
    data = parseYaml(frontmatter);
  } catch {
    return [];
  }
  const phases = (data as { phases?: unknown } | null)?.phases;
  return Array.isArray(phases) ? phases.filter(isPhaseDef) : [];
}

/** The Organization's board anchor (`org/kanban-projects/`) — `null`
 * until the "Ensure Org Kanban Board" admin script has provisioned one. */
export async function getOrgBoardAnchor(
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<VaultFolder | null> {
  const org = await getOrganization(organizationId);
  if (!org?.kanban_folder_id) return null;
  return (await getFolderById(org.kanban_folder_id)) ?? null;
}

/** A board's subfolders, told apart: the phases its README declares, in
 * that order, each with its real subfolder attached; and the subfolders
 * the README doesn't name, in name order. */
async function readColumns(anchor: VaultFolder): Promise<{ phases: BoardPhase[]; undeclared: VaultFolder[] }> {
  const { folders, files } = await listFolderChildren(anchor.human_id, anchor._id);
  const phaseDefs = await readPhaseDefs(files);
  const byName = new Map(folders.map((f) => [f.name.toLowerCase(), f] as const));
  const phases: BoardPhase[] = [];
  for (const def of phaseDefs) {
    const folder = byName.get(def.name.toLowerCase());
    if (!folder) continue;
    const type: BoardPhaseType = def.type === "start" || def.type === "end" ? def.type : "normal";
    phases.push({ name: def.name, type, folder });
  }
  const declared = new Set(phases.map((p) => p.folder._id));
  return { phases, undeclared: folders.filter((f) => !declared.has(f._id)) };
}

/** Every phase, in the README's declared order, each with its real
 * subfolder attached. What a project's status and a new project's card
 * go by: a column the README doesn't name is no phase. */
export async function listBoardPhases(anchor: VaultFolder): Promise<BoardPhase[]> {
  return (await readColumns(anchor)).phases;
}

/** Every column a board's page shows: its phases, then any subfolder the
 * README doesn't name, by name, as an ordinary column. The same order the
 * CLI lists them in (`nopal garden columns`), so a board whose columns
 * were made with `nopal vault mkdir`, or that has no README at all, still
 * shows what it holds. */
export async function listBoardColumns(anchor: VaultFolder): Promise<BoardPhase[]> {
  const { phases, undeclared } = await readColumns(anchor);
  return [...phases, ...undeclared.map((folder) => ({ name: folder.name, type: "normal" as const, folder }))];
}

function parseCardFrontmatter(content: string | null | undefined): {
  title: string | null;
  targetFinish: string | null;
  guideHumanId: string | null;
  projectRef: string | null;
} {
  const { frontmatter } = splitFrontmatter(content ?? "");
  if (!frontmatter) return { title: null, targetFinish: null, guideHumanId: null, projectRef: null };
  let data: unknown;
  try {
    data = parseYaml(frontmatter);
  } catch {
    return { title: null, targetFinish: null, guideHumanId: null, projectRef: null };
  }
  const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  return {
    title: typeof obj.title === "string" ? obj.title : null,
    targetFinish: typeof obj.target_finish === "string" ? obj.target_finish : null,
    guideHumanId: typeof obj.guide === "string" ? obj.guide : null,
    projectRef: typeof obj.project === "string" ? obj.project : null,
  };
}

const MENTION_HREF_RE = /^\/([^:/]+):(.+)$/;

/** Resolves a card's raw `project:` front-matter value (a `/humanId:path`
 * string) to the real project's CURRENT folder id — `null` if the card
 * has no such field, it's not in the expected form, or it no longer
 * resolves (e.g. the project was deleted). Exported so
 * `projectStatus.server.ts`'s card-move hook (`vault.server.ts`'s
 * `updateFileRef`) can reuse this exact resolution instead of
 * duplicating it. */
export async function resolveCardProjectFolderId(
  cardContent: string | null | undefined,
): Promise<string | null> {
  const { projectRef } = parseCardFrontmatter(cardContent);
  if (!projectRef) return null;
  const match = MENTION_HREF_RE.exec(projectRef);
  if (!match) return null;
  const [, targetHumanId, rawPath] = match;
  const resolved = await resolveVaultPath(targetHumanId, rawPath);
  return resolved?.type === "folder" ? resolved.id : null;
}

/** Every card file inside one phase folder, with its front matter parsed
 * and its `project:` pointer freshly RESOLVED to an id (not just parsed
 * as a string) — so a stale/renamed-since path still resolves correctly
 * even a moment before rename-propagation would have rewritten the
 * card's own stored field. */
export async function listPhaseCards(phase: BoardPhase): Promise<BoardCard[]> {
  const { files } = await listFolderChildren(phase.folder.human_id, phase.folder._id);
  const cards: BoardCard[] = [];
  for (const listing of files) {
    if (listing.name.toLowerCase() === "readme.md") continue;
    const file = await getFileRefById(listing._id);
    if (!file) continue;
    const parsed = parseCardFrontmatter(file.content);
    const projectFolderId = await resolveCardProjectFolderId(file.content);
    cards.push({
      file,
      title: parsed.title ?? file.name.replace(/\.md$/i, ""),
      targetFinish: parsed.targetFinish,
      guideHumanId: parsed.guideHumanId,
      projectFolderId,
    });
  }
  return cards;
}

/** Creates a Kanban card for `project` in a specific phase — the shared
 * mechanic both `createBoardCardForNewProject` (always Start) and the
 * "Backfill Guide Projects Board" admin script (Start or End, depending
 * on the project's EXISTING `active`/`completed` status) build on. A
 * no-op, not an error, when the target phase can't be resolved — same
 * "don't block the primary action on a secondary one" philosophy
 * `startProject` already applies to `openSeedRound`. */
export async function createBoardCardForProject(
  project: VaultFolder,
  guideHumanId: string,
  phase: BoardPhase,
): Promise<void> {
  const projectTarget = await computeCurrentMentionTarget({ type: "folder", id: project._id });
  if (!projectTarget) return;

  await createFileRef({
    human_id: phase.folder.human_id,
    name: `${project.name}.md`,
    content: `---\ntitle: ${JSON.stringify(project.name)}\nguide: ${guideHumanId}\nproject: ${projectTarget.href}\n---\n`,
    content_type: "text/markdown",
    folder_id: phase.folder._id,
  });
}

/** Creates a Kanban card for a brand-new project, placed in the board's
 * Start-type phase (found by TYPE, not by the name "Seed" — an org could
 * rename it). A no-op, not an error, when the org has no board yet (or
 * the board has no Start-type phase) — starting a project never fails
 * just because this secondary piece isn't set up, same philosophy
 * `startProject` already applies to `openSeedRound`. The board is the
 * project's own Organization's. */
export async function createBoardCardForNewProject(
  project: VaultFolder,
  guideHumanId: string,
  organizationId: string = project.organization_id ?? NOPAL_ORGANIZATION_ID,
): Promise<void> {
  const anchor = await getOrgBoardAnchor(organizationId);
  if (!anchor) return;
  const phases = await listBoardPhases(anchor);
  const startPhase = phases.find((p) => p.type === "start");
  if (!startPhase) return;
  await createBoardCardForProject(project, guideHumanId, startPhase);
}

/** Whether `projectFolderId`'s current Kanban card (if it has one) sits
 * in the board's End-type phase — what `projectStatus.server.ts`'s
 * `recomputeProjectStatus` ORs together with the `archived` flag to
 * decide "completed" (garden/3-growing/guide-projects-phases.md).
 * `false` (not an error) when there's no board, no End-type phase, or
 * the project simply has no card there — a project's status must still
 * resolve to something even before/without a Kanban board at all. */
export async function isProjectCardInEndPhase(
  projectFolderId: string,
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<boolean> {
  const anchor = await getOrgBoardAnchor(organizationId);
  if (!anchor) return false;
  const phases = await listBoardPhases(anchor);
  const endPhase = phases.find((p) => p.type === "end");
  if (!endPhase) return false;
  const cards = await listPhaseCards(endPhase);
  return cards.some((c) => c.projectFolderId === projectFolderId);
}

