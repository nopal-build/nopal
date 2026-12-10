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
 *
 * So is changing a board's columns from its page (`addBoardColumn`,
 * `renameBoardColumn`, `moveBoardColumn`): what the CLI's `nopal garden
 * phase add | rename | mv` do, done here so a page needs no CLI. Who may
 * is the caller's to decide (`routes/api.kanban.$boardId.columns.tsx`).
 *
 * A board's Done column is its phase of type `end` (`setBoardDoneColumn`
 * keeps it to one): what is in it is complete. Nothing is written on a
 * card to say so; it is where the card is. On an Organization's Projects
 * board that is what makes a project `completed`
 * (`isProjectCardInEndPhase`). Apart from that, an item can be archived:
 * a project by its own flag (`projectStatus.server.ts`), a plain card by
 * `archived: true` in its front matter (`BoardCard.archived`).
 *
 * A board with nothing on it yet can be given a preset's columns in one
 * go (`applyBoardPreset`, `kanbanPresets.ts`).
 */

import { createHash } from "node:crypto";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { splitFrontmatter } from "./project.types";
import { findKanbanPreset } from "./kanbanPresets";
import { getOrganization, NOPAL_ORGANIZATION_ID } from "./organizations.server";
import {
  computeMdUpdate,
  createFileRef,
  createVaultFolder,
  deleteVaultFolderCascade,
  getFileRefById,
  getFolderById,
  listFolderChildren,
  updateFileRef,
  updateVaultFolder,
  type VaultFolder,
} from "./vault.server";
import type { FileRef } from "./vault.types";
import { computeCurrentMentionTarget, resolveVaultPath } from "./fileReferences.server";

// `projectStatus.server` reaches back into this file (lazily, for
// `isProjectCardInEndPhase`), so this file reaches it the same way.
let projectStatusModule: Promise<typeof import("./projectStatus.server")> | undefined;
function getProjectStatusModule() {
  return (projectStatusModule ??= import("./projectStatus.server"));
}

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
  /** The card's own archive flag: `archived: true` in its front matter
   * (Gerald, 2026-12-10), as a project's README carries one
   * (`parseProjectArchived`). Put away, wherever on the board it sits;
   * false for a card that doesn't say. A card that points at a project
   * is that project, and the project's flag is the one that counts for
   * it (`isProjectArchived`), which the page reads from the project. */
  archived: boolean;
};

/** A phase as a board's README declares it: its name, usually its type,
 * and whatever else was written beside them, which is kept as written. */
type FrontmatterPhaseDef = { name: string; type?: unknown } & Record<string, unknown>;

function isPhaseDef(value: unknown): value is FrontmatterPhaseDef {
  return !!value && typeof value === "object" && typeof (value as { name?: unknown }).name === "string";
}

const README_NAME = "README.md";

/** A README's front matter fields, as written. Front matter that can't be
 * read is none — same "don't fail closed on bad front matter" philosophy
 * `parseProjectManifest` already uses for a project's own README. */
function readmeFields(content: string | null | undefined): Record<string, unknown> {
  const { frontmatter } = splitFrontmatter(content ?? "");
  if (!frontmatter) return {};
  try {
    const data: unknown = parseYaml(frontmatter);
    return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** The ordered phase list a board's README declares in its front matter
 * (`phases`). */
function phaseDefsIn(content: string | null | undefined): FrontmatterPhaseDef[] {
  const { phases } = readmeFields(content);
  return Array.isArray(phases) ? phases.filter(isPhaseDef) : [];
}

/** A README with its `phases` set to these, every other field and all of
 * its text as they were. */
export function withBoardPhases(content: string, phases: Record<string, unknown>[]): string {
  return `---\n${stringifyYaml({ ...readmeFields(content), phases })}---\n${splitFrontmatter(content).body}`;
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

/** One line of a board as it is read: what its README says of a phase
 * (`def`), and the subfolder that is that phase's column, matched by name
 * (case-insensitive). A phase the README declares with no such subfolder
 * has no `folder`; a subfolder the README doesn't name has a `def` made
 * from its own name, and isn't `declared`. */
type BoardEntry = { def: FrontmatterPhaseDef; folder: VaultFolder | null; declared: boolean };

/** A board, read: its README if it has one, and its entries in the
 * order a page lists them. The README's phases come first, in its order;
 * then the subfolders it doesn't name, in name order. Two phases of one
 * name are one column: the first has the folder. */
async function readBoard(anchor: VaultFolder): Promise<{ readme: FileRef | null; entries: BoardEntry[] }> {
  const { folders, files } = await listFolderChildren(anchor.human_id, anchor._id);
  const listing = files.find((f) => f.name.toLowerCase() === README_NAME.toLowerCase());
  const readme = listing ? ((await getFileRefById(listing._id)) ?? null) : null;
  const byName = new Map(folders.map((f) => [f.name.toLowerCase(), f] as const));
  const taken = new Set<string>();
  const entries: BoardEntry[] = phaseDefsIn(readme?.content).map((def) => {
    const folder = byName.get(def.name.toLowerCase());
    if (!folder || taken.has(folder._id)) return { def, folder: null, declared: true };
    taken.add(folder._id);
    return { def, folder, declared: true };
  });
  for (const folder of folders) {
    if (!taken.has(folder._id)) entries.push({ def: { name: folder.name }, folder, declared: false });
  }
  return { readme, entries };
}

/** The entries that are columns (they have a folder), as a page and the
 * rest of this module take them. */
function columnsOf(entries: BoardEntry[]): BoardPhase[] {
  return entries.flatMap(({ def, folder }) =>
    folder ? [{ name: def.name, type: def.type === "start" || def.type === "end" ? def.type : ("normal" as const), folder }] : [],
  );
}

/** Every phase, in the README's declared order, each with its real
 * subfolder attached. What a project's status and a new project's card
 * go by: a column the README doesn't name is no phase, and a phase
 * declared with no matching folder is skipped. */
export async function listBoardPhases(anchor: VaultFolder): Promise<BoardPhase[]> {
  return columnsOf((await readBoard(anchor)).entries.filter((entry) => entry.declared));
}

/** Every column a board's page shows: its phases, then any subfolder the
 * README doesn't name, by name, as an ordinary column. The same order the
 * CLI lists them in (`nopal garden columns`), so a board whose columns
 * were made with `nopal vault mkdir`, or that has no README at all, still
 * shows what it holds. */
export async function listBoardColumns(anchor: VaultFolder): Promise<BoardPhase[]> {
  return columnsOf((await readBoard(anchor)).entries);
}

// ─── Changing a board's columns ─────────────────────────────────────────────────
//
// A column is a subfolder; its place and its name on the board are the
// README's `phases`. Each change here reads the board again first and
// acts only on a column that is on it, then writes the whole list back
// in the order the page shows it. So the first change made from a page
// declares every column the README didn't name, as an ordinary one, where
// the page had it. A phase the README declares with no folder is kept as
// written, in its place, and so is a phase's type and anything else
// written on it. A change is a write or two, one after another; a board
// caught between them still reads (a renamed folder shows as a column the
// README doesn't name), and doing the change again finishes it.

export type BoardColumnWrite<T = unknown> = ({ ok: true } & T) | { ok: false; status: 400 | 404 | 409 | 500; error: string };
export type BoardColumnMove = "earlier" | "later";

const COLUMN_GONE: BoardColumnWrite<never> = { ok: false, status: 404, error: "That column isn't on this board anymore." };
const COLUMN_SAVE_FAILED: BoardColumnWrite<never> = { ok: false, status: 500, error: "That didn't save. Try again." };

/** A column's name as it will be kept, or why it can't be: it is a
 * folder's name too, and a phase is matched to its folder by name without
 * regard to case, so no two entries (`except` the one being renamed) may
 * share one. */
function columnName(raw: string, entries: BoardEntry[], except?: BoardEntry): { name: string } | { refusal: BoardColumnWrite<never> } {
  const name = raw.trim();
  if (!name) return { refusal: { ok: false, status: 400, error: "Give the column a name." } };
  if (name.includes("/")) return { refusal: { ok: false, status: 400, error: "A column's name can't have a / in it." } };
  const lower = name.toLowerCase();
  const taken = entries.some((entry) => entry !== except && (entry.def.name.toLowerCase() === lower || entry.folder?.name.toLowerCase() === lower));
  if (taken) return { refusal: { ok: false, status: 409, error: `This board already has a column called "${name}".` } };
  return { name };
}

/** Writes the board's `phases` as `entries` has them, into its README,
 * which is made if the board has none. Yesterday's words go into the
 * file's versions, as with any markdown saved in the Vault. */
async function writeBoardPhases(anchor: VaultFolder, readme: FileRef | null, entries: BoardEntry[]): Promise<boolean> {
  const next = withBoardPhases(readme?.content ?? "", entries.map((entry) => entry.def));
  if (!readme) {
    return !!(await createFileRef({ human_id: anchor.human_id, name: README_NAME, content: next, content_type: "text/markdown", folder_id: anchor._id }));
  }
  const { content, md_versions } = computeMdUpdate(readme, next);
  const content_hash = createHash("sha256").update(content, "utf8").digest("hex");
  return !!(await updateFileRef(readme._id, { content, md_versions, content_hash }));
}

/** Adds a column called `name` at the end of the board: its folder, and
 * its line in the README. An ordinary column (no type). */
export async function addBoardColumn(anchor: VaultFolder, rawName: string): Promise<BoardColumnWrite<{ folderId: string }>> {
  const { readme, entries } = await readBoard(anchor);
  const named = columnName(rawName, entries);
  if ("refusal" in named) return named.refusal;
  const folder = await createVaultFolder({ human_id: anchor.human_id, name: named.name, parent_folder_id: anchor._id });
  if (!folder) return COLUMN_SAVE_FAILED;
  entries.push({ def: { name: named.name }, folder, declared: true });
  return (await writeBoardPhases(anchor, readme, entries)) ? { ok: true, folderId: folder._id } : COLUMN_SAVE_FAILED;
}

/** Renames the column whose folder is `folderId`: its folder, and its
 * name in the README. Its cards stay in it, and what points at them by
 * path is rewritten as for any folder renamed in the Vault. */
export async function renameBoardColumn(anchor: VaultFolder, folderId: string, rawName: string): Promise<BoardColumnWrite> {
  const { readme, entries } = await readBoard(anchor);
  const entry = entries.find((e) => e.folder?._id === folderId);
  if (!entry?.folder) return COLUMN_GONE;
  const named = columnName(rawName, entries, entry);
  if ("refusal" in named) return named.refusal;
  // Asked for the name it has: nothing to write. (Its folder may be
  // written differently, `seed` for `Seed`; that is left alone.)
  if (named.name === entry.def.name) return { ok: true };
  if (entry.folder.name !== named.name && !(await updateVaultFolder(entry.folder._id, { name: named.name }))) return COLUMN_SAVE_FAILED;
  entry.def = { ...entry.def, name: named.name };
  return (await writeBoardPhases(anchor, readme, entries)) ? { ok: true } : COLUMN_SAVE_FAILED;
}

/** Moves the column whose folder is `folderId` one place along the
 * board, past the column beside it. */
export async function moveBoardColumn(anchor: VaultFolder, folderId: string, direction: BoardColumnMove): Promise<BoardColumnWrite> {
  const { readme, entries } = await readBoard(anchor);
  const columns = entries.filter((e) => e.folder);
  const at = columns.findIndex((e) => e.folder!._id === folderId);
  if (at < 0) return COLUMN_GONE;
  const beside = columns[direction === "earlier" ? at - 1 : at + 1];
  if (!beside) return { ok: false, status: 409, error: "That column can't move there." };
  const [from, to] = [entries.indexOf(columns[at]), entries.indexOf(beside)];
  [entries[from], entries[to]] = [entries[to], entries[from]];
  return (await writeBoardPhases(anchor, readme, entries)) ? { ok: true } : COLUMN_SAVE_FAILED;
}

/**
 * Makes the column whose folder is `folderId` the board's Done column,
 * or with null leaves the board with none. The Done column is the phase
 * of type `end`, and a board has one: every other phase that was `end`
 * becomes an ordinary one (a phase the README declares with no folder
 * too), and a `start` column chosen stops being where things start. A
 * card moved into the Done column is complete from then on, and one
 * already in it is complete at once: nothing is written on a card, it is
 * where the card is.
 *
 * On an Organization's Projects board a project's status is read from
 * exactly that (`isProjectCardInEndPhase`), and is stored on the project,
 * so the projects whose cards are in a column that just became or
 * stopped being the Done column have theirs worked out again.
 */
export async function setBoardDoneColumn(anchor: VaultFolder, folderId: string | null): Promise<BoardColumnWrite> {
  const { readme, entries } = await readBoard(anchor);
  const chosen = folderId === null ? null : entries.find((e) => e.folder?._id === folderId);
  if (chosen === undefined) return COLUMN_GONE;

  let changed = false;
  const affected: VaultFolder[] = [];
  for (const entry of entries) {
    const was = entry.def.type === "end";
    const is = entry === chosen;
    if (was === is) continue;
    changed = true;
    if (is) entry.def = { ...entry.def, type: "end" };
    else {
      const { type: _type, ...rest } = entry.def;
      entry.def = rest;
    }
    if (entry.folder) affected.push(entry.folder);
  }
  // Asked for what it has: nothing to write.
  if (!changed) return { ok: true };
  if (!(await writeBoardPhases(anchor, readme, entries))) return COLUMN_SAVE_FAILED;

  if (anchor.vault_root_key === "org") {
    const { recomputeProjectStatus } = await getProjectStatusModule();
    for (const folder of affected) {
      for (const card of await listPhaseCards({ name: folder.name, type: "normal", folder })) {
        const project = card.projectFolderId ? await getFolderById(card.projectFolderId) : undefined;
        if (project) await recomputeProjectStatus(project);
      }
    }
  }
  return { ok: true };
}

/** Whether none of these columns holds anything: no card, no README, no
 * folder. What a preset asks of a board (`applyBoardPreset`), and what
 * its setup page asks before offering one. */
export async function columnsHoldNothing(columns: VaultFolder[]): Promise<boolean> {
  return (await firstColumnInUse(columns)) === null;
}

async function firstColumnInUse(columns: VaultFolder[]): Promise<VaultFolder | null> {
  for (const column of columns) {
    const { folders, files } = await listFolderChildren(column.human_id, column._id);
    if (folders.length || files.length) return column;
  }
  return null;
}

/**
 * Sets the board's columns to a preset's (`kanbanPresets.ts`): its
 * columns in its order, with its Done column. Only for a board whose
 * columns hold nothing (Gerald, 2026-12-10): a preset is how a board is
 * started, and it never has to decide what becomes of a card. Nothing is
 * renamed and no card is moved, because there is none to move.
 *
 * So the board becomes the preset. A column it already has by one of the
 * preset's names is kept as that column; the ones the preset doesn't
 * have, empty as they are, are removed; the rest are made. The README's
 * `phases` are the preset's from then on (a phase it declared with no
 * folder goes with the columns), and its other fields and its text stay.
 * The folders are settled before the README is written, so a board caught
 * in between is still one a preset can be used on: doing it again
 * finishes it.
 */
export async function applyBoardPreset(anchor: VaultFolder, presetId: string): Promise<BoardColumnWrite> {
  const preset = findKanbanPreset(presetId);
  if (!preset) return { ok: false, status: 400, error: "There is no such preset." };
  const { readme, entries } = await readBoard(anchor);
  const existing = entries.flatMap((entry) => (entry.folder ? [entry.folder] : []));
  const inUse = await firstColumnInUse(existing);
  if (inUse) {
    return { ok: false, status: 409, error: `A preset is for a board with nothing on it yet, and "${inUse.name}" has something in it.` };
  }

  const next: BoardEntry[] = [];
  const kept = new Set<string>();
  for (const column of preset.columns) {
    const folder =
      existing.find((f) => !kept.has(f._id) && f.name.toLowerCase() === column.name.toLowerCase()) ??
      (await createVaultFolder({ human_id: anchor.human_id, name: column.name, parent_folder_id: anchor._id }));
    if (!folder) return COLUMN_SAVE_FAILED;
    kept.add(folder._id);
    next.push({ def: column.type ? { name: column.name, type: column.type } : { name: column.name }, folder, declared: true });
  }
  for (const folder of existing) {
    if (!kept.has(folder._id)) await deleteVaultFolderCascade(folder._id);
  }
  return (await writeBoardPhases(anchor, readme, next)) ? { ok: true } : COLUMN_SAVE_FAILED;
}

type CardFields = {
  title: string | null;
  targetFinish: string | null;
  guideHumanId: string | null;
  projectRef: string | null;
  archived: boolean;
};
const NO_CARD_FIELDS: CardFields = { title: null, targetFinish: null, guideHumanId: null, projectRef: null, archived: false };

function parseCardFrontmatter(content: string | null | undefined): CardFields {
  const { frontmatter } = splitFrontmatter(content ?? "");
  if (!frontmatter) return NO_CARD_FIELDS;
  let data: unknown;
  try {
    data = parseYaml(frontmatter);
  } catch {
    return NO_CARD_FIELDS;
  }
  const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  return {
    title: typeof obj.title === "string" ? obj.title : null,
    targetFinish: typeof obj.target_finish === "string" ? obj.target_finish : null,
    guideHumanId: typeof obj.guide === "string" ? obj.guide : null,
    projectRef: typeof obj.project === "string" ? obj.project : null,
    // Only `true` archives, as on a project's README (`parseProjectArchived`).
    archived: obj.archived === true,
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
      archived: parsed.archived,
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

