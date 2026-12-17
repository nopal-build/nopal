import type { LoaderFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { canViewFolderOrgAware, getFolderById, listFolderChildren, type VaultFolder } from "robustness-core/data/vault.server";
import type { FileRefListing } from "robustness-core/data/vault.types";

/** How many folders deep, and how many pictures, the picker looks. */
const MAX_DEPTH = 6;
const MAX_PHOTOS = 400;

/**
 * GET /api/vault/website/:folderId/photos
 *
 * The pictures already in a `website` project (2026-12-16): every image
 * file anywhere under the site's anchor folder, newest first, for the page
 * editor's "Add photos" drawer (`ProjectPhotoPicker`, the letter editor's
 * picker). A website has no daily logs, so where a project's picker shows
 * its documented photos, a site's shows what has been uploaded into it.
 * Same shape as `/api/projects/:folderId/photos`. Reading takes being able
 * to see the site; anything that isn't a website's anchor reads as not found.
 */
export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const site = params.folderId ? await getFolderById(params.folderId) : null;
  if (!site || site.folder_type !== "website" || !site.is_folder_type_root || !(await canViewFolderOrgAware(user._id, site))) {
    return Response.json({ error: "Website not found" }, { status: 404 });
  }

  const images: FileRefListing[] = [];
  const walk = async (folder: VaultFolder, depth: number) => {
    const { folders, files } = await listFolderChildren(site.human_id, folder._id);
    images.push(...files.filter((f) => f.content_type?.startsWith("image/") && f.has_s3 && !f.archived_at));
    if (depth < MAX_DEPTH) for (const sub of folders) await walk(sub, depth + 1);
  };
  await walk(site, 0);

  const photos = images
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .slice(0, MAX_PHOTOS)
    .map((f) => ({
      id: f._id,
      name: f.name,
      caption: "",
      date: (f.created_at ?? "").slice(0, 10),
      thumb: `/api/vault/rendition/${f._id}?size=thumb`,
      display: `/api/vault/rendition/${f._id}?size=display`,
    }));
  return Response.json({ photos });
}
