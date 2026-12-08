/**
 * The two emails a booked meeting sends (`meetingEmails.server.ts`): who
 * each goes to, what each says and in whose timezone, what a public
 * booker is not told, and that a message that can't be sent doesn't
 * undo anything.
 */
import { render } from "@react-email/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "robustness-core/data/bookings.server";
import type { Human } from "robustness-core/data/humans.server";

const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock("../util/email.server", () => ({ sendEmail: mail.sendEmail }));

import { meetingCancelledMessages, meetingMessages, meetingTime, sendMeetingEmails } from "../data/meetingEmails.server";
import { MeetingNotice } from "../emails/meetingNotice";

const guide = { _id: "austin", name: "Austin Tester", email: "austin@nopal.example", timezone: "America/Phoenix" } as Human;
const lead = { _id: "pat", name: "Pat Lead", email: "pat@example.com", unverifiedSince: "2026-12-07T19:00:00.000Z" } as Human;
const client = { _id: "cam", name: "Cam Client", email: "cam@example.com" } as Human;
const booking = (over: Partial<Booking> = {}) =>
  ({
    _id: "b1",
    guide_id: "austin",
    booked_by_id: "pat",
    scheduler_name: "Potential Lead",
    kind: "public",
    starts_at: "2026-12-09T17:00:00.000Z",
    minutes: 45,
    location: "https://zoom.us/j/123",
    booker_timezone: "America/New_York",
    ...over,
  }) as Booking;
const publicMeeting = { booking: booking(), guide, booker: lead, organizationName: "Nopal", projectName: null, origin: "https://o.nopal.example" };
const now = new Date("2026-12-07T19:30:00.000Z");

describe("meetingTime", () => {
  it("reads in the first timezone that is set, with its short name", () => {
    expect(meetingTime("2026-12-09T17:00:00.000Z", "America/New_York", "America/Phoenix")).toBe("Wednesday, December 9 at 12:00 PM EST");
    expect(meetingTime("2026-12-09T17:00:00.000Z", null, "America/Phoenix")).toBe("Wednesday, December 9 at 10:00 AM MST");
  });

  it("passes over a timezone nobody has heard of, down to the Profile page's default", () => {
    expect(meetingTime("2026-12-09T17:00:00.000Z", "Not/AZone", undefined)).toBe("Wednesday, December 9 at 11:00 AM CST");
  });

  it("can put a meeting on another day for someone far away", () => {
    expect(meetingTime("2026-12-09T17:00:00.000Z", "Pacific/Auckland")).toMatch(/^Thursday, December 10 at 6:00 AM/);
  });
});

describe("meetingMessages", () => {
  it("writes to the booker and to the Guide, each in their own timezone", () => {
    const [toBooker, toGuide] = meetingMessages(publicMeeting, now);
    expect(toBooker.to).toBe("pat@example.com");
    expect(toBooker.subject).toBe("Meeting scheduled: Wednesday, December 9 at 12:00 PM EST");
    expect(toBooker.email.rows[0]).toEqual({ label: "When", value: "Wednesday, December 9 at 12:00 PM EST" });
    expect(toGuide.to).toBe("austin@nopal.example");
    expect(toGuide.subject).toBe("Pat Lead scheduled a meeting with you: Wednesday, December 9 at 10:00 AM MST");
    expect(toGuide.email.rows[0]).toEqual({ label: "When", value: "Wednesday, December 9 at 10:00 AM MST" });
  });

  it("tells the booker who it is with, where to join and how to manage it, and never the Guide's address", () => {
    const [toBooker, toGuide] = meetingMessages(publicMeeting, now);
    expect(toBooker.email).toEqual({
      name: "Pat",
      intro: "Your 45 min meeting with Austin Tester at Nopal is scheduled.",
      rows: [
        { label: "When", value: "Wednesday, December 9 at 12:00 PM EST" },
        { label: "Length", value: "45 min" },
        { label: "With", value: "Austin Tester" },
        { label: "Where", value: "https://zoom.us/j/123", href: "https://zoom.us/j/123" },
      ],
      notes: ["The attached file adds it to your calendar.", "To cancel it or change the time, sign in with this email address."],
      // The sign-in page with their address filled in: the code still has to reach them.
      button: { label: "Manage this meeting", url: "https://o.nopal.example/login?email=pat%40example.com&redirectTo=%2Fmeetings" },
    });
    expect(toGuide.email.button).toBeUndefined();
    expect(JSON.stringify(toBooker)).not.toContain("austin@nopal.example");
  });

  it("tells the Guide who booked, their email, and that a public booker's address isn't confirmed", () => {
    const [, toGuide] = meetingMessages(publicMeeting, now);
    expect(toGuide.email.name).toBe("Austin");
    expect(toGuide.email.intro).toBe("Pat Lead scheduled a 45 min meeting with you through Potential Lead.");
    expect(toGuide.email.rows).toContainEqual({ label: "Email", value: "pat@example.com", href: "mailto:pat@example.com" });
    expect(toGuide.email.notes[0]).toMatch(/public page, so nobody has confirmed this address/);
  });

  it("says when a potential client has shown the address is theirs by signing in", () => {
    const signedIn = { ...lead, emailVerifiedAt: "2026-12-07T20:00:00.000Z" } as Human;
    const [, toGuide] = meetingMessages({ ...publicMeeting, booker: signedIn }, now);
    expect(toGuide.email.notes[0]).toMatch(/potential client: they have signed in with this address before, and no Guide has approved them/);
  });

  it("says so when a public booking used the email of an account that already exists", async () => {
    const [, toGuide] = meetingMessages({ ...publicMeeting, booker: client }, now);
    expect(toGuide.email.notes[0]).toMatch(/not signed in, with the email of an account that already exists/);
  });

  it("names the project of a private booking, and adds no note about the address", () => {
    const meeting = { ...publicMeeting, booking: booking({ kind: "private", booker_timezone: null }), booker: client, projectName: "Crouch Casita" };
    const [toBooker, toGuide] = meetingMessages(meeting, now);
    expect(toBooker.email.rows).toContainEqual({ label: "About", value: "Crouch Casita" });
    expect(toGuide.email.rows).toContainEqual({ label: "About", value: "Crouch Casita" });
    expect(toGuide.email.notes).toEqual(["The attached file adds it to your calendar."]);
    // No timezone from their browser: the Guide's.
    expect(toBooker.subject).toBe("Meeting scheduled: Wednesday, December 9 at 10:00 AM MST");
    expect(toBooker.calendar).toContain("About: Crouch Casita");
  });

  it("shows a place that isn't a link as words, and says when there is none", () => {
    const [phone] = meetingMessages({ ...publicMeeting, booking: booking({ location: "Call 602-555-0100" }) }, now);
    expect(phone.email.rows).toContainEqual({ label: "Where", value: "Call 602-555-0100", href: undefined });
    const [none] = meetingMessages({ ...publicMeeting, booking: booking({ location: null }) }, now);
    expect(none.email.rows.some((row) => row.label === "Where")).toBe(false);
    expect(none.email.notes[0]).toBe("Where or how to join hasn't been set for this meeting yet.");
  });

  it("gives both the same event, each titled for its reader, the booker's without the Guide's address", () => {
    const [toBooker, toGuide] = meetingMessages(publicMeeting, now);
    for (const message of [toBooker, toGuide]) {
      expect(message.calendar).toContain("UID:meeting-b1@nopal.build");
      expect(message.calendar).toContain("DTSTART:20261209T170000Z");
      expect(message.calendar).toContain("DTEND:20261209T174500Z");
      expect(message.calendar).toContain("LOCATION:https://zoom.us/j/123");
    }
    expect(toBooker.calendar).toContain("SUMMARY:Meeting with Austin Tester (Nopal)");
    expect(toGuide.calendar).toContain("SUMMARY:Meeting with Pat Lead");
    expect(toBooker.calendar).not.toContain("austin@nopal.example");
  });

  it("renders as an email with the facts in it and the place as a link", async () => {
    const [toBooker] = meetingMessages(publicMeeting, now);
    // Without the markers React leaves between pieces of text.
    const html = (await render(MeetingNotice(toBooker.email))).replace(/<!-- -->/g, "");
    expect(html).toContain("Hi Pat,");
    expect(html).toContain("Wednesday, December 9 at 12:00 PM EST");
    expect(html).toContain('href="https://zoom.us/j/123"');
    expect(html).toContain("Manage this meeting");
    expect(html).toContain('href="https://o.nopal.example/login?email=pat%40example.com&amp;redirectTo=%2Fmeetings"');
    expect(html).not.toContain("austin@nopal.example");
  });
});

describe("meetingMessages, for a meeting that was moved", () => {
  const was = booking({ _id: "b0", starts_at: "2026-12-08T17:00:00.000Z", minutes: 30 });
  const other = { _id: "gerald", name: "Gerald Lee", email: "gerald@nopal.example", timezone: "America/Chicago" } as Human;

  it("tells the booker and the same Guide what it was and what it is now, with the new time's file", () => {
    const messages = meetingMessages({ ...publicMeeting, movedFrom: { booking: was, guide } }, now);
    expect(messages.map((m) => m.to)).toEqual(["pat@example.com", "austin@nopal.example"]);
    const [toBooker, toGuide] = messages;
    expect(toBooker.subject).toBe("Meeting moved: Wednesday, December 9 at 12:00 PM EST");
    expect(toBooker.email.intro).toBe("Your meeting at Nopal has moved. It is now 45 min with Austin Tester.");
    expect(toBooker.email.rows.slice(0, 2)).toEqual([
      { label: "When", value: "Wednesday, December 9 at 12:00 PM EST" },
      { label: "Was", value: "Tuesday, December 8 at 12:00 PM EST" },
    ]);
    expect(toBooker.email.notes).toContain("If the old time is in your calendar, it is still there: you'll need to remove it.");
    expect(toBooker.email.button?.label).toBe("Manage this meeting");
    expect(toBooker.calendar).toContain("DTSTART:20261209T170000Z");
    expect(toGuide.subject).toBe("Pat Lead moved their meeting with you: Wednesday, December 9 at 10:00 AM MST");
    expect(toGuide.email.intro).toBe("Pat Lead moved their meeting with you. It is now 45 min.");
    expect(toGuide.email.rows[1]).toEqual({ label: "Was", value: "Tuesday, December 8 at 10:00 AM MST" });
    expect(toGuide.calendar).toContain("UID:meeting-b1@nopal.build");
  });

  it("when it went to another Guide: a new meeting for them, and the one it was with is told it is off", () => {
    const messages = meetingMessages({ ...publicMeeting, movedFrom: { booking: { ...was, guide_id: "gerald" }, guide: other } }, now);
    expect(messages.map((m) => m.to)).toEqual(["pat@example.com", "austin@nopal.example", "gerald@nopal.example"]);
    const [, toNew, toOld] = messages;
    expect(toNew.subject).toBe("Pat Lead scheduled a meeting with you: Wednesday, December 9 at 10:00 AM MST");
    expect(toNew.email.rows.some((row) => row.label === "Was")).toBe(false);
    expect(toOld.subject).toBe("Meeting with Pat Lead cancelled: Tuesday, December 8 at 11:00 AM CST");
    expect(toOld.email.intro).toBe("Pat Lead moved their meeting to another time, and it is no longer with you.");
    expect(toOld.email.rows).toContainEqual({ label: "Length", value: "30 min" });
    expect(toOld.calendar).toBeUndefined();
  });

  it("writes to nobody about a Guide whose account is gone", () => {
    const messages = meetingMessages({ ...publicMeeting, movedFrom: { booking: { ...was, guide_id: "gone" }, guide: null } }, now);
    expect(messages.map((m) => m.to)).toEqual(["pat@example.com", "austin@nopal.example"]);
  });
});

describe("meetingCancelledMessages", () => {
  const admin = { _id: "boss", name: "Lucas Admin", email: "lucas@nopal.example" } as Human;

  it("tells the booker it is cancelled, in their timezone, without saying who cancelled or attaching a file", () => {
    const [toBooker] = meetingCancelledMessages({ ...publicMeeting, cancelledBy: guide });
    expect(toBooker).toEqual({
      to: "pat@example.com",
      subject: "Meeting cancelled: Wednesday, December 9 at 12:00 PM EST",
      email: {
        name: "Pat",
        intro: "Your 45 min meeting with Austin Tester at Nopal has been cancelled.",
        rows: [
          { label: "Was", value: "Wednesday, December 9 at 12:00 PM EST" },
          { label: "Length", value: "45 min" },
          { label: "With", value: "Austin Tester" },
        ],
        notes: ["If you added it to your calendar, it is still there: you'll need to remove it."],
      },
    });
    expect(JSON.stringify(toBooker)).not.toContain("austin@nopal.example");
  });

  it("gives the booker the page to pick another time on, when there is one, and never the Guide", () => {
    const rebookUrl = "https://o.nopal.example/schedule/leads";
    const [toBooker, toGuide] = meetingCancelledMessages({ ...publicMeeting, cancelledBy: admin, rebookUrl });
    expect(toBooker.email.button).toEqual({ label: "Pick another time", url: rebookUrl });
    expect(toBooker.email.notes).toEqual([
      "If you added it to your calendar, it is still there: you'll need to remove it.",
      "You can pick another time on the page you booked it from.",
    ]);
    expect(toGuide.email.button).toBeUndefined();
    const [without] = meetingCancelledMessages({ ...publicMeeting, cancelledBy: admin, rebookUrl: null });
    expect(without.email.button).toBeUndefined();
    expect(without.email.notes).toHaveLength(1);
  });

  it("writes to everyone in the meeting but whoever cancelled it", () => {
    const to = (cancelledBy: Human) => meetingCancelledMessages({ ...publicMeeting, cancelledBy }).map((m) => m.to);
    expect(to(guide)).toEqual(["pat@example.com"]);
    expect(to(lead)).toEqual(["austin@nopal.example"]);
    expect(to(admin)).toEqual(["pat@example.com", "austin@nopal.example"]);
  });

  it("tells the Guide when it was the booker who cancelled, without saying the booker was emailed", () => {
    const [toGuide] = meetingCancelledMessages({ ...publicMeeting, cancelledBy: lead });
    expect(toGuide.email.intro).toBe("Pat Lead cancelled their 45 min meeting with you.");
    expect(toGuide.email.notes).toEqual(["If you added it to your calendar, it is still there: you'll need to remove it."]);
  });

  it("tells the Guide who cancelled it", () => {
    const [, toGuide] = meetingCancelledMessages({ ...publicMeeting, cancelledBy: admin });
    expect(toGuide.subject).toBe("Meeting with Pat Lead cancelled: Wednesday, December 9 at 10:00 AM MST");
    expect(toGuide.email.intro).toBe("Lucas Admin cancelled your 45 min meeting with Pat Lead.");
    expect(toGuide.email.notes[0]).toBe("Pat Lead has been emailed that it is cancelled.");
  });
});

describe("sendMeetingEmails", () => {
  beforeEach(() => {
    mail.sendEmail.mockReset();
    mail.sendEmail.mockResolvedValue(undefined);
  });

  it("sends the two, each with the calendar file attached", async () => {
    await sendMeetingEmails(publicMeeting);
    expect(mail.sendEmail.mock.calls.map(([sent]) => sent.to)).toEqual([["pat@example.com"], ["austin@nopal.example"]]);
    for (const [sent] of mail.sendEmail.mock.calls) {
      expect(sent.attachments).toHaveLength(1);
      expect(sent.attachments[0].filename).toBe("meeting.ics");
      expect(sent.attachments[0].contentType).toMatch(/^text\/calendar/);
      expect(sent.attachments[0].content.toString("utf8")).toContain("BEGIN:VEVENT");
    }
  });

  it("sends each as the mail of the Organization the meeting was booked in", async () => {
    await sendMeetingEmails({ ...publicMeeting, booking: booking({ organization_id: "nopalitwo" }) });
    expect(mail.sendEmail.mock.calls.map(([sent]) => sent.organizationId)).toEqual(["nopalitwo", "nopalitwo"]);
  });

  it("still sends the other, and doesn't throw, when one can't be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mail.sendEmail.mockRejectedValueOnce(new Error("mail is down"));
    await expect(sendMeetingEmails(publicMeeting)).resolves.toBeUndefined();
    expect(mail.sendEmail).toHaveBeenCalledTimes(2);
  });
});
