/**
 * The open times a public scheduler page shows (first pass, 2026-12-04):
 * one person's weekly "professor's hours" (`humans.server.ts`'s
 * `availability`, in their own `timezone`) cut into fixed-length slots
 * over the next few days, each returned as a UTC instant so the page can
 * show it in the visitor's own zone.
 *
 * What this does NOT know about yet: bookings (nothing is ever taken, so
 * a slot never disappears), anyone's real calendar, a minimum notice, or
 * gaps between meetings. See `public.scheduler.$schedulerId.tsx`.
 *
 * Plain module (no `.server`): pure, and no clock is read — the caller
 * passes `from`.
 */
import type { AvailabilityBlock } from "./humans.server";

export const SCHEDULER_SLOT_MINUTES = 30;
export const SCHEDULER_DAYS_AHEAD = 14;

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
function zonedToUtcMs(timeZone: string, wallMs: number): number | null {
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

/**
 * Every slot start (ISO UTC, ascending) inside this person's weekly
 * availability, from `from` through the end of their `days`-th local day
 * (today counts as the first). A slot has to fit whole inside a block and
 * start after `from`. `isClosed` is asked about each local calendar date
 * ("YYYY-MM-DD", in the person's own zone) — pass the Organization's
 * holidays through it (`isOrganizationHoliday`).
 *
 * Empty when they haven't set a timezone or any hours yet.
 */
export function availableSlotStarts(
  person: { timezone?: string | null; availability?: AvailabilityBlock[] | null },
  options: { from: Date; days?: number; slotMinutes?: number; isClosed?: (date: string) => boolean },
): string[] {
  const { timezone, availability } = person;
  const { from, days = SCHEDULER_DAYS_AHEAD, slotMinutes = SCHEDULER_SLOT_MINUTES, isClosed } = options;
  if (!timezone || !availability || availability.length === 0 || slotMinutes <= 0) return [];

  const fromMs = from.getTime();
  let todayMs: number;
  try {
    const nowWall = wallClockMs(timezone, fromMs);
    todayMs = nowWall - (nowWall % DAY_MS);
  } catch {
    // A timezone `Intl` rejects: the same as not having set one.
    return [];
  }

  const starts = new Set<number>();
  for (let i = 0; i < days; i++) {
    const dayMs = todayMs + i * DAY_MS;
    const day = new Date(dayMs);
    const weekday = WEEKDAYS[day.getUTCDay()];
    if (isClosed?.(day.toISOString().slice(0, 10))) continue;

    for (const block of availability) {
      if (block.day !== weekday) continue;
      const start = minutesOf(block.start);
      const end = minutesOf(block.end);
      if (start === null || end === null) continue;
      for (let m = start; m + slotMinutes <= end; m += slotMinutes) {
        const utc = zonedToUtcMs(timezone, dayMs + m * 60_000);
        if (utc !== null && utc > fromMs) starts.add(utc);
      }
    }
  }
  return [...starts].sort((a, b) => a - b).map((ms) => new Date(ms).toISOString());
}
