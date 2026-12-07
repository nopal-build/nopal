// app/data/meetings.server.ts
// The meetings coming up in the Organization, as the Org page lists them
// (`org.tsx`), and cancelling one from there (2026-12-07). Booking one is
// `schedulerBooking.server.ts`; the rows themselves are `bookings.server.ts`.
//
// Everyone who reaches the Org page (an admin, or a Guide of the
// Organization) sees every meeting. Cancelling is narrower: the Guide the
// meeting is with, or an admin. The person who booked can't cancel yet:
// they have no page that lists their meetings.
import { cancelBooking, getBooking, listUpcomingBookings, type Booking, type BookingKind } from "robustness-core/data/bookings.server";
import { displayName } from "robustness-core/data/humanNames";
import { getHumansById, isStaff, type Human } from "robustness-core/data/humans.server";
import { getOrganization, NOPAL_ORGANIZATION_ID } from "robustness-core/data/organizations.server";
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
  booker: { name: string; email: string | null };
  projectName: string | null;
  location: string | null;
  canCancel: boolean;
  /** Who is emailed if the viewer cancels it: everyone in it but them. */
  cancelTells: string[];
};

const GONE_NAME = "Someone no longer here";

/** The Guide a meeting is with, or an admin. */
function canCancel(booking: Booking, viewer: Human): boolean {
  return isStaff(viewer) || booking.guide_id === viewer._id;
}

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
      booker: { name: booker ? displayName(booker) : GONE_NAME, email: booker?.email ?? null },
      projectName: b.project_id ? (projects.get(b.project_id) ?? null) : null,
      location: b.location,
      canCancel: canCancel(b, viewer),
      // As `cancelMeeting` sends them: to nobody when either account is gone.
      cancelTells: guide && booker ? [booker, guide].filter((h) => h._id !== viewer._id).map(displayName) : [],
    };
  });
}

export type CancelAnswer = { ok: true } | { ok: false; error: string };

/** Cancels a meeting for `by`, freeing its time, and emails everyone in
 * it but `by`. A meeting someone else cancelled a moment ago is fine and
 * sends nothing: it is gone either way. */
export async function cancelMeeting(id: string, by: Human): Promise<CancelAnswer> {
  const booking = id ? await getBooking(id) : null;
  if (!booking || booking.organization_id !== NOPAL_ORGANIZATION_ID) return { ok: false, error: "That meeting isn't there any more." };
  if (!canCancel(booking, by)) return { ok: false, error: "Only the Guide a meeting is with, or an admin, can cancel it." };

  const cancelled = await cancelBooking(id, by._id);
  if (!cancelled) return { ok: true };

  const [{ humans, projects }, organization] = await Promise.all([peopleAndProjects([cancelled]), getOrganization(NOPAL_ORGANIZATION_ID)]);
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
      projectName: cancelled.project_id ? (projects.get(cancelled.project_id) ?? null) : null,
    });
  }
  return { ok: true };
}
