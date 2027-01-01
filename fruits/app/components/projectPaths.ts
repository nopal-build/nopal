// Where a project opens, by what kind of project it is, in one place so
// the lists that lead to a project and the page that redirects a stale
// link agree. Plain functions, safe on the client (see `letterPaths.ts`).
import { isProjectN03Folder, isWebsiteFolder } from "robustness-core/data/vaultFolderTypes";

// A `project-n03` project's own page (`routes/project-n03.$folderId.tsx`).
export function projectN03Path(projectFolderId: string): string {
  return `/project-n03/${projectFolderId}`;
}

// A `project-n03` project's Kanban Garden, its one board
// (`routes/project-n03.$folderId_.garden.tsx`). By the project and not
// by the board's folder: a project has one, and the address outlives a
// board deleted and added again.
export function projectN03GardenPath(projectFolderId: string): string {
  return `${projectN03Path(projectFolderId)}/garden`;
}

// Where a `project-n03` project's letter is written
// (`routes/project-n03.$folderId_.letter.$fileId.tsx`).
export function projectN03LetterPath(projectFolderId: string, fileId: string): string {
  return `${projectN03Path(projectFolderId)}/letter/${fileId}`;
}

// A project's page: a website is its files in the Vault, a `project-n03`
// has its own page, every other project is the Newspaper.
export function projectPath(folder: { _id: string; folder_type?: string | null }): string {
  if (isWebsiteFolder(folder)) return `/vault?folder=${folder._id}`;
  if (isProjectN03Folder(folder)) return projectN03Path(folder._id);
  return `/newspaper/${folder._id}`;
}
