import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { getFileRefById } from "robustness-core/data/vault.server";
import { readdressLetter } from "robustness-core/data/letterSend.server";

/**
 * POST /api/letter/:fileId/readdress   { to }
 *
 * Points a sent letter whose house is no longer on the record (a team
 * removed outright) at a house that exists (2026-12-15). Only its sender
 * or an admin, only while its house is gone, only to a house they're
 * offered (`readdressChoices`, `readdressLetter` ask all of it). Anyone
 * else gets the refusal; nothing changes.
 */
export async function action({ request, params }: ActionFunctionArgs) {
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  const file = params.fileId ? await getFileRefById(params.fileId) : null;
  if (!file || file.archived_at) return Response.json({ error: "Not found" }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { to?: unknown };
  const result = await readdressLetter(user, file, body.to);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ to: result.toHouse });
}
