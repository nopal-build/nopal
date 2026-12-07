// app/data/meetingEmails.server.ts
// The emails about a meeting (2026-12-07).
//
// Booked: one to the person who booked it, one to the Guide it is with,
// each with the meeting as a calendar file (`meetingCalendar.ts`).
// `schedulerBooking.server.ts` sends them once the meeting is written.
//
// Cancelled (the Org page, `org.tsx`): one to each of those two except
// whoever cancelled it, who has just watched it go. No calendar file: a
// plain event can't be taken back out of a calendar by a second file,
// so the email says to remove it.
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

import type { Booking } from "robustness-core/data/bookings.server";
import { displayName, firstName } from "robustness-core/data/humanNames";
import type { Human } from "robustness-core/data/humans.server";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import { MeetingNotice, type MeetingNoticeProps } from "../emails/meetingNotice";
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

export type MeetingMessage = { to: string; subject: string; email: MeetingNoticeProps; calendar?: string };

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

/** The messages about a cancelled meeting: to the booker and to the
 * Guide, leaving out whoever cancelled it. The booker isn't told who
 * cancelled; the Guide is. */
export function meetingCancelledMessages(meeting: BookedMeeting & { cancelledBy: Human }): MeetingMessage[] {
  const { booking, guide, booker, organizationName, cancelledBy } = meeting;
  const guideName = displayName(guide);
  const bookerName = displayName(booker);
  const length = durationLabel(booking.minutes);
  const calendarNote = "If you added it to your calendar, it is still there: you'll need to remove it.";
  const bookerWhen = meetingTime(booking.starts_at, booking.booker_timezone, guide.timezone);
  const guideWhen = meetingTime(booking.starts_at, guide.timezone);

  const messages: (MeetingMessage & { toId: string })[] = [
    {
      toId: booker._id,
      to: booker.email,
      subject: `Meeting cancelled: ${bookerWhen}`,
      email: {
        name: firstName(booker),
        intro: `Your ${length} meeting with ${guideName} at ${organizationName} has been cancelled.`,
        rows: [{ label: "Was", value: bookerWhen }, { label: "Length", value: length }, { label: "With", value: guideName }],
        notes: [calendarNote],
      },
    },
    {
      toId: guide._id,
      to: guide.email,
      subject: `Meeting with ${bookerName} cancelled: ${guideWhen}`,
      email: {
        name: firstName(guide),
        intro: `${displayName(cancelledBy)} cancelled your ${length} meeting with ${bookerName}.`,
        rows: [
          { label: "Was", value: guideWhen },
          { label: "Length", value: length },
          { label: "With", value: bookerName },
          { label: "Email", value: booker.email, href: `mailto:${booker.email}` },
        ],
        notes: [`${bookerName} has been emailed that it is cancelled.`, calendarNote],
      },
    },
  ];
  return messages.filter((message) => message.toId !== cancelledBy._id).map(({ toId: _toId, ...message }) => message);
}

/** Sends each. What happened to the meeting stands whatever the mail
 * does: a message that can't be sent is logged, not thrown. */
async function send(meetingId: string, messages: MeetingMessage[]): Promise<void> {
  await Promise.all(
    messages.map(async (message) => {
      try {
        await sendEmail({
          to: [message.to],
          subject: message.subject,
          react: MeetingNotice(message.email),
          attachments: message.calendar
            ? [{ filename: "meeting.ics", content: Buffer.from(message.calendar, "utf8"), contentType: "text/calendar; charset=utf-8; method=PUBLISH" }]
            : undefined,
        });
      } catch (err) {
        console.error(`[meeting] the email about meeting ${meetingId} to ${message.to} wasn't sent:`, err);
      }
    }),
  );
}

/** A meeting was booked: tells the booker and the Guide. */
export function sendMeetingEmails(meeting: BookedMeeting): Promise<void> {
  return send(meeting.booking._id, meetingMessages(meeting));
}

/** A meeting was cancelled: tells everyone in it but whoever cancelled. */
export function sendMeetingCancelledEmails(meeting: BookedMeeting & { cancelledBy: Human }): Promise<void> {
  return send(meeting.booking._id, meetingCancelledMessages(meeting));
}
