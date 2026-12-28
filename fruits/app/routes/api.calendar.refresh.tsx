import type { ActionFunctionArgs } from "react-router";
import { calendarSyncEnabled, syncCalendarNow } from "robustness-core/data/calendarSync.server";
import { heyCalendar, isCalendarGuide } from "../data/heyIntegration.server";
import { getUserFromRequest, isImpersonating } from "../modules/auth/auth.server";

/** Manual refresh for the signed-in owner. Do not expose another owner's connection state. */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (request.headers.get("Origin") !== new URL(request.url).origin) return new Response(null, { status: 403 });
  if (!calendarSyncEnabled()) return new Response(null, { status: 503 });
  const user = await getUserFromRequest(request);
  if (!user) return new Response(null, { status: 401 });
  if (await isImpersonating(request) || !await isCalendarGuide(user._id)) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.connectionId !== "string" || !/^[a-z0-9]{20}$/.test(body.connectionId)) {
    return new Response(null, { status: 400 });
  }
  try {
    const synced = await syncCalendarNow(user._id, body.connectionId, heyCalendar);
    return Response.json({ synced });
  } catch {
    return Response.json({ error: "Calendar refresh failed" }, { status: 503 });
  }
}
