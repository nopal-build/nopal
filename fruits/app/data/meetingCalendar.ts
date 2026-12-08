// app/data/meetingCalendar.ts
// The calendar file (.ics, RFC 5545) attached to a meeting's emails
// (`meetingEmails.server.ts`), so the meeting can be added to a calendar
// with one press.
//
// It is a plain event (METHOD:PUBLISH), not an invitation: no organizer
// and no attendees. An invitation would put each person's address in the
// other's file, and a public scheduler's page keeps a Guide's address
// from someone who only typed their own; it would also have calendar
// apps send accept/decline replies to an address that isn't expecting
// them. The price: opening the file adds the meeting, it doesn't "accept"
// it.
//
// Plain module (no `.server`): pure, no clock is read.

export type CalendarMeeting = {
  /** The same for every copy of one meeting, so a later file about it
   * (a cancellation, a new time) replaces the event instead of adding one. */
  uid: string;
  /** When it starts: an ISO UTC instant. */
  start: string;
  minutes: number;
  title: string;
  /** Lines of plain text for the event's notes. */
  description?: string[];
  /** Where or how to join: a link, a phone number, an address. */
  location?: string | null;
  /** When the file was made. */
  stamp: Date;
};

/** "20261209T170000Z": an instant the way the format writes it. */
const utc = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");

/** Text as a property's value: the format's own marks escaped. */
const text = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");

const encoder = new TextEncoder();

/** One line cut to the format's 75 bytes, each further piece starting
 * with a space. Cut between characters, never inside one. */
function fold(line: string): string {
  const pieces: string[] = [];
  let piece = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // A continued piece spends one of its 75 bytes on the leading space.
    if (bytes + size > (pieces.length === 0 ? 75 : 74)) {
      pieces.push(piece);
      piece = "";
      bytes = 0;
    }
    piece += char;
    bytes += size;
  }
  pieces.push(piece);
  return pieces.join("\r\n ");
}

/** The whole file, as text. */
export function meetingCalendarFile(meeting: CalendarMeeting): string {
  const start = new Date(meeting.start);
  const end = new Date(start.getTime() + meeting.minutes * 60_000);
  const location = meeting.location?.trim();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Nopal//Meeting Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${text(meeting.uid)}`,
    `DTSTAMP:${utc(meeting.stamp)}`,
    `DTSTART:${utc(start)}`,
    `DTEND:${utc(end)}`,
    `SUMMARY:${text(meeting.title)}`,
    ...(meeting.description?.length ? [`DESCRIPTION:${text(meeting.description.join("\n"))}`] : []),
    ...(location ? [`LOCATION:${text(location)}`] : []),
    // A link to join is also the event's own link, which calendar apps make pressable.
    ...(location && /^https?:\/\/\S+$/.test(location) ? [`URL:${location}`] : []),
    "STATUS:CONFIRMED",
    "SEQUENCE:0",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}
