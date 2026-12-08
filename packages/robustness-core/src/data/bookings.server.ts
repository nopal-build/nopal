/**
 * Meetings booked through a meeting scheduler (2026-12-04): who is
 * meeting, when, for how long, and (optionally) the project it is about.
 * A scheduler's page reads this to take booked times off what it offers
 * (`listBusy`, into `schedulerSlots.ts`'s `availableSlots`); the Org page
 * and a project's page read what is coming up.
 *
 * A person can't be in two meetings at once: the rule against a double
 * booking. The data holds it, not a check in a route. `createBooking`
 * looks for an overlapping meeting and writes the new one in a single
 * transaction that also writes the booked person's row in
 * `booking_locks`. Two bookings of the same person in the same moment
 * both write that row, so SurrealDB commits one and refuses the other,
 * which then looks again and finds the time taken. `scheduler-walk.ts`
 * (fruits) proves it against a real database.
 *
 * The lock row is the rule; don't take it out as dead weight. The check
 * alone, in a transaction, is not enough: two transactions each read "no
 * meeting there" and both commit, since neither wrote anything the other
 * read. Measured on 2026-12-04 (SurrealDB 3.3.0, surrealkv), 20 bookings
 * of one time at once, 40 rounds: without the lock write, 23 rounds made
 * two or more meetings; with it, every round made exactly one.
 *
 * The rule covers the person being booked (`guide_id`), counting every
 * meeting they are in, the ones they booked with someone else included.
 * It doesn't stop the person doing the booking from overlapping
 * themselves: that is theirs to decide.
 *
 * Cancelling keeps the row (`status`), so there is a record of it; a
 * cancelled meeting no longer takes up its time.
 *
 * Whether a time is one the scheduler offers at all (inside someone's
 * hours, past the minimum notice) is not this module's question: the
 * route asks `availableSlots` before it books.
 */

import { RecordId } from "surrealdb";
import { defineTable, newRecordId, query } from "./generic.server";

const TABLE = "bookings";
const LOCKS = "booking_locks";

/** Which kind of scheduler it was booked through: `public`, by someone
 * new who gave a name and an email; `private`, by someone signed in. */
export type BookingKind = "public" | "private";

export type Booking = {
  _id: string;
  organization_id: string;
  scheduler_id: string;
  /** The scheduler's name and kind on the day, so the meeting still
   * reads right after the scheduler is renamed, changed or deleted. */
  scheduler_name: string;
  kind: BookingKind;
  /** The person whose open time this takes. */
  guide_id: string;
  /** The person who made the booking. */
  booked_by_id: string;
  /** Everyone in the meeting, the two above included. */
  attendee_ids: string[];
  /** ISO UTC instants. */
  starts_at: string;
  ends_at: string;
  minutes: number;
  /** The project (its `vault_folders` id) the meeting is about, if any. */
  project_id: string | null;
  /** Where or how to join, as the scheduler said on the day. */
  location: string | null;
  /** The IANA timezone the person booking was choosing times in. */
  booker_timezone: string | null;
  status: "scheduled" | "cancelled";
  cancelled_at: string | null;
  cancelled_by_id: string | null;
  created_at: string;
};

let tablesEnsured = false;
async function ensureTables(): Promise<void> {
  if (tablesEnsured) return;
  await defineTable(TABLE);
  await defineTable(LOCKS);
  tablesEnsured = true;
}

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function formatBooking(raw: Record<string, unknown>): Booking {
  const id = raw.id as { id?: unknown } | undefined;
  return {
    _id: String(id?.id ?? ""),
    organization_id: String(raw.organization_id),
    scheduler_id: String(raw.scheduler_id),
    scheduler_name: String(raw.scheduler_name ?? ""),
    kind: raw.kind === "public" ? "public" : "private",
    guide_id: String(raw.guide_id),
    booked_by_id: String(raw.booked_by_id),
    attendee_ids: Array.isArray(raw.attendee_ids) ? raw.attendee_ids.map(String) : [],
    starts_at: String(raw.starts_at),
    ends_at: String(raw.ends_at),
    minutes: Number(raw.minutes),
    project_id: text(raw.project_id),
    location: text(raw.location),
    booker_timezone: text(raw.booker_timezone),
    status: raw.status === "cancelled" ? "cancelled" : "scheduled",
    cancelled_at: text(raw.cancelled_at),
    cancelled_by_id: text(raw.cancelled_by_id),
    created_at: String(raw.created_at),
  };
}

/** A read's rows. Throws when the read failed: `query` answers a failed
 * read with an empty list, and "no meetings" would offer a booked time
 * again. */
function rowsOf(result: unknown, what: string): Record<string, unknown>[] {
  const rows = (result as unknown[] | undefined)?.[0];
  if (!Array.isArray(rows)) throw new Error(`bookings: ${what} failed`);
  return rows as Record<string, unknown>[];
}

// A meeting that ends when another starts doesn't overlap it.
const OVERLAPS = `status = "scheduled" AND starts_at < $ends AND ends_at > $starts`;

export async function getBooking(id: string): Promise<Booking | null> {
  await ensureTables();
  const result = await query(`SELECT * FROM $id`, { id: new RecordId(TABLE, id) });
  const row = rowsOf(result, "the read")[0];
  return row ? formatBooking(row) : null;
}

/** Whether this person is already in a meeting that overlaps the time. */
async function isTaken(humanId: string, starts: string, ends: string): Promise<boolean> {
  const result = await query(`SELECT VALUE id FROM ${TABLE} WHERE ${OVERLAPS} AND attendee_ids CONTAINS $humanId LIMIT 1`, {
    humanId,
    starts,
    ends,
  });
  return rowsOf(result, "the overlap check").length > 0;
}

export type NewBooking = {
  organizationId: string;
  schedulerId: string;
  schedulerName: string;
  kind: BookingKind;
  guideId: string;
  bookedById: string;
  startsAt: Date;
  minutes: number;
  projectId?: string | null;
  location?: string | null;
  bookerTimezone?: string | null;
};

export type BookingResult = { ok: true; booking: Booking } | { ok: false; reason: "taken" | "failed" };

/**
 * Books a meeting. `taken` when the person being booked is already in a
 * meeting that overlaps it.
 *
 * It looks first, so the ordinary refusal is a plain answer. The look is
 * a courtesy, not the rule: two people booking the same time in the same
 * moment both pass it, and the transaction is what lets only one through
 * (see the note at the top). `query` logs the other as a failed query,
 * reconnects and sends it again, and the second try is refused by the
 * check inside the transaction; rare, and correct. So the answer isn't
 * read from the write: the meeting is looked up by the id made here.
 */
export async function createBooking(input: NewBooking): Promise<BookingResult> {
  await ensureTables();
  const startMs = input.startsAt.getTime();
  if (Number.isNaN(startMs) || !(input.minutes > 0)) return { ok: false, reason: "failed" };
  const starts = new Date(startMs).toISOString();
  const ends = new Date(startMs + input.minutes * 60_000).toISOString();

  if (await isTaken(input.guideId, starts, ends)) return { ok: false, reason: "taken" };

  const id = newRecordId();
  const row: Omit<Booking, "_id"> = {
    organization_id: input.organizationId,
    scheduler_id: input.schedulerId,
    scheduler_name: input.schedulerName,
    kind: input.kind,
    guide_id: input.guideId,
    booked_by_id: input.bookedById,
    attendee_ids: [...new Set([input.guideId, input.bookedById])],
    starts_at: starts,
    ends_at: ends,
    minutes: input.minutes,
    project_id: input.projectId || null,
    location: input.location?.trim() || null,
    booker_timezone: input.bookerTimezone || null,
    status: "scheduled",
    cancelled_at: null,
    cancelled_by_id: null,
    created_at: new Date().toISOString(),
  };
  await query(
    `BEGIN TRANSACTION;
     UPSERT $lock SET touched_at = time::now();
     LET $clash = (SELECT VALUE id FROM ${TABLE} WHERE ${OVERLAPS} AND attendee_ids CONTAINS $humanId LIMIT 1);
     IF array::len($clash) > 0 { THROW "bookings: that time is taken" };
     CREATE $id CONTENT $row;
     COMMIT TRANSACTION;`,
    { lock: new RecordId(LOCKS, input.guideId), id: new RecordId(TABLE, id), humanId: input.guideId, starts, ends, row },
  );

  const made = await getBooking(id);
  if (made) return { ok: true, booking: made };
  return { ok: false, reason: (await isTaken(input.guideId, starts, ends)) ? "taken" : "failed" };
}

/** Cancels a meeting that is still scheduled, freeing its time. The
 * meeting as cancelled, or `null` when there was nothing to cancel (no
 * such meeting, or it was cancelled already), so a second press doesn't
 * send a second round of emails. */
export async function cancelBooking(id: string, cancelledById: string): Promise<Booking | null> {
  await ensureTables();
  const result = await query(
    `UPDATE $id SET status = "cancelled", cancelled_at = $now, cancelled_by_id = $by WHERE status = "scheduled" RETURN AFTER`,
    { id: new RecordId(TABLE, id), now: new Date().toISOString(), by: cancelledById },
  );
  const row = rowsOf(result, "the cancel")[0];
  return row ? formatBooking(row) : null;
}

export type BusyTime = { startsAt: string; endsAt: string };

/** For each of these people, the scheduled meetings they are in that
 * touch the window: the times a scheduler's page must not offer. Someone
 * with none is absent from the map. */
export async function listBusy(humanIds: string[], from: Date, to: Date): Promise<Map<string, BusyTime[]>> {
  const busy = new Map<string, BusyTime[]>();
  if (humanIds.length === 0) return busy;
  await ensureTables();
  const result = await query(
    `SELECT attendee_ids, starts_at, ends_at FROM ${TABLE} WHERE ${OVERLAPS} AND attendee_ids CONTAINSANY $humanIds ORDER BY starts_at ASC`,
    { humanIds, starts: from.toISOString(), ends: to.toISOString() },
  );
  const asked = new Set(humanIds);
  for (const row of rowsOf(result, "the busy read")) {
    const time = { startsAt: String(row.starts_at), endsAt: String(row.ends_at) };
    for (const id of Array.isArray(row.attendee_ids) ? row.attendee_ids.map(String) : []) {
      if (!asked.has(id)) continue;
      const list = busy.get(id);
      if (list) list.push(time);
      else busy.set(id, [time]);
    }
  }
  return busy;
}

/** The cancelled meetings one person booked that would have started after
 * `from`, the most recently cancelled first: what they might want to book
 * again. A meeting that was moved is among them (moving one cancels it);
 * telling those apart is the caller's (`meetings.server.ts`). */
export async function listCancelledBookings(scope: { organizationId: string; bookedById: string; from: Date }): Promise<Booking[]> {
  await ensureTables();
  const result = await query(
    `SELECT * FROM ${TABLE} WHERE status = "cancelled" AND organization_id = $organizationId AND booked_by_id = $bookedById AND starts_at > $from
     ORDER BY cancelled_at DESC`,
    { organizationId: scope.organizationId, bookedById: scope.bookedById, from: scope.from.toISOString() },
  );
  return rowsOf(result, "the cancelled read").map(formatBooking);
}

/** Scheduled meetings that haven't ended by `from`, soonest first: an
 * Organization's, or one of its projects' when `projectId` is given. */
export async function listUpcomingBookings(scope: { organizationId: string; projectId?: string; from: Date }): Promise<Booking[]> {
  await ensureTables();
  const result = await query(
    `SELECT * FROM ${TABLE} WHERE status = "scheduled" AND organization_id = $organizationId AND ends_at > $from
     ${scope.projectId ? "AND project_id = $projectId" : ""} ORDER BY starts_at ASC`,
    { organizationId: scope.organizationId, projectId: scope.projectId ?? null, from: scope.from.toISOString() },
  );
  return rowsOf(result, "the upcoming read").map(formatBooking);
}
