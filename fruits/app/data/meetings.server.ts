// app/data/meetings.server.ts
// The meetings coming up in the Organization, as the Org page lists them
// (`org.tsx`), and cancelling one from there (2026-12-07). Booking one is
// `schedulerBooking.server.ts`; the rows themselves are `bookings.server.ts`.
//
// Someone's own meetings, the ones they booked, are `myMeetings`: what
// their own page lists (`meetings.tsx`). That includes a meeting that was
// cancelled and not replaced, with the way to book it again.
//
// Booking again goes to the page the meeting was booked from: every
// meeting keeps its scheduler's id (`Booking.scheduler_id`), and
// `rebookPath` is that scheduler's page while it is still one the person
// can open.
//
// "The Organization" is the one the person looking is in
// (`organizationOf`): the Org page lists its meetings, and someone's own
// page lists the ones they booked in it.
//
// Everyone who reaches the Org page (an admin, or a Guide of the
// Organization) sees every meeting. Cancelling is narrower
// (`cancelRefusal`): the Guide the meeting is with or an admin, at any
// time; or the person who booked it, until it starts.
import {
  cancelBooking,
  getBooking,
  listCancelledBookings,
  listUpcomingBookings,
  type Booking,
  type BookingKind,
} from "robustness-core/data/bookings.server";
import { displayName } from "robustness-core/data/humanNames";
import { getHumansById, isPotentialClient, isStaff, type Human } from "robustness-core/data/humans.server";
import { getOrganization, organizationOf, type Organization } from "robustness-core/data/organizations.server";
import { schedulerSettings } from "robustness-core/data/schedulerSlots";
import { getFoldersByIds } from "robustness-core/data/vault.server";
import { meetingTime, sendMeetingCancelledEmails } from "./meetingEmails.server";

export type MeetingView = {
  id: string;
  /** When it starts, in the viewer's own timezone, with the zone named. */
  when: string;
  minutes: number;
  schedulerName: string;
  kind: BookingKind;
  /** Who it is with; `own` when that is the viewer. */
  guide: { name: string; own: boolean };
  /** Who booked it. `email` is null for an account that is gone. */
  booker: { id: string; name: string; email: string | null };
  projectName: string | null;
  location: string | null;
  canCancel: boolean;
  /** Who is emailed if the viewer cancels it: everyone in it but them. */
  cancelTells: string[];
};

const GONE_NAME = "Someone no longer here";

/** Why `viewer` can't cancel this meeting, or `null` when they can. */
export function cancelRefusal(booking: Booking, viewer: Human, now: Date): string | null {
  if (isStaff(viewer) || booking.guide_id === viewer._id) return null;
  if (booking.booked_by_id !== viewer._id) return "Only someone in a meeting, or an admin, can cancel it.";
  return hasStarted(booking, now) ? "That meeting has already started." : null;
}

const hasStarted = (booking: Booking, now: Date) => Date.parse(booking.starts_at) <= now.getTime();

/** The page `booker` would book this meeting again on: the scheduler it
 * was booked through. `null` when there is no such page for them: the
 * scheduler has been deleted, or it is private and they are a potential
 * client, who a private scheduler's page turns away. */
function rebookPath(booking: Booking, booker: Human, organization: Organization | null | undefined): string | null {
  const scheduler = (organization?.schedulers ?? []).find((s) => s.id === booking.scheduler_id);
  if (!scheduler) return null;
  if (schedulerSettings(scheduler).visibility !== "public" && isPotentialClient(booker)) return null;
  return `/schedule/${booking.scheduler_id}`;
}

/** The people in these meetings and the projects they are about, by id. */
async function peopleAndProjects(bookings: Booking[]) {
  const humanIds = [...new Set(bookings.flatMap((b) => [b.guide_id, b.booked_by_id]))];
  const projectIds = [...new Set(bookings.map((b) => b.project_id).filter((id): id is string => !!id))];
  const [humans, folders] = await Promise.all([getHumansById(humanIds), getFoldersByIds(projectIds)]);
  return { humans: new Map(humans.map((h) => [h._id, h])), projects: new Map(folders.map((f) => [f._id, f.name])) };
}

/** Every scheduled meeting in `viewer`'s Organization that hasn't ended,
 * soonest first. Times read in `viewer`'s Profile timezone. Throws when
 * the meetings can't be read, rather than saying there are none. */
export async function upcomingMeetings(viewer: Human, now = new Date()): Promise<MeetingView[]> {
  const { organizationId } = await organizationOf(viewer);
  const bookings = await listUpcomingBookings({ organizationId, from: now });
  const { humans, projects } = await peopleAndProjects(bookings);
  return bookings.map((b) => {
    const guide = humans.get(b.guide_id);
    const booker = humans.get(b.booked_by_id);
    return {
      id: b._id,
      when: meetingTime(b.starts_at, viewer.timezone),
      minutes: b.minutes,
      schedulerName: b.scheduler_name,
      kind: b.kind,
      guide: { name: guide ? displayName(guide) : GONE_NAME, own: b.guide_id === viewer._id },
      booker: { id: b.booked_by_id, name: booker ? displayName(booker) : GONE_NAME, email: booker?.email ?? null },
      projectName: b.project_id ? (projects.get(b.project_id) ?? null) : null,
      location: b.location,
      canCancel: cancelRefusal(b, viewer, now) === null,
      // As `cancelMeeting` sends them: to nobody when either account is gone.
      cancelTells: guide && booker ? [booker, guide].filter((h) => h._id !== viewer._id).map(displayName) : [],
    };
  });
}

export function canStartOnboarding(booking: Booking, human: Human, organization: Organization | null | undefined, now: Date): boolean {
  if (!organization || booking.organization_id !== organization._id || booking.booked_by_id !== human._id) return false;
  if (!isPotentialClient(human) || booking.kind !== "public" || booking.status !== "scheduled" || booking.project_id) return false;
  const scheduler = organization.schedulers?.find((s) => s.id === booking.scheduler_id);
  return !!scheduler && schedulerSettings(scheduler).projectOnboarding === "project-n03" && Date.parse(booking.starts_at) > now.getTime();
}

export type MyMeeting = {
  id: string;
  /** When it starts, in the timezone they booked it in, with the zone named. */
  when: string;
  minutes: number;
  /** Who it is with. */
  guideName: string;
  location: string | null;
  projectName: string | null;
  /** Until it starts. */
  canCancel: boolean;
  canStartOnboarding: boolean;
  canResumeOnboarding: boolean;
  /** The page to pick another time on (`schedule.$schedulerId.tsx`), or
   * `null` when there isn't one for them: it has started, its scheduler
   * is gone, or the scheduler has since become private and they are a
   * potential client, who that page turns away. */
  changeHref: string | null;
};

/** A meeting of theirs that was cancelled, with the page to book it again on. */
export type MyCancelledMeeting = {
  id: string;
  /** When it would have started, as `MyMeeting.when`. */
  when: string;
  minutes: number;
  guideName: string;
  /** Whether they cancelled it themselves. */
  byThem: boolean;
  rebookHref: string;
};

/**
 * The meetings `human` booked: the scheduled ones that haven't ended,
 * soonest first, and the cancelled ones still worth booking again.
 *
 * A cancelled meeting is listed while its time is still ahead, there is
 * a page to book it again on (`rebookPath`), and they have nothing
 * scheduled through the same scheduler. That last part is what keeps a
 * moved meeting off the list (moving one cancels the old time and books
 * a new one), and takes a cancelled one off once they have rebooked. One
 * is listed per scheduler, the most recently cancelled, so cancelling a
 * meeting that had been moved shows one line, not one per move.
 *
 * Throws when they can't be read, rather than saying there are none.
 */
export async function myMeetings(human: Human, now = new Date(), linkedMeeting?: string | null): Promise<{ upcoming: MyMeeting[]; cancelled: MyCancelledMeeting[] }> {
  const { organizationId } = await organizationOf(human);
  const scope = { organizationId, from: now };
  const [scheduled, gone, organization] = await Promise.all([
    listUpcomingBookings(scope),
    listCancelledBookings({ ...scope, bookedById: human._id }),
    getOrganization(organizationId),
  ]);
  const mine = scheduled.filter((b) => b.booked_by_id === human._id);

  const replaced = new Set(mine.map((b) => b.scheduler_id));
  const worthRebooking: { booking: Booking; rebookHref: string }[] = [];
  for (const booking of gone) {
    if (replaced.has(booking.scheduler_id)) continue;
    replaced.add(booking.scheduler_id);
    const rebookHref = rebookPath(booking, human, organization);
    if (rebookHref) worthRebooking.push({ booking, rebookHref });
  }

  // A saved onboarding link can still open an existing intake after the
  // meeting ends. Keep that separate from the upcoming/rebooking rules.
  if (linkedMeeting && isPotentialClient(human) && !mine.some(b => b._id === linkedMeeting)) {
    const linked = await getBooking(linkedMeeting).catch(() => null);
    if (
      linked?.project_id && linked.booked_by_id === human._id && linked.organization_id === organizationId &&
      linked.kind === "public" && linked.status === "scheduled" && hasStarted(linked, now)
    ) mine.push(linked);
  }

  const { humans, projects } = await peopleAndProjects([...mine, ...worthRebooking.map((c) => c.booking)]);
  const when = (b: Booking) => meetingTime(b.starts_at, b.booker_timezone, human.timezone, humans.get(b.guide_id)?.timezone);
  const guideName = (b: Booking) => {
    const guide = humans.get(b.guide_id);
    return guide ? displayName(guide) : GONE_NAME;
  };
  return {
    upcoming: mine.map((b) => ({
      id: b._id,
      when: when(b),
      minutes: b.minutes,
      guideName: guideName(b),
      location: b.location,
      projectName: b.project_id ? (projects.get(b.project_id) ?? null) : null,
      canCancel: !hasStarted(b, now),
      canStartOnboarding: canStartOnboarding(b, human, organization, now),
      canResumeOnboarding: isPotentialClient(human) && b.kind === "public" && !!b.project_id && projects.has(b.project_id),
      // The same page as booking again, pointed at this meeting.
      changeHref: !hasStarted(b, now) && rebookPath(b, human, organization) ? `${rebookPath(b, human, organization)}?change=${b._id}` : null,
    })),
    cancelled: worthRebooking
      .sort((a, b) => a.booking.starts_at.localeCompare(b.booking.starts_at))
      .map(({ booking: b, rebookHref }) => ({
        id: b._id,
        when: when(b),
        minutes: b.minutes,
        guideName: guideName(b),
        byThem: b.cancelled_by_id === human._id,
        rebookHref,
      })),
  };
}

export type CancelAnswer = { ok: true } | { ok: false; error: string };

/** Cancels a meeting for `by`, freeing its time, and emails everyone in
 * it but `by`: the person who booked it with a link to book it again
 * (`rebookPath`, at `origin`, this app's own address). A meeting someone
 * else cancelled a moment ago is fine and sends nothing: it is gone
 * either way. A meeting in an Organization `by` isn't in is not there
 * for them, an admin included: the pages that cancel only list their own
 * Organization's. */
export async function cancelMeeting(id: string, by: Human, { origin, now = new Date() }: { origin: string; now?: Date }): Promise<CancelAnswer> {
  const booking = id ? await getBooking(id) : null;
  if (!booking || booking.organization_id !== (await organizationOf(by)).organizationId) return { ok: false, error: "That meeting isn't there any more." };
  const refusal = cancelRefusal(booking, by, now);
  if (refusal) return { ok: false, error: refusal };

  const cancelled = await cancelBooking(id, by._id);
  if (!cancelled) return { ok: true };

  const [{ humans }, organization] = await Promise.all([peopleAndProjects([cancelled]), getOrganization(cancelled.organization_id)]);
  const guide = humans.get(cancelled.guide_id);
  const booker = humans.get(cancelled.booked_by_id);
  // Someone whose account is gone can't be written to, or about.
  if (guide && booker) {
    const rebook = rebookPath(cancelled, booker, organization);
    await sendMeetingCancelledEmails({
      booking: cancelled,
      guide,
      booker,
      cancelledBy: by,
      organizationName: organization?.name ?? "Nopal",
      rebookUrl: rebook ? `${origin}${rebook}` : null,
    });
  }
  return { ok: true };
}
