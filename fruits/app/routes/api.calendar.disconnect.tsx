import type { ActionFunctionArgs } from "react-router";
import { heyCalendar } from "../data/heyIntegration.server";
import { calendarSyncEnabled } from "robustness-core/data/calendarSync.server";
import { removeCalendar } from "robustness-core/data/calendarConnections.server";
import { getUser, isImpersonating } from "../modules/auth/auth.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const user = await getUser(request);
  if (!user) return new Response(null, { status: 401 });
  if (await isImpersonating(request)) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.connectionId !== "string" || !/^[a-z0-9]{20}$/.test(body.connectionId)) {
    return new Response(null, { status: 400 });
  }
  try {
    return Response.json(await removeCalendar(user._id, body.connectionId, calendarSyncEnabled() ? heyCalendar : undefined));
  } catch {
    return Response.json({ disconnected: false }, { status: 503 });
  }
}
