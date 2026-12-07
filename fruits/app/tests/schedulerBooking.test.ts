/**
 * Booking from a scheduler's page (`schedulerBooking.server.ts`), with
 * the database stood in for: how many tries one address gets on a public
 * scheduler, which timezone names are kept, and what a public booking
 * refuses, whose account it books under, when it takes back an
 * account it made, and that a booked meeting is emailed once. The rule against a double booking is held against a
 * real database by `scripts/scheduler-walk.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  createBooking: vi.fn(),
  listUpcomingBookings: vi.fn(),
  getHumanByEmail: vi.fn(),
  createUnverifiedHuman: vi.fn(),
  deleteHuman: vi.fn(),
  sendMeetingEmails: vi.fn(),
}));
vi.mock("../data/meetingEmails.server", () => ({ sendMeetingEmails: db.sendMeetingEmails }));
vi.mock("robustness-core/data/bookings.server", () => ({
  createBooking: db.createBooking,
  listUpcomingBookings: db.listUpcomingBookings,
  listBusy: vi.fn(),
}));
vi.mock("robustness-core/data/humans.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/humans.server")>()),
  getHumanByEmail: db.getHumanByEmail,
  createUnverifiedHuman: db.createUnverifiedHuman,
  deleteHuman: db.deleteHuman,
}));

import { allowAttempt, bookPublicMeeting, knownTimeZone, type SchedulerOffer } from "../data/schedulerBooking.server";

const MINUTE = 60 * 1000;

describe("bookPublicMeeting", () => {
  const START = "2026-12-07T17:00:00.000Z";
  const guide = (id: string, name: string) => ({ human: { _id: id }, name, slots: [{ start: START, minutes: 60 }] });
  const offerWith = (...guides: ReturnType<typeof guide>[]) =>
    ({
      organization: { _id: "org", name: "Nopal" },
      scheduler: { id: "leads", name: "Leads" },
      settings: { visibility: "public", location: "https://meet.example/room", minNoticeDays: 1, maxDaysAhead: 14, durations: [30] },
      guides,
    }) as unknown as SchedulerOffer;
  const offer = offerWith(guide("zoe", "Zoe"), guide("ana", "Ana"));

  // Each try comes from its own address, so the limit on tries stays out of the way.
  let visitor = 0;
  const ask = (over: Partial<Parameters<typeof bookPublicMeeting>[1]> = {}) => ({
    start: START,
    minutes: 30,
    timeZone: "America/Phoenix",
    name: " Pat Lead ",
    email: " Pat@Example.com ",
    trap: "",
    ip: `198.51.100.${++visitor}`,
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    db.getHumanByEmail.mockResolvedValue(undefined);
    db.createUnverifiedHuman.mockResolvedValue({ _id: "new", email: "pat@example.com" });
    db.listUpcomingBookings.mockResolvedValue([]);
    db.createBooking.mockImplementation(async (b) => ({ ok: true, booking: { _id: "b1", guide_id: b.guideId, booked_by_id: b.bookedById } }));
  });

  it("makes an unverified account for a new address and books it with the first Guide by name", async () => {
    const answer = await bookPublicMeeting(offer, ask());
    expect(answer).toMatchObject({ ok: true, guideName: "Ana" });
    expect(db.createUnverifiedHuman).toHaveBeenCalledWith({ email: "pat@example.com", name: "Pat Lead" });
    expect(db.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "public", guideId: "ana", bookedById: "new", minutes: 30, projectId: null, location: "https://meet.example/room" }),
    );
    expect(db.deleteHuman).not.toHaveBeenCalled();
  });

  it("emails the meeting once it is booked: the booker and the Guide who took it", async () => {
    await bookPublicMeeting(offer, ask());
    expect(db.sendMeetingEmails).toHaveBeenCalledTimes(1);
    expect(db.sendMeetingEmails).toHaveBeenCalledWith({
      booking: expect.objectContaining({ _id: "b1", guide_id: "ana" }),
      guide: { _id: "ana" },
      booker: { _id: "new", email: "pat@example.com" },
      organizationName: "Nopal",
      projectName: null,
    });
  });

  it("emails nobody about a meeting that wasn't booked", async () => {
    db.createBooking.mockResolvedValue({ ok: false, reason: "taken" });
    await bookPublicMeeting(offer, ask());
    await bookPublicMeeting(offer, ask({ email: "not-an-email" }));
    expect(db.sendMeetingEmails).not.toHaveBeenCalled();
  });

  it("books an address that has an account under it, making none", async () => {
    db.getHumanByEmail.mockResolvedValue({ _id: "james" });
    expect((await bookPublicMeeting(offer, ask())).ok).toBe(true);
    expect(db.createUnverifiedHuman).not.toHaveBeenCalled();
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ bookedById: "james" }));
  });

  it("refuses a filled trap, a missing name and a bad email before looking anyone up", async () => {
    for (const over of [{ trap: "http://spam.example" }, { name: "  " }, { name: "x".repeat(121) }, { email: "not-an-email" }, { email: "a b@example.com" }]) {
      expect((await bookPublicMeeting(offer, ask(over))).ok).toBe(false);
    }
    expect(db.getHumanByEmail).not.toHaveBeenCalled();
    expect(db.createUnverifiedHuman).not.toHaveBeenCalled();
    expect(db.createBooking).not.toHaveBeenCalled();
  });

  it("makes no account for a time that isn't open, or a length the scheduler doesn't offer", async () => {
    for (const over of [{ start: "2026-12-07T17:30:00.000Z" }, { start: "soon" }, { minutes: 60 }]) {
      expect(await bookPublicMeeting(offer, ask(over))).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    }
    expect(db.createUnverifiedHuman).not.toHaveBeenCalled();
  });

  it("refuses a suspended account", async () => {
    db.getHumanByEmail.mockResolvedValue({ _id: "gone", suspendedAt: "2026-11-01T00:00:00.000Z" });
    expect((await bookPublicMeeting(offer, ask())).ok).toBe(false);
    expect(db.createBooking).not.toHaveBeenCalled();
  });

  it("refuses an address that already has a meeting coming up on this scheduler, not one on another", async () => {
    db.getHumanByEmail.mockResolvedValue({ _id: "james" });
    db.listUpcomingBookings.mockResolvedValue([{ scheduler_id: "other", booked_by_id: "james" }]);
    expect((await bookPublicMeeting(offer, ask())).ok).toBe(true);
    db.listUpcomingBookings.mockResolvedValue([{ scheduler_id: "leads", booked_by_id: "james" }]);
    expect(await bookPublicMeeting(offer, ask())).toEqual({ ok: false, error: "This email already has a meeting scheduled here." });
    expect(db.createBooking).toHaveBeenCalledTimes(1);
  });

  it("never books a Guide with themselves", async () => {
    db.getHumanByEmail.mockResolvedValue({ _id: "ana" });
    await bookPublicMeeting(offer, ask());
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ guideId: "zoe", bookedById: "ana" }));
    expect((await bookPublicMeeting(offerWith(guide("ana", "Ana")), ask())).ok).toBe(false);
    expect(db.createBooking).toHaveBeenCalledTimes(1);
  });

  it("takes back the account it made when the time went to someone else", async () => {
    db.createBooking.mockResolvedValue({ ok: false, reason: "taken" });
    expect(await bookPublicMeeting(offer, ask())).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect(db.deleteHuman).toHaveBeenCalledWith("new");
  });

  it("keeps that account when it has a meeting after all: the same form sent twice at once", async () => {
    db.createBooking.mockResolvedValue({ ok: false, reason: "taken" });
    // Nothing coming up when it looked first; by the time it lost, the other press had booked.
    db.listUpcomingBookings.mockResolvedValueOnce([]).mockResolvedValueOnce([{ scheduler_id: "leads", booked_by_id: "new" }]);
    expect((await bookPublicMeeting(offer, ask())).ok).toBe(false);
    expect(db.deleteHuman).not.toHaveBeenCalled();
  });

  it("leaves an account it didn't make alone when the booking fails", async () => {
    db.getHumanByEmail.mockResolvedValue({ _id: "james" });
    db.createBooking.mockResolvedValue({ ok: false, reason: "failed" });
    expect((await bookPublicMeeting(offer, ask())).ok).toBe(false);
    expect(db.deleteHuman).not.toHaveBeenCalled();
  });
});

describe("allowAttempt", () => {
  // The count is kept for the life of the process: each test uses its own address.
  it("lets one address try five times in ten minutes, and refuses the sixth", () => {
    const start = 1_000_000;
    const tries = Array.from({ length: 6 }, (_, i) => allowAttempt("203.0.113.1", start + i * 1000));
    expect(tries).toEqual([true, true, true, true, true, false]);
  });

  it("keeps refusing while the five are still inside the ten minutes, without the refusals counting", () => {
    const start = 2_000_000;
    for (let i = 0; i < 5; i++) allowAttempt("203.0.113.2", start);
    expect(allowAttempt("203.0.113.2", start + 5 * MINUTE)).toBe(false);
    expect(allowAttempt("203.0.113.2", start + 9 * MINUTE)).toBe(false);
    // Ten minutes after the five, not after the refusals: it opens again.
    expect(allowAttempt("203.0.113.2", start + 10 * MINUTE)).toBe(true);
  });

  it("gives a try back as each old one passes ten minutes", () => {
    const start = 3_000_000;
    allowAttempt("203.0.113.3", start);
    for (let i = 0; i < 4; i++) allowAttempt("203.0.113.3", start + 5 * MINUTE);
    expect(allowAttempt("203.0.113.3", start + 6 * MINUTE)).toBe(false);
    // The first try is now ten minutes old; the other four are not.
    expect(allowAttempt("203.0.113.3", start + 10 * MINUTE)).toBe(true);
    expect(allowAttempt("203.0.113.3", start + 10 * MINUTE + 1)).toBe(false);
  });

  it("counts each address on its own", () => {
    const start = 4_000_000;
    for (let i = 0; i < 5; i++) allowAttempt("203.0.113.4", start);
    expect(allowAttempt("203.0.113.4", start)).toBe(false);
    expect(allowAttempt("203.0.113.5", start)).toBe(true);
  });
});

describe("knownTimeZone", () => {
  it("keeps a timezone a browser would report", () => {
    expect(knownTimeZone("America/Phoenix")).toBe("America/Phoenix");
    expect(knownTimeZone("Europe/Berlin")).toBe("Europe/Berlin");
    expect(knownTimeZone("UTC")).toBe("UTC");
  });

  it("drops anything else", () => {
    expect(knownTimeZone("Not/AZone")).toBeNull();
    expect(knownTimeZone("")).toBeNull();
    expect(knownTimeZone(null)).toBeNull();
    expect(knownTimeZone(42)).toBeNull();
    expect(knownTimeZone(`America/${"x".repeat(80)}`)).toBeNull();
    expect(knownTimeZone("<script>alert(1)</script>")).toBeNull();
  });
});
