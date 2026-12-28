import { createCookie, redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { heyCalendar, heyCallback } from "../data/heyIntegration.server";
import { listCalendarConnections } from "robustness-core/data/calendarConnections.server";
import { connectAndSyncCalendar } from "robustness-core/data/calendarSync.server";
import { listHeyCalendars } from "robustness-core/data/heyMcp.server";
import { beginHeyOAuth, exchangeHeyOAuth, revokeHeyOAuth } from "robustness-core/data/heyOAuth.server";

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
  const form = await request.formData().catch(() => null);
  if (!user.timezone || form?.get("consent") !== "read") {
    return new Response(null, { status: 400 });
  }
  try {
    if ((await listCalendarConnections(user._id)).length) return redirect("/profile#availability");
    const { url, ...pending } = beginHeyOAuth(redirectUri);
    const cookie = await pendingCookie().serialize({
      ...pending, redirectUri, owner: user._id, expires: Date.now() + lifetime * 1000,
      onboarding: form.get("setup") === "availability",
    });
    return redirect(url, { status: 303, headers: { ...headers, "Set-Cookie": cookie } });
  } catch {
    return redirect("/profile?hey=failed#availability", { headers });
  }
}

// Resource route, not a page: strip the authorization code before rendering any UI.
export async function loader({ request }: LoaderFunctionArgs) {
  const redirectUri = heyCallback(request);
  if (!redirectUri) return new Response(null, { status: 503, headers });
  const cookie = pendingCookie();
  const clear = await cookie.serialize("", { maxAge: 0 });
  let setup = "";
  const finish = (status: "connected" | "pending" | "failed" | "empty" | "revoke") =>
    redirect(`/profile?hey=${status}${setup}#availability`, { headers: { ...headers, "Set-Cookie": clear } });
  try {
    const user = await getUser(request);
    const pending = await cookie.parse(request.headers.get("cookie"));
    if (!user?.timezone || await isImpersonating(request) || pending?.owner !== user._id ||
        pending.redirectUri !== redirectUri || !(pending.expires > Date.now()) || (await listCalendarConnections(user._id)).length) {
      return finish("failed");
    }
    if (pending.onboarding) setup = "&setup=availability";
    const credentials = await exchangeHeyOAuth(new URL(request.url).searchParams, pending);
    try {
      const calendars = await listHeyCalendars(credentials.accessToken, AbortSignal.timeout(15_000));
      if (!calendars.length) return finish(await revokeHeyOAuth(credentials) ? "empty" : "revoke");
      const { synced } = await connectAndSyncCalendar(user._id, heyCalendar, {
        timezone: user.timezone, calendar_ids: calendars.map(c => c.id),
      }, credentials);
      return finish(synced ? "connected" : "pending");
    } catch {
      return finish(await revokeHeyOAuth(credentials) ? "failed" : "revoke");
    }
  } catch {
    return finish("failed");
  }
}
