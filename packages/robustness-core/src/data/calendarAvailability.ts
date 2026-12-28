export type BusyInterval = { startsAt: string; endsAt: string };
export type CalendarWindow = { start: number; end: number };
export type CalendarCredentials = {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: string;
  clientId?: string;
  installId?: string;
};
export type CalendarChoice = { id: string; name: string; ownerEmail?: string };
export type CalendarProvider = {
  kind: "hey";
  refresh?: (credentials: CalendarCredentials, signal?: AbortSignal) => Promise<CalendarCredentials>;
  revoke?: (credentials: CalendarCredentials) => Promise<boolean>;
  listCalendars?: (accessToken: string, signal?: AbortSignal) => Promise<CalendarChoice[]>;
  /** Return the whole half-open window or throw. Never return a partial result. */
  readBusy(input: CalendarWindow & {
    timezone: string;
    calendarIds: readonly string[] | null;
    credentials: CalendarCredentials;
    signal?: AbortSignal;
  }): Promise<BusyInterval[]>;
};

export const CALENDAR_SYNC_MINUTES = 5;
export const CALENDAR_STALE_MS = 30 * 60_000;

export class CalendarRetryError extends Error {
  retryAt: number;
  constructor(retryAt: number) {
    super("Provider requested a later retry");
    this.retryAt = retryAt;
  }
}

export function calendarWindow(from: Date, until: Date): CalendarWindow {
  const start = from.getTime();
  const end = until.getTime();
  // A scheduler can look ahead 365 days, plus room for a final meeting.
  if (!(end > start && end - start <= 367 * 86_400_000)) throw new Error("Invalid calendar window");
  return { start, end };
}

/** Validate, clip and union at the storage boundary. Rebuild each object so
 * even a provider returning extra fields cannot persist event details. */
export function normalizeBusy(rows: BusyInterval[], { start, end }: CalendarWindow): BusyInterval[] {
  if (!Array.isArray(rows)) throw new Error("Invalid calendar data");
  const spans: [number, number][] = [];
  for (const { startsAt, endsAt } of rows) {
    const a = Date.parse(startsAt);
    const b = Date.parse(endsAt);
    if (!(a < b) || !explicitZone(startsAt) || !explicitZone(endsAt)) throw new Error("Invalid calendar interval");
    if (a < end && b > start) spans.push([Math.max(start, a), Math.min(end, b)]);
  }
  const merged: [number, number][] = [];
  for (const span of spans.sort(([a], [b]) => a - b)) {
    const last = merged.at(-1);
    if (last && span[0] <= last[1]) last[1] = Math.max(last[1], span[1]);
    else merged.push(span);
  }
  return merged.map(([a, b]) => ({ startsAt: new Date(a).toISOString(), endsAt: new Date(b).toISOString() }));
}

function explicitZone(value: string) {
  return typeof value === "string" && /T.*(Z|[+-]\d\d:\d\d)$/.test(value);
}
