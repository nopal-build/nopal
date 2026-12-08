// =============================================================================
// Admin script: Backfill Organizations (vault-organizations, Phase A).
//
// Organizations are new (garden/3-growing/organizations.md): exactly one
// exists, Nopal (`NOPAL_ORGANIZATION_ID`), and both "every Human is already
// a Nopal member" and "every project belongs to Nopal" are meant to be true
// from day one, not something a human opts into. For every Human created
// (and every project folder created) BEFORE this rollout, that still needs
// an actual row/stamp — new ones get it automatically now
// (`setOrganizationMemberRole` isn't called at Human-creation time yet,
// so this also covers new Humans until that's wired in; project folders ARE
// already stamped at creation by `createVaultFolder`).
//
// For every Human in no Organization at all: adds them to one. Default
// role (Austin, 2026-11-02): platform `role` Super/Admin -> org role
// Guide; platform `role` Human -> org role Client. A rough default,
// meant to be hand-corrected afterward (direct DB edit — no org-management
// UI yet) for anyone it miscategorizes, e.g. a Human-platform-role Crafter.
//
// Which one (2026-12-07, when the NopaliTwo test Organization arrived):
// the Organization of whoever invited them, followed up the chain of
// invites; Nopal when that leads nowhere. So someone a NopaliTwo Guide
// invited isn't swept into Nopal, and neither is anyone already in
// another Organization. A potential client (`Human.unverifiedSince`) is
// left alone: they aren't a member of anything until someone vouches for
// them.
//
// For every `projects/<name>` Vault folder (and its descendants, since
// `organization_id` denormalizes the same way `vault_root_key` already
// does) with no `organization_id`: stamps Nopal's.
//
// Idempotent — safe to re-run.
// =============================================================================

import { query, formatRecord, merge } from "../generic.server";
import { NOPAL_ORGANIZATION_ID, setOrganizationMemberRole, getOrganizationsForHuman } from "../organizations.server";
import { isPotentialClient, type Human } from "../humans.server";
import type { VaultFolder } from "../vault.types";
import type { AdminScriptRunOpts, AdminScriptResult } from "./types";

const now = () => new Date().toISOString();

async function allHumans(): Promise<Human[]> {
  const result = await query<[Human[]]>(`SELECT * FROM humans`);
  return (result?.[0] ?? []).map(formatRecord);
}

async function projectFoldersMissingOrganization(): Promise<VaultFolder[]> {
  const result = await query<[VaultFolder[]]>(
    `SELECT * FROM vault_folders WHERE vault_root_key = "projects"`,
  );
  // `vault_root_key = "projects"` also matches the ROOT `projects`
  // container itself (every Vault Root carries its own key on itself, not
  // just its descendants — see vaultRoots.ts), which is NOT a project and
  // must never get `organization_id` (only actual projects — its direct
  // children — and their descendants do, same as `createVaultFolder`
  // only stamps a NEW project, never the root it's created under).
  // Caught live (2026-11-02): an earlier version of this script stamped
  // root containers too, which broke `getAccessibleProjectFolders`'s
  // "top-level only" filter (a project whose PARENT — the root — also
  // carried `organization_id` read as a false-positive "nested
  // descendant" and got silently dropped).
  return (result?.[0] ?? [])
    .map(formatRecord)
    .filter((f) => !f.organization_id && !!f.parent_folder_id);
}

function defaultRoleFor(human: Human): "Guide" | "Client" {
  return human.role === "Super" || human.role === "Admin" ? "Guide" : "Client";
}

/** The Organization someone in none should join: their inviter's, or
 * that inviter's inviter's, and so on; Nopal when nobody up the chain is
 * in one. Read from who is a member NOW, so the answer doesn't depend on
 * the order this run happens to reach people in. */
async function organizationToJoin(human: Human, humansById: Map<string, Human>): Promise<string> {
  const seen = new Set([human._id]);
  let inviter = human.invitedByHumanId ? humansById.get(human.invitedByHumanId) : undefined;
  while (inviter && !seen.has(inviter._id)) {
    const [first] = await getOrganizationsForHuman(inviter._id);
    if (first) return first.organization_id;
    seen.add(inviter._id);
    inviter = inviter.invitedByHumanId ? humansById.get(inviter.invitedByHumanId) : undefined;
  }
  return NOPAL_ORGANIZATION_ID;
}

export async function run({ dryRun, log }: AdminScriptRunOpts): Promise<AdminScriptResult> {
  const humans = await allHumans();
  const humansById = new Map(humans.map((h) => [h._id, h]));
  log(`Checking ${humans.length} human(s) for an Organization…${dryRun ? " (dry run)" : ""}`);

  // Decided for everyone before anyone is added, so nobody's answer is
  // changed by a membership this same run wrote a moment earlier.
  const toAdd: { human: Human; organizationId: string }[] = [];
  for (const human of humans) {
    if (isPotentialClient(human)) continue;
    if ((await getOrganizationsForHuman(human._id)).length > 0) continue;
    toAdd.push({ human, organizationId: await organizationToJoin(human, humansById) });
  }

  let membersAdded = 0;
  for (const { human, organizationId } of toAdd) {
    const role = defaultRoleFor(human);
    log(`  ${dryRun ? "would add" : "adding"} ${human.name ?? human.email} (${human._id}) to "${organizationId}" as ${role}`);
    if (!dryRun) await setOrganizationMemberRole(human._id, role, organizationId);
    membersAdded++;
  }

  const folders = await projectFoldersMissingOrganization();
  log(`Found ${folders.length} project folder(s) with no organization_id.`);
  let foldersStamped = 0;
  for (const folder of folders) {
    log(`  ${dryRun ? "would stamp" : "stamping"} "${folder.name}" (${folder._id}) -> ${NOPAL_ORGANIZATION_ID}`);
    if (!dryRun) {
      await merge("vault_folders", folder._id, { organization_id: NOPAL_ORGANIZATION_ID, updated_at: now() });
    }
    foldersStamped++;
  }

  const summary = `${dryRun ? "Dry run, nothing written — " : ""}${membersAdded} human(s) ${dryRun ? "would be " : ""}added to an Organization, ${foldersStamped} project folder(s) ${dryRun ? "would be " : ""}stamped.`;
  log(summary);
  return { summary };
}
