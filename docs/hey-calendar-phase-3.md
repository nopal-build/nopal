# Calendar-aware scheduler

Apply migrations `0018_calendar_connections.surql` and `0019_calendar_sync.surql` before deploying. The scheduler reads the calendar table even when [background polling](hey-calendar-phase-2.md) is off. `CALENDAR_SYNC_ENABLED` controls live requests; `CALENDAR_POLLING_ENABLED` only controls scheduled reads. Neither switch removes the constraints of an existing connection. Disconnect to remove its constraints. No CLI access is used in the app.

## Offers

Both page load and form submission call `schedulerOffer`. It reads Nopal bookings and stored calendar intervals in parallel for all eligible Guides, including one day past the last bookable start. `availableSlots` accounts for both kinds of conflicts inside each person's office hours, excluding holidays. A conflict can shorten the maximum duration of a slot without removing shorter choices.

- No connection: office hours, holidays and Nopal bookings as before.
- Connected: require complete coverage from **every** connection and a last successful sync less than 30 minutes old. A failed refresh does not invalidate a still-fresh, complete snapshot.
- Incomplete, pending or stale: no slots for this Guide only. A failed database read is not interpreted as an empty calendar.

Only open slots are passed to the page. Public lists still combine availability anonymously; neither public nor private lists include provider metadata, errors, or busy intervals.

## Booking and moving

After input and account checks, `write` rechecks the proposed Guide for the exact half-open interval `[start, end)`. When live sync is enabled it first attempts a full-horizon refresh using the existing lease, cooldown and backoff. Provider calls share an eight-second budget across candidates. The final database check runs even when refreshing is disabled, skipped or fails. Public schedulers can try the next eligible Guide by name. A private selection never switches Guides. A rejected move keeps the original booking.

The booking transaction still guards concurrent Nopal bookings. The external calendar and the Nopal write are not a single transaction: provider changes after a read or during cooldown may go undetected. No invitations or calendar events are created by this integration.

## Validation

Include `app/tests/schedulerBooking.test.ts` with the Phase 2 suites. Set `CALENDAR_TEST_SURREAL` to a SurrealDB 3.3.0 executable for snapshot revalidation against an ephemeral database with a synthetic provider. The [Phase 0 MCP pilot](hey-calendar-phase-0.md) verified local access. See [Phase 5](hey-calendar-phase-5.md) for the remaining web rollout checks.