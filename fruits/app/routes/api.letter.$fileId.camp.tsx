import type { ActionFunctionArgs } from "react-router";
import { letterForWriter } from "../data/letterWriter.server";
import { setLetterCamp } from "robustness-core/data/letterCamp.server";

/**
 * PUT /api/letter/:fileId/camp   { camp }   the camp a draft is about, by its
 *                                          folder id; empty for the whole project
 *
 * For whoever may write the letter, on a `project-n03` project, until it
 * is sent (`setLetterCamp` refuses the rest).
 */
export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "PUT") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const got = await letterForWriter(request, params.fileId);
  if (got instanceof Response) return got;
  const body = (await request.json().catch(() => ({}))) as { camp?: unknown };
  const result = await setLetterCamp(got.file, typeof body.camp === "string" ? body.camp : "");
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ campId: result.campId });
}
