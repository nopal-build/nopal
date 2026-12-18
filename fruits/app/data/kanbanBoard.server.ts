// app/data/kanbanBoard.server.ts
// Who may change a `kanban-garden` board's columns (add one, rename one,
// put them in order): a Guide (Gerald, 2026-12-10). One rule for every
// board, asked by the pages that link to its setup, by the setup page
// (`routes/kanban.$boardId.setup.tsx`) and by the route that makes the
// change (`routes/api.kanban.$boardId.columns.tsx`), so the link is
// offered to exactly the people the route will take a change from.
//
// What a Guide is depends on where the board is kept:
//   - in a project (a `project-n03` project's Kanban Garden, a board in a
//     `project-n02`): a Guide on that project. Not a Crafter, who writes
//     the project's content but doesn't set it up.
//   - under the `org` root (the Organization's Projects board): an org
//     Guide, or the board's owner, the same people the Vault lets write
//     there (`canActAsProjectOwner`).
//   - anywhere else (someone's own `personal`): its owner.
//
// This is the page's rule, not the Vault's. A column is a folder and a
// board's order is its README, and the Vault still takes a rename of
// either from anyone who writes there (a Crafter, on a project).
import { getOrgBoardAnchor } from "robustness-core/data/guideProjectsBoard.server";
import { canActAsProjectOwner, findOwningProjectFolder, getProjectRole } from "robustness-core/data/projectSharing.server";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { isProjectN03Folder } from "robustness-core/data/vaultFolderTypes";
import { projectN03GardenPath } from "../components/projectPaths";

/** A board itself (see `vaultFolderTypes.ts`), not a column inside one,
 * which only inherits the type. */
export function isKanbanBoard(folder: Pick<VaultFolder, "folder_type" | "is_folder_type_root">): boolean {
  return folder.folder_type === "kanban-garden" && !!folder.is_folder_type_root;
}

export async function canEditBoardColumns(humanId: string, board: VaultFolder): Promise<boolean> {
  if (!isKanbanBoard(board)) return false;
  const project = await findOwningProjectFolder(board);
  if (project) return !!(await getProjectRole(project, humanId))?.guiding;
  return canActAsProjectOwner(humanId, board.human_id, board._id);
}

/** The page a board is shown on, and what to call it: where its setup
 * page leads back to. A `project-n03` project's Kanban Garden has its
 * own page and the Organization's Projects board is "All Projects"; any
 * other board has no page yet, and is its folder in the Vault. */
export async function boardPage(board: VaultFolder): Promise<{ to: string; label: string }> {
  if (board.vault_root_key === "org") {
    const orgBoard = await getOrgBoardAnchor(board.organization_id ?? undefined);
    if (orgBoard?._id === board._id) return { to: "/guide-projects", label: "All Projects" };
  }
  const project = await findOwningProjectFolder(board);
  if (project && project._id !== board._id && isProjectN03Folder(project)) {
    return { to: projectN03GardenPath(project._id), label: `${project.name}: Kanban Garden` };
  }
  return { to: `/vault?folder=${board._id}`, label: board.name };
}
