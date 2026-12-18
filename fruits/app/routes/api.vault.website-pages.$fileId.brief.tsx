import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { canViewFileRef, getFileRefById } from "robustness-core/data/vault.server";
import { canActAsProjectOwner } from "robustness-core/data/projectSharing.server";
import { getLetterBriefForPage } from "robustness-core/data/brief.server";
import { requestWebsitePageBrief, websiteForPage } from "robustness-core/data/websiteBrief.server";

/**
 * GET  /api/vault/website-pages/:fileId/brief   the page's brief and the job writing it
 * POST /api/vault/website-pages/:fileId/brief   "Write the brief" / "Write it again"
 *
 * A website page's brief (2026-12-16, `websiteBrief.server.ts`), read by
 * the same `LetterBrief` papers a letter's is. Reading takes being able to
 * see the page; asking for one takes being able to write it (the website
 * content rule, `canActAsProjectOwner`, the same as the publish toggle),
 * since each brief is a model run. Anything that isn't a page of a website
 * reads as not found.
 */
async function pageFor(request: Request, fileId: string | undefined) {
  const user = await getUserFromRequest(request);
  if (!user) return { error: Response.json({ error: "Not authenticated" }, { status: 401 }) };
  const file = fileId ? await getFileRefById(fileId) : null;
  const site = file ? await websiteForPage(file) : null;
  if (!file || !site || !(await canViewFileRef(user._id, file))) return { error: Response.json({ error: "Not found" }, { status: 404 }) };
  return { user, file, site };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const got = await pageFor(request, params.fileId);
  if ("error" in got) return got.error;
  return Response.json(await getLetterBriefForPage(got.file._id));
}

export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const got = await pageFor(request, params.fileId);
  if ("error" in got) return got.error;
  if (!(await canActAsProjectOwner(got.user._id, got.file.human_id, got.file.folder_id))) {
    return Response.json({ error: "Only someone who can edit this page can ask for its brief." }, { status: 403 });
  }
  const result = await requestWebsitePageBrief(got.site, got.file, got.user._id);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ jobId: result.jobId }, { status: 202 });
}
