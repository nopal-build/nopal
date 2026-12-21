/**
 * `project-n02` — GraphLog's own container type (see the `graphlog` skill
 * for the full pipeline design, and `vaultFolderTypes.ts`'s "Container
 * types" doc). PhyLog/`project-n01` (this type's predecessor) has been
 * fully retired — `createVaultFolder` now tags every brand new project
 * (and `personal`) `project-n02` directly, and every retrofit path
 * (`ensureVaultRootFolders`/`getProjectFolders` in `vault.server.ts`)
 * converges on it too.
 *
 * This file owns:
 *
 *   - The DEFAULT `skills/KNOWLEDGE.md` / `GRAPH.md` / `GRAPH_STRUCTURE.md` /
 *     `EFFORTS.md` content every `project-n02` gets seeded with
 *     (`graphLogDefaults.server.ts`),
 *     and the seeding logic itself (`ensureProjectN02`).
 *   - The `Graph` space's own find/ensure helpers (`ensureProjectGraphFolder`)
 *     — `sync-graph`'s output location, lazily created the first time
 *     there's an actual `graph-log-*.md` file to write (same "create on
 *     first real write" convention `skills` doesn't need, since that one's
 *     seeded up front instead).
 */

import {
  createFileRef,
  createVaultFolder,
  deleteFileRef,
  getFileRefById,
  getFolderById,
  listFolderChildren,
  updateFileRef,
  type VaultFolder,
} from "./vault.server";
import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import { splitFrontmatter } from "./project.types";
import { merge } from "./generic.server";
import { getAllEffectiveGraphLogDefaultSkills, type GraphLogDefaultStage } from "./graphLogDefaults.server";
import { systemVaultFolderKey } from "./vault.server";
import { CONTAINER_FOLDER_TYPES, isContainerFolderTypeKey, isProjectN03Folder, isWebsiteFolder } from "./vaultFolderTypes";

// ─── Seeding ────────────────────────────────────────────────────────────

async function ensureSkillFile(
  humanId: string,
  skillsFolderId: string,
  name: string,
  defaultContent: string,
): Promise<void> {
  const { files } = await listFolderChildren(humanId, skillsFolderId);
  if (files.some((f) => f.name.toLowerCase() === name.toLowerCase())) return;
  // Deterministic id — same check-then-create race `applyProjectN02Shape`'s
  // own Skills-FOLDER creation already closed (see its own comment just
  // below), but this file-level create used to be missing it: two
  // `ensureProjectN02` calls landing close together for the same human
  // (e.g. two server processes, or two requests racing right after a
  // deploy) could each see "no KNOWLEDGE.md yet" before either write
  // committed, and both create one with a fresh random id — genuine
  // duplicate files (see the `repair-duplicate-skill-files` admin script,
  // the cleanup for every one this already produced). A deterministic id
  // makes concurrent creates converge on the same UPSERT instead.
  await createFileRef({
    human_id: humanId,
    name,
    content: defaultContent,
    content_type: "text/markdown",
    folder_id: skillsFolderId,
    id: systemVaultFolderKey(humanId, name, skillsFolderId),
  });
}

/**
 * The actual retag+seed mechanics, split out from `ensureProjectN02` as
 * its own function for callers that want the mechanics directly.
 * Idempotent — safe to call on a folder that's already fully
 * project-n02-shaped.
 */
export async function applyProjectN02Shape(folder: VaultFolder): Promise<VaultFolder> {
  let current = folder;
  if (current.folder_type !== "project-n02" || !current.is_folder_type_root) {
    const updated = await merge("vault_folders", current._id, {
      folder_type: "project-n02",
      is_folder_type_root: true,
      updated_at: new Date().toISOString(),
    });
    if (updated) current = (await getFolderById(current._id)) ?? current;
  }

  const { folders } = await listFolderChildren(current.human_id, current._id);
  // Deterministic-pick + deterministic-id, to close a real, confirmed
  // check-then-create race that once produced duplicate "Skills" folders
  // on several real projects (see the `graphlog` skill's own writeup).
  let skillsFolder: VaultFolder | undefined = folders
    .filter((f) => f.is_folder_type_root && f.folder_type === "skills")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (!skillsFolder) {
    skillsFolder = await createVaultFolder({
      human_id: current.human_id,
      name: "Skills",
      parent_folder_id: current._id,
      folder_type: "skills",
      id: systemVaultFolderKey(current.human_id, "Skills", current._id),
    });
  }
  if (skillsFolder) {
    // Seeds with the CURRENT effective defaults (an admin's override, if
    // set, else the hardcoded built-in) -- not a stale hardcoded string,
    // so a change made on /maker/graphlog/defaults applies to
    // every project created from that point on.
    const effective = await getAllEffectiveGraphLogDefaultSkills();
    await Promise.all(
      (Object.keys(SKILL_FILE_NAMES) as GraphLogDefaultStage[]).map((stage) =>
        ensureSkillFile(current.human_id, skillsFolder._id, SKILL_FILE_NAMES[stage], effective[stage].content),
      ),
    );
  }

  return current;
}

// ─── Reseeding (retroactive) ───────────────────────────────────────────

/** The five seeded skill file names, keyed the same way
 * `getAllEffectiveGraphLogDefaultSkills` keys its result. One table for
 * both seeding (`applyProjectN02Shape`, create-if-missing) and
 * reseeding (`reseedProjectN02Skills`, overwrite), so the two cannot
 * drift apart. `projectView` maps to `EFFORTS.md`: the stage kept its
 * name when the file people edit was renamed on 2026-09-16 (see
 * `LEGACY_SKILL_FILE_NAMES`). */
export const SKILL_FILE_NAMES: Record<GraphLogDefaultStage, string> = {
  knowledge: "KNOWLEDGE.md",
  filing: "FILING.md",
  graph: "GRAPH.md",
  graphStructure: "GRAPH_STRUCTURE.md",
  projectView: "EFFORTS.md",
  voice: "VOICE.md",
  sow: "SOW.md",
  brief: "BRIEF.md",
  outline: "OUTLINE.md",
};

/** Retired skill file names, each mapped to what replaced it, deleted by
 * `reseedProjectN02Skills` (and so by the "Reset GraphLog skills to
 * current" admin script, which can delete on a project whatever the
 * acting person's role). Kept reserved (below) too: a leftover that is
 * neither seeded nor reserved would be folded into every stage's prompt
 * as an extra, which is worse than either.
 *
 * The three CAPTURE files are PhyLog's, retired in September 2026 when
 * GraphLog's graph stage replaced capture. Nothing deleted them, so on
 * the projects that still had them (TUFF last) they rode into every
 * GraphLog prompt as extras for two months (2026-10-20). */
const LEGACY_SKILL_FILE_NAMES: Record<string, string> = {
  "PROJECT_VIEW.md": "EFFORTS.md",
  "CAPTURE.md": "GRAPH.md",
  "PRE_CAPTURE.md": "GRAPH.md",
  "POST_CAPTURE.md": "GRAPH.md",
};

export type SkillReseedOutcome = "reseeded" | "unchanged" | "created" | "removed";

export type SkillReseedEntry = {
  file: string;
  outcome: SkillReseedOutcome;
  /** What a `"reseeded"` or `"removed"` file held before, so a caller can
   * keep a copy of a person's own edits (the admin script logs it). */
  previous?: string;
};

/**
 * Force-overwrites this project's `skills/*.md` files with the CURRENT
 * effective defaults (an admin override on `/maker/graphlog/
 * defaults` if one is set, else the hardcoded built-in) — the
 * retroactive half `applyProjectN02Shape`'s own seeding deliberately
 * isn't (see that function's doc: brand-new projects only). This is the
 * Vault's own "More Actions" → Reseed GraphLog Skills entry
 * (`fruits/app/routes/vault.tsx`), replacing the need to run
 * `scripts/reseed-graphlog-skills.ts` by hand every time a default
 * changes.
 *
 * Deliberately does NOT try to guess whether a file "looks hand-edited"
 * the way that script's fingerprint list does — this is triggered by a
 * human looking at THIS one project in the Vault and explicitly asking
 * to reseed it, so that judgment call is theirs at the point of the
 * click (the confirm dialog), not a hand-maintained fingerprint's. A
 * file whose content already equals the current default is left
 * untouched and reported `"unchanged"` rather than rewritten, so
 * re-clicking this after it already ran is always a no-op. A project
 * with no `skills` folder yet reports nothing (nothing to reseed —
 * the next `ensureProjectN02` call creates it from scratch instead).
 *
 * A seeded file that is MISSING is created (`"created"`), not skipped:
 * a project that predates a new seeded file (VOICE.md, 2026-09-16) or a
 * rename (PROJECT_VIEW.md to EFFORTS.md, same day) gets the file from
 * the same click that refreshes the others. A legacy name still sitting
 * beside its successor is deleted (`"removed"`) so it never rides into
 * a prompt as an extra file.
 */
export async function reseedProjectN02Skills(
  folder: VaultFolder,
  opts: { dryRun?: boolean } = {},
): Promise<SkillReseedEntry[]> {
  const write = !opts.dryRun;
  const { folders } = await listFolderChildren(folder.human_id, folder._id);
  const skillsFolder = folders.find((f) => f.is_folder_type_root && f.folder_type === "skills");
  if (!skillsFolder) return [];

  const { files } = await listFolderChildren(folder.human_id, skillsFolder._id);
  const effective = await getAllEffectiveGraphLogDefaultSkills();

  const results: SkillReseedEntry[] = [];
  for (const stage of Object.keys(SKILL_FILE_NAMES) as GraphLogDefaultStage[]) {
    const file = SKILL_FILE_NAMES[stage];
    const nextContent = effective[stage].content;
    const listing = files.find((f) => f.name.toLowerCase() === file.toLowerCase());
    if (!listing) {
      if (write) await createFileRef({
        human_id: folder.human_id,
        name: file,
        content: nextContent,
        content_type: "text/markdown",
        folder_id: skillsFolder._id,
      });
      results.push({ file, outcome: "created" });
      continue;
    }
    const current = await getFileRefById(listing._id);
    const currentContent = current?.content ?? "";
    if (currentContent === nextContent) {
      results.push({ file, outcome: "unchanged" });
      continue;
    }
    if (write) await updateFileRef(listing._id, { content: nextContent });
    results.push({ file, outcome: "reseeded", previous: currentContent });
  }
  for (const legacy of Object.keys(LEGACY_SKILL_FILE_NAMES)) {
    const listing = files.find((f) => f.name.toLowerCase() === legacy.toLowerCase());
    if (!listing) continue;
    const previous = (await getFileRefById(listing._id))?.content ?? "";
    if (write) await deleteFileRef(listing._id);
    results.push({ file: legacy, outcome: "removed", previous });
  }
  return results;
}

/**
 * Idempotently ensures `folder` (a project, or the `personal` root) is
 * tagged `project-n02` and has a `skills` folder seeded with the four
 * default GraphLog skill files — safe to call on every access (a no-op
 * once everything already exists). Returns the up-to-date folder record.
 */
export async function ensureProjectN02(folder: VaultFolder): Promise<VaultFolder> {
  return applyProjectN02Shape(folder);
}

/**
 * Resolves `folderId`, verifies it's actually a `project-n02` folder (a
 * project, or `personal`), and retrofits it (stamping the type + seeding
 * default skills) if it predates this type. This is the chokepoint every
 * GraphLog CLI/API entry point should run a `--project` path through.
 */
export async function resolveProjectN02(
  folderId: string,
): Promise<{ ok: true; folder: VaultFolder } | { ok: false; error: string }> {
  const folder = await getFolderById(folderId);
  if (!folder) return { ok: false, error: "Folder not found" };

  const isPersonalRoot = !folder.parent_folder_id && folder.vault_root_key === "personal";
  let isProjectFolder = false;
  if (!isPersonalRoot && folder.parent_folder_id) {
    const parent = await getFolderById(folder.parent_folder_id);
    isProjectFolder = !!parent && !parent.parent_folder_id && parent.vault_root_key === "projects";
  }
  const alreadyTagged = folder.folder_type === "project-n02" && folder.is_folder_type_root;

  if (!isPersonalRoot && !isProjectFolder && !alreadyTagged) {
    return {
      ok: false,
      error: "This isn't a project — pass a path like 'projects/sunny' or 'personal'",
    };
  }

  // A folder can carry a DIFFERENT recognized container type (today, only
  // `website` — see `vaultFolderTypes.ts`) — fail closed rather than
  // silently retagging it into a GraphLog-managed project-n02 shape, which
  // would clobber it (no Skills folder needed/wanted there, and GraphLog
  // has no business writing into a website project's content).
  if (
    isContainerFolderTypeKey(folder.folder_type) &&
    folder.is_folder_type_root &&
    folder.folder_type !== "project-n02"
  ) {
    return {
      ok: false,
      error: `This is a ${CONTAINER_FOLDER_TYPES[folder.folder_type].label} project, not a GraphLog project`,
    };
  }

  return { ok: true, folder: await ensureProjectN02(folder) };
}

// ─── Graph space (`sync-graph`'s output) ───────────────────────────────

/** Read-only lookup, no side effect — exported so `sync-graph` can check
 * whether ANY graph-log history already exists yet without forcing the
 * folder into existence just to look. */
export async function findProjectGraphFolder(projectFolder: VaultFolder): Promise<VaultFolder | null> {
  const { folders } = await listFolderChildren(projectFolder.human_id, projectFolder._id);
  // Oldest-first, same defensive convention as `applyProjectN02Shape`'s own
  // Skills-folder pick — belt-and-suspenders against any duplicate a past
  // race already left behind (see `ensureProjectGraphFolder`'s own comment
  // for the actual fix).
  return (
    folders
      .filter((f) => f.is_folder_type_root && f.folder_type === "graph")
      .sort((a, b) => a.created_at.localeCompare(b.created_at))[0] ?? null
  );
}

/** Idempotently ensures the project's `Graph` space folder exists — unlike
 * `skills`, NOT auto-seeded at project creation; `sync-graph` calls this
 * lazily, the first time it actually has a `graph-log-*.md` file to
 * write. */
export async function ensureProjectGraphFolder(projectFolder: VaultFolder): Promise<VaultFolder> {
  // A website has no graph (`isWebsiteFolder`).
  if (isWebsiteFolder(projectFolder)) throw new Error("A website has no graph");
  // Nor does a `project-n03`.
  if (isProjectN03Folder(projectFolder)) throw new Error("A project-n03 project has no graph");
  const existing = await findProjectGraphFolder(projectFolder);
  if (existing) return existing;
  // Same deterministic-id fix as `applyProjectN02Shape`'s own Skills-folder
  // bug and `dailyLogSync.server.ts`'s syncs/Daily-Logs folders — this
  // check-then-create had the exact same unprotected race (see the
  // `graphlog` skill's "Known, NOT yet checked" note, now confirmed and
  // closed here too).
  const created = await createVaultFolder({
    human_id: projectFolder.human_id,
    name: "Graph",
    parent_folder_id: projectFolder._id,
    folder_type: "graph",
    id: systemVaultFolderKey(projectFolder.human_id, "Graph", projectFolder._id),
  });
  if (!created) throw new Error("Failed to create the project's Graph folder");
  return created;
}

// ─── Skill files (read by every GraphLog stage) ───────────────────────
// Kept independent (not shared with any other pipeline) — small, self-
// contained duplication over a cross-module dependency. Same
// reasoning `graphLogDefaults.server.ts` already gives for duplicating
// `SKIP_MARKER`.

const SKIP_MARKER = "skip";

/** True when `content` means "do nothing" for a given GraphLog stage — the
 * first non-blank line is exactly "skip", case-insensitive. Missing/empty
 * content is ALSO treated as skip. */
export function isSkipInstruction(content: string | null | undefined): boolean {
  if (!content) return true;
  const firstLine = content.split("\n").find((line) => line.trim().length > 0);
  return (firstLine?.trim().toLowerCase() ?? "") === SKIP_MARKER;
}

/** What a stage's skill file actually SAYS, as opposed to whether the
 * stage runs. `isSkipInstruction` above folds "missing" and "skip"
 * together on purpose — both mean don't run — and that folding is
 * correct for control flow but wrong for reporting: a project whose
 * `EFFORTS.md` was never seeded looks identical, in the run record,
 * to one whose owner deliberately wrote `skip`. The first is a broken
 * project silently producing an empty README; the second is a working
 * one. Callers use `isSkipInstruction` to decide whether to run and this
 * to decide whether to say anything about it. */
export type StageSkillDisposition = "missing" | "skip" | "instructions";

export function classifyStageSkill(content: string | null | undefined): StageSkillDisposition {
  // Deliberately the SAME first branch as `isSkipInstruction` above, not
  // a tidier `content.trim().length === 0`. A whitespace-only file is
  // already treated as instructions there (the blank-line scan finds no
  // first line, and "" is not "skip"), so trimming here would make the
  // two disagree about a case one of them decides the stage runs on.
  // This split is about what gets REPORTED; it must never change what
  // runs. Guarded by the lockstep assertion in loadBearingBehaviors.
  if (!content) return "missing";
  const firstLine = content.split("\n").find((line) => line.trim().length > 0);
  return (firstLine?.trim().toLowerCase() ?? "") === SKIP_MARKER ? "skip" : "instructions";
}

/** Reads a project-n02's `skills/<name>` file content, or null if it (or
 * the skills folder itself) doesn't exist — malformed/missing is always
 * treated as "no instructions", never a hard failure. Shared by every
 * GraphLog stage. */
export async function getProjectStageSkill(
  projectFolder: { human_id: string; _id: string },
  name: string,
): Promise<string | null> {
  const { folders } = await listFolderChildren(projectFolder.human_id, projectFolder._id);
  const skillsFolder = folders.find((f) => f.is_folder_type_root && f.folder_type === "skills");
  if (!skillsFolder) return null;
  const { files } = await listFolderChildren(projectFolder.human_id, skillsFolder._id);
  const listing = files.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (!listing) return null;
  const file = await getFileRefById(listing._id);
  return file?.content ?? null;
}

/** The GraphLog skill file names a stage already fetches by name —
 * excluded from `listExtraSkillFiles` below so a reference file never gets
 * folded into a prompt twice. `voice.md` is fetched by graph-project-view
 * alone and must stay out of the other stages' prompts; `project_view.md`
 * is the pre-2026-09-16 name of `efforts.md`, reserved so a project that
 * has not been reseeded yet does not start feeding its old README skill
 * into every stage. */
export const RESERVED_SKILL_FILE_NAMES = new Set([
  "knowledge.md",
  // Read by sync-knowledge's filing call alone. Without this line the
  // filing skill would be folded into every other stage's prompt as an
  // extra, and every fingerprint would move.
  "filing.md",
  "graph.md",
  "graph_structure.md",
  "efforts.md",
  "project_view.md",
  "voice.md",
  // Read by the sow stage alone (`sow.server.ts`): how a seed packet's
  // file becomes seed. Reserved for the same reason as filing.md.
  "sow.md",
  // Read by the brief stage alone (`brief.server.ts`): a letter's brief
  // from the graph. Reserved for the same reason as filing.md.
  "brief.md",
  // Read by the brief stage's outline call alone (`outline.server.ts`).
  "outline.md",
  "skill.md",
  // PhyLog's retired files (`LEGACY_SKILL_FILE_NAMES`): never an extra,
  // even before a reseed deletes them.
  "capture.md",
  "pre_capture.md",
  "post_capture.md",
]);

/** Any OTHER file a project owner drops into `skills/` — auto-folded into
 * every GraphLog stage's prompt, never gated behind a tool call a model
 * might skip. Sorted by name for stable prompts across runs. */
export async function listExtraSkillFiles(
  projectFolder: { human_id: string; _id: string },
): Promise<{ name: string; content: string }[]> {
  const { folders } = await listFolderChildren(projectFolder.human_id, projectFolder._id);
  const skillsFolder = folders.find((f) => f.is_folder_type_root && f.folder_type === "skills");
  if (!skillsFolder) return [];
  const { files } = await listFolderChildren(projectFolder.human_id, skillsFolder._id);
  const extras = files.filter((f) => !RESERVED_SKILL_FILE_NAMES.has(f.name.toLowerCase()));
  const withContent = await Promise.all(
    extras.map(async (f) => {
      const file = await getFileRefById(f._id);
      return { name: f.name, content: (file?.content ?? "").trim() };
    }),
  );
  return withContent.filter((f) => f.content.length > 0).sort((a, b) => a.name.localeCompare(b.name));
}

/** What a stage's model actually reads as its instructions: the stage's
 * own skill, the general `SKILL.md`, and every extra skill file, in that
 * order. Every agentic stage used to build this join inline; it lives
 * here so the fingerprint is taken over exactly the text that reaches
 * the prompt.
 *
 * `fingerprint` is why this exists. Every stage decides "up to date" from
 * a hash of its INPUTS (source files, the day files, the structure), and
 * none of those hashes sees the skill. So a rewritten skill produces
 * nothing for existing output: the past keeps the old skill's output and
 * only new content meets the new rules. Confirmed on Crouch Casita on
 * 2026-09-15, the day after PR #48 rewrote all three skills and a
 * reseed-then-run was a clean no-op.
 *
 * DELIBERATELY NOT a cache key. Austin's call, same day: a skill under
 * revision is uploaded and run on one or two projects over and over,
 * and rebuilding every project automatically on each upload would be
 * waste. So the fingerprint is STAMPED onto what each stage writes
 * (`skillFingerprint` on sidecars, day files and `graph-structure.md`,
 * `appliedSkillFingerprint` beside `appliedByProjectView`), every run
 * REPORTS how much of a project's output is under an older skill, and a
 * rebuild is a person's choice per project: the Vault's "Rerun GraphLog
 * Outputs" (`rerun-outputs` job, `rebuildStale` on the two view stages)
 * re-threads and rewrites the README only where the stamp is stale, and
 * never touches the graph; the graph itself is only ever rebuilt by
 * `reset-graph`, in red, because that is the expensive one.
 *
 * The model and effort a stage runs on (`STAGE_DEFAULTS`) are not part
 * of this. Changing the model is a cost decision, not a change to what
 * the output should say. */
/** graph-project-view's extras: `VOICE.md` first, then the project's own
 * extra files. The voice file is reserved (never an extra on its own), so
 * this is the one place it enters a prompt, and putting it first keeps
 * its position stable whatever else a project drops into `skills/`. A
 * blank or missing voice file adds nothing. */
export function withVoiceFirst(
  voice: string | null,
  extraSkillFiles: { name: string; content: string }[],
): { name: string; content: string }[] {
  const trimmed = voice?.trim() ?? "";
  return trimmed.length > 0 ? [{ name: "VOICE.md", content: trimmed }, ...extraSkillFiles] : extraSkillFiles;
}

export function composeStageSkill(
  skill: string | null,
  generalSkill: string | null,
  extraSkillFiles: { name: string; content: string }[],
): { content: string; fingerprint: string } {
  const content = [skill, generalSkill, ...extraSkillFiles.map((f) => `## ${f.name}\n\n${f.content}`)]
    .filter(Boolean)
    .join("\n\n");
  return { content, fingerprint: createHash("sha256").update(content).digest("hex").slice(0, 16) };
}

/** The `skillFingerprint` a GraphLog stage stamped into a file's front
 * matter when it wrote it, or null when the file predates stamping or
 * has no readable front matter. Compared against `composeStageSkill`'s
 * current fingerprint to report drift; never used to decide a rerun on
 * its own (see that function's doc). */
export function readSkillFingerprint(content: string | null | undefined): string | null {
  if (!content) return null;
  const { frontmatter } = splitFrontmatter(content);
  if (!frontmatter) return null;
  try {
    const data = parseYaml(frontmatter) as Record<string, unknown> | null;
    const fp = data?.skillFingerprint;
    return typeof fp === "string" ? fp : null;
  } catch {
    return null;
  }
}
