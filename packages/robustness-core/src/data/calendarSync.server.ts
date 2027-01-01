import { CALENDAR_STALE_MS, type CalendarCredentials, type CalendarProvider } from "./calendarAvailability";
import { calendarUsable, connectCalendar, dueCalendars, listCalendarBusy, listCalendarConnections, refreshCalendar } from "./calendarConnections.server";
import { getDb } from "./db.server";
import type { MeetingScheduler } from "./organizations.server";
import { SCHEDULER_DEFAULTS, SCHEDULER_LIMITS } from "./schedulerSlots";

const DAY = 86_400_000;

export function calendarSyncEnabled() {
  return process.env.CALENDAR_SYNC_ENABLED === "true" && /^[0-9a-f]{64}$/i.test(process.env.CALENDAR_ENCRYPTION_KEY ?? "");
}

export function calendarPollingEnabled() {
  return calendarSyncEnabled() && process.env.CALENDAR_POLLING_ENABLED === "true" && !!process.env.CALENDAR_TICK_SECRET;
}

async function horizons() {
  // A failed scheduler lookup must not silently shrink existing coverage.
  const db = await getDb();
  const [organizations] = await db.query<[{ schedulers?: MeetingScheduler[] }[]]>("SELECT schedulers FROM organizations");
  const days = new Map<string, number>();
  for (const org of organizations) {
    for (const scheduler of org.schedulers ?? []) {
      const ahead = scheduler.maxDaysAhead ?? SCHEDULER_DEFAULTS.maxDaysAhead;
      if (!Number.isInteger(ahead) || ahead < 1 || ahead > SCHEDULER_LIMITS.maxDaysAhead.max) continue;
      for (const id of scheduler.humanIds) days.set(id, Math.max(days.get(id) ?? 0, ahead));
    }
  }
  return days;
}

function syncOne(humanId: string, connectionId: string, provider: CalendarProvider, days: Map<string, number>, mode: "manual" | "scheduled", deadline?: AbortSignal) {
  const now = Date.now();
  const ahead = days.get(humanId) ?? SCHEDULER_DEFAULTS.maxDaysAhead;
  // schedulerOffer checks one day past the last start. Keep the moving
  // window covered between ticks, up to the stale cutoff.
  const until = new Date(now + (ahead + 1) * DAY + CALENDAR_STALE_MS);
  return refreshCalendar(humanId, connectionId, provider, new Date(now), until, mode, deadline);
}

/** After OAuth approval, keep the connection even if its first read fails.
 * A new row is already due if the request is interrupted before the claim. */
export async function connectAndSyncCalendar(
  humanId: string, provider: CalendarProvider, settings: { timezone: string; calendar_ids: string[] | null },
  credentials: CalendarCredentials,
) {
  if (!calendarSyncEnabled()) throw new Error("Calendar sync is disabled");
  const connectionId = await connectCalendar(humanId, { ...settings, provider: provider.kind }, credentials);
  const synced = await syncCalendarNow(humanId, connectionId, provider).catch(() => false);
  return { connectionId, synced };
}
export async function syncCalendarNow(humanId: string, connectionId: string, provider: CalendarProvider) {
  return syncOne(humanId, connectionId, provider, await horizons(), "manual");
}

/** Check only a Guide who could take this booking. Never replace the full
 * snapshot with just one slot. The same lease, cooldown and backoff as a
 * manual refresh apply; the final database read is required even on failure. */
export async function calendarFreeForBooking(
  humanId: string, from: Date, until: Date, provider: CalendarProvider, deadline: AbortSignal,
) {
  if (calendarSyncEnabled() && !deadline.aborted) {
    const connections = (await listCalendarConnections(humanId)).filter(c => c.provider === provider.kind);
    if (connections.length) {
      const days = await horizons();
      for (const connection of connections) {
        if (deadline.aborted) break;
        try {
          await syncOne(humanId, connection._id, provider, days, "manual", deadline);
        } catch {
          // A failed refresh can still leave a usable snapshot, or the owner disconnected.
        }
      }
    }
  }
  const calendar = (await listCalendarBusy([humanId], from, until)).get(humanId);
  return calendarUsable(calendar) && !calendar?.busy.length;
}

/** Process a bounded batch serially. Another machine may have claimed an
 * item after the query; only the conditional lease write grants permission. */
export async function syncDueCalendars(provider: CalendarProvider) {
  const counts = { synced: 0, failed: 0, skipped: 0 };
  const due = await dueCalendars(provider.kind);
  if (!due.length) return counts;
  const days = await horizons();
  const deadline = Date.now() + 30_000;
  for (const { humanId, connectionId } of due) {
    if (Date.now() >= deadline) break;
    try {
      const synced = await syncOne(humanId, connectionId, provider, days, "scheduled");
      if (synced) counts.synced++;
      else counts.skipped++;
    } catch {
      counts.failed++;
    }
  }
  return counts;
}
