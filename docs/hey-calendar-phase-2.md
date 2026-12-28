# Calendar background synchronization

**Off by default.** The [local HEY pilot](hey-calendar-phase-0.md) confirmed MCP access. See [Phase 5](hey-calendar-phase-5.md) for web deployment gates. Do not enable production polling until the grant, renewal, revocation and quota have been confirmed. No CLI login is used by the server. The [scheduler](hey-calendar-phase-3.md) reads stored snapshots independently of this switch.

## Deployment prerequisites

- Apply migrations `0018_calendar_connections.surql` and `0019_calendar_sync.surql` in order. Existing connections become due once. Reapplying the migration does not reset backoff.
- Set `CALENDAR_ENCRYPTION_KEY` as described in [Phase 1](hey-calendar-phase-1.md) and `CALENDAR_SYNC_ENABLED=true` for live access. Separately set `CALENDAR_POLLING_ENABLED=true` for automatic reads. Both flags default off. The general `CRON_SECRET` neither starts nor authorizes calendar polling. **Upgrade:** installations previously relying on that secret must explicitly enable the new flag.
- Each fruits process generates a fresh, private `CALENDAR_TICK_SECRET` at startup for its own localhost endpoint. Do not set or copy this value. Multiple processes can tick safely because the database leases each connection. Turning off polling and restarting keeps manual and booking-time reads available.
- `fruits/server.js` posts to `/api/calendar/sync` with the process-local bearer secret after a jittered startup, then waits one minute after each batch. Each batch selects at most 20 due connections, oldest deadline first, and stops starting additional work after 30 seconds. Logs and responses contain only aggregate counts. Failures do not stop other connections.

## Initial and on-demand refresh

The OAuth callback calls `connectAndSyncCalendar` with the authenticated owner, trusted provider, timezone, calendar selection and approved credentials. It returns `{ connectionId, synced }`. A failed initial read leaves the same row queued; do not create a duplicate. Expired credentials are not used. See Phase 5 for renewal under the worker lease.

`POST /api/calendar/refresh` accepts a same-origin signed-in request with JSON `{ "connectionId": "…" }`. The server derives the owner. `{ "synced": false }` deliberately does not distinguish a missing or foreign connection from an ongoing refresh or cooldown. A manual request may advance the regular five-minute schedule after one minute but cannot bypass error backoff. Profile exposes this as Sync now.

## Scheduling and safety

- Each successful read schedules the next one five minutes after completion. Failures keep the previous snapshot and retry after 1, 2, 4, 8, 16, 32, then 60 minutes. A later HEY `Retry-After` deadline wins for 429/503. Actual attempts occur on the next available tick.
- The database checks ownership, provider, eligibility and lease in one claim. A two-minute lease recovers from a crashed worker; HEY request deadlines are 15 seconds each and one minute overall. A new claim advances the revision, preventing late writers from overwriting new results. Disconnect deletes the row: an already-started read may finish, but cannot save its result or recreate a connection.
- Coverage spans the longest scheduler that names the person (default 14 days when none), plus one day for the booking window and 30 minutes for elapsed time. `listCalendarBusy` marks a person `stale` if any connection is unsynced or at least 30 minutes old. Phase 3 checks both `complete` and `!stale` before offering slots. A missing map entry means no connection.

## Validation

Run the [Phase 1 suite](hey-calendar-phase-1.md) with `CALENDAR_TEST_SURREAL` set and include `app/tests/calendarSyncRoutes.test.ts`. The isolated database tests use a simulated clock and providers, never live HEY accounts.