/**
 * The open times a public scheduler page lists (`schedulerSlots.ts`):
 * weekly hours in a person's own timezone, cut into slots and returned as
 * UTC instants. No clock is read: every `from` is passed in.
 */
import { describe, expect, it } from "vitest";
import { availableSlotStarts } from "robustness-core/data/schedulerSlots";

// Arizona keeps UTC-7 all year, so its wall clock is easy to check by hand.
const phoenix = (availability: { day: "Mon" | "Tue" | "Sun"; start: string; end: string }[]) => ({
  timezone: "America/Phoenix",
  availability,
});

describe("availableSlotStarts", () => {
  it("cuts a block into slots, as UTC instants", () => {
    // Sunday 2026-12-06, 05:00 in Phoenix. Monday is the 7th.
    const from = new Date("2026-12-06T12:00:00Z");
    expect(availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "10:30" }]), { from, days: 7 })).toEqual([
      "2026-12-07T16:00:00.000Z",
      "2026-12-07T16:30:00.000Z",
      "2026-12-07T17:00:00.000Z",
    ]);
  });

  it("repeats the block each week inside the window", () => {
    const from = new Date("2026-12-06T12:00:00Z");
    expect(availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "09:30" }]), { from, days: 14 })).toEqual([
      "2026-12-07T16:00:00.000Z",
      "2026-12-14T16:00:00.000Z",
    ]);
  });

  it("leaves out a slot that has already started", () => {
    // Monday 09:10 in Phoenix: 09:00 is gone, 09:30 is still ahead.
    const from = new Date("2026-12-07T16:10:00Z");
    expect(availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "10:00" }]), { from, days: 1 })).toEqual([
      "2026-12-07T16:30:00.000Z",
    ]);
  });

  it("only offers a slot that fits whole inside the block", () => {
    const from = new Date("2026-12-06T12:00:00Z");
    expect(availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "09:45" }]), { from, days: 7 })).toEqual([
      "2026-12-07T16:00:00.000Z",
    ]);
  });

  it("honours the slot length it is given", () => {
    const from = new Date("2026-12-06T12:00:00Z");
    expect(
      availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "11:00" }]), { from, days: 7, slotMinutes: 60 }),
    ).toEqual(["2026-12-07T16:00:00.000Z", "2026-12-07T17:00:00.000Z"]);
  });

  it("skips a day the caller says is closed, by the person's own calendar date", () => {
    const from = new Date("2026-12-06T12:00:00Z");
    const asked: string[] = [];
    const slots = availableSlotStarts(phoenix([{ day: "Mon", start: "09:00", end: "10:00" }]), {
      from,
      days: 9,
      isClosed: (date) => {
        asked.push(date);
        return date === "2026-12-07";
      },
    });
    expect(slots).toEqual(["2026-12-14T16:00:00.000Z", "2026-12-14T16:30:00.000Z"]);
    expect(asked[0]).toBe("2026-12-06");
    expect(asked).toHaveLength(9);
  });

  it("uses the person's local date, not UTC's, to decide which day it is", () => {
    // 2026-12-08T03:00Z is still Monday evening (20:00) in Phoenix.
    const from = new Date("2026-12-08T03:00:00Z");
    expect(availableSlotStarts(phoenix([{ day: "Mon", start: "21:00", end: "22:00" }]), { from, days: 1 })).toEqual([
      "2026-12-08T04:00:00.000Z",
      "2026-12-08T04:30:00.000Z",
    ]);
  });

  it("drops the hour that doesn't exist when the clocks go forward", () => {
    // Chicago, Sunday 2026-03-08: 02:00 jumps to 03:00 (UTC-6 to UTC-5).
    const from = new Date("2026-03-08T06:00:00Z");
    const chicago = { timezone: "America/Chicago", availability: [{ day: "Sun" as const, start: "01:00", end: "04:00" }] };
    expect(availableSlotStarts(chicago, { from, days: 1 })).toEqual([
      "2026-03-08T07:00:00.000Z", // 01:00 CST
      "2026-03-08T07:30:00.000Z", // 01:30 CST
      "2026-03-08T08:00:00.000Z", // 03:00 CDT
      "2026-03-08T08:30:00.000Z", // 03:30 CDT
    ]);
  });

  it("keeps the same wall-clock time across a clock change", () => {
    // Mondays at 09:00 in Chicago, either side of 2026-03-08.
    const from = new Date("2026-03-01T12:00:00Z");
    const chicago = { timezone: "America/Chicago", availability: [{ day: "Mon" as const, start: "09:00", end: "09:30" }] };
    expect(availableSlotStarts(chicago, { from, days: 14 })).toEqual([
      "2026-03-02T15:00:00.000Z", // CST
      "2026-03-09T14:00:00.000Z", // CDT
    ]);
  });

  it("is empty for someone who hasn't set hours, a timezone, or a real timezone", () => {
    const from = new Date("2026-12-06T12:00:00Z");
    const block = [{ day: "Mon" as const, start: "09:00", end: "10:00" }];
    expect(availableSlotStarts({ timezone: "America/Phoenix", availability: [] }, { from })).toEqual([]);
    expect(availableSlotStarts({ timezone: "America/Phoenix", availability: null }, { from })).toEqual([]);
    expect(availableSlotStarts({ timezone: null, availability: block }, { from })).toEqual([]);
    expect(availableSlotStarts({ timezone: "Not/AZone", availability: block }, { from })).toEqual([]);
  });
});
