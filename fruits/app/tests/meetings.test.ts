/**
 * The Org page's upcoming meetings, someone's own, and cancelling one
 * (`meetings.server.ts`), with the database stood in for: what each row
 * says, who may cancel and until when, and who is emailed when one is.
 */
import { render } from "@react-email/render";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Booking } from "robustness-core/data/bookings.server";
import type { Human } from "robustness-core/data/humans.server";

const db = vi.hoisted(() => ({
  listUpcomingBookings: vi.fn(),
  listCancelledBookings: vi.fn(),
  getBooking: vi.fn(),
  cancelBooking: vi.fn(),
  getHumansById: vi.fn(),
  getFoldersByIds: vi.fn(),
  sendEmail: vi.fn(),
  organizationOf: vi.fn(),
}));
vi.mock("robustness-core/data/bookings.server", () => ({
  listUpcomingBookings: db.listUpcomingBookings,
  listCancelledBookings: db.listCancelledBookings,
  getBooking: db.getBooking,
  cancelBooking: db.cancelBooking,
}));
vi.mock("robustness-core/data/humans.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/humans.server")>()),
  getHumansById: db.getHumansById,
}));
vi.mock("robustness-core/data/organizations.server", () => ({
  organizationOf: db.organizationOf,
  getOrganization: vi.fn(async () => ({
    _id: "nopal",
    name: "Nopal",
    schedulers: [
      { id: "leads", name: "Potential Lead", humanIds: [], visibility: "public", projectOnboarding: "project-n03" },
            { id: "other", name: "Other", humanIds: [], visibility: "public" },
      { id: "clients", name: "Clients", humanIds: [] },
    ],
  })),
}));
vi.mock("robustness-core/data/vault.server", () => ({ getFoldersByIds: db.getFoldersByIds }));
vi.mock("../util/email.server", () => ({ sendEmail: db.sendEmail }));

import { cancelMeeting as cancelMeetingAt, myMeetings, upcomingMeetings } from "../data/meetings.server";

/** Cancelling, as either page asks for it. */
const cancelMeeting = (id: string, by: Human, now?: Date) => cancelMeetingAt(id, by, { origin: "https://o.nopal.example", now });
const myUpcomingMeetings = async (human: Human, now?: Date) => (await myMeetings(human, now)).upcoming;

const austin = { _id: "austin", name: "Austin Tester", email: "austin@nopal.example", role: "Human", timezone: "America/Phoenix" } as Human;
const gerald = { _id: "gerald", name: "Gerald Lee", email: "gerald@nopal.example", role: "Human", timezone: "America/Phoenix" } as Human;
const admin = { _id: "boss", name: "Lucas Admin", email: "lucas@nopal.example", role: "Admin" } as Human;
const lead = { _id: "pat", name: "Pat Lead", email: "pat@example.com", role: "Human", unverifiedSince: "2026-12-07T19:00:00.000Z" } as Human;
const people = [austin, gerald, admin, lead];
const booking = (over: Partial<Booking> = {}) =>
  ({
    _id: "b1",
    organization_id: "nopal",
    scheduler_id: "leads",
    scheduler_name: "Potential Lead",
    kind: "public",
    guide_id: "austin",
    booked_by_id: "pat",
    starts_at: "2026-12-09T17:00:00.000Z",
    minutes: 45,
    project_id: null,
    location: "https://zoom.us/j/123",
    booker_timezone: "America/New_York",
    status: "scheduled",
    ...over,
  }) as Booking;

beforeEach(() => {
  vi.clearAllMocks();
  db.getHumansById.mockImplementation(async (ids: string[]) => people.filter((p) => ids.includes(p._id)));
  db.getFoldersByIds.mockImplementation(async (ids: string[]) => ids.map((id) => ({ _id: id, name: "Crouch Casita" })));
  db.listCancelledBookings.mockResolvedValue([]);
  db.organizationOf.mockResolvedValue({ organizationId: "nopal", role: null });
  db.getBooking.mockResolvedValue(booking());
  db.cancelBooking.mockImplementation(async (id: string, by: string) => ({ ...booking({ _id: id }), status: "cancelled", cancelled_by_id: by }));
  db.sendEmail.mockResolvedValue(undefined);
});

describe("upcomingMeetings", () => {
  it("lists each meeting with who booked it, who it is with, and the time in the viewer's zone", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking(), booking({ _id: "b2", kind: "private", guide_id: "gerald", project_id: "casita", location: null })]);
    expect(await upcomingMeetings(austin)).toEqual([
      {
        id: "b1",
        when: "Wednesday, December 9 at 10:00 AM MST",
        minutes: 45,
        schedulerName: "Potential Lead",
        kind: "public",
        guide: { name: "Austin Tester", own: true },
        booker: { id: "pat", name: "Pat Lead", email: "pat@example.com" },
        projectName: null,
        location: "https://zoom.us/j/123",
        canCancel: true,
        cancelTells: ["Pat Lead"],
      },
      {
        id: "b2",
        when: "Wednesday, December 9 at 10:00 AM MST",
        minutes: 45,
        schedulerName: "Potential Lead",
        kind: "private",
        guide: { name: "Gerald Lee", own: false },
        booker: { id: "pat", name: "Pat Lead", email: "pat@example.com" },
        projectName: "Crouch Casita",
        location: null,
        // Another Guide's meeting: Austin sees it and can't cancel it.
        canCancel: false,
        cancelTells: ["Pat Lead", "Gerald Lee"],
      },
    ]);
    expect(db.listUpcomingBookings).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "nopal" }));
  });

  it("lets an admin cancel any of them, and reads in the default zone for someone with none set", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking()]);
    const [row] = await upcomingMeetings(admin);
    expect(row.canCancel).toBe(true);
    expect(row.guide.own).toBe(false);
    expect(row.when).toBe("Wednesday, December 9 at 11:00 AM CST");
  });

  it("still lists a meeting whose booker's account is gone", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking({ booked_by_id: "nobody" })]);
    const [row] = await upcomingMeetings(austin);
    expect(row.booker).toEqual({ id: "nobody", name: "Someone no longer here", email: null });
    expect(row.cancelTells).toEqual([]);
  });

  it("says who a cancel would email: everyone in the meeting but the viewer", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking({ booked_by_id: "boss" })]);
    // The admin booked it with Austin: cancelling it himself tells Austin, not him.
    expect((await upcomingMeetings(admin))[0].cancelTells).toEqual(["Austin Tester"]);
    expect((await upcomingMeetings(austin))[0].cancelTells).toEqual(["Lucas Admin"]);
    expect((await upcomingMeetings(gerald))[0].cancelTells).toEqual(["Lucas Admin", "Austin Tester"]);
  });

  it("throws rather than saying there are none when the meetings can't be read", async () => {
    db.listUpcomingBookings.mockRejectedValue(new Error("bookings: the upcoming read failed"));
    await expect(upcomingMeetings(austin)).rejects.toThrow();
  });

  it("lists the meetings of the viewer's own Organization, not Nopal's, for someone in another", async () => {
    db.organizationOf.mockResolvedValue({ organizationId: "nopalitwo", role: "Guide" });
    db.listUpcomingBookings.mockResolvedValue([]);
    await upcomingMeetings(austin);
    expect(db.organizationOf).toHaveBeenCalledWith(austin);
    expect(db.listUpcomingBookings).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "nopalitwo" }));
    await myMeetings(lead, new Date("2026-12-09T16:00:00.000Z"));
    expect(db.listCancelledBookings).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "nopalitwo", bookedById: "pat" }));
  });
});

describe("myUpcomingMeetings", () => {
  const before = new Date("2026-12-09T16:00:00.000Z");
  const client = { _id: "cam", name: "Cam Client", email: "cam@example.com", role: "Human" } as Human;

  it("lists only the meetings they booked, in the timezone they booked in, with what they can still do", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking(), booking({ _id: "b2", booked_by_id: "someone-else" })]);
    expect(await myUpcomingMeetings(lead, before)).toEqual([
      {
        id: "b1",
        when: "Wednesday, December 9 at 12:00 PM EST",
        minutes: 45,
        guideName: "Austin Tester",
        location: "https://zoom.us/j/123",
        projectName: null,
        canCancel: true,
        canStartOnboarding: true,
        canResumeOnboarding: false,
        changeHref: "/schedule/leads?change=b1",
      },
    ]);
  });

  it("limits onboarding to a potential client's qualifying booking in this organization", async () => {
    db.listUpcomingBookings.mockResolvedValue([
      booking({ scheduler_id: "other" }),
      booking({ scheduler_id: "deleted" }),
      booking({ scheduler_id: "clients" }),
      booking({ organization_id: "elsewhere" }),
      booking({ kind: "private" }),
      booking({ status: "cancelled" }),
      booking({ project_id: "existing" }),
    ]);
    const rows = await myUpcomingMeetings(lead, before);
    expect(rows).toHaveLength(7);
    expect(rows.every((row) => !row.canStartOnboarding)).toBe(true);
    db.listUpcomingBookings.mockResolvedValue([booking({ booked_by_id: client._id })]);
    expect((await myUpcomingMeetings(client, before))[0].canStartOnboarding).toBe(false);
  });

  it("keeps an existing intake reachable by its saved link after the meeting ends", async () => {
    db.listUpcomingBookings.mockResolvedValue([]);
    const after = new Date("2026-12-10T00:00:00Z");
    const linked = booking({ project_id: "existing" });
    db.getBooking.mockResolvedValue(linked);
    expect((await myMeetings(lead, after, "b1")).upcoming).toMatchObject([
      { id: "b1", canResumeOnboarding: true, canCancel: false, changeHref: null },
    ]);
    for (const change of [{ status: "cancelled" }, { booked_by_id: "someone-else" }, { organization_id: "other" }]) {
      db.getBooking.mockResolvedValue({ ...linked, ...change });
      expect((await myMeetings(lead, after, "b1")).upcoming).toEqual([]);
    }
  });

  it("offers nothing to do about a meeting that has started", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking()]);
    const [meeting] = await myUpcomingMeetings(lead, new Date("2026-12-09T17:00:00.000Z"));
    expect(meeting).toMatchObject({ canCancel: false, canStartOnboarding: false, changeHref: null });
  });

  it("offers no change of time when the scheduler is gone, or is private and they are a potential client", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking({ scheduler_id: "deleted" }), booking({ _id: "b2", scheduler_id: "clients" })]);
    expect((await myUpcomingMeetings(lead, before)).map((m) => [m.canCancel, m.changeHref])).toEqual([
      [true, null],
      [true, null],
    ]);
    // Someone who has been vouched for can open a private scheduler's page.
    db.listUpcomingBookings.mockResolvedValue([booking({ _id: "b2", scheduler_id: "clients", booked_by_id: "cam" })]);
    expect((await myUpcomingMeetings(client, before))[0].changeHref).toBe("/schedule/clients?change=b2");
  });
});

describe("myMeetings, the cancelled ones", () => {
  const before = new Date("2026-12-09T16:00:00.000Z");
  const gone = (over: Partial<Booking> = {}) => booking({ status: "cancelled", cancelled_by_id: "austin", cancelled_at: "2026-12-08T10:00:00.000Z", ...over });

  it("lists a cancelled meeting with the page it was booked from, and who cancelled", async () => {
    db.listUpcomingBookings.mockResolvedValue([]);
    db.listCancelledBookings.mockResolvedValue([gone()]);
    expect((await myMeetings(lead, before)).cancelled).toEqual([
      { id: "b1", when: "Wednesday, December 9 at 12:00 PM EST", minutes: 45, guideName: "Austin Tester", byThem: false, rebookHref: "/schedule/leads" },
    ]);
    expect(db.listCancelledBookings).toHaveBeenCalledWith({ organizationId: "nopal", bookedById: "pat", from: before });
    db.listCancelledBookings.mockResolvedValue([gone({ cancelled_by_id: "pat" })]);
    expect((await myMeetings(lead, before)).cancelled[0].byThem).toBe(true);
  });

  it("leaves it off once they have a meeting through the same scheduler: one that was moved, or booked again", async () => {
    db.listUpcomingBookings.mockResolvedValue([booking({ _id: "b2" })]);
    db.listCancelledBookings.mockResolvedValue([gone()]);
    expect((await myMeetings(lead, before)).cancelled).toEqual([]);
    // Someone else's meeting through that scheduler doesn't count as theirs.
    db.listUpcomingBookings.mockResolvedValue([booking({ _id: "b2", booked_by_id: "someone-else" })]);
    expect((await myMeetings(lead, before)).cancelled).toHaveLength(1);
  });

  it("lists one per scheduler, the most recently cancelled: a moved meeting that was then cancelled is one line", async () => {
    db.listUpcomingBookings.mockResolvedValue([]);
    // As the data layer returns them: most recently cancelled first.
    db.listCancelledBookings.mockResolvedValue([gone({ _id: "moved-to", starts_at: "2026-12-10T17:00:00.000Z" }), gone({ _id: "moved-from" })]);
    expect((await myMeetings(lead, before)).cancelled.map((c) => c.id)).toEqual(["moved-to"]);
  });

  it("leaves off one there is no page to book again on", async () => {
    db.listUpcomingBookings.mockResolvedValue([]);
    db.listCancelledBookings.mockResolvedValue([gone({ scheduler_id: "deleted" }), gone({ _id: "b2", scheduler_id: "clients" })]);
    expect((await myMeetings(lead, before)).cancelled).toEqual([]);
    // Someone who has been vouched for can open a private scheduler's page.
    const client = { _id: "cam", name: "Cam Client", email: "cam@example.com", role: "Human" } as Human;
    expect((await myMeetings(client, before)).cancelled.map((c) => c.rebookHref)).toEqual(["/schedule/clients"]);
  });
});

describe("cancelMeeting", () => {
  const sentTo = () => db.sendEmail.mock.calls.map(([sent]) => sent.to[0]);

  it("lets the Guide a meeting is with cancel it, and emails the booker only", async () => {
    expect(await cancelMeeting("b1", austin)).toEqual({ ok: true });
    expect(db.cancelBooking).toHaveBeenCalledWith("b1", "austin");
    expect(sentTo()).toEqual(["pat@example.com"]);
    const [sent] = db.sendEmail.mock.calls[0];
    expect(sent.subject).toBe("Meeting cancelled: Wednesday, December 9 at 12:00 PM EST");
    expect(sent.attachments).toBeUndefined();
  });

  it("gives the booker a link to the page they booked from, when they can still book there", async () => {
    /** The links in the email the booker is sent. */
    const links = async () => {
      db.sendEmail.mockClear();
      await cancelMeeting("b1", austin);
      const html = await render(db.sendEmail.mock.calls[0][0].react);
      return [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]).filter((href) => href !== "https://nopal.build");
    };
    expect(await links()).toEqual(["https://o.nopal.example/schedule/leads"]);
    // Its scheduler was deleted since.
    db.cancelBooking.mockImplementation(async (id: string) => ({ ...booking({ _id: id, scheduler_id: "deleted" }), status: "cancelled" }));
    expect(await links()).toEqual([]);
    // Its scheduler is private now, and they are a potential client.
    db.cancelBooking.mockImplementation(async (id: string) => ({ ...booking({ _id: id, scheduler_id: "clients" }), status: "cancelled" }));
    expect(await links()).toEqual([]);
  });

  it("lets an admin cancel it, and emails the booker and the Guide", async () => {
    expect(await cancelMeeting("b1", admin)).toEqual({ ok: true });
    expect(sentTo()).toEqual(["pat@example.com", "austin@nopal.example"]);
    const toGuide = db.sendEmail.mock.calls[1][0];
    expect(toGuide.subject).toBe("Meeting with Pat Lead cancelled: Wednesday, December 9 at 10:00 AM MST");
  });

  it("refuses another Guide, and cancels nothing", async () => {
    expect(await cancelMeeting("b1", gerald)).toEqual({ ok: false, error: "Only someone in a meeting, or an admin, can cancel it." });
    expect(db.cancelBooking).not.toHaveBeenCalled();
    expect(db.sendEmail).not.toHaveBeenCalled();
  });

  it("lets the person who booked it cancel until it starts, and emails the Guide only", async () => {
    expect(await cancelMeeting("b1", lead, new Date("2026-12-09T16:59:00.000Z"))).toEqual({ ok: true });
    expect(db.cancelBooking).toHaveBeenCalledWith("b1", "pat");
    expect(sentTo()).toEqual(["austin@nopal.example"]);
    expect(db.sendEmail.mock.calls[0][0].subject).toBe("Meeting with Pat Lead cancelled: Wednesday, December 9 at 10:00 AM MST");
  });

  it("refuses the person who booked it once it has started, though its Guide still can", async () => {
    const started = new Date("2026-12-09T17:00:00.000Z");
    expect(await cancelMeeting("b1", lead, started)).toEqual({ ok: false, error: "That meeting has already started." });
    expect(db.cancelBooking).not.toHaveBeenCalled();
    expect(await cancelMeeting("b1", austin, started)).toEqual({ ok: true });
  });

  it("refuses a potential client someone else's meeting", async () => {
    db.getBooking.mockResolvedValue(booking({ booked_by_id: "someone-else" }));
    expect(await cancelMeeting("b1", lead)).toEqual({ ok: false, error: "Only someone in a meeting, or an admin, can cancel it." });
    expect(db.cancelBooking).not.toHaveBeenCalled();
  });

  it("refuses a meeting that isn't there, or isn't their own Organization's", async () => {
    db.getBooking.mockResolvedValueOnce(null).mockResolvedValueOnce(booking({ organization_id: "elsewhere" }));
    for (const id of ["nope", "b1", ""]) {
      expect(await cancelMeeting(id, admin)).toEqual({ ok: false, error: "That meeting isn't there any more." });
    }
    expect(db.cancelBooking).not.toHaveBeenCalled();
    // The same meeting is there for someone in the Organization it was booked in.
    db.getBooking.mockResolvedValue(booking({ organization_id: "elsewhere" }));
    db.organizationOf.mockResolvedValue({ organizationId: "elsewhere", role: "Guide" });
    expect(await cancelMeeting("b1", austin)).toEqual({ ok: true });
  });

  it("sends nothing for a meeting that was already cancelled", async () => {
    db.cancelBooking.mockResolvedValue(null);
    expect(await cancelMeeting("b1", admin)).toEqual({ ok: true });
    expect(db.sendEmail).not.toHaveBeenCalled();
  });

  it("stays cancelled when the email can't be sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.sendEmail.mockRejectedValue(new Error("mail is down"));
    expect(await cancelMeeting("b1", austin)).toEqual({ ok: true });
  });
});
