/**
 * Booking from a scheduler's page (`schedulerBooking.server.ts`), with
 * the database stood in for: how many tries one address gets on a public
 * scheduler, which timezone names are kept, and what a public booking
 * refuses, whose account it books under, when it takes back an
 * account it made, that a booked meeting is emailed once, and how a
 * meeting is moved to another time. The rule against a double booking is held against a
 * real database by `scripts/scheduler-walk.ts`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  listBusy: vi.fn(),
  listCalendarBusy: vi.fn().mockResolvedValue(new Map()),
  getOrganizationRolesForHumans: vi.fn(),
  getOrganization: vi.fn(),
  getOrganizationsForHuman: vi.fn(),
  createBooking: vi.fn(),
  listUpcomingBookings: vi.fn(),
  getHumanByEmail: vi.fn(),
  createUnverifiedHuman: vi.fn(),
  deleteHuman: vi.fn(),
  sendMeetingEmails: vi.fn(),
  cancelBooking: vi.fn(),
  getHumanById: vi.fn(),
  getFoldersByIds: vi.fn(),
}));
vi.mock("robustness-core/data/calendarConnections.server", async importOriginal => ({
  ...await importOriginal<typeof import("robustness-core/data/calendarConnections.server")>(),
  listCalendarBusy: db.listCalendarBusy,
  listCalendarConnections: vi.fn().mockResolvedValue([]),
}));
vi.mock("robustness-core/data/organizations.server", async importOriginal => ({
  ...await importOriginal<typeof import("robustness-core/data/organizations.server")>(),
  getOrganizationRolesForHumans: db.getOrganizationRolesForHumans,
  getOrganization: db.getOrganization,
  getOrganizationsForHuman: db.getOrganizationsForHuman,
}));
vi.mock("robustness-core/data/projectSharing.server", () => ({ listProjectsFor: vi.fn() }));
vi.mock("robustness-core/data/vault.server", () => ({ getFoldersByIds: db.getFoldersByIds }));
vi.mock("../data/meetingEmails.server", () => ({ sendMeetingEmails: db.sendMeetingEmails }));
vi.mock("robustness-core/data/bookings.server", () => ({
  createBooking: db.createBooking,
  cancelBooking: db.cancelBooking,
  listUpcomingBookings: db.listUpcomingBookings,
  listBusy: db.listBusy,
}));
vi.mock("robustness-core/data/humans.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("robustness-core/data/humans.server")>()),
  getHumanByEmail: db.getHumanByEmail,
  getHumanById: db.getHumanById,
  createUnverifiedHuman: db.createUnverifiedHuman,
  deleteHuman: db.deleteHuman,
}));

import type { Booking } from "robustness-core/data/bookings.server";
import type { Human } from "robustness-core/data/humans.server";
import { combinedSlots } from "robustness-core/data/schedulerSlots";
import { availabilityPreview, allowAttempt, bookPrivateMeeting, bookPublicMeeting, knownTimeZone, moveMeeting, schedulerOffer, type FoundScheduler, type SchedulerOffer } from "../data/schedulerBooking.server";

const MINUTE = 60 * 1000;

const calendar = { complete: true, stale: false, hasError: false, busy: [] };
const conflict = { ...calendar, busy: [{ startsAt: "2026-12-07T17:15:00.000Z", endsAt: "2026-12-07T17:45:00.000Z" }] };

describe("schedulerOffer with calendar snapshots", () => {
  const now = Date.parse("2026-12-06T00:00:00Z");
  const found = {
    organization: { _id: "org", holidays: [{ date: "2026-12-08" }] },
    scheduler: { id: "leads", humanIds: ["ana", "zoe"] },
    settings: { visibility: "private", projectOnboarding: null, location: "", minNoticeDays: 1, maxDaysAhead: 3, durations: [30, 60] },
  } as FoundScheduler;
  beforeEach(() => {
    vi.clearAllMocks();
    db.getOrganizationRolesForHumans.mockResolvedValue(new Map([["ana", "Guide"], ["zoe", "Guide"]]));
    db.getHumanById.mockImplementation(async id => ({
      _id: id, name: id, timezone: "UTC",
      availability: ["Mon", "Tue"].map(day => ({ day, start: "17:00", end: "19:00" })),
    }));
    db.listBusy.mockResolvedValue(new Map());
  });

  it("previews only the owner's scheduler starts, honoring duration, holidays and conflicts", async () => {
    db.getOrganizationsForHuman.mockResolvedValue([{ role: "Guide", organization_id: "org" }]);
    db.getOrganization.mockResolvedValue({ ...found.organization, schedulers: [
      { ...found.scheduler, ...found.settings, name: "Leads" },
      { id: "hidden", name: "Other", humanIds: ["zoe"] },
    ] });
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", conflict]]));
    const preview = await availabilityPreview("ana", "hidden", now);
    expect(preview.schedulers).toEqual([{ value: "leads", label: "Leads" }]);
    expect(preview.durations).toEqual([
      { minutes: 30, starts: ["2026-12-07T18:00:00.000Z", "2026-12-07T18:30:00.000Z"], more: false },
      { minutes: 60, starts: ["2026-12-07T18:00:00.000Z"], more: false },
    ]);
    expect(db.listCalendarBusy).toHaveBeenCalledWith(["ana"], new Date("2026-12-07"), new Date("2026-12-10"));
    expect(JSON.stringify(preview)).not.toMatch(/zoe|busy|17:15|hidden/);
  });

  it("uses personal defaults outside a Guide scheduler and distinguishes missing coverage from missing hours", async () => {
    db.getOrganizationsForHuman.mockResolvedValue([]);
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", { ...calendar, stale: true }]]));
    expect(await availabilityPreview("ana", null, now)).toMatchObject({ blocked: true, selected: null, durations: [{ minutes: 30, starts: [] }] });
    db.getHumanById.mockResolvedValueOnce({ _id: "ana" });
    expect((await availabilityPreview("ana", null, now)).message).toMatch(/office hours/);
  });

  it("combines bookings, a still-fresh failed sync and holidays without leaking calendar state", async () => {
    db.listBusy.mockResolvedValue(new Map([["ana", [{ startsAt: "2026-12-07T18:00:00Z", endsAt: "2026-12-07T18:30:00Z" }]]]));
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", { ...calendar, hasError: true,
      busy: [{ startsAt: "2026-12-07T17:30:00Z", endsAt: "2026-12-07T18:00:00Z" }],
    }]]));
    const { guides } = await schedulerOffer(found, now);
    expect(db.listCalendarBusy).toHaveBeenCalledWith(["ana", "zoe"], new Date("2026-12-07"), new Date("2026-12-10"));
    expect(guides[0].slots).toEqual([
      { start: "2026-12-07T17:00:00.000Z", minutes: 30 },
      { start: "2026-12-07T18:30:00.000Z", minutes: 30 },
    ]);
    expect(Object.keys(guides[0]).sort()).toEqual(["human", "name", "slots"]);
    expect(guides[1].slots).toHaveLength(4);
  });

  it.each([{ stale: true }, { complete: false }])("pauses only the affected Guide for %o", async state => {
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", { ...calendar, ...state }]]));
    const { guides } = await schedulerOffer(found, now);
    expect(guides[0].slots).toEqual([]);
    expect(guides[1].slots).toHaveLength(4);
    expect(combinedSlots(guides.map(g => g.slots))).toEqual(guides[1].slots);
    // No longer connected: the Guide's original office hours are back.
    expect((await schedulerOffer(found, now)).guides[0].slots).toHaveLength(4);
  });

  it("does not offer times after a failed calendar database read", async () => {
    db.listCalendarBusy.mockRejectedValueOnce(new Error("unavailable"));
    await expect(schedulerOffer(found, now)).rejects.toThrow(/unavailable/);
  });

  it("refuses a private booking when the selected Guide picks up a conflict after the offer", async () => {
    const offer = await schedulerOffer(found, now);
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", conflict]]));
    const answer = await bookPrivateMeeting(offer, {
      booker: { _id: "pat" } as Human, guideId: "ana", projectId: null, timeZone: null, origin: "https://example.org",
      start: "2026-12-07T17:00:00.000Z", minutes: 60,
    });
    expect(answer).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect(db.listCalendarBusy).toHaveBeenLastCalledWith(["ana"], new Date("2026-12-07T17:00Z"), new Date("2026-12-07T18:00Z"));
    expect(db.createBooking).not.toHaveBeenCalled();
    expect(db.sendMeetingEmails).not.toHaveBeenCalled();
  });
});

describe("bookPublicMeeting", () => {
  const START = "2026-12-07T17:00:00.000Z";
  const guide = (id: string, name: string) => ({ human: { _id: id }, name, slots: [{ start: START, minutes: 60 }] });
  const offerWith = (...guides: ReturnType<typeof guide>[]) =>
    ({
      organization: { _id: "org", name: "Nopal" },
      scheduler: { id: "leads", name: "Leads" },
      settings: { visibility: "public", projectOnboarding: null, location: "https://meet.example/room", minNoticeDays: 1, maxDaysAhead: 14, durations: [30] },
      guides,
    }) as unknown as SchedulerOffer;
  const offer = offerWith(guide("zoe", "Zoe"), guide("ana", "Ana"));

  // Each try comes from its own address, so the limit on tries stays out of the way.
  let visitor = 0;
  const ask = (over: Partial<Parameters<typeof bookPublicMeeting>[1]> = {}) => ({
    start: START,
    minutes: 30,
    timeZone: "America/Phoenix",
    origin: "https://o.nopal.example",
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
    // Kept with the account: which Organization's scheduler they came in through.
    expect(db.createUnverifiedHuman).toHaveBeenCalledWith({ email: "pat@example.com", name: "Pat Lead", organizationId: "org" });
    expect(db.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "public", guideId: "ana", bookedById: "new", minutes: 30, projectId: null, location: "https://meet.example/room" }),
    );
    expect(db.deleteHuman).not.toHaveBeenCalled();
  });

  it("falls back to another Guide when the first calendar changes just before booking", async () => {
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["ana", conflict]]));
    expect(await bookPublicMeeting(offer, ask())).toMatchObject({ ok: true, guideName: "Zoe" });
    expect(db.createBooking).toHaveBeenCalledTimes(1);
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ guideId: "zoe" }));
  });

  it("cleans up a newly created account after a failed final calendar read", async () => {
    db.listCalendarBusy.mockRejectedValueOnce(new Error("private"));
    expect(await bookPublicMeeting(offer, ask())).toMatchObject({ ok: false });
    expect(db.deleteHuman).toHaveBeenCalledWith("new");
    expect(db.createBooking).not.toHaveBeenCalled();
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
      origin: "https://o.nopal.example",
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

describe("moveMeeting", () => {
  const START = "2026-12-07T17:00:00.000Z";
  const guide = (id: string, name: string, open = true) => ({ human: { _id: id }, name, slots: open ? [{ start: START, minutes: 60 }] : [] });
  const offerWith = (visibility: "public" | "private", ...guides: ReturnType<typeof guide>[]) =>
    ({
      organization: { _id: "org", name: "Nopal" },
      scheduler: { id: "leads", name: "Leads" },
      settings: { visibility, projectOnboarding: null, location: "https://meet.example/room", minNoticeDays: 1, maxDaysAhead: 14, durations: [30, 60] },
      guides,
    }) as unknown as SchedulerOffer;
  const pat = { _id: "pat", email: "pat@example.com" } as Human;
  const old = { _id: "old", guide_id: "zoe", booked_by_id: "pat", project_id: null, starts_at: "2026-12-08T17:00:00.000Z", minutes: 30 } as Booking;
  const ask = (over: Partial<Parameters<typeof moveMeeting>[1]> = {}) => ({
    start: START,
    minutes: 30,
    timeZone: "America/Phoenix",
    origin: "https://o.nopal.example",
    booker: pat,
    guideId: null,
    from: old,
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    db.createBooking.mockImplementation(async (b) => ({ ok: true, booking: { _id: "new", guide_id: b.guideId, booked_by_id: b.bookedById, project_id: b.projectId } }));
    db.cancelBooking.mockResolvedValue({ ...old, status: "cancelled" });
    db.getHumanById.mockImplementation(async (id: string) => ({ _id: id }));
    db.getFoldersByIds.mockResolvedValue([]);
  });

  it("books the new time first, then gives the old one back, and sends one round of emails about the move", async () => {
    const order: string[] = [];
    db.createBooking.mockImplementation(async (b) => (order.push("book"), { ok: true, booking: { _id: "new", guide_id: b.guideId } }));
    db.cancelBooking.mockImplementation(async () => (order.push("cancel"), old));
    const answer = await moveMeeting(offerWith("public", guide("zoe", "Zoe")), ask());
    expect(answer).toMatchObject({ ok: true, guideName: "Zoe" });
    expect(order).toEqual(["book", "cancel"]);
    expect(db.cancelBooking).toHaveBeenCalledWith("old", "pat");
    expect(db.sendMeetingEmails).toHaveBeenCalledTimes(1);
    expect(db.sendMeetingEmails).toHaveBeenCalledWith(
      expect.objectContaining({ booking: expect.objectContaining({ _id: "new" }), booker: pat, movedFrom: { booking: old, guide: { _id: "zoe" } }, origin: "https://o.nopal.example" }),
    );
  });

  it("on a public page hands it to whoever is free, and tells the Guide it was with", async () => {
    await moveMeeting(offerWith("public", guide("zoe", "Zoe", false), guide("ana", "Ana")), ask());
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ guideId: "ana", bookedById: "pat", kind: "public" }));
    expect(db.getHumanById).toHaveBeenCalledWith("zoe");
    expect(db.sendMeetingEmails).toHaveBeenCalledWith(expect.objectContaining({ guide: { _id: "ana" }, movedFrom: { booking: old, guide: { _id: "zoe" } } }));
  });

  it("on a private page keeps to the Guide they picked", async () => {
    const offer = offerWith("private", guide("ana", "Ana"), guide("zoe", "Zoe"));
    await moveMeeting(offer, ask({ guideId: "zoe" }));
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ guideId: "zoe" }));
    expect(await moveMeeting(offer, ask({ guideId: "nobody" }))).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect(await moveMeeting(offer, ask({ guideId: "" }))).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect(db.createBooking).toHaveBeenCalledTimes(1);
  });

  it("keeps the meeting about the project it was about", async () => {
    db.getFoldersByIds.mockResolvedValue([{ _id: "casita", name: "Crouch Casita" }]);
    await moveMeeting(offerWith("private", guide("zoe", "Zoe")), ask({ guideId: "zoe", from: { ...old, project_id: "casita" } as Booking }));
    expect(db.createBooking).toHaveBeenCalledWith(expect.objectContaining({ projectId: "casita" }));
    expect(db.sendMeetingEmails).toHaveBeenCalledWith(expect.objectContaining({ projectName: "Crouch Casita" }));
  });

  it("leaves the old meeting alone, and tells nobody, when the new time can't be had", async () => {
    db.createBooking.mockResolvedValue({ ok: false, reason: "taken" });
    expect(await moveMeeting(offerWith("public", guide("zoe", "Zoe")), ask())).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect((await moveMeeting(offerWith("public", guide("zoe", "Zoe")), ask({ minutes: 45 }))).ok).toBe(false);
    expect(db.cancelBooking).not.toHaveBeenCalled();
    expect(db.sendMeetingEmails).not.toHaveBeenCalled();
  });

  it("keeps the existing meeting when the selected calendar becomes stale", async () => {
    db.listCalendarBusy.mockResolvedValueOnce(new Map([["zoe", { ...calendar, stale: true }]]));
    const offer = offerWith("private", guide("zoe", "Zoe"), guide("ana", "Ana"));
    expect(await moveMeeting(offer, ask({ guideId: "zoe" }))).toEqual({ ok: false, error: "That time is no longer open. Pick another." });
    expect(db.createBooking).not.toHaveBeenCalled();
    expect(db.cancelBooking).not.toHaveBeenCalled();
    expect(db.sendMeetingEmails).not.toHaveBeenCalled();
  });

  it("never moves it to a time with themselves", async () => {
    expect((await moveMeeting(offerWith("public", guide("pat", "Pat")), ask())).ok).toBe(false);
    expect(db.createBooking).not.toHaveBeenCalled();
  });

  it("keeps the new time when the old one can't be given back", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.cancelBooking.mockRejectedValue(new Error("bookings: the cancel failed"));
    expect((await moveMeeting(offerWith("public", guide("zoe", "Zoe")), ask())).ok).toBe(true);
    expect(db.sendMeetingEmails).toHaveBeenCalledTimes(1);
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
