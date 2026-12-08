// =============================================================================
// Admin script: Ensure Test Organization (NopaliTwo).
//
// Nopal is the real Organization: its Org page, its Projects board and its
// potential clients are the business's own. NopaliTwo is a second one, in
// the same production database, for trying sign-ups and onboarding without
// adding any of that to Nopal (Gerald, 2026-12-07).
//
// Makes, each only if it isn't there already:
//
//   - the Organization `nopalitwo`, named "NopaliTwo";
//   - a Guide of it for Gerald, Austin and Lucas, at
//     `<name>+nopalitwo@nopal.build`. These are accounts of their own, not
//     their real ones: which Organization someone acts in is which
//     Organization they were added to first (`organizationOf`), so the
//     address they sign in with is what picks it. Platform role Human, not
//     Admin: an admin sees every Organization's projects in the Maker,
//     which is the mixing this is here to avoid. Each gets a Vault, as
//     anyone invited does;
//   - NopaliTwo's own Projects board (`ensureKanbanBoardFor`), owned by
//     the first of them;
//   - one project, "NopaliTwo Sandbox". Only an admin or someone already
//     guiding a project gets the Maker and may start one
//     (`canStartProject`, ADR-026), and NopaliTwo has no admin. An
//     Organization's Guide guides every project in it, so this one is
//     enough for all three to start more from.
//
// Mail that comes out of NopaliTwo goes only to nopal.build addresses
// (`mailDomainsOf`, `organizations.server.ts`), so a sign-up tried here
// with a made-up address reaches nobody; try them with `+tag` addresses.
//
// Sends no email. They sign in at /login with a code sent to the address,
// so each of the three has to be able to receive mail: a `+nopalitwo`
// address reaches the inbox of the plain one wherever the mail provider
// delivers plus addresses.
//
// Idempotent — safe to re-run; a second run adds only what is missing.
// =============================================================================

import { createHuman, getHumanByEmail, type Human } from "../humans.server";
import { provisionNewUserVault } from "../dailyLog.server";
import {
  ensureOrganization,
  getOrganization,
  getOrganizationsForHuman,
  setOrganizationMemberRole,
  NOPALITWO_ORGANIZATION_ID,
} from "../organizations.server";
import { createVaultFolder, ensureVaultRootFolders } from "../vault.server";
import { listEveryProject } from "../projectSharing.server";
import { openSeedRound } from "../seedPackets.server";
import { createBoardCardForNewProject } from "../guideProjectsBoard.server";
import { ensureKanbanBoardFor } from "./ensureOrgKanbanBoard.server";
import type { AdminScriptRunOpts, AdminScriptResult } from "./types";

export const TEST_ORGANIZATION = { id: NOPALITWO_ORGANIZATION_ID, name: "NopaliTwo" } as const;

// The name says which account it is wherever the two sit side by side
// (an admin's list of everyone, a "Login as user" picker).
const GUIDES = ["Gerald", "Austin", "Lucas"].map((first) => ({
  name: `${first} (NopaliTwo)`,
  email: `${first.toLowerCase()}+${TEST_ORGANIZATION.id}@nopal.build`,
}));

const STARTER_PROJECT = "NopaliTwo Sandbox";

export async function run({ dryRun, log }: AdminScriptRunOpts): Promise<AdminScriptResult> {
  const { id: organizationId, name: organizationName } = TEST_ORGANIZATION;
  const would = dryRun ? "would " : "";

  // Looked at before anything is written: an address that already signs
  // in to some other account (as its alias) would make THAT account a
  // NopaliTwo Guide, which is nobody's intent.
  const existing = new Map<string, Human>();
  for (const { email } of GUIDES) {
    const human = await getHumanByEmail(email);
    if (!human) continue;
    if (human.email.trim().toLowerCase() !== email) {
      throw new Error(`${email} is an alias on ${human.email}'s account — remove the alias there first, then run this again.`);
    }
    existing.set(email, human);
  }

  let made = 0;

  if (await getOrganization(organizationId)) {
    log(`Organization "${organizationId}" already exists — keeping it as it is.`);
  } else {
    log(`${would}create Organization "${organizationId}" (${organizationName})`);
    if (!dryRun && !(await ensureOrganization(organizationId, organizationName))) {
      throw new Error(`Failed to create Organization "${organizationId}".`);
    }
    made++;
  }

  const guides: Human[] = [];
  for (const { name, email } of GUIDES) {
    let human = existing.get(email);
    if (human) {
      log(`  ${email} already has an account (${human._id}).`);
    } else {
      log(`  ${would}create ${name} <${email}>, with a Vault`);
      made++;
      if (dryRun) continue;
      human = await createHuman({ email, name, role: "Human" });
      if (!human) throw new Error(`Failed to create an account for ${email}.`);
      await provisionNewUserVault(human._id);
    }
    guides.push(human);

    const memberships = await getOrganizationsForHuman(human._id);
    const here = memberships.find((m) => m.organization_id === organizationId);
    if (here?.role !== "Guide") {
      log(`  ${would}make ${email} a Guide of "${organizationId}"`);
      if (!dryRun) await setOrganizationMemberRole(human._id, "Guide", organizationId);
      made++;
    }
    if (memberships[0] && memberships[0].organization_id !== organizationId) {
      log(
        `  ! ${email} was added to "${memberships[0].organization_id}" first, so that is the Organization they act in. Remove that membership for them to act in "${organizationId}".`,
      );
    }
  }

  const [owner] = guides;
  if (!owner) {
    // Only a dry run with no accounts yet gets here: nobody to own a board.
    log(`  would create ${organizationName}'s Projects board and the "${STARTER_PROJECT}" project, owned by ${GUIDES[0].email}`);
    return { summary: `Dry run, nothing written — ${made} thing(s) would be made, then the Projects board and "${STARTER_PROJECT}".` };
  }

  if (dryRun && !(await getOrganization(organizationId))) {
    log(`  would create ${organizationName}'s Projects board, owned by ${owner.email}`);
  } else {
    const board = await ensureKanbanBoardFor(organizationId, owner, { dryRun, log });
    log(`  ${board.summary}`);
  }

  const projects = (await listEveryProject()).filter(({ folder }) => folder.organization_id === organizationId);
  if (projects.length > 0) {
    log(`  "${organizationId}" already has ${projects.length} project(s) — no starter project needed.`);
  } else {
    log(`  ${would}create the "${STARTER_PROJECT}" project, owned by ${owner.email}`);
    made++;
    if (!dryRun) {
      const root = (await ensureVaultRootFolders(owner._id)).find((r) => r.vault_root_key === "projects");
      if (!root) throw new Error(`${owner.email} has no projects folder to put "${STARTER_PROJECT}" in.`);
      const folder = await createVaultFolder({
        human_id: owner._id,
        name: STARTER_PROJECT,
        parent_folder_id: root._id,
        organization_id: organizationId,
      });
      if (!folder) throw new Error(`Failed to create the "${STARTER_PROJECT}" project.`);
      // As starting one in the Maker does (`startProject`, fruits).
      await openSeedRound(folder._id, owner._id);
      await createBoardCardForNewProject(folder, owner._id);
    }
  }

  const summary = dryRun
    ? `Dry run, nothing written — ${made} thing(s) would be made for "${organizationId}".`
    : `"${organizationId}" is set up: ${made} thing(s) made this run. Guides: ${guides.map((g) => g.email).join(", ")}.`;
  log(summary);
  return { summary };
}
