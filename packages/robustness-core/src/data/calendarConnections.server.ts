import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { RecordId } from "surrealdb";
import { getDb } from "./db.server";
import { newRecordId } from "./generic.server";
import { calendarWindow, normalizeBusy, type BusyInterval, type CalendarCredentials, type CalendarProvider } from "./calendarAvailability";

const TABLE = "calendar_connections";
const fields = "id, provider, calendar_ids, timezone, status, last_attempt_at, last_synced_at, last_error";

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
  const { accessToken, refreshToken, expiresAt } = credentials;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(aad);
  const data = Buffer.concat([cipher.update(JSON.stringify({ accessToken, refreshToken, expiresAt })), cipher.final()]);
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
      last_error: null, snapshot: null,
    },
  });
  if (result.length !== 1) throw new Error("Calendar connection not created");
  return id;
}

export async function listCalendarConnections(humanId: string): Promise<CalendarConnection[]> {
  const connections = await rows<Row>(`SELECT ${fields} FROM ${TABLE} WHERE human_id = $humanId`, { humanId });
  return connections.map(({ id, ...connection }) => ({ _id: String(id.id), ...connection }));
}

/** Local removal only. Provider-side revocation belongs to the OAuth adapter. */
export async function disconnectCalendar(humanId: string, connectionId: string) {
  const deleted = await rows("DELETE $id WHERE human_id = $humanId RETURN BEFORE", {
    humanId, id: new RecordId(TABLE, connectionId),
  });
  return deleted.length === 1;
}

/** One explicit read. The caller supplies a trusted server adapter, never a client callback.
 * Compare revisions so a late read cannot replace another refresh or undo a disconnect. */
export async function refreshCalendar(humanId: string, connectionId: string, provider: CalendarProvider, from: Date, until: Date) {
  const window = calendarWindow(from, until);
  const target = { id: new RecordId(TABLE, connectionId), humanId };
  const [connection] = await rows<Settings & { revision: number; credential: string }>(
    `SELECT provider, timezone, calendar_ids, revision, credential FROM $id WHERE human_id = $humanId`, target,
  );
  if (!connection || connection.provider !== provider.kind) throw new Error("Calendar connection not found");
  const last_attempt_at = new Date().toISOString();
  let failure: "credential" | "read" = "credential";
  let snapshot: Snapshot | undefined;
  try {
    const credentials = open(connection.credential, context(humanId, connectionId, connection.provider));
    failure = "read";
    const result = await provider.readBusy({ ...window, credentials, timezone: connection.timezone, calendarIds: connection.calendar_ids });
    snapshot = { ...window, busy: normalizeBusy(result, window) };
  } catch {
    // Provider errors can contain private data. Keep the last successful snapshot intact.
  }
  const patch = snapshot
    ? { status: "connected", last_synced_at: new Date().toISOString(), last_error: null, snapshot }
    : { status: "error", last_error: failure };
  const updated = await rows("UPDATE $id MERGE $patch WHERE human_id = $humanId AND revision = $revision RETURN id", {
    ...target, revision: connection.revision, patch: { ...patch, revision: connection.revision + 1, last_attempt_at },
  });
  if (!updated.length) throw new Error("Calendar connection changed during refresh");
  if (!snapshot) throw new Error(`Calendar ${failure} failed`);
}

/** Missing map entry: no calendar connected. A connected account with unknown
 * coverage is distinct from a successful read with no conflicts. */
export async function listCalendarBusy(humanIds: string[], from: Date, until: Date) {
  const window = calendarWindow(from, until);
  const result = new Map<string, { busy: BusyInterval[]; complete: boolean; oldestSync: string | null; hasError: boolean }>();
  if (!humanIds.length) return result;
  const connections = await rows<Pick<Row, "status" | "last_synced_at"> & { human_id: string; snapshot: Snapshot | null }>(
    `SELECT human_id, status, last_synced_at, snapshot FROM ${TABLE} WHERE human_id IN $humanIds`, { humanIds },
  );
  for (const { human_id, status, last_synced_at, snapshot } of connections) {
    const entry = result.get(human_id) ?? { busy: [] as BusyInterval[], complete: true, oldestSync: null, hasError: false };
    entry.hasError ||= status === "error";
    entry.complete &&= !!snapshot && !!last_synced_at && snapshot.start <= window.start && snapshot.end >= window.end;
    if (snapshot) entry.busy.push(...snapshot.busy);
    if (last_synced_at && (!entry.oldestSync || last_synced_at < entry.oldestSync)) entry.oldestSync = last_synced_at;
    result.set(human_id, entry);
  }
  for (const entry of result.values()) entry.busy = normalizeBusy(entry.busy, window);
  return result;
}
