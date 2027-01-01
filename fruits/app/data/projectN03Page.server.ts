// app/data/projectN03Page.server.ts
// Who opens a `project-n03` project's pages (its own, and its Kanban
// Garden's): anyone with a group on the project. Anyone else gets the
// same 404 as a project that doesn't exist, and so does a project of
// another kind.
import { data } from "react-router";
import { getFolderById } from "robustness-core/data/vault.server";
import { getProjectRole, isProjectFolder } from "robustness-core/data/projectSharing.server";
import { isProjectN03Folder } from "robustness-core/data/vaultFolderTypes";
import { findPlace, isCheckKey, type ProjectN03 } from "robustness-core/data/projectN03";
import { lettersQuery, placeQuery } from "../components/project-n03/backpackTools";

/** The project a page is of, and the viewer's role on it: a `project-n03`
 * project they hold a group on, or a 404. */
export async function openProjectN03(folderId: string | undefined, humanId: string) {
  const folder = folderId ? await getFolderById(folderId) : undefined;
  if (!folder || !isProjectN03Folder(folder) || !(await isProjectFolder(folder))) throw data("Not found", { status: 404 });
  const role = await getProjectRole(folder, humanId);
  if (!role) throw data("Not found", { status: 404 });
  return { folder, role };
}

/** The place a letter's address carries: where the person was when they
 * took the letters out (`camp` or `quest`, and a camp's pressed `check`),
 * and the camp whose letters they were looking at (`of`). Only what the
 * project has is carried on. `query` is the same again, for the next
 * link; `campId` is the camp a letter started from there is about: the
 * one whose letters were out, or the one they were in. */
export function carriedPlace(map: ProjectN03, asked: URLSearchParams): { query: string; campId: string | null } {
  const left = findPlace(map, asked.get("quest") ?? asked.get("camp") ?? "");
  const check = asked.get("check") ?? "";
  const of = map.camps.find((camp) => camp.id === asked.get("of"))?.id ?? null;
  const here = placeQuery(left ? { campId: left.camp.id, sideQuestId: left.sideQuest?.id ?? null } : null, isCheckKey(check) ? check : null);
  return { query: lettersQuery(here, of), campId: of ?? left?.camp.id ?? null };
}
