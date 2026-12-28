import { createCookie, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { heyCalendar, heyCallback, isCalendarGuide } from "../data/heyIntegration.server";
import { listCalendarConnections } from "robustness-core/data/calendarConnections.server";
import { connectAndSyncCalendar } from "robustness-core/data/calendarSync.server";
import type { HeyConnectionError } from "../data/heyConnectionErrors";
import { CalendarRetryError } from "robustness-core/data/calendarAvailability";
import { HeyMcpError, listHeyCalendars } from "robustness-core/data/heyMcp.server";
import { HeyOAuthError, beginHeyOAuth, exchangeHeyOAuth, revokeHeyOAuth } from "robustness-core/data/heyOAuth.server";

const lifetime = 300;
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
function pendingCookie() {
  return createCookie("__Host-nopal-hey", {
    secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: lifetime,
    secrets: [process.env.SESSION_SECRET!],
  });
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const redirectUri = heyCallback(request);
  if (!redirectUri) return new Response(null, { status: 503 });
  if (request.headers.get("Origin") !== new URL(redirectUri).origin || await isImpersonating(request)) {
    return new Response(null, { status: 403 });
  }
  const user = await getUser(request);
  if (!user) return new Response(null, { status: 401 });
  if (!await isCalendarGuide(user._id)) return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  if (!user.timezone || form?.get("consent") !== "read") {
    return new Response(null, { status: 400 });
  }
  let stage: HeyConnectionError = "lookup";
  try {
    if ((await listCalendarConnections(user._id)).length) return redirect("/profile?hey=existing#availability");
    stage = "start";
    const { url, ...pending } = beginHeyOAuth(redirectUri);
    const cookie = await pendingCookie().serialize({
      ...pending, redirectUri, owner: user._id, expires: Date.now() + lifetime * 1000,
    });
    return redirect(url, { status: 303, headers: { ...headers, "Set-Cookie": cookie } });
  } catch {
    return redirect("/profile?hey=" + stage + "#availability", { headers });
  }
}

// Resource route, not a page: strip the authorization code before rendering any UI.
export async function loader({ request }: LoaderFunctionArgs) {
  const redirectUri = heyCallback(request);
  if (!redirectUri) return new Response(null, { status: 503, headers });
  const cookie = pendingCookie();
  const clear = await cookie.serialize("", { maxAge: 0 });
  const finish = (status: "connected" | "pending" | HeyConnectionError, needsRevocation = false) => {
    const params = new URLSearchParams({ hey: status });
    if (needsRevocation) params.set("revoke", "1");
    return redirect("/profile?" + params + "#availability", { headers: { ...headers, "Set-Cookie": clear } });
  };
  let stage: HeyConnectionError = "session";
  try {
    const user = await getUser(request);
    if (!user || await isImpersonating(request)) return finish("session");
    stage = "cookie";
    const pending = await cookie.parse(request.headers.get("cookie"));
    if (!pending) return finish("cookie");
    if (pending.owner !== user._id) return finish("session");
    if (pending.redirectUri !== redirectUri) return finish("client");
    if (!(pending.expires > Date.now())) return finish("expired");
    if (!user.timezone) return finish("timezone");
    stage = "guide";
    if (!await isCalendarGuide(user._id)) return finish("guide");
    stage = "lookup";
    if ((await listCalendarConnections(user._id)).length) return finish("existing");
    stage = "exchange";
    const credentials = await exchangeHeyOAuth(new URL(request.url).searchParams, pending);
    try {
      stage = "calendar-tool";
      const calendars = await listHeyCalendars(credentials.accessToken, AbortSignal.timeout(15_000));
      if (!calendars.length) return finish("empty", !await revokeHeyOAuth(credentials));
      stage = "save";
      const { synced } = await connectAndSyncCalendar(user._id, heyCalendar, {
        timezone: user.timezone, calendar_ids: calendars.map(c => c.id),
      }, credentials);
      return finish(synced ? "connected" : "pending");
    } catch (error) {
      const reason = error instanceof HeyMcpError ? error.reason : error instanceof CalendarRetryError ? "busy" : stage;
      return finish(reason, !await revokeHeyOAuth(credentials));
    }
  } catch (error) {
    if (error instanceof HeyOAuthError) return finish(error.reason, error.needsRevocation);
    return finish(error instanceof CalendarRetryError ? "busy" : stage);
  }
}
