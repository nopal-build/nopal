// app/data/projectN03Page.server.ts
// Who opens a `project-n03` project's pages (its own, and its Kanban
// Garden's): anyone with a group on the project. Anyone else gets the
// same 404 as a project that doesn't exist, and so does a project of
// another kind.
import { data } from "react-router";
import { getFolderById } from "robustness-core/data/vault.server";
import { getProjectRole, isProjectFolder } from "robustness-core/data/projectSharing.server";
import { isProjectN03Folder } from "robustness-core/data/vaultFolderTypes";

/** The project a page is of, and the viewer's role on it: a `project-n03`
 * project they hold a group on, or a 404. */
export async function openProjectN03(folderId: string | undefined, humanId: string) {
  const folder = folderId ? await getFolderById(folderId) : undefined;
  if (!folder || !isProjectN03Folder(folder) || !(await isProjectFolder(folder))) throw data("Not found", { status: 404 });
  const role = await getProjectRole(folder, humanId);
  if (!role) throw data("Not found", { status: 404 });
  return { folder, role };
}
