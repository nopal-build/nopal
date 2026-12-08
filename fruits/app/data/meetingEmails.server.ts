// app/data/meetingEmails.server.ts
// The emails about a meeting (2026-12-07).
//
// Booked: one to the person who booked it, one to the Guide it is with,
// each with the meeting as a calendar file (`meetingCalendar.ts`).
// `schedulerBooking.server.ts` sends them once the meeting is written.
//
// Moved (the person who booked it picked another time, `moveMeeting`): the
// same two, saying what it was and what it is now, with the new time's
// calendar file. When the new time is with another Guide, the one it was
// with is told it is off their calendar.
//
// Cancelled (the Org page, or their own meetings page): the booker's has a
// link to the page the meeting was booked from, to pick another time.
// One to each of those two except
// whoever cancelled it, who has just watched it go. No calendar file: a
// plain event can't be taken back out of a calendar by a second file,
// so the email says to remove it.
//
// Each reads in its reader's own timezone: the booker's is the one their
// browser was showing times in, the Guide's is their Profile's.
//
// Each is the mail of the Organization the meeting was booked in
// (`Booking.organization_id`), so one booked through a NopaliTwo
// scheduler with an address that isn't at nopal.build tells the Guide and
// not the address (`sendEmail`).
//
// What each is told:
//   - the booker: who it is with, when, where to join, the project, and
//     a link to sign in and cancel it or change its time (`meetings.tsx`).
//     Never the Guide's email address. This goes to whatever address was
//     typed on a public scheduler, confirmed or not: those meetings are
//     for leads, and the address is how they get the place to join
//     (Gerald, 2026-12-07).
//   - the Guide: who booked, their email, when, where, the project, and,
//     for a public booking, what is known of who typed the address: that
//     nobody has shown it is theirs, that they have (a potential client
//     who has signed in), or that it belongs to an account that was
//     already here.
//

import type { Booking } from "robustness-core/data/bookings.server";
import { displayName, firstName } from "robustness-core/data/humanNames";
import { isPotentialClient, type Human } from "robustness-core/data/humans.server";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import { MeetingNotice, type MeetingNoticeProps } from "../emails/meetingNotice";
import { sendEmail } from "../util/email.server";
import { meetingCalendarFile } from "./meetingCalendar";

// What a time is shown in when its reader's zone isn't known: the Profile page's default.
const FALLBACK_TIME_ZONE = "America/Chicago";

export type MeetingPeople = {
  booking: Booking;
  guide: Human;
  booker: Human;
  organizationName: string;
};

export type BookedMeeting = MeetingPeople & {
  /** The name of the project the meeting is about, if it is about one. */
  projectName: string | null;
  /** This app's own address ("https://o.nopal.build"), for the link back to it. */
  origin: string;
  /** The meeting this one replaces, when the booker moved it, and the
   * Guide that one was with (`null` if their account is gone). */
  movedFrom?: { booking: Booking; guide: Human | null };
};

/** Where the booker signs in to see, cancel or move their meetings. A
 * link to the sign-in page, not a way round it: the code still goes to
 * their address. */
export function manageUrl(origin: string, email: string): string {
  return `${origin}/login?email=${encodeURIComponent(email)}&redirectTo=${encodeURIComponent("/meetings")}`;
}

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

/** The messages about a meeting that was booked, or moved to a new time
 * (`movedFrom`), worded: the booker's first, then the Guide's, then,
 * for a move to another Guide, the one it was with. */
export function meetingMessages(meeting: BookedMeeting, now = new Date()): MeetingMessage[] {
  const { booking, guide, booker, organizationName, projectName, movedFrom } = meeting;
  const was = movedFrom?.booking;
  // The same Guide keeps a moved meeting; another Guide gets a new one.
  const sameGuide = was?.guide_id === guide._id;
  const oldNote = "If the old time is in your calendar, it is still there: you'll need to remove it.";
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

  const wasRow = (...timeZones: (string | null | undefined)[]) => (was ? [{ label: "Was", value: meetingTime(was.starts_at, ...timeZones) }] : []);

  const messages: MeetingMessage[] = [
    {
      to: booker.email,
      subject: `${was ? "Meeting moved" : "Meeting scheduled"}: ${bookerWhen}`,
      email: {
        name: firstName(booker),
        intro: was
          ? `Your meeting at ${organizationName} has moved. It is now ${length} with ${guideName}.`
          : `Your ${length} meeting with ${guideName} at ${organizationName} is scheduled.`,
        rows: [
          { label: "When", value: bookerWhen },
          ...wasRow(booking.booker_timezone, guide.timezone),
          { label: "Length", value: length },
          { label: "With", value: guideName },
          ...aboutRow,
          ...whereRow,
        ],
        notes: [
          ...(where ? [] : ["Where or how to join hasn't been set for this meeting yet."]),
          calendarNote,
          ...(was ? [oldNote] : []),
          "To cancel it or change the time, sign in with this email address.",
        ],
        button: { label: "Manage this meeting", url: manageUrl(meeting.origin, booker.email) },
      },
      calendar: file(`Meeting with ${guideName} (${organizationName})`, [`${length} with ${guideName} at ${organizationName}.`]),
    },
    {
      to: guide.email,
      subject: `${bookerName} ${sameGuide ? "moved their meeting" : "scheduled a meeting"} with you: ${guideWhen}`,
      email: {
        name: firstName(guide),
        intro: sameGuide
          ? `${bookerName} moved their meeting with you. It is now ${length}.`
          : `${bookerName} scheduled a ${length} meeting with you through ${booking.scheduler_name}.`,
        rows: [
          { label: "When", value: guideWhen },
          ...(sameGuide ? wasRow(guide.timezone) : []),
          { label: "Length", value: length },
          { label: "With", value: bookerName },
          { label: "Email", value: booker.email, href: `mailto:${booker.email}` },
          ...aboutRow,
          ...whereRow,
        ],
        notes: [
          ...(booking.kind !== "public"
            ? []
            : !isPotentialClient(booker)
              ? ["This was booked from the public page, not signed in, with the email of an account that already exists."]
              : booker.emailVerifiedAt
                ? ["They are a potential client: they have signed in with this address before, and no Guide has approved them yet."]
                : ["They booked from the public page, so nobody has confirmed this address is theirs."]),
          calendarNote,
          ...(sameGuide ? [oldNote] : []),
        ],
      },
      calendar: file(`Meeting with ${bookerName}`, [`${length} with ${bookerName} (${booker.email}), through ${booking.scheduler_name}.`]),
    },
  ];

  // Moved to another Guide: the one it was with has lost a meeting.
  const oldGuide = movedFrom?.guide;
  if (was && oldGuide && !sameGuide) {
    const oldWhen = meetingTime(was.starts_at, oldGuide.timezone);
    messages.push({
      to: oldGuide.email,
      subject: `Meeting with ${bookerName} cancelled: ${oldWhen}`,
      email: {
        name: firstName(oldGuide),
        intro: `${bookerName} moved their meeting to another time, and it is no longer with you.`,
        rows: [
          { label: "Was", value: oldWhen },
          { label: "Length", value: durationLabel(was.minutes) },
          { label: "With", value: bookerName },
          { label: "Email", value: booker.email, href: `mailto:${booker.email}` },
        ],
        notes: ["If you added it to your calendar, it is still there: you'll need to remove it."],
      },
    });
  }
  return messages;
}

export type CancelledMeeting = MeetingPeople & {
  cancelledBy: Human;
  /** The page the meeting was booked from, in full, when the booker can
   * still book there; `null` or absent when they can't. */
  rebookUrl?: string | null;
};

/** The messages about a cancelled meeting: to the booker and to the
 * Guide, leaving out whoever cancelled it. The booker isn't told who
 * cancelled, and is given the way to pick another time; the Guide is
 * told who. */
export function meetingCancelledMessages(meeting: CancelledMeeting): MeetingMessage[] {
  const { booking, guide, booker, organizationName, cancelledBy, rebookUrl } = meeting;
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
        notes: [calendarNote, ...(rebookUrl ? ["You can pick another time on the page you booked it from."] : [])],
        ...(rebookUrl ? { button: { label: "Pick another time", url: rebookUrl } } : {}),
      },
    },
    {
      toId: guide._id,
      to: guide.email,
      subject: `Meeting with ${bookerName} cancelled: ${guideWhen}`,
      email: {
        name: firstName(guide),
        intro:
          cancelledBy._id === booker._id
            ? `${bookerName} cancelled their ${length} meeting with you.`
            : `${displayName(cancelledBy)} cancelled your ${length} meeting with ${bookerName}.`,
        rows: [
          { label: "Was", value: guideWhen },
          { label: "Length", value: length },
          { label: "With", value: bookerName },
          { label: "Email", value: booker.email, href: `mailto:${booker.email}` },
        ],
        // The booker knows already when it was theirs to cancel.
        notes: [...(cancelledBy._id === booker._id ? [] : [`${bookerName} has been emailed that it is cancelled.`]), calendarNote],
      },
    },
  ];
  return messages.filter((message) => message.toId !== cancelledBy._id).map(({ toId: _toId, ...message }) => message);
}

/** Sends each. What happened to the meeting stands whatever the mail
 * does: a message that can't be sent is logged, not thrown. */
async function send(booking: Booking, messages: MeetingMessage[]): Promise<void> {
  await Promise.all(
    messages.map(async (message) => {
      try {
        await sendEmail({
          organizationId: booking.organization_id,
          to: [message.to],
          subject: message.subject,
          react: MeetingNotice(message.email),
          attachments: message.calendar
            ? [{ filename: "meeting.ics", content: Buffer.from(message.calendar, "utf8"), contentType: "text/calendar; charset=utf-8; method=PUBLISH" }]
            : undefined,
        });
      } catch (err) {
        console.error(`[meeting] the email about meeting ${booking._id} to ${message.to} wasn't sent:`, err);
      }
    }),
  );
}

/** A meeting was booked, or moved to a new time (`movedFrom`): tells the
 * booker and the Guide, and the Guide it was moved away from. */
export function sendMeetingEmails(meeting: BookedMeeting): Promise<void> {
  return send(meeting.booking, meetingMessages(meeting));
}

/** A meeting was cancelled: tells everyone in it but whoever cancelled. */
export function sendMeetingCancelledEmails(meeting: CancelledMeeting): Promise<void> {
  return send(meeting.booking, meetingCancelledMessages(meeting));
}
