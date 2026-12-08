// Admin Scripts registry — the list of repair/maintenance scripts runnable
// from /maker/scripts (Super only), executed by the worker process
// (`packages/worker/worker.ts`) on the "admin-scripts" BullMQ queue
// (`adminScriptsQueue.server.ts`), with every run's outcome recorded to
// `admin_script_runs` (`adminScriptRuns.server.ts`).
//
// Why this exists instead of `npx vite-node scripts/whatever.ts` against a
// `fly proxy` tunnel: the worker already runs in production with the real
// DB credentials as live Fly secrets, and already has queue/log
// infrastructure (built for GraphLog) for a job that might take a while.
// Promoting a script here means "click Run in the admin UI" instead of a
// human copying a prod password into their own terminal. One-off/local
// debugging scripts (and non-repair tools like `pull-daily-logs.ts` or
// `visual-check.ts`, which need a browser or pull data DOWN rather than
// repair it in place) can still live under `webapp/scripts/` — only
// scripts expected to be RE-RUN regularly against production are worth
// promoting here.
//
// Adding a new script:
//   1. Write `run(opts: AdminScriptRunOpts): Promise<AdminScriptResult>` in
//      its own file under `data/adminScripts/`, using `opts.log` for every
//      progress line (never `console.log` — see `types.ts`'s own doc) and
//      honoring `opts.dryRun` for every real write, even if the original
//      script never had a dry-run mode — the Run form always offers the
//      checkbox, so every registered script must actually respect it.
//   2. APPEND it to REGISTRY below (don't insert earlier in the list) —
//      /maker/scripts/new shows scripts newest-first, and "newest"
//      just means "closest to the end of this array". Reordering existing
//      entries would misrepresent when they were actually added.
//   3. Give it a stable `name` (also used as the BullMQ job name and the
//      audit row's `script_name` — never rename one without migrating the
//      other).
//
// Retiring a script: once its own drift is believed fully cleaned up (or
// the bug it repairs can no longer happen), don't delete it outright —
// set `deprecated: { reason }` instead. It's still runnable (a repair can
// resurface in data nobody's looked at in a while) but /scripts/new shows
// it de-emphasized, in its own section, with the reason visible. Only
// delete a script once you're confident NOTHING in production could still
// need it.

import { run as runRecascadeSharedWith } from "./adminScripts/recascadeSharedWith.server";
import { run as runRepairDuplicateSkillsFolders } from "./adminScripts/repairDuplicateSkillsFolders.server";
import { run as runRepairDuplicateSkillFiles } from "./adminScripts/repairDuplicateSkillFiles.server";
import { run as runDedupeDailyLogReadmes } from "./adminScripts/migrateDedupeDailyLogReadmes.server";
import { run as runMergeDuplicateVaultFolders } from "./adminScripts/migrateMergeDuplicateVaultFolders.server";
import { run as runBackfillSharingRoles } from "./adminScripts/migrateBackfillSharingRoles.server";
import { run as runSyncsSkillsToFolderTypes } from "./adminScripts/migrateSyncsSkillsToFolderTypes.server";
import { run as runVaultRootKeys } from "./adminScripts/migrateVaultRootKeys.server";
import { run as runBackfillSyncedDailyLogDates } from "./adminScripts/backfillSyncedDailyLogDates.server";
import { run as runReseedGraphlogSkills } from "./adminScripts/reseedGraphlogSkills.server";
import { run as runDedupeSummaries } from "./adminScripts/dedupeSummaries.server";
import { run as runMergeSkillsSyncsCaseVariants } from "./adminScripts/migrateMergeSkillsSyncsCaseVariants.server";
import { run as runBackfillOrganizations } from "./adminScripts/backfillOrganizations.server";
import { run as runEnsureOrgKanbanBoard } from "./adminScripts/ensureOrgKanbanBoard.server";
import { run as runBackfillGuideProjectsBoard } from "./adminScripts/backfillGuideProjectsBoard.server";
import { run as runMigrateTrashedToArchived } from "./adminScripts/migrateTrashedToArchived.server";
import { run as runEnsureTestOrganization } from "./adminScripts/ensureTestOrganization.server";
import type { AdminScriptDefinition } from "./adminScripts/types";

export type { AdminScriptDefinition, AdminScriptRunOpts, AdminScriptResult } from "./adminScripts/types";

// Chronological, oldest first — see this file's own module doc before
// reordering. `listAdminScripts` returns this as-is; callers that want
// newest-first (the Run page) reverse it themselves.
const REGISTRY: AdminScriptDefinition[] = [
  {
    name: "recascade-shared-with",
    label: "Re-cascade shared_with",
    description:
      "Repairs folders that lost shared_with when created inside an already-shared project (a lazily-provisioned Skills folder, a photos subfolder added after sharing, etc). Union-only (never removes access) and idempotent.",
    run: runRecascadeSharedWith,
  },
  {
    name: "repair-duplicate-skills-folders",
    label: "Repair duplicate Skills folders",
    description:
      "Deletes the auto-provisioned duplicate Skills folder on projects that ended up with two (from a since-fixed pull-daily-logs race), keeping the real one. Idempotent.",
    run: runRepairDuplicateSkillsFolders,
  },
  {
    name: "migrate-dedupe-daily-log-readmes",
    label: "Dedupe daily-log readme.md mirrors",
    description:
      "Run AFTER \"Merge duplicate vault folders\" — removes extra readme.md mirrors left in a now-canonical folder, keeping whichever copy matches the real daily_logs content. Idempotent.",
    run: runDedupeDailyLogReadmes,
  },
  {
    name: "migrate-merge-duplicate-vault-folders",
    label: "Merge duplicate vault folders",
    description:
      "Merges same-named sibling folders left behind by a since-fixed race in folder creation — oldest becomes canonical, others' children/files are reparented onto it, then the empty duplicate is deleted. Idempotent.",
    run: runMergeDuplicateVaultFolders,
  },
  {
    name: "migrate-backfill-sharing-roles",
    label: "Backfill missing Sharing Roles",
    description:
      "For humans with legacy shared_with view access but no entry in a project's Sharing Roles list, adds one at the least-privileged role — fixes \"can view but every owner-gated action 403s\". Idempotent.",
    run: runBackfillSharingRoles,
  },
  {
    name: "migrate-syncs-skills-to-folder-types",
    label: "Migrate stray skills/syncs roots",
    description:
      "Moves any leftover top-level skills/syncs folders (from before they became Vault Folder Types) under personal/, tagging folder_type on every descendant. Idempotent.",
    deprecated: {
      reason:
        "One-time migration for the skills/syncs → Vault Folder Type rollout. Every human created since should already be on the new shape — keep only as a safety net for stragglers.",
    },
    run: runSyncsSkillsToFolderTypes,
  },
  {
    name: "migrate-vault-root-keys",
    label: "Backfill vault root keys",
    description:
      "Ensures every human's Vault Root Folders (daily-logs/projects/personal) exist and are tagged, re-homes stray root-level folders/files under the right root, and propagates vault_root_key to every descendant. Idempotent.",
    deprecated: {
      reason:
        "One-time migration for the vault-v2 rollout. Every human created since already gets Vault Root Folders at creation — keep only as a safety net for pre-rollout accounts.",
    },
    run: runVaultRootKeys,
  },
  {
    name: "backfill-synced-daily-log-dates",
    label: "Backfill synced Daily Log dates",
    description:
      "Recovers a missing date on already-synced Daily Logs files (syncs/Daily Logs/) from the filename itself, so sync-graph can pick them up as candidates. Idempotent.",
    argLabel: "Project name (optional — leave blank to scan every project)",
    run: runBackfillSyncedDailyLogDates,
  },
  {
    name: "reseed-graphlog-skills",
    label: "Reset GraphLog skills to current",
    description:
      "Sets every GraphLog project's skill files (not websites, not personal) to the current defaults from /maker/graphlog/defaults: creates missing ones, overwrites ones that differ (hand edits included; the replaced text is kept in this run's log), deletes legacy names. Skips a project while it runs. Try a dry run first. Idempotent.",
    argLabel: "Project name (optional — blank for every project)",
    run: runReseedGraphlogSkills,
  },
  {
    name: "dedupe-summaries",
    label: "Dedupe *-summary.md files",
    description:
      "Removes duplicate *-summary.md files in one folder created by a since-fixed PhyLog concurrent-retry bug, keeping the oldest copy. Idempotent.",
    argLabel: "Folder id",
    argRequired: true,
    run: runDedupeSummaries,
  },
  {
    name: "migrate-merge-skills-syncs-case-variants",
    label: "Merge case-variant Skills/Syncs folders",
    description:
      "Merges duplicate skills/syncs space folders that differ only by capitalization (e.g. 'Syncs' and 'syncs') into one properly-capitalized survivor — content merged (file-name collisions get an auto-dedupe suffix, never silently dropped), connector folders (e.g. a published sync-one-way folder) kept at their original id so a public link survives. Idempotent.",
    run: runMergeSkillsSyncsCaseVariants,
  },
  {
    name: "repair-duplicate-skill-files",
    label: "Repair duplicate Skill files",
    description:
      "Deletes duplicate files (KNOWLEDGE.md, GRAPH.md, ...) inside a Skills folder (any project's, or personal/skills) left by a since-fixed race in ensureSkillFile — keeps the oldest if copies are identical, or the non-default edit if one copy was hand-edited; disagreeing non-default copies are reported and skipped. Idempotent.",
    run: runRepairDuplicateSkillFiles,
  },
  {
    name: "backfill-organizations",
    label: "Backfill Organizations",
    description:
      "Adds every Human who is in no Organization to one — the one whose project they were invited to, else Nopal (role defaulted from platform role: Super/Admin -> Guide, Human -> Client — hand-correct any it miscategorizes; potential clients are left alone) — and stamps organization_id = Nopal onto every project folder that doesn't have one yet. Idempotent.",
    run: runBackfillOrganizations,
  },
  {
    name: "ensure-org-kanban-board",
    label: "Ensure Org Kanban Board",
    description:
      "Provisions the org/ Vault Root and its org/kanban-projects/ kanban-garden board (README + starter Seed/Discovery/Design/Done phase folders) for Nopal, and points organizations.kanban_folder_id at it — the vault-plumbing foundation for the Guide-facing All Projects Kanban view (garden/3-growing/guide-projects-phases.md). Idempotent.",
    argLabel: "Owner email (the Human who'll own the new org/kanban-projects folder)",
    argRequired: true,
    run: runEnsureOrgKanbanBoard,
  },
  {
    name: "backfill-guide-projects-board",
    label: "Backfill Guide Projects Board",
    description:
      "Creates a Kanban card for every existing project-n02 project not yet represented anywhere on its Organization's Projects board (website projects excluded) — completed projects land in the End-type phase, active projects in the Start-type phase (trashed projects are skipped entirely). Fails if a board doesn't exist yet: run \"Ensure Org Kanban Board\" first. Idempotent.",
    run: runBackfillGuideProjectsBoard,
  },
  {
    name: "migrate-trashed-to-archived",
    label: "Migrate Trashed Projects To Archived",
    description:
      "One-time correction: every project currently marked 'trashed' is moved to archived + completed instead, cancelling its 30-day trash-cleanup countdown — 'trashed' going forward is reserved for projects actually meant to be permanently deleted. Idempotent.",
    run: runMigrateTrashedToArchived,
  },
  {
    name: "ensure-test-organization",
    label: "Ensure Test Organization (NopaliTwo)",
    description:
      "Sets up NopaliTwo, a second Organization for trying sign-ups and onboarding in production without adding to Nopal: the Organization itself, a Guide account each for Gerald, Austin and Lucas at <name>+nopalitwo@nopal.build (platform role Human; no email is sent — they sign in at /login with a code, so the addresses must receive mail), its own Projects board, and a starter project so its Guides have the Maker. Mail that comes out of NopaliTwo only ever goes to nopal.build addresses. Idempotent.",
    run: runEnsureTestOrganization,
  },
];

const BY_NAME = new Map(REGISTRY.map((script) => [script.name, script]));

/** Chronological, oldest first (registration order — see module doc). */
export function listAdminScripts(): AdminScriptDefinition[] {
  return REGISTRY;
}

export function getAdminScript(name: string): AdminScriptDefinition | undefined {
  return BY_NAME.get(name);
}
