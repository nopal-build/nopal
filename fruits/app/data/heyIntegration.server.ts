import { getOrganizationIdsWhereGuide } from "robustness-core/data/organizations.server";
import type { CalendarProvider } from "robustness-core/data/calendarAvailability";
import { calendarSyncEnabled } from "robustness-core/data/calendarSync.server";
import { listHeyCalendars, readHeyMcp } from "robustness-core/data/heyMcp.server";
import { refreshHeyOAuth, revokeHeyOAuth } from "robustness-core/data/heyOAuth.server";

export async function isCalendarGuide(humanId: string) {
  return (await getOrganizationIdsWhereGuide(humanId)).length > 0;
}

export const heyCalendar: CalendarProvider = {
  kind: "hey", readBusy: readHeyMcp, listCalendars: listHeyCalendars,
  refresh: refreshHeyOAuth, revoke: revokeHeyOAuth,
};

/** Never build the registered redirect from an untrusted Host or forwarded header. */
export function heyCallback(request: Request) {
  const { HEY_OAUTH_ENABLED, HEY_OAUTH_CLIENT_ID, HEY_OAUTH_REDIRECT_URI, SESSION_SECRET } = process.env;
  if (HEY_OAUTH_ENABLED !== "true" || !calendarSyncEnabled() || !HEY_OAUTH_CLIENT_ID ||
      !SESSION_SECRET || SESSION_SECRET.length < 32) return null;
  const url = new URL(request.url);
  const callback = `${url.origin}/api/calendar/hey`;
  return url.protocol === "https:" && HEY_OAUTH_REDIRECT_URI === callback ? callback : null;
}
