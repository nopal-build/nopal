import type { ActionFunctionArgs } from "react-router";
import { calendarChoices, selectCalendars } from "robustness-core/data/calendarConnections.server";
import { calendarSyncEnabled, syncCalendarNow } from "robustness-core/data/calendarSync.server";
import { heyCalendar, isCalendarGuide } from "../data/heyIntegration.server";
import { getUser, isImpersonating } from "../modules/auth/auth.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (request.headers.get("Origin") !== new URL(request.url).origin || await isImpersonating(request)) {
    return new Response(null, { status: 403 });
  }
  if (!calendarSyncEnabled()) return new Response(null, { status: 503 });
  const user = await getUser(request);
  if (!user) return new Response(null, { status: 401 });
  if (!await isCalendarGuide(user._id)) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  if (typeof body?.connectionId !== "string" || !/^[a-z0-9]{20}$/.test(body.connectionId)) {
    return new Response(null, { status: 400 });
  }
  const { connectionId, ids } = body;
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (ids === undefined) {
      const { calendars, selected } = await calendarChoices(user._id, connectionId, heyCalendar);
      const missing = selected?.some(id => !calendars.some(c => c.id === id)) ?? false;
      return Response.json({
        missing,
        calendars: calendars.map(({ id, name, ownerEmail }) => ({ id, name, ownerEmail, checked: selected?.includes(id) ?? true })),
      }, { headers });
    }
    if (!Array.isArray(ids) || !ids.length || !ids.every(id => typeof id === "string")) return new Response(null, { status: 400 });
    await selectCalendars(user._id, connectionId, heyCalendar, ids);
    const synced = await syncCalendarNow(user._id, connectionId, heyCalendar).catch(() => false);
    return Response.json({ synced }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
