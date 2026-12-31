/**
 * A meeting scheduler's settings and the open times its page
 * lists (`schedulerSlots.ts`): weekly hours in a person's own timezone,
 * cut into start times and returned as UTC instants. No clock is read:
 * every instant is passed in.
 */
import { describe, expect, it } from "vitest";
import {
  availableSlots,
  combinedSlots,
  durationLabel,
  pickPerson,
  schedulerSettings,
  schedulerSettingsError,
  SCHEDULER_DEFAULTS,
  SCHEDULER_DURATIONS,
} from "robustness-core/data/schedulerSlots";

type Block = { day: "Mon" | "Tue" | "Sun"; start: string; end: string };
// Arizona keeps UTC-7 all year, so its wall clock is easy to check by hand.
const phoenix = (availability: Block[]) => ({ timezone: "America/Phoenix", availability });
const starts = (slots: { start: string }[]) => slots.map((s) => s.start);

// Sunday 2026-12-06, 05:00 in Phoenix. Monday is the 7th.
const sunday = new Date("2026-12-06T12:00:00Z");
const days = (n: number, from = sunday) => new Date(from.getTime() + n * 24 * 60 * 60 * 1000);

describe("availableSlots", () => {
  it("cuts a block into start times, as UTC instants, with the room left after each", () => {
    expect(availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "10:30" }]), { earliest: sunday, latest: days(7) })).toEqual([
      { start: "2026-12-07T16:00:00.000Z", minutes: 90 },
      { start: "2026-12-07T16:30:00.000Z", minutes: 60 },
      { start: "2026-12-07T17:00:00.000Z", minutes: 30 },
    ]);
  });

  it("repeats the block each week inside the window", () => {
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "09:30" }]), { earliest: sunday, latest: days(14) });
    expect(starts(slots)).toEqual(["2026-12-07T16:00:00.000Z", "2026-12-14T16:00:00.000Z"]);
  });

  it("offers nothing that starts before the earliest instant (the minimum notice)", () => {
    // Monday 09:10 in Phoenix: 09:00 is too soon, 09:30 is not.
    const earliest = new Date("2026-12-07T16:10:00Z");
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "10:00" }]), { earliest, latest: days(1, earliest) });
    expect(starts(slots)).toEqual(["2026-12-07T16:30:00.000Z"]);
  });

  it("offers a start time exactly on the earliest instant", () => {
    const earliest = new Date("2026-12-07T16:00:00Z");
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "09:30" }]), { earliest, latest: days(1, earliest) });
    expect(starts(slots)).toEqual(["2026-12-07T16:00:00.000Z"]);
  });

  it("offers nothing that starts after the latest instant (how far ahead)", () => {
    // The window closes Monday the 14th at 09:10 in Phoenix: that day's 09:00 is in, its 09:30 is out.
    const latest = new Date("2026-12-14T16:10:00Z");
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "10:00" }]), { earliest: sunday, latest });
    expect(starts(slots)).toEqual(["2026-12-07T16:00:00.000Z", "2026-12-07T16:30:00.000Z", "2026-12-14T16:00:00.000Z"]);
  });

  it("keeps starts on the half hour for a 15 or 45 minute meeting", () => {
    const block = phoenix([{ day: "Mon", start: "09:00", end: "10:45" }]);
    const options = { earliest: sunday, latest: days(7), minMinutes: 15 };
    // The last start has a quarter hour of room: enough for 15 minutes, not for 30.
    expect(availableSlots(block, options)).toEqual([
      { start: "2026-12-07T16:00:00.000Z", minutes: 105 },
      { start: "2026-12-07T16:30:00.000Z", minutes: 75 },
      { start: "2026-12-07T17:00:00.000Z", minutes: 45 },
      { start: "2026-12-07T17:30:00.000Z", minutes: 15 },
    ]);
    // A 15 minute meeting at 09:00 takes that start only; 09:15 isn't offered.
    const quarter = [{ startsAt: "2026-12-07T16:00:00.000Z", endsAt: "2026-12-07T16:15:00.000Z" }];
    expect(starts(availableSlots(block, { ...options, busy: quarter }))).toEqual([
      "2026-12-07T16:30:00.000Z",
      "2026-12-07T17:00:00.000Z",
      "2026-12-07T17:30:00.000Z",
    ]);
    // A 45 minute meeting at 09:00 runs into 09:30, so the next start is 10:00.
    const threeQuarters = [{ startsAt: "2026-12-07T16:00:00.000Z", endsAt: "2026-12-07T16:45:00.000Z" }];
    expect(starts(availableSlots(block, { ...options, busy: threeQuarters }))).toEqual(["2026-12-07T17:00:00.000Z", "2026-12-07T17:30:00.000Z"]);
  });

  it("only offers a start time with room for the shortest meeting", () => {
    const block = phoenix([{ day: "Mon", start: "09:00", end: "10:15" }]);
    expect(starts(availableSlots(block, { earliest: sunday, latest: days(7) }))).toEqual([
      "2026-12-07T16:00:00.000Z",
      "2026-12-07T16:30:00.000Z",
    ]);
    expect(starts(availableSlots(block, { earliest: sunday, latest: days(7), minMinutes: 60 }))).toEqual([
      "2026-12-07T16:00:00.000Z",
    ]);
  });

  it("says how long a meeting fits from each start, so a longer one can be offered only where it fits", () => {
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "12:00" }]), { earliest: sunday, latest: days(7) });
    const fits = (minutes: number) => slots.filter((s) => s.minutes >= minutes).map((s) => s.start.slice(11, 16));
    expect(fits(30)).toEqual(["16:00", "16:30", "17:00", "17:30", "18:00", "18:30"]);
    expect(fits(90)).toEqual(["16:00", "16:30", "17:00", "17:30"]);
    expect(fits(180)).toEqual(["16:00"]);
  });

  it("treats blocks that touch or overlap as one stretch", () => {
    const slots = availableSlots(
      phoenix([
        { day: "Mon", start: "10:00", end: "11:00" },
        { day: "Mon", start: "09:00", end: "10:00" },
        { day: "Mon", start: "10:30", end: "11:30" },
      ]),
      { earliest: sunday, latest: days(7) },
    );
    expect(slots).toHaveLength(5);
    expect(slots[0]).toEqual({ start: "2026-12-07T16:00:00.000Z", minutes: 150 });
  });

  it("skips a day the caller says is closed, by the person's own calendar date", () => {
    const asked: string[] = [];
    const slots = availableSlots(phoenix([{ day: "Mon", start: "09:00", end: "10:00" }]), {
      earliest: sunday,
      latest: days(9),
      isClosed: (date) => {
        asked.push(date);
        return date === "2026-12-07";
      },
    });
    expect(starts(slots)).toEqual(["2026-12-14T16:00:00.000Z", "2026-12-14T16:30:00.000Z"]);
    expect(asked[0]).toBe("2026-12-06");
    expect(asked[asked.length - 1]).toBe("2026-12-15");
  });

  it("uses the person's local date, not UTC's, to decide which day it is", () => {
    // 2026-12-08T03:00Z is still Monday evening (20:00) in Phoenix.
    const earliest = new Date("2026-12-08T03:00:00Z");
    const slots = availableSlots(phoenix([{ day: "Mon", start: "21:00", end: "22:00" }]), { earliest, latest: days(1, earliest) });
    expect(starts(slots)).toEqual(["2026-12-08T04:00:00.000Z", "2026-12-08T04:30:00.000Z"]);
  });

  it("drops the hour that doesn't exist when the clocks go forward", () => {
    // Chicago, Sunday 2026-03-08: 02:00 jumps to 03:00 (UTC-6 to UTC-5).
    const earliest = new Date("2026-03-08T06:00:00Z");
    const chicago = { timezone: "America/Chicago", availability: [{ day: "Sun" as const, start: "01:00", end: "04:00" }] };
    expect(starts(availableSlots(chicago, { earliest, latest: days(1, earliest) }))).toEqual([
      "2026-03-08T07:00:00.000Z", // 01:00 CST
      "2026-03-08T07:30:00.000Z", // 01:30 CST
      "2026-03-08T08:00:00.000Z", // 03:00 CDT
      "2026-03-08T08:30:00.000Z", // 03:30 CDT
    ]);
  });

  it("keeps the same wall-clock time across a clock change", () => {
    // Mondays at 09:00 in Chicago, either side of 2026-03-08.
    const earliest = new Date("2026-03-01T12:00:00Z");
    const chicago = { timezone: "America/Chicago", availability: [{ day: "Mon" as const, start: "09:00", end: "09:30" }] };
    expect(starts(availableSlots(chicago, { earliest, latest: days(14, earliest) }))).toEqual([
      "2026-03-02T15:00:00.000Z", // CST
      "2026-03-09T14:00:00.000Z", // CDT
    ]);
  });

  describe("with meetings already booked", () => {
    // Monday 2026-12-07, 09:00 to 12:00 in Phoenix is 16:00 to 19:00 UTC.
    const morning = phoenix([{ day: "Mon", start: "09:00", end: "12:00" }]);
    const window = { earliest: sunday, latest: days(7) };
    const at = (slots: { start: string; minutes: number }[]) => slots.map((s) => `${s.start.slice(11, 16)}/${s.minutes}`);
    const booked = (from: string, to: string) => ({ startsAt: `2026-12-07T${from}:00.000Z`, endsAt: `2026-12-07T${to}:00.000Z` });

    it("takes the booked time off, and stops the room before it where the meeting begins", () => {
      // 10:00 to 11:00 Phoenix is taken.
      expect(at(availableSlots(morning, { ...window, busy: [booked("17:00", "18:00")] }))).toEqual([
        "16:00/60",
        "16:30/30",
        "18:00/60",
        "18:30/30",
      ]);
    });

    it("offers the time a meeting ends at, and the time right up to where one starts", () => {
      const slots = availableSlots(morning, { ...window, busy: [booked("16:30", "17:00")] });
      expect(at(slots).slice(0, 2)).toEqual(["16:00/30", "17:00/120"]);
    });

    it("leaves out a start whose room before the next meeting is shorter than the shortest length", () => {
      // Free 16:00 to 16:20 only: no 30 minutes there.
      const slots = availableSlots(morning, { ...window, busy: [booked("16:20", "17:00")] });
      expect(at(slots)[0]).toBe("17:00/120");
      // And with an hour as the shortest, the hour before a 17:00 meeting is the last that fits.
      expect(at(availableSlots(morning, { ...window, minMinutes: 60, busy: [booked("17:00", "19:00")] }))).toEqual(["16:00/60"]);
    });

    it("takes off a meeting that only partly covers the hours, whatever order they come in", () => {
      const busy = [booked("18:30", "20:00"), booked("15:00", "16:30")];
      expect(at(availableSlots(morning, { ...window, busy }))).toEqual(["16:30/120", "17:00/90", "17:30/60", "18:00/30"]);
    });

    it("takes off a meeting that doesn't sit on the half hours", () => {
      // 17:10 to 17:40: both 17:00 (too little room) and 17:30 (inside it) go.
      expect(at(availableSlots(morning, { ...window, busy: [booked("17:10", "17:40")] }))).toEqual([
        "16:00/70",
        "16:30/40",
        "18:00/60",
        "18:30/30",
      ]);
    });

    it("ignores a meeting on another day, and one with no length", () => {
      const other = { startsAt: "2026-12-08T16:00:00.000Z", endsAt: "2026-12-08T19:00:00.000Z" };
      expect(availableSlots(morning, { ...window, busy: [other, booked("17:00", "17:00")] })).toEqual(availableSlots(morning, window));
    });
  });

  it("is empty for someone who hasn't set hours, a timezone, or a real timezone", () => {
    const window = { earliest: sunday, latest: days(14) };
    const block = [{ day: "Mon" as const, start: "09:00", end: "10:00" }];
    expect(availableSlots({ timezone: "America/Phoenix", availability: [] }, window)).toEqual([]);
    expect(availableSlots({ timezone: "America/Phoenix", availability: null }, window)).toEqual([]);
    expect(availableSlots({ timezone: null, availability: block }, window)).toEqual([]);
    expect(availableSlots({ timezone: "Not/AZone", availability: block }, window)).toEqual([]);
  });
});

describe("combinedSlots", () => {
  const slot = (time: string, minutes: number) => ({ start: `2026-12-07T${time}:00.000Z`, minutes });

  it("lists a time once when anyone has it, in order, with the longest room any one person has", () => {
    const ana = [slot("16:00", 60), slot("16:30", 30), slot("18:00", 30)];
    const ben = [slot("16:30", 120), slot("17:00", 90), slot("15:00", 30)];
    expect(combinedSlots([ana, ben])).toEqual([
      slot("15:00", 30),
      slot("16:00", 60),
      slot("16:30", 120),
      slot("17:00", 90),
      slot("18:00", 30),
    ]);
  });

  it("is one person's own list for one person, and empty for nobody", () => {
    const ana = [slot("16:00", 60), slot("16:30", 30)];
    expect(combinedSlots([ana])).toEqual(ana);
    expect(combinedSlots([ana, []])).toEqual(ana);
    expect(combinedSlots([])).toEqual([]);
  });
});

describe("pickPerson", () => {
  const slot = (time: string, minutes: number) => ({ start: `2026-12-07T${time}:00.000Z`, minutes });
  const start = "2026-12-07T16:00:00.000Z";
  const zoe = { name: "Zoe", slots: [slot("16:00", 180)] };
  const ana = { name: "Ana", slots: [slot("16:00", 60), slot("17:00", 30)] };
  const ben = { name: "ben", slots: [slot("16:00", 90)] };

  it("hands the meeting to the first by name who has the time, whatever order they are listed in", () => {
    expect(pickPerson([zoe, ben, ana], start, 30)?.name).toBe("Ana");
    expect(pickPerson([zoe, ben], start, 30)?.name).toBe("ben");
  });

  it("passes over someone whose room from there is too short", () => {
    expect(pickPerson([zoe, ben, ana], start, 90)?.name).toBe("ben");
    expect(pickPerson([zoe, ben, ana], start, 120)?.name).toBe("Zoe");
  });

  it("is nobody when nobody has that start, or room enough", () => {
    expect(pickPerson([zoe, ben, ana], "2026-12-07T16:30:00.000Z", 30)).toBeNull();
    expect(pickPerson([ana, ben], start, 120)).toBeNull();
    expect(pickPerson([], start, 30)).toBeNull();
  });

  it("leaves the list it was given as it was", () => {
    const people = [zoe, ana];
    pickPerson(people, start, 30);
    expect(people.map((p) => p.name)).toEqual(["Zoe", "Ana"]);
  });
});

describe("schedulerSettings", () => {
  it("gives a scheduler with nothing saved: private, nowhere to join, one day's notice, 14 days ahead, 30 minutes", () => {
    expect(schedulerSettings({})).toEqual({ ...SCHEDULER_DEFAULTS, projectOnboarding: null });
    expect(schedulerSettings({ visibility: null, location: null, minNoticeDays: null, maxDaysAhead: null, durations: null })).toEqual(
      SCHEDULER_DEFAULTS,
    );
  });

  it("keeps what was saved, a notice of none included", () => {
    expect(
      schedulerSettings({ visibility: "public", location: " https://zoom.us/j/1 ", minNoticeDays: 0, maxDaysAhead: 30, durations: [120, 30] }),
    ).toEqual({
      visibility: "public",
      projectOnboarding: null,
      location: "https://zoom.us/j/1",
      minNoticeDays: 0,
      maxDaysAhead: 30,
      durations: [30, 120],
    });
  });

  it("only offers onboarding on explicitly enabled public schedulers", () => {
    expect(schedulerSettings({ visibility: "public", projectOnboarding: "project-n03" }).projectOnboarding).toBe("project-n03");
    expect(schedulerSettings({ visibility: "private", projectOnboarding: "project-n03" }).projectOnboarding).toBeNull();
    expect(schedulerSettings({ projectOnboarding: "project-n03" }).projectOnboarding).toBeNull();
  });

  it("is private unless it was saved as public", () => {
    expect(schedulerSettings({ visibility: "private" }).visibility).toBe("private");
    // A value the type doesn't allow, as a stored row might still hold.
    expect(schedulerSettings({ visibility: "open" as unknown as "public" }).visibility).toBe("private");
  });

  it("drops a length that isn't on offer, and falls back to 30 minutes when none is left", () => {
    expect(schedulerSettings({ durations: [20, 60, 60] }).durations).toEqual([60]);
    expect(schedulerSettings({ durations: [20] }).durations).toEqual([30]);
    expect(schedulerSettings({ durations: [] }).durations).toEqual([30]);
  });

  it("hands back its own copy of the default lengths", () => {
    schedulerSettings({}).durations.push(60);
    expect(SCHEDULER_DEFAULTS.durations).toEqual([30]);
  });
});

describe("schedulerSettingsError", () => {
  const ok = { visibility: "private" as const, projectOnboarding: null, location: "", minNoticeDays: 1, maxDaysAhead: 14, durations: [30] };

  it("passes the defaults and the edges of each range", () => {
    expect(schedulerSettingsError(ok)).toBeNull();
    expect(schedulerSettingsError({ ...ok, minNoticeDays: 0, maxDaysAhead: 1 })).toBeNull();
    expect(schedulerSettingsError({ ...ok, minNoticeDays: 60, maxDaysAhead: 365, durations: [15, 30, 45, 60, 90, 120, 180] })).toBeNull();
  });

  it("refuses a notice or a distance that isn't a whole number in range", () => {
    expect(schedulerSettingsError({ ...ok, minNoticeDays: -1 })).toMatch(/Minimum notice/);
    expect(schedulerSettingsError({ ...ok, minNoticeDays: 1.5 })).toMatch(/Minimum notice/);
    expect(schedulerSettingsError({ ...ok, minNoticeDays: NaN })).toMatch(/Minimum notice/);
    expect(schedulerSettingsError({ ...ok, maxDaysAhead: 0 })).toMatch(/How far ahead/);
    expect(schedulerSettingsError({ ...ok, maxDaysAhead: 366 })).toMatch(/How far ahead/);
  });

  it("refuses a distance no further out than the notice", () => {
    expect(schedulerSettingsError({ ...ok, minNoticeDays: 14, maxDaysAhead: 14 })).toMatch(/nothing can be booked/);
  });

  it("takes either kind, and a place to join up to 500 characters", () => {
    expect(schedulerSettingsError({ ...ok, visibility: "public", location: "x".repeat(500) })).toBeNull();
    expect(schedulerSettingsError({ ...ok, location: "x".repeat(501) })).toMatch(/500 characters/);
    expect(schedulerSettingsError({ ...ok, visibility: "open" as unknown as "public" })).toMatch(/private or public/);
  });

  it("refuses no lengths, or one that isn't on offer", () => {
    expect(schedulerSettingsError({ ...ok, durations: [] })).toMatch(/at least one/);
    expect(schedulerSettingsError({ ...ok, durations: [30, 20] })).toMatch(/isn't a meeting length/);
  });
});

describe("durationLabel", () => {
  it("names each length a scheduler offers", () => {
    expect([...SCHEDULER_DURATIONS].map(durationLabel)).toEqual(["15 min", "30 min", "45 min", "1 hour", "1.5 hours", "2 hours", "3 hours"]);
  });
});
