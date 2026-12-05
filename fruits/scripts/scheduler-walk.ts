// Holds the gates on booked meetings that a test without a database can't
// (`bookings.server.ts`, 2026-12-04): a person can't be booked twice for
// the same time, however close together two bookings are made; a
// cancelled meeting gives its time back; and a booked time comes off what
// a scheduler offers.
//
// It books a person who doesn't exist ("walk_scheduler_guide"), so nobody
// real is touched, and deletes every row it made when it is done (and
// before it starts, in case an earlier run was stopped half way).
//
// Local only: it refuses a database that is not on this machine.
//
// From fruits/, with the dev stack up:
//   source ../.env; unset SESSION_SECRET
//   DATABASE_USERNAME=root DATABASE_PASSWORD=root npx vite-node scripts/scheduler-walk.ts
//
// The refusals are logged by the database helper as failed queries
// ("Failed to get data: ... that time is taken", or a transaction
// conflict). That is the rule working, not the walk failing: read the
// numbered lines and the last one.
import { cancelBooking, createBooking, getBooking, listBusy, listUpcomingBookings, type NewBooking } from "robustness-core/data/bookings.server";
import { query } from "robustness-core/data/generic.server";
import { availableSlots } from "robustness-core/data/schedulerSlots";

const GUIDE = "walk_scheduler_guide";
const OTHER_GUIDE = "walk_scheduler_guide_two";
const ORG = "walk_scheduler_org";
const DAY_MS = 24 * 60 * 60 * 1000;

// Next Monday at 17:00 UTC (10:00 in Phoenix), always ahead of now.
const now = new Date();
const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + ((8 - now.getUTCDay()) % 7 || 7), 17));
const at = (minutes: number) => new Date(monday.getTime() + minutes * 60_000);

const booking = (who: string, startsAt: Date, minutes: number, guideId = GUIDE): NewBooking => ({
  organizationId: ORG,
  schedulerId: "walk_scheduler",
  schedulerName: "Scheduler walk",
  kind: "private",
  guideId,
  bookedById: who,
  startsAt,
  minutes,
});

async function removeWalkRows(): Promise<void> {
  await query(`DELETE bookings WHERE organization_id = $org`, { org: ORG });
  await query(`DELETE booking_locks:${GUIDE}; DELETE booking_locks:${OTHER_GUIDE};`);
}

async function walk(): Promise<number> {
  const lines: string[] = [];
  let failures = 0;
  const check = (label: string, ok: boolean, note = "") => {
    if (!ok) failures++;
    lines.push(`${ok ? "ok  " : "FAIL"} ${lines.length + 1}. ${label}${note ? ` (${note})` : ""}`);
  };
  const scheduled = async () => (await listUpcomingBookings({ organizationId: ORG, from: now })).filter((b) => b.guide_id === GUIDE);

  // One meeting, and the plain refusals around it.
  const first = await createBooking(booking("walk_client_a", at(0), 60));
  check("a meeting is booked", first.ok);
  const made = first.ok ? await getBooking(first.booking._id) : null;
  check("and reads back as it was written", !!made && made.minutes === 60 && made.ends_at === at(60).toISOString() && made.attendee_ids.join() === `${GUIDE},walk_client_a` && made.status === "scheduled");
  const same = await createBooking(booking("walk_client_b", at(0), 60));
  check("the same time again is taken", !same.ok && same.reason === "taken");
  const inside = await createBooking(booking("walk_client_b", at(30), 30));
  check("a shorter meeting inside it is taken", !inside.ok && inside.reason === "taken");
  const across = await createBooking(booking("walk_client_b", at(-30), 60));
  check("one that runs into its start is taken", !across.ok && across.reason === "taken");
  const after = await createBooking(booking("walk_client_b", at(60), 30));
  check("the time it ends at is free", after.ok);
  const before = await createBooking(booking("walk_client_b", at(-30), 30));
  check("and the half hour right before it", before.ok);
  const elsewhere = await createBooking(booking("walk_client_b", at(0), 60, OTHER_GUIDE));
  check("another person is free at the same time", elsewhere.ok);
  check("three meetings are on the first person's calendar", (await scheduled()).length === 3);

  // A person in a meeting someone else was booked for is busy too.
  const asGuest = await createBooking(booking(GUIDE, at(120), 30, OTHER_GUIDE));
  check("the first person books the second", asGuest.ok);
  const clash = await createBooking(booking("walk_client_c", at(120), 30));
  check("and is then taken at that time themselves", !clash.ok && clash.reason === "taken");

  // What a scheduler's page is told, and what it then offers.
  const busy = (await listBusy([GUIDE, OTHER_GUIDE, "walk_nobody"], at(-DAY_MS / 60_000), at(DAY_MS / 60_000))).get(GUIDE) ?? [];
  check("their busy times are the four meetings they are in", busy.length === 4 && busy[0].startsAt === at(-30).toISOString(), `${busy.length}`);
  const hours = { timezone: "America/Phoenix", availability: [{ day: "Mon" as const, start: "09:00", end: "13:00" }] };
  const offered = availableSlots(hours, { earliest: at(-120), latest: at(180), busy }).map((s) => (new Date(s.start).getTime() - monday.getTime()) / 60_000);
  check("a scheduler offers only the times around them", offered.join() === "-60,90,150", offered.join());

  // Cancelling gives the time back, once.
  const cancelled = first.ok ? await cancelBooking(first.booking._id, "walk_client_a") : null;
  check("a meeting is cancelled", cancelled?.status === "cancelled" && cancelled.cancelled_by_id === "walk_client_a" && !!cancelled.cancelled_at);
  check("a second cancel has nothing to cancel", first.ok && (await cancelBooking(first.booking._id, "walk_client_a")) === null);
  check("the row is kept", first.ok && (await getBooking(first.booking._id))?.status === "cancelled");
  check("it is off what is coming up", (await scheduled()).length === 2 && !(await scheduled()).some((b) => first.ok && b._id === first.booking._id));
  const again = await createBooking(booking("walk_client_c", at(0), 60));
  check("and its time can be booked again", again.ok);

  // The rule itself: many bookings of one time, made at once.
  for (const [label, attempts] of [
    ["twenty bookings of one free time at once", Array.from({ length: 20 }, (_, i) => booking(`walk_racer_${i}`, at(300), 30))],
    ["twenty overlapping bookings of different lengths at once", Array.from({ length: 20 }, (_, i) => booking(`walk_racer_${i}`, at(360 + (i % 4) * 30), [30, 60, 90, 180][i % 4]))],
  ] as const) {
    for (let round = 1; round <= 3; round++) {
      const results = await Promise.all(attempts.map((a) => createBooking(a)));
      const won = results.filter((r) => r.ok);
      const mine = (await scheduled()).filter((b) => b.booked_by_id.startsWith("walk_racer_"));
      const overlapping = mine.some((a) => mine.some((b) => a._id !== b._id && a.starts_at < b.ends_at && b.starts_at < a.ends_at));
      const reasons = results.filter((r) => !r.ok).map((r) => (r.ok ? "" : r.reason));
      check(
        `${label}, round ${round}: none of the meetings made overlap`,
        won.length >= 1 && won.length === mine.length && !overlapping,
        `${won.length} booked, ${reasons.filter((r) => r === "taken").length} taken, ${reasons.filter((r) => r === "failed").length} failed`,
      );
      await query(`DELETE bookings WHERE organization_id = $org AND string::starts_with(booked_by_id, "walk_racer_")`, { org: ORG });
    }
  }

  console.log(`\n${lines.join("\n")}`);
  console.log(failures === 0 ? `\nAll ${lines.length} checks hold.` : `\n${failures} of ${lines.length} checks FAILED.`);
  return failures;
}

async function main() {
  const db = process.env.DATABASE_URL ?? "http://localhost:8080/rpc";
  // `db` is the database's name on the dev stack's own network (docker-compose.yml).
  if (!/^https?:\/\/(localhost|127\.0\.0\.1|db)(:|\/)/.test(db)) {
    console.error(`scheduler-walk: ${db} is not a database on this machine. Not running.`);
    process.exit(1);
  }
  await removeWalkRows();
  let failures = 1;
  try {
    failures = await walk();
  } finally {
    await removeWalkRows();
    const left = await query<[unknown[]]>(`SELECT VALUE id FROM bookings WHERE organization_id = $org`, { org: ORG });
    console.log(`Rows left behind: ${left?.[0]?.length ?? "unknown"}.`);
  }
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
