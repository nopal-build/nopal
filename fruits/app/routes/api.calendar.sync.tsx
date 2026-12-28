import type { ActionFunctionArgs } from "react-router";
import { calendarPollingEnabled, syncDueCalendars } from "robustness-core/data/calendarSync.server";
import { heyCalendar } from "../data/heyIntegration.server";

/** POST /api/calendar/sync — internal tick only; no owner IDs or provider details in cron logs. */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const secret = process.env.CALENDAR_TICK_SECRET;
  if (!secret || request.headers.get("Authorization") !== `Bearer ${secret}`) {
    return new Response(null, { status: 403 });
  }
  if (!calendarPollingEnabled()) return new Response(null, { status: 503 });
  try {
    return Response.json(await syncDueCalendars(heyCalendar));
  } catch {
    return Response.json({ error: "Calendar sync unavailable" }, { status: 503 });
  }
}
