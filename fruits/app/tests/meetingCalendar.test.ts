/**
 * The calendar file a meeting's emails carry (`meetingCalendar.ts`): a
 * plain event anyone can add, with no organizer or attendee in it.
 */
import { describe, expect, it } from "vitest";
import { meetingCalendarFile } from "../data/meetingCalendar";

const meeting = {
  uid: "meeting-abc123@nopal.build",
  start: "2026-12-09T17:00:00.000Z",
  minutes: 45,
  title: "Meeting with Austin T (Nopal)",
  description: ["45 min with Austin T at Nopal.", "Where: https://zoom.us/j/123"],
  location: "https://zoom.us/j/123",
  stamp: new Date("2026-12-07T19:30:00.000Z"),
};
/** The file's lines, with folded ones joined back up. */
const lines = (file: string) => file.replace(/\r\n /g, "").split("\r\n");

describe("meetingCalendarFile", () => {
  it("is one event, in UTC, ending the meeting's length after it starts", () => {
    expect(lines(meetingCalendarFile(meeting))).toEqual([
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Nopal//Meeting Scheduler//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      "UID:meeting-abc123@nopal.build",
      "DTSTAMP:20261207T193000Z",
      "DTSTART:20261209T170000Z",
      "DTEND:20261209T174500Z",
      "SUMMARY:Meeting with Austin T (Nopal)",
      "DESCRIPTION:45 min with Austin T at Nopal.\\nWhere: https://zoom.us/j/123",
      "LOCATION:https://zoom.us/j/123",
      "URL:https://zoom.us/j/123",
      "STATUS:CONFIRMED",
      "SEQUENCE:0",
      "END:VEVENT",
      "END:VCALENDAR",
      "",
    ]);
  });

  it("names no organizer and no attendee, so nobody's address is in it", () => {
    const file = meetingCalendarFile(meeting);
    expect(file).not.toMatch(/ORGANIZER|ATTENDEE|mailto:/i);
  });

  it("leaves out the place and the notes when there are none, and the link when the place isn't one", () => {
    const bare = meetingCalendarFile({ ...meeting, description: [], location: null });
    expect(bare).not.toMatch(/LOCATION|URL|DESCRIPTION/);
    const phone = lines(meetingCalendarFile({ ...meeting, location: " Call 602-555-0100 " }));
    expect(phone).toContain("LOCATION:Call 602-555-0100");
    expect(phone.some((line) => line.startsWith("URL:"))).toBe(false);
  });

  it("escapes the format's own marks in text", () => {
    const file = lines(meetingCalendarFile({ ...meeting, title: "Lopez, Ana; kitchen \\ bath", location: "12 Main St, Suite 4; rear door" }));
    expect(file).toContain("SUMMARY:Lopez\\, Ana\\; kitchen \\\\ bath");
    expect(file).toContain("LOCATION:12 Main St\\, Suite 4\\; rear door");
  });

  it("ends every line with CRLF and folds a long one at 75 bytes, never inside a character", () => {
    const title = `Reunión con ${"Señora Peña ".repeat(12)}`.trim();
    const file = meetingCalendarFile({ ...meeting, title });
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(file.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    const physical = file.split("\r\n");
    for (const line of physical) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(physical.filter((line) => line.startsWith(" ")).length).toBeGreaterThan(0);
    // Unfolded, the title is whole again.
    expect(lines(file)).toContain(`SUMMARY:${title}`);
  });
});
