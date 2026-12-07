// app/data/meetingEmails.server.ts
// The two emails a booked meeting sends (2026-12-07): one to the person
// who booked it, one to the Guide it is with, each with the meeting as a
// calendar file (`meetingCalendar.ts`). `schedulerBooking.server.ts` sends
// them once the meeting is written.
//
// Each reads in its reader's own timezone: the booker's is the one their
// browser was showing times in, the Guide's is their Profile's.
//
// What each is told:
//   - the booker: who it is with, when, where to join, and the project.
//     Never the Guide's email address. This goes to whatever address was
//     typed on a public scheduler, confirmed or not: those meetings are
//     for leads, and the address is how they get the place to join
//     (Gerald, 2026-12-07).
//   - the Guide: who booked, their email, when, where, the project, and,
//     for a public booking, that nobody has shown the address is theirs.
//
// Nothing is sent when a meeting is cancelled yet: nothing cancels one.
import type { Booking } from "robustness-core/data/bookings.server";
import { displayName, firstName } from "robustness-core/data/humanNames";
import type { Human } from "robustness-core/data/humans.server";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import { MeetingScheduled, type MeetingScheduledProps } from "../emails/meetingScheduled";
import { sendEmail } from "../util/email.server";
import { meetingCalendarFile } from "./meetingCalendar";

// What a time is shown in when its reader's zone isn't known: the Profile page's default.
const FALLBACK_TIME_ZONE = "America/Chicago";

export type BookedMeeting = {
  booking: Booking;
  guide: Human;
  booker: Human;
  organizationName: string;
  /** The name of the project the meeting is about, if it is about one. */
  projectName: string | null;
};

/** "Wednesday, December 9 at 10:00 AM MST", in the first of `timeZones`
 * that is set and that `Intl` knows. */
export function meetingTime(start: string, ...timeZones: (string | null | undefined)[]): string {
  for (const timeZone of [...timeZones, FALLBACK_TIME_ZONE]) {
    if (!timeZone) continue;
    try {
      const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" });
      const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
      const at = new Date(start);
      // Newer `Intl` data puts a narrow no-break space before "AM", which some mail apps draw as a box.
      return `${day.format(at)} at ${time.format(at)}`.replace(/\u202f/g, " ");
    } catch {
      // A zone `Intl` rejects: try the next.
    }
  }
  return start;
}

const isLink = (value: string) => /^https?:\/\/\S+$/.test(value);

export type MeetingMessage = { to: string; subject: string; email: MeetingScheduledProps; calendar: string };

/** The two messages, worded: the booker's first, then the Guide's. */
export function meetingMessages(meeting: BookedMeeting, now = new Date()): MeetingMessage[] {
  const { booking, guide, booker, organizationName, projectName } = meeting;
  const guideName = displayName(guide);
  const bookerName = displayName(booker);
  const length = durationLabel(booking.minutes);
  const where = booking.location;
  const whereRow = where ? [{ label: "Where", value: where, href: isLink(where) ? where : undefined }] : [];
  const aboutRow = projectName ? [{ label: "About", value: projectName }] : [];
  const calendarNote = "The attached file adds it to your calendar.";
  const file = (title: string, description: string[]) =>
    meetingCalendarFile({
      uid: `meeting-${booking._id}@nopal.build`,
      start: booking.starts_at,
      minutes: booking.minutes,
      title,
      description: [...description, ...(projectName ? [`About: ${projectName}`] : []), ...(where ? [`Where: ${where}`] : [])],
      location: where,
      stamp: now,
    });

  const bookerWhen = meetingTime(booking.starts_at, booking.booker_timezone, guide.timezone);
  const guideWhen = meetingTime(booking.starts_at, guide.timezone);

  return [
    {
      to: booker.email,
      subject: `Meeting scheduled: ${bookerWhen}`,
      email: {
        name: firstName(booker),
        intro: `Your ${length} meeting with ${guideName} at ${organizationName} is scheduled.`,
        rows: [{ label: "When", value: bookerWhen }, { label: "Length", value: length }, { label: "With", value: guideName }, ...aboutRow, ...whereRow],
        notes: [...(where ? [] : ["Where or how to join hasn't been set for this meeting yet."]), calendarNote],
      },
      calendar: file(`Meeting with ${guideName} (${organizationName})`, [`${length} with ${guideName} at ${organizationName}.`]),
    },
    {
      to: guide.email,
      subject: `${bookerName} scheduled a meeting with you: ${guideWhen}`,
      email: {
        name: firstName(guide),
        intro: `${bookerName} scheduled a ${length} meeting with you through ${booking.scheduler_name}.`,
        rows: [
          { label: "When", value: guideWhen },
          { label: "Length", value: length },
          { label: "With", value: bookerName },
          { label: "Email", value: booker.email, href: `mailto:${booker.email}` },
          ...aboutRow,
          ...whereRow,
        ],
        notes: [
          ...(booking.kind !== "public"
            ? []
            : booker.unverifiedSince
              ? ["They booked from the public page, so nobody has confirmed this address is theirs."]
              : ["This was booked from the public page, not signed in, with the email of an account that already exists."]),
          calendarNote,
        ],
      },
      calendar: file(`Meeting with ${bookerName}`, [`${length} with ${bookerName} (${booker.email}), through ${booking.scheduler_name}.`]),
    },
  ];
}

/** Sends both. A meeting that is booked stays booked: a message that
 * can't be sent is logged, not thrown. */
export async function sendMeetingEmails(meeting: BookedMeeting): Promise<void> {
  await Promise.all(
    meetingMessages(meeting).map(async (message) => {
      try {
        await sendEmail({
          to: [message.to],
          subject: message.subject,
          react: MeetingScheduled(message.email),
          attachments: [
            { filename: "meeting.ics", content: Buffer.from(message.calendar, "utf8"), contentType: "text/calendar; charset=utf-8; method=PUBLISH" },
          ],
        });
      } catch (err) {
        console.error(`[meeting] the email about meeting ${meeting.booking._id} to ${message.to} wasn't sent:`, err);
      }
    }),
  );
}
