import { redirect } from "react-router";
import { displayName } from "robustness-core/data/humanNames";
import { isPotentialClient } from "robustness-core/data/humans.server";
import { getOrganization, organizationOf } from "robustness-core/data/organizations.server";
import { getImpersonationStatus, getUser } from "../modules/auth/auth.server";
import { myMeetings } from "./meetings.server";
import { clientOnboarding } from "./projectOnboarding.server";

export async function loadMeetingPage(request: Request, page: "/meetings" | "/onboarding") {
  const url = new URL(request.url);
  const user = await getUser(request);
  if (!user) throw redirect(`/login?redirectTo=${encodeURIComponent(page + url.search)}`);

  // Keep old email links working while giving each account one home for its meetings.
  const potentialClient = isPotentialClient(user);
  const home = potentialClient ? "/onboarding" : "/meetings";
  if (page !== home) throw redirect(home + url.search);

  const selected = url.searchParams.get("meeting");
  const [organization, impersonation, mine] = await Promise.all([
    // Theirs: for a potential client, the one whose scheduler they booked.
    organizationOf(user).then(({ organizationId }) => getOrganization(organizationId)),
    getImpersonationStatus(request),
    myMeetings(user, new Date(), selected).catch((err) => {
      console.error("[meetings] someone's own meetings couldn't be read:", err);
      return null;
    }),
  ]);

  // A booking link puts that meeting first. Only the client's own meetings
  // supply IDs, including when a stale link points at a cancelled booking.
  const meetings = mine ? await Promise.all(mine.upcoming.map(async meeting => {
    if (!meeting.canResumeOnboarding) return { ...meeting, intake: null };
    try {
      const context = await clientOnboarding(user, meeting.id);
      const intake = context && {
        name: context.project.name,
        description: context.intake.description,
        files: context.intake.uploads.map(file => file.name),
      };
      return { ...meeting, intake };
    } catch (error) {
      console.error("[onboarding] Could not load project", error);
      return { ...meeting, intake: null };
    }
  })) : null;
  if (selected) meetings?.sort((a, b) => Number(b.id === selected) - Number(a.id === selected));

  // The whole of what leaves the server.
  return {
    name: displayName(user),
    email: user.email,
    organizationName: organization?.name ?? "Nopal",
    // Everyone else has the rest of the app, and a way back into it.
    potentialClient,
    // They have just moved a meeting (`schedule.$schedulerId.tsx` sent them back).
    moved: url.searchParams.has("moved"),
    // An admin looking at the app as this person needs the way back out
    // that the app's navigation would have given them.
    viewedBy: impersonation.impersonating ? (impersonation.adminName ?? impersonation.adminEmail ?? "an admin") : null,
    // `null` when they couldn't be read: the page says so, rather than "none".
    meetings,
    // The ones that were cancelled and can be booked again.
    cancelled: mine ? mine.cancelled : [],
  };
}
