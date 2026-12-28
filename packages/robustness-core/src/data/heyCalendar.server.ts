import { CalendarRetryError, normalizeBusy, type BusyInterval, type CalendarProvider } from "robustness-core/data/calendarAvailability";
import { zonedToUtcMs } from "robustness-core/data/schedulerSlots";
const DAY = 86_400_000;
export class ProbeError extends Error {}

function check(condition: unknown): asserts condition {
  if (!condition) throw new ProbeError("Unexpected or incomplete HEY calendar data. No availability returned.");
}

function object(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function instant(value: unknown): number {
  check(typeof value === "string" && /T.*(Z|[+-]\d\d:\d\d)$/.test(value));
  const ms = Date.parse(value);
  check(Number.isFinite(ms));
  return ms;
}

const iso = (ms: number) => new Date(ms).toISOString();

// HEY represents the last second of a whole day as inclusive.
function dayEnd(value: unknown) {
  const ms = instant(value);
  return new Date(ms).getUTCSeconds() === 59 ? Math.floor(ms / 1000) * 1000 + 1000 : ms;
}

export function probeRange(from: string, until: string) {
  const start = Date.parse(from);
  const end = Date.parse(until);
  const validDate = (s: string, ms: number) => Number.isFinite(ms) && iso(ms).slice(0, 10) === s;
  if (!validDate(from, start) || !validDate(until, end) || end <= start || end - start > 31 * DAY) {
    throw new ProbeError("Supply UTC dates YYYY-MM-DD, 1–31 days apart (end exclusive).");
  }
  return { start, end };
}

// A failed week read is never availability. Compare only the calendar list status,
// never its contents, and report allowlisted OAuth errors rather than raw responses.
async function calendarAuthError(response: Response, token: string, week: number) {
  const challenge = response.headers.get("www-authenticate") ?? "";
  const body: unknown = await response.json().catch(() => null);
  const error = body && typeof body === "object" && "error" in body ? body.error : null;
  const reason = ["invalid_token", "insufficient_scope", "invalid_request", "invalid_target"].find(
    (value) => error === value || challenge.includes(`error="${value}"`),
  );
  const details = [`week ${week}: HTTP ${response.status}`];
  if (reason) details.push(reason);
  if (week === 1 && !reason) {
    const list = await fetch("https://app.hey.com/calendars.json", {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error", signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    details.push(list ? `calendar list: HTTP ${list.status}` : "calendar list: unavailable");
    await list?.body?.cancel().catch(() => {});
  }
  const id = response.headers.get("x-request-id");
  if (id && /^[0-9a-f-]{32,36}$/i.test(id)) details.push(`HEY request ID: ${id}`);
  return new ProbeError(`HEY calendar read failed (${details.join("; ")}).`);
}

export async function heyBusy(from: string, until: string, token: string) {
  const { start, end } = probeRange(from, until);
  if (!token.trim()) throw new ProbeError("Provide a HEY access token via HEY_TOKEN.");

  return directHeyProbe.readBusy({ start, end, credentials: { accessToken: token }, calendarIds: null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
}

// Historical direct-API probe only. Self-registered clients must use the MCP provider.
export const directHeyProbe: CalendarProvider = { kind: "hey", readBusy: readHeyWeeks };

async function readHeyWeeks({ start, end, timezone, credentials, calendarIds, signal }: Parameters<CalendarProvider["readBusy"]>[0]) {
  const token = credentials.accessToken;
  async function get(path: string) {
    const timeout = AbortSignal.timeout(15_000);
    const response = await fetch(`https://app.hey.com${path}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error", signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    const retry = response.headers.get("retry-after");
    if (retry && (response.status === 429 || response.status === 503)) {
      const at = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
      if (Number.isFinite(new Date(at).getTime())) throw new CalendarRetryError(at);
    }
    return response;
  }
  // Periods reflect HEY's visibility settings. Never toggle them to recover
  // a hidden calendar or silently treat its absence as free time.
  if (calendarIds) {
    const response = await get("/calendars.json");
    check(response.status === 200);
    const selected = object(await response.json()).selected_calendar_ids;
    check(Array.isArray(selected) && calendarIds.length > 0);
    const visible = new Set(selected.map(String));
    check(calendarIds.every(id => visible.has(id)));
  }
  const busy = busyCollector(start, end, timezone);
  // Probe inside each HEY-local week, independent of its first weekday and UTC offset.
  let date = iso(start - DAY).slice(0, 10);
  let covered = start;
  for (let i = 0; covered < end; i++) {
    check(i < Math.ceil((end - start) / (7 * DAY)) + 2);
    const response = await get(`/calendar/weeks/${date}.json`);
    if (!signal && (response.status === 401 || response.status === 403)) throw await calendarAuthError(response, token, i + 1);
    if (response.status !== 200) throw new ProbeError(`HEY calendar read failed (HTTP ${response.status}).`);
    const week = object(await response.json());
    const first = instant(week.starts_at);
    const next = dayEnd(week.ends_at);
    check(week.kind === "week" && first <= covered && next > first && next - first <= 8 * DAY);
    check(i === 0 ? next >= start - DAY : first === covered && next > covered);
    covered = next;
    date = iso(next + DAY).slice(0, 10);

    // Empty periods may omit recordings. Ignore todos, journal entries, habits, etc.
    if (week.recordings === undefined) continue;
    for (const rows of Object.values(object(week.recordings))) {
      check(Array.isArray(rows));
      for (const row of rows) {
        const event = object(row);
        check(typeof event.type === "string");
        if (event.type !== "Calendar::Event" && event.type !== "CalendarEvent") continue;
        if (calendarIds) {
          const id = object(event.calendar).id;
          check(typeof id === "string" || Number.isSafeInteger(id));
          if (!calendarIds.includes(String(id))) continue;
        }
        busy.add(event);
      }
    }
  }
  return busy.result();
}

// HEY encodes all-day dates as UTC labels, including the last displayed day.
// Resolve each midnight separately in the person's zone, not the server's.
function localMidnight(date: number, timezone: string) {
  const midnight = zonedToUtcMs(timezone, Math.floor(date / DAY) * DAY);
  check(midnight !== null);
  return midnight;
}

export function busyCollector(start: number, end: number, timezone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const intervals: BusyInterval[] = [];
  function add(row: unknown) {
    const event = object(row);
    check(event.type === "Calendar::Event" || event.type === "CalendarEvent");
    if (event.attendance_status === "declined") return false;
    let a = instant(event.starts_at);
    let b = instant(event.ends_at);
    if (event.all_day === true) {
      if (a % DAY === 0 && b >= a && (b % DAY === 0 || dayEnd(event.ends_at) % DAY === 0)) {
        a = localMidnight(a, timezone);
        b = localMidnight(b + DAY, timezone);
      } else {
        b = dayEnd(event.ends_at);
      }
    }
    check(b > a);
    if (a >= end || b <= start) return false;
    intervals.push({ startsAt: iso(a), endsAt: iso(b) });
    return true;
  }

  return { add, result: () => normalizeBusy(intervals, { start, end }) };
}
