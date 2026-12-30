import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import {
  writableSource,
  bodyOf,
  reject,
  startRequest,
  manageRequest,
  listRequests,
} from "../util/pdfRequests.server";
async function handle(request: Request, fileId?: string) {
  const user = await getUser(request);
  if (!user || !fileId) reject(401, "Please sign in.");
  const source = await writableSource(user, fileId);
  if (request.method !== "GET") {
    const body = await bodyOf(request, 16000);
    if (body.intent === "send") await startRequest(user, source, body);
    else await manageRequest(user, fileId, body);
  }
  return Response.json(
    { requests: await listRequests(user._id, fileId) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export const loader = ({ request, params }: LoaderFunctionArgs) =>
  handle(request, params.fileId);
export const action = ({ request, params }: ActionFunctionArgs) =>
  handle(request, params.fileId);
