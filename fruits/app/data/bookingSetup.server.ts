import { redirect } from "react-router";
import { getBooking, type Booking } from "robustness-core/data/bookings.server";
import { getHumanByEmail, type Human } from "robustness-core/data/humans.server";
import { mayEmail, organizationOf } from "robustness-core/data/organizations.server";
import { authenticateWithRedirect, getAuthError, getAuthEmail } from "../modules/auth/auth.server";
import { sessionStorage } from "../modules/auth/session.server";
import { canStartOnboarding } from "./meetings.server";
import type { FoundScheduler } from "./schedulerBooking.server";

export function setupOffer(found: FoundScheduler, booking: Booking, visitor: Human | null) {
  if (found.settings.projectOnboarding !== "project-n03" || booking.kind !== "public") return null;
  const own = visitor?._id === booking.booked_by_id;
  if (own && !canStartOnboarding(booking, visitor, found.organization, new Date())) return null;
  return { meeting: booking._id, mode: own ? "open" : visitor ? "switch" : "login" } as const;
}

// Recheck the session at click time. A booking reference alone is never
// permission to sign in, send mail to an arbitrary address or switch accounts.
export async function beginSetup(request: Request, found: FoundScheduler, visitor: Human | null, form: FormData) {
  const failed = "Couldn't send a login code. Please try again.";
  const unavailable = "Project setup is unavailable for this meeting. Check your booking after signing in.";
  const id = String(form.get("meeting") ?? "");
  if (!id || request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin ||
      found.settings.visibility !== "public" || found.settings.projectOnboarding !== "project-n03") return unavailable;

  const booking = await getBooking(id);
  if (!booking || booking.scheduler_id !== found.scheduler.id || booking.organization_id !== found.organization._id ||
      booking.kind !== "public" || booking.status !== "scheduled") return unavailable;
  const target = `/onboarding?meeting=${encodeURIComponent(booking._id)}`;
  if (visitor?._id === booking.booked_by_id) throw redirect(target);
  if (visitor && form.get("mode") !== "switch") return "Your signed-in account changed. Sign in with the booking email to continue.";

  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const client = email && await getHumanByEmail(email);
  if (!client || client.suspendedAt || client._id !== booking.booked_by_id ||
      (!booking.project_id && !canStartOnboarding(booking, client, found.organization, new Date()))) return unavailable;
  const { organizationId } = await organizationOf(client);
  if (organizationId !== booking.organization_id || !mayEmail(organizationId, email)) return unavailable;

  // Only pass the booking address field to the code-request step.
  const login = new Request(new URL("/login", request.url), {
    method: "POST",
    headers: { cookie: request.headers.get("cookie") ?? "" },
    body: new URLSearchParams({ email }),
  });
  try {
    await authenticateWithRedirect(login, target);
  } catch (response) {
    if (response instanceof Response && response.headers.get("Location") === "/verify") {
      // The strategy redirects to /verify on both success and mail failure.
      const cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
      const verify = new Request(login.url, { headers: { cookie } });
      if (getAuthError(verify) || getAuthEmail(verify) !== email) return failed;
      // /verify redirects already signed-in visitors home. Only clear the
      // previous session after an explicit switch and a successful send.
      if (visitor) {
        const session = await sessionStorage.getSession(request.headers.get("cookie"));
        response.headers.append("Set-Cookie", await sessionStorage.destroySession(session));
      }
      throw response;
    }
  }
  return failed;
}
