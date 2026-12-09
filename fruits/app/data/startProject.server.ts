// app/data/startProject.server.ts
// Starting a project (ADR-026): the one path, whichever door it comes
// through (the Maker's form, the folder API for the CLI's `vault mkdir`).
// Who may: an admin, or someone already guiding one (`canStartProject`).
// A name, trimmed, and not one this person already has. The folder goes
// under their own `projects` root, where `createVaultFolder` makes it a
// project and seeds its Skills; they read as its Guide (`withCreator`)
// with nothing written to the README.
//
// A `project-n03` project starts here too, when asked for by name: only
// for who may create one (`canCreateFolderType`: staff, for now), seeded
// with its first camp instead of Skills (`projectN03.server.ts`), and
// with no seeding round or board card, which it doesn't have yet.
import { canStartProject } from "robustness-core/data/projectSharing.server";
import type { Human } from "robustness-core/data/humans.server";
import { createVaultFolder, ensureVaultRootFolders, listFolderChildren } from "robustness-core/data/vault.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { canCreateFolderType } from "robustness-core/data/vaultFolderTypes";
import { openSeedRound } from "robustness-core/data/seedPackets.server";
import { createBoardCardForNewProject } from "robustness-core/data/guideProjectsBoard.server";

export type StartProjectResult = { ok: true; folder: VaultFolder } | { ok: false; error: string; status: 400 | 403 | 409 | 500 };

/** The kinds of project `startProject` starts. A website is a folder a
 * Super makes in the Vault, not one of these. */
export const STARTABLE_PROJECT_TYPES = ["project-n02", "project-n03"] as const;
export type StartableProjectType = (typeof STARTABLE_PROJECT_TYPES)[number];

export function isStartableProjectType(value: unknown): value is StartableProjectType {
  return (STARTABLE_PROJECT_TYPES as readonly unknown[]).includes(value);
}

export async function startProject(
  user: Pick<Human, "_id" | "role">,
  rawName: string,
  type: StartableProjectType = "project-n02",
): Promise<StartProjectResult> {
  if (!(await canStartProject(user))) return { ok: false, error: "Start a project in the Maker", status: 403 };
  if (!canCreateFolderType(type, user.role)) return { ok: false, error: "You can't start that kind of project", status: 403 };
  const name = rawName.trim();
  if (!name) return { ok: false, error: "Give the project a name.", status: 400 };

  const root = (await ensureVaultRootFolders(user._id)).find((r) => r.vault_root_key === "projects");
  if (!root) return { ok: false, error: "Your Vault has no projects folder yet. Try again.", status: 500 };
  const { folders } = await listFolderChildren(user._id, root._id);
  if (folders.some((f) => f.name.trim().toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `You already have a project called "${name}".`, status: 409 };
  }
  const folder = await createVaultFolder({
    human_id: user._id,
    name,
    parent_folder_id: root._id,
    // Left unsaid for the default, which `createVaultFolder` gives every
    // new project itself.
    folder_type: type === "project-n02" ? undefined : type,
  });
  if (!folder) return { ok: false, error: "The project didn't save. Try again.", status: 500 };
  if (type === "project-n03") return { ok: true, folder };
  // A new project opens with a seeding round (Austin, 2026-09-30): each
  // person added gets a seed packet until a guide ends the round.
  await openSeedRound(folder._id, user._id);
  // Guide Projects board (garden/3-growing/guide-projects-phases.md): a
  // Seed-phase card for the new project, if the org's Kanban board
  // exists yet — a no-op otherwise, never blocking project creation.
  await createBoardCardForNewProject(folder, user._id);
  return { ok: true, folder };
}
