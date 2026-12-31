/**
 * A meeting scheduler's settings, and the open times its page
 * shows (first pass, 2026-12-04): one person's weekly "professor's hours"
 * (`humans.server.ts`'s `availability`, in their own `timezone`) cut into
 * start times between the scheduler's minimum notice and its furthest
 * bookable day, each returned as a UTC instant so the page can show it in
 * the visitor's own zone.
 *
 * The caller passes each person's busy times from both Nopal bookings
 * and connected calendars. The slot calculation doesn't need to know
 * which source supplied an interval.
 *
 * Plain module (no `.server`): pure, the screen imports the names and
 * labels, and no clock is read — the caller passes every instant.
 */
import type { AvailabilityBlock } from "./humans.server";
import type { MeetingScheduler } from "./organizations.server";

/** The meeting lengths a scheduler can offer, in minutes. */
export const SCHEDULER_DURATIONS = [15, 30, 45, 60, 90, 120, 180] as const;
/** How far apart offered start times are, whatever the meeting's length.
 * A 15 or 45 minute meeting therefore leaves the quarter hour after it
 * unoffered: the next start is on the following half hour. */
export const SCHEDULER_STEP_MINUTES = 30;

/** Who a scheduler's page is for. `private`: someone signed in (a
 * client, another Guide), who sees each person's own open times.
 * `public`: anyone with the link, a new potential client, who sees one
 * list of times with nobody named. */
export type SchedulerVisibility = "public" | "private";

export type SchedulerSettings = {
  visibility: SchedulerVisibility;
  projectOnboarding: "project-n03" | null;
  /** Where or how to join: a video link, a phone number, an address.
   * Empty when none is set. Never shown on the scheduler's page (a
   * public one would hand the room to anyone): it goes to the people in
   * a meeting once it is booked. */
  location: string;
  /** A meeting can't start sooner than this many days (24 hours each) from now. */
  minNoticeDays: number;
  /** Nor later than this many days from now. */
  maxDaysAhead: number;
  /** The lengths a visitor chooses between, in minutes, ascending. Never empty. */
  durations: number[];
};

/** What a scheduler that has never had its settings saved uses. */
export const SCHEDULER_DEFAULTS: SchedulerSettings = {
  visibility: "private",
  projectOnboarding: null,
  location: "",
  minNoticeDays: 1,
  maxDaysAhead: 14,
  durations: [30],
};

export const SCHEDULER_LIMITS = {
  minNoticeDays: { min: 0, max: 60 },
  maxDaysAhead: { min: 1, max: 365 },
  locationLength: 500,
} as const;

const isOffered = (minutes: number) => (SCHEDULER_DURATIONS as readonly number[]).includes(minutes);

/** A stored scheduler's settings with the defaults filled in. Tolerant:
 * a scheduler made before these fields existed has none of them. */
export function schedulerSettings(
  scheduler: Pick<MeetingScheduler, "visibility" | "projectOnboarding" | "location" | "minNoticeDays" | "maxDaysAhead" | "durations">,
): SchedulerSettings {
  const durations = [...new Set((scheduler.durations ?? []).filter(isOffered))].sort((a, b) => a - b);
  return {
    // Anything but a saved "public" is private: the safe side to fall on.
    visibility: scheduler.visibility === "public" ? "public" : "private",
    projectOnboarding: scheduler.visibility === "public" && scheduler.projectOnboarding === "project-n03" ? "project-n03" : null,
    location: (scheduler.location ?? "").trim(),
    minNoticeDays: scheduler.minNoticeDays ?? SCHEDULER_DEFAULTS.minNoticeDays,
    maxDaysAhead: scheduler.maxDaysAhead ?? SCHEDULER_DEFAULTS.maxDaysAhead,
    durations: durations.length > 0 ? durations : [...SCHEDULER_DEFAULTS.durations],
  };
}

/** Why these settings can't be saved, in words for the person saving
 * them, or `null` when they can. */
export function schedulerSettingsError(settings: SchedulerSettings): string | null {
  const { visibility, location, minNoticeDays, maxDaysAhead, durations } = settings;
  const notice = SCHEDULER_LIMITS.minNoticeDays;
  const ahead = SCHEDULER_LIMITS.maxDaysAhead;
  if (visibility !== "public" && visibility !== "private") return "Choose who can book: private or public";
  if (location.length > SCHEDULER_LIMITS.locationLength) {
    return `Where to join must be ${SCHEDULER_LIMITS.locationLength} characters or fewer`;
  }
  if (!Number.isInteger(minNoticeDays) || minNoticeDays < notice.min || minNoticeDays > notice.max) {
    return `Minimum notice must be a whole number of days from ${notice.min} to ${notice.max}`;
  }
  if (!Number.isInteger(maxDaysAhead) || maxDaysAhead < ahead.min || maxDaysAhead > ahead.max) {
    return `How far ahead must be a whole number of days from ${ahead.min} to ${ahead.max}`;
  }
  if (maxDaysAhead <= minNoticeDays) return "How far ahead must be more days than the minimum notice, or nothing can be booked";
  if (durations.length === 0) return "Pick at least one meeting length";
  if (!durations.every(isOffered)) return "That isn't a meeting length a scheduler can offer";
  return null;
}

/** "15 min", "1 hour", "1.5 hours". */
export function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return `${hours} ${hours === 1 ? "hour" : "hours"}`;
}

// `Date#getUTCDay` order, in `AvailabilityDay`'s own spelling.
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** The wall clock `timeZone` shows at `utcMs`, as if it were a UTC
 * timestamp — so two of these subtract like ordinary clock times.
 * Throws a `RangeError` for a zone `Intl` doesn't know. */
function wallClockMs(timeZone: string, utcMs: number): number {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, fmt);
  }
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(utcMs))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
}

/** The UTC instant at which `timeZone`'s wall clock reads `wallMs`, or
 * `null` for a time that doesn't exist there (the hour skipped when the
 * clocks go forward). A time that happens twice (clocks going back)
 * resolves to one of the two. */
export function zonedToUtcMs(timeZone: string, wallMs: number): number | null {
  const offsetAt = (utcMs: number) => wallClockMs(timeZone, utcMs) - utcMs;
  let utc = wallMs - offsetAt(wallMs);
  // A second pass settles a guess that landed on the other side of a clock change.
  utc = wallMs - offsetAt(utc);
  return wallClockMs(timeZone, utc) === wallMs ? utc : null;
}

function minutesOf(clock: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(clock);
  if (!m) return null;
  const minutes = Number(m[1]) * 60 + Number(m[2]);
  return minutes <= 24 * 60 ? minutes : null;
}

/** One weekday's blocks as minute ranges, sorted, with any that overlap
 * or touch joined: 10:00-12:00 and 12:00-14:00 are four hours in a row. */
function openRanges(availability: AvailabilityBlock[], weekday: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const block of availability) {
    if (block.day !== weekday) continue;
    const start = minutesOf(block.start);
    const end = minutesOf(block.end);
    if (start !== null && end !== null && end > start) ranges.push([start, end]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const joined: [number, number][] = [];
  for (const range of ranges) {
    const last = joined[joined.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else joined.push([...range]);
  }
  return joined;
}

export type OpenSlot = {
  /** When the meeting would start: an ISO UTC instant. */
  start: string;
  /** How long the person stays free from `start` (to the end of their
   * hours, or their next meeting if that comes first): a meeting of up
   * to this many minutes fits. */
  minutes: number;
};

/**
 * Every start time (ascending) inside this person's weekly availability
 * that begins from `earliest` through `latest`, `stepMinutes` apart, with
 * room for a meeting of at least `minMinutes`. `isClosed` is asked about
 * each local calendar date ("YYYY-MM-DD", in the person's own zone) —
 * pass the Organization's holidays through it (`isOrganizationHoliday`).
 * `busy` is the time already occupied (ISO UTC instants): no
 * start time falls inside one, and the room after a start stops where
 * the next one begins. A meeting that ends at a start time doesn't take
 * it.
 *
 * Empty when they haven't set a timezone or any hours yet.
 */
export function availableSlots(
  person: { timezone?: string | null; availability?: AvailabilityBlock[] | null },
  options: {
    earliest: Date;
    latest: Date;
    stepMinutes?: number;
    minMinutes?: number;
    isClosed?: (date: string) => boolean;
    busy?: { startsAt: string; endsAt: string }[];
  },
): OpenSlot[] {
  const { timezone, availability } = person;
  const { earliest, latest, stepMinutes = SCHEDULER_STEP_MINUTES, minMinutes = stepMinutes, isClosed } = options;
  if (!timezone || !availability || availability.length === 0 || stepMinutes <= 0) return [];

  const busy = (options.busy ?? [])
    .map((b) => [Date.parse(b.startsAt), Date.parse(b.endsAt)] as const)
    .filter(([from, to]) => to > from);
  /** The minutes free from `ms`, at most `room`; 0 when `ms` is inside a meeting. */
  const freeFrom = (ms: number, room: number): number => {
    for (const [from, to] of busy) {
      if (from <= ms && ms < to) return 0;
      if (from > ms) room = Math.min(room, Math.floor((from - ms) / 60_000));
    }
    return room;
  };

  const earliestMs = earliest.getTime();
  const latestMs = latest.getTime();
  let firstDayMs: number;
  let lastDayMs: number;
  try {
    const startOfDay = (utcMs: number) => {
      const wall = wallClockMs(timezone, utcMs);
      return wall - (wall % DAY_MS);
    };
    firstDayMs = startOfDay(earliestMs);
    lastDayMs = startOfDay(latestMs);
  } catch {
    // A timezone `Intl` rejects: the same as not having set one.
    return [];
  }

  const slots: { ms: number; minutes: number }[] = [];
  for (let dayMs = firstDayMs; dayMs <= lastDayMs; dayMs += DAY_MS) {
    const day = new Date(dayMs);
    if (isClosed?.(day.toISOString().slice(0, 10))) continue;
    for (const [start, end] of openRanges(availability, WEEKDAYS[day.getUTCDay()])) {
      for (let m = start; m + minMinutes <= end; m += stepMinutes) {
        const ms = zonedToUtcMs(timezone, dayMs + m * 60_000);
        if (ms === null || ms < earliestMs || ms > latestMs) continue;
        const minutes = freeFrom(ms, end - m);
        if (minutes >= minMinutes) slots.push({ ms, minutes });
      }
    }
  }
  return slots.sort((a, b) => a.ms - b.ms).map(({ ms, minutes }) => ({ start: new Date(ms).toISOString(), minutes }));
}

/**
 * Who takes a meeting starting at `start` (an ISO UTC instant, as
 * `availableSlots` returns it) and lasting `minutes`: the first person,
 * by name from A to Z, who has that start open with room for it. `null`
 * when nobody does. A private scheduler passes the one person who was
 * picked; a public one passes everyone on it, and this is how its
 * meetings are handed out for now (2026-12-04; spreading them evenly is a
 * later question).
 */
export function pickPerson<T extends { name: string; slots: OpenSlot[] }>(people: T[], start: string, minutes: number): T | null {
  const byName = [...people].sort((a, b) => a.name.localeCompare(b.name));
  return byName.find((p) => p.slots.some((s) => s.start === start && s.minutes >= minutes)) ?? null;
}

/**
 * Several people's open times as one list, for a public scheduler's
 * page, which names nobody: a start time is on it when anyone has it,
 * with the longest room any one of them has from there (a meeting is
 * with one person, so two people's shorter rooms don't add up).
 */
export function combinedSlots(lists: OpenSlot[][]): OpenSlot[] {
  const longest = new Map<string, number>();
  for (const slot of lists.flat()) {
    longest.set(slot.start, Math.max(longest.get(slot.start) ?? 0, slot.minutes));
  }
  // Every start is `toISOString`'s fixed-width UTC, so text order is time order.
  return [...longest].sort(([a], [b]) => (a < b ? -1 : 1)).map(([start, minutes]) => ({ start, minutes }));
}
