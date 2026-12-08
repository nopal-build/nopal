// app/data/meetings.server.ts
// The meetings coming up in the Organization, as the Org page lists them
// (`org.tsx`), and cancelling one from there (2026-12-07). Booking one is
// `schedulerBooking.server.ts`; the rows themselves are `bookings.server.ts`.
//
// Someone's own meetings, the ones they booked, are `myUpcomingMeetings`:
// what their own page lists (`meetings.tsx`).
//
// Everyone who reaches the Org page (an admin, or a Guide of the
// Organization) sees every meeting. Cancelling is narrower
// (`cancelRefusal`): the Guide the meeting is with or an admin, at any
// time; or the person who booked it, until it starts.
import { cancelBooking, getBooking, listUpcomingBookings, type Booking, type BookingKind } from "robustness-core/data/bookings.server";
import { displayName } from "robustness-core/data/humanNames";
import { getHumansById, isPotentialClient, isStaff, type Human } from "robustness-core/data/humans.server";
import { getOrganization, NOPAL_ORGANIZATION_ID } from "robustness-core/data/organizations.server";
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
function cancelRefusal(booking: Booking, viewer: Human, now: Date): string | null {
  if (isStaff(viewer) || booking.guide_id === viewer._id) return null;
  if (booking.booked_by_id !== viewer._id) return "Only someone in a meeting, or an admin, can cancel it.";
  return hasStarted(booking, now) ? "That meeting has already started." : null;
}

const hasStarted = (booking: Booking, now: Date) => Date.parse(booking.starts_at) <= now.getTime();

/** The people in these meetings and the projects they are about, by id. */
async function peopleAndProjects(bookings: Booking[]) {
  const humanIds = [...new Set(bookings.flatMap((b) => [b.guide_id, b.booked_by_id]))];
  const projectIds = [...new Set(bookings.map((b) => b.project_id).filter((id): id is string => !!id))];
  const [humans, folders] = await Promise.all([getHumansById(humanIds), getFoldersByIds(projectIds)]);
  return { humans: new Map(humans.map((h) => [h._id, h])), projects: new Map(folders.map((f) => [f._id, f.name])) };
}

/** Every scheduled meeting in the Organization that hasn't ended, soonest
 * first. Times read in `viewer`'s Profile timezone. Throws when the
 * meetings can't be read, rather than saying there are none. */
export async function upcomingMeetings(viewer: Human, now = new Date()): Promise<MeetingView[]> {
  const bookings = await listUpcomingBookings({ organizationId: NOPAL_ORGANIZATION_ID, from: now });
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
  /** The page to pick another time on (`schedule.$schedulerId.tsx`), or
   * `null` when there isn't one for them: it has started, its scheduler
   * is gone, or the scheduler has since become private and they are a
   * potential client, who that page turns away. */
  changeHref: string | null;
};

/** The scheduled meetings `human` booked that haven't ended, soonest
 * first. Throws when they can't be read, rather than saying there are
 * none. */
export async function myUpcomingMeetings(human: Human, now = new Date()): Promise<MyMeeting[]> {
  const mine = (await listUpcomingBookings({ organizationId: NOPAL_ORGANIZATION_ID, from: now })).filter((b) => b.booked_by_id === human._id);
  const [{ humans, projects }, organization] = await Promise.all([peopleAndProjects(mine), getOrganization(NOPAL_ORGANIZATION_ID)]);
  const schedulers = new Map((organization?.schedulers ?? []).map((s) => [s.id, schedulerSettings(s)]));
  return mine.map((b) => {
    const guide = humans.get(b.guide_id);
    const scheduler = schedulers.get(b.scheduler_id);
    const canChange = !hasStarted(b, now) && !!scheduler && (scheduler.visibility === "public" || !isPotentialClient(human));
    return {
      canCancel: !hasStarted(b, now),
      changeHref: canChange ? `/schedule/${b.scheduler_id}?change=${b._id}` : null,
      id: b._id,
      when: meetingTime(b.starts_at, b.booker_timezone, human.timezone, guide?.timezone),
      minutes: b.minutes,
      guideName: guide ? displayName(guide) : GONE_NAME,
      location: b.location,
      projectName: b.project_id ? (projects.get(b.project_id) ?? null) : null,
    };
  });
}

export type CancelAnswer = { ok: true } | { ok: false; error: string };

/** Cancels a meeting for `by`, freeing its time, and emails everyone in
 * it but `by`. A meeting someone else cancelled a moment ago is fine and
 * sends nothing: it is gone either way. */
export async function cancelMeeting(id: string, by: Human, now = new Date()): Promise<CancelAnswer> {
  const booking = id ? await getBooking(id) : null;
  if (!booking || booking.organization_id !== NOPAL_ORGANIZATION_ID) return { ok: false, error: "That meeting isn't there any more." };
  const refusal = cancelRefusal(booking, by, now);
  if (refusal) return { ok: false, error: refusal };

  const cancelled = await cancelBooking(id, by._id);
  if (!cancelled) return { ok: true };

  const [{ humans }, organization] = await Promise.all([peopleAndProjects([cancelled]), getOrganization(NOPAL_ORGANIZATION_ID)]);
  const guide = humans.get(cancelled.guide_id);
  const booker = humans.get(cancelled.booked_by_id);
  // Someone whose account is gone can't be written to, or about.
  if (guide && booker) {
    await sendMeetingCancelledEmails({
      booking: cancelled,
      guide,
      booker,
      cancelledBy: by,
      organizationName: organization?.name ?? "Nopal",
    });
  }
  return { ok: true };
}
