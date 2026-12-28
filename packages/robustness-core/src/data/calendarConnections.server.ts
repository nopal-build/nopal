import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { RecordId } from "surrealdb";
import { getDb } from "./db.server";
import { newRecordId } from "./generic.server";
import { CALENDAR_STALE_MS, CALENDAR_SYNC_MINUTES, CalendarRetryError, calendarWindow, normalizeBusy, type BusyInterval, type CalendarCredentials, type CalendarProvider } from "./calendarAvailability";

const TABLE = "calendar_connections";
const fields = "id, provider, calendar_ids, timezone, status, last_attempt_at, last_synced_at, last_error, next_sync_at, failures";
const minute = 60_000;
const unleased = `(lease_until ?? '') <= $now`;

type Settings = {
  provider: CalendarProvider["kind"];
  /** null follows all visible calendars; otherwise every selected ID must be available. */
  calendar_ids: string[] | null;
  timezone: string;
};
export type CalendarConnection = Settings & {
  _id: string;
  status: "pending" | "connected" | "error";
  last_attempt_at: string | null;
  last_synced_at: string | null;
  last_error: "credential" | "read" | null;
  next_sync_at: string;
  failures: number;
};
type Row = Omit<CalendarConnection, "_id"> & { id: RecordId };
type Snapshot = { start: number; end: number; busy: BusyInterval[] };

// Keep private bind parameters out of generic.server's request-perf traces.
// Never return an empty availability set for a failed read.
async function rows<T>(sql: string, params: Record<string, unknown>): Promise<T[]> {
  const db = await getDb();
  const [result] = await db.query<[T[]]>(sql, params);
  if (!Array.isArray(result)) throw new Error("Calendar database operation failed");
  return result;
}

function key() {
  const hex = process.env.CALENDAR_ENCRYPTION_KEY;
  if (!hex || !/^[a-f0-9]{64}$/i.test(hex)) throw new Error("Set CALENDAR_ENCRYPTION_KEY to 32 random bytes encoded as hex");
  return Buffer.from(hex, "hex");
}

// Bind the envelope to its owner, connection and provider. A copied ciphertext
// must never authorize a different connection, even within the same account.
function context(humanId: string, id: string, provider: string) {
  return Buffer.from(JSON.stringify(["calendar-v1", humanId, id, provider]));
}
function seal(credentials: CalendarCredentials, aad: Buffer) {
  if (!credentials.accessToken?.trim()) throw new Error("Missing calendar access token");
  const { accessToken, refreshToken, expiresAt, clientId, installId } = credentials;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(JSON.stringify({ accessToken, refreshToken, expiresAt, clientId, installId })), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString("base64");
}
function open(envelope: string, aad: Buffer): CalendarCredentials {
  const bytes = Buffer.from(envelope, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), bytes.subarray(0, 12));
  cipher.setAAD(aad);
  cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8"));
}

export async function connectCalendar(humanId: string, settings: Settings, credentials: CalendarCredentials) {
  if (!humanId.trim() || !settings.timezone) throw new Error("Missing calendar owner or timezone");
  const timezone = new Intl.DateTimeFormat("en", { timeZone: settings.timezone }).resolvedOptions().timeZone;
  const { provider, calendar_ids } = settings;
  if (calendar_ids !== null && (!calendar_ids.length || calendar_ids.some(id => !id.trim()))) {
    throw new Error("Select at least one calendar");
  }
  const id = newRecordId();
  const credential = seal(credentials, context(humanId, id, provider));
  const result = await rows("CREATE $id CONTENT $data RETURN id", {
    id: new RecordId(TABLE, id),
    data: {
      human_id: humanId, provider, timezone, calendar_ids: calendar_ids && [...new Set(calendar_ids)],
      credential, revision: 0, status: "pending", last_attempt_at: null, last_synced_at: null,
      last_error: null, snapshot: null, next_sync_at: new Date().toISOString(), failures: 0,
    },
  });
  if (result.length !== 1) throw new Error("Calendar connection not created");
  return id;
}

export async function listCalendarConnections(humanId: string): Promise<CalendarConnection[]> {
  const connections = await rows<Row>(`SELECT ${fields} FROM ${TABLE} WHERE human_id = $humanId`, { humanId });
  return connections.map(({ id, ...connection }) => ({ _id: String(id.id), ...connection }));
}

export async function disconnectCalendar(humanId: string, connectionId: string) {
  return (await removeCalendar(humanId, connectionId)).disconnected;
}

/** Local removal must succeed even when HEY or the encryption key is unavailable. */
export async function removeCalendar(humanId: string, connectionId: string, provider?: CalendarProvider) {
  const [deleted] = await rows<{ provider: string; credential: string }>(
    "DELETE $id WHERE human_id = $humanId AND ($kind = null OR provider = $kind) RETURN BEFORE",
    { humanId, id: new RecordId(TABLE, connectionId), kind: provider?.kind ?? null },
  );
  if (!deleted) return { disconnected: false, revoked: false };
  let revoked = false;
  if (provider?.revoke) {
    try {
      revoked = await provider.revoke(open(deleted.credential, context(humanId, connectionId, deleted.provider)));
    } catch { /* The owner can still revoke the app in HEY. */ }
  }
  return { disconnected: true, revoked };
}

/** Only the owner's on-demand picker needs names and IDs. Never persist names. */
export async function calendarChoices(humanId: string, connectionId: string, provider: CalendarProvider) {
  const [row] = await rows<Settings & { credential: string; revision: number }>(
    "SELECT credential, calendar_ids, revision FROM $id WHERE human_id = $humanId AND provider = $kind",
    { humanId, id: new RecordId(TABLE, connectionId), kind: provider.kind },
  );
  if (!row || !provider.listCalendars) throw new Error("Calendar unavailable");
  const credentials = open(row.credential, context(humanId, connectionId, provider.kind));
  if (credentials.expiresAt && !(Date.parse(credentials.expiresAt) > Date.now())) throw new Error("Refresh calendar first");
  const calendars = await provider.listCalendars(credentials.accessToken, AbortSignal.timeout(15_000));
  return { calendars, selected: row.calendar_ids, revision: row.revision };
}

/** Invalidate coverage and fence out a late worker in the same write as the selection. */
export async function selectCalendars(humanId: string, connectionId: string, provider: CalendarProvider, ids: string[]) {
  const { calendars, revision } = await calendarChoices(humanId, connectionId, provider);
  const allowed = new Set(calendars.map(c => c.id));
  if (!ids.length || !ids.every(id => allowed.has(id))) throw new Error("Invalid calendar selection");
  const saved = await rows(`UPDATE $id SET calendar_ids = $ids, revision += 1, status = 'pending', snapshot = NONE,
      last_synced_at = null, lease_until = null, next_sync_at = $now
    WHERE human_id = $humanId AND provider = $kind AND revision = $revision RETURN id`, {
    id: new RecordId(TABLE, connectionId), humanId, kind: provider.kind, revision,
    ids: [...new Set(ids)], now: new Date().toISOString(),
  });
  if (!saved.length) throw new Error("Calendar changed during selection");
}

export async function dueCalendars(provider: CalendarProvider["kind"]) {
  const due = await rows<{ id: RecordId; human_id: string }>(
    `SELECT id, human_id, next_sync_at FROM ${TABLE}
     WHERE provider = $provider AND next_sync_at <= $now AND ${unleased}
       AND human_id IN (SELECT VALUE human_id FROM organization_members WHERE role = "Guide")
     ORDER BY next_sync_at LIMIT 20`, { provider, now: new Date().toISOString() },
  );
  return due.map(row => ({ connectionId: String(row.id.id), humanId: row.human_id }));
}

/** Claim and check eligibility in one write. The revision fences off a late
 * completion if another worker reclaimed the lease or the owner disconnected. */
export async function refreshCalendar(
  humanId: string, connectionId: string, provider: CalendarProvider, from: Date, until: Date,
  mode: "scheduled" | "manual" | "explicit" = "explicit",
  deadline?: AbortSignal,
) {
  const window = calendarWindow(from, until);
  const target = { id: new RecordId(TABLE, connectionId), humanId };
  const now = Date.now();
  const eligible = mode === "scheduled" ? "AND next_sync_at <= $now"
    : mode === "manual" ? `AND (last_attempt_at ?? '') <= $cooldown AND (failures = 0 OR next_sync_at <= $now)` : "";
  const [connection] = await rows<Settings & { revision: number; credential: string; failures: number }>(
    `UPDATE $id SET revision += 1, lease_until = $lease, last_attempt_at = $now
     WHERE human_id = $humanId AND provider = $provider AND ${unleased} ${eligible}
     RETURN provider, timezone, calendar_ids, revision, credential, failures`,
    { ...target, provider: provider.kind, now: new Date(now).toISOString(),
      lease: new Date(now + 2 * minute).toISOString(), cooldown: new Date(now - minute).toISOString() },
  );
  if (!connection) {
    if (mode === "explicit") throw new Error("Calendar connection not found or busy");
    return false;
  }
  let failure: "credential" | "read" = "credential";
  let snapshot: Snapshot | undefined;
  let retryAt = 0;
  try {
    const aad = context(humanId, connectionId, connection.provider);
    let credentials = open(connection.credential, aad);
    const timeout = AbortSignal.timeout(minute);
    const signal = deadline ? AbortSignal.any([deadline, timeout]) : timeout;
    if (provider.refresh && credentials.refreshToken && credentials.expiresAt && Date.parse(credentials.expiresAt) <= now + 5 * minute) {
      // Do not start a rotating exchange under the short booking deadline. The worker
      // owns renewal; an interrupted exchange can permanently lose the replacement.
      if (!deadline) {
        credentials = await provider.refresh(credentials, signal);
        // Persist before reading weeks: a failed read must not lose a rotated token.
        // Compare the envelope, not settings revision: a timezone edit can race renewal.
        const saved = await rows("UPDATE $id SET credential = $next WHERE human_id = $humanId AND credential = $prior RETURN id", {
          ...target, prior: connection.credential, next: seal(credentials, aad),
        });
        if (!saved.length) {
          const remaining = await rows("SELECT id FROM $id WHERE human_id = $humanId", target);
          if (!remaining.length) await provider.revoke?.(credentials);
          throw new Error("Calendar changed during renewal");
        }
      }
    }
    if (credentials.expiresAt && !(Date.parse(credentials.expiresAt) > Date.now())) throw new Error("Expired credential");
    failure = "read";
    const result = await provider.readBusy({ ...window, credentials, timezone: connection.timezone,
      calendarIds: connection.calendar_ids, signal });
    snapshot = { ...window, busy: normalizeBusy(result, window) };
  } catch (error) {
    // Never persist a raw provider error or clear the previous snapshot on failure.
    if (error instanceof CalendarRetryError) retryAt = error.retryAt;
  }
  const completed = Date.now();
  const failures = snapshot ? 0 : connection.failures + 1;
  const delay = snapshot ? CALENDAR_SYNC_MINUTES : Math.min(60, 2 ** (failures - 1));
  const next_sync_at = new Date(Math.max(completed + delay * minute, retryAt)).toISOString();
  const patch = snapshot
    ? { status: "connected", last_synced_at: new Date(completed).toISOString(), last_error: null, snapshot }
    : { status: "error", last_error: failure };
  const updated = await rows("UPDATE $id MERGE $patch WHERE human_id = $humanId AND revision = $revision RETURN id", {
    ...target, revision: connection.revision, patch: { ...patch, failures, next_sync_at, lease_until: null },
  });
  if (!updated.length) throw new Error("Calendar connection changed during refresh");
  if (!snapshot) throw new Error(`Calendar ${failure} failed`);
  return true;
}

export type CalendarBusy = {
  busy: BusyInterval[];
  complete: boolean;
  oldestSync: string | null;
  hasError: boolean;
  stale: boolean;
};

/** A temporary provider error doesn't invalidate a complete, still-fresh snapshot. */
export function calendarUsable(calendar: CalendarBusy | undefined) {
  return !calendar || (calendar.complete && !calendar.stale);
}

/** Missing map entry: no calendar connected. A connected account with unknown
 * coverage is distinct from a successful read with no conflicts. */
export async function listCalendarBusy(humanIds: string[], from: Date, until: Date) {
  const window = calendarWindow(from, until);
  const result = new Map<string, CalendarBusy>();
  if (!humanIds.length) return result;
  const connections = await rows<Pick<Row, "status" | "last_synced_at"> & { human_id: string; snapshot: Snapshot | null }>(
    `SELECT human_id, status, last_synced_at, snapshot FROM ${TABLE} WHERE human_id IN $humanIds`, { humanIds },
  );
  const cutoff = Date.now() - CALENDAR_STALE_MS;
  for (const { human_id, status, last_synced_at, snapshot } of connections) {
    const entry = result.get(human_id) ?? { busy: [] as BusyInterval[], complete: true, oldestSync: null, hasError: false, stale: false };
    entry.stale ||= !last_synced_at || !(Date.parse(last_synced_at) > cutoff);
    entry.hasError ||= status === "error";
    entry.complete &&= !!snapshot && !!last_synced_at && snapshot.start <= window.start && snapshot.end >= window.end;
    if (snapshot) entry.busy.push(...snapshot.busy);
    if (last_synced_at && (!entry.oldestSync || last_synced_at < entry.oldestSync)) entry.oldestSync = last_synced_at;
    result.set(human_id, entry);
  }
  for (const entry of result.values()) entry.busy = normalizeBusy(entry.busy, window);
  return result;
}
