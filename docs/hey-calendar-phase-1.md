# Calendar availability — Phase 1

Server-side data foundation only. [Phase 0](hey-calendar-phase-0.md) describes the independent CLI pilot and unresolved HEY OAuth 401. No route, worker or scheduler invokes this yet. The CLI is never a fallback for a user's account.

## Before using the store

- Apply `db/migrations/0018_calendar_connections.surql` through the normal database migration runner. The owner index supports batched scheduler reads. Each private record contains one bounded snapshot and its encrypted credential. Replacing that record's snapshot or deleting the connection is one atomic operation, with no orphan interval rows.
- Set `CALENDAR_ENCRYPTION_KEY` in the server secret manager to 32 random bytes encoded as 64 hex characters. Use a different key per environment, stable across machines and restarts. There is no fallback to login secrets. Changing or losing the key requires re-encrypting existing records before rotation or reconnecting those calendars. Do not enable refreshes of production connections on database clones.
- Pass owner IDs from the authenticated server context, not a submitted human ID. Keep the provider implementation server-controlled. Never send tokens, provider errors, calendar IDs or raw busy times to a booking page.

## Contract

`robustness-core/data/calendarConnections.server`:

- `connectCalendar` creates a pending connection for one Human. Use only a confirmed read grant. It seals tokens with AES-256-GCM bound to owner, connection and provider. `listCalendarConnections` projects metadata only. Multiple connections per person are allowed.
- `refreshCalendar` is one explicit read, not a job. Pass `heyCalendar` from `robustness-core/data/heyCalendar.server` or a trusted test adapter. Providers must return a complete range or throw. A success replaces the **whole** snapshot, so request the full horizon, not a delta. On failure, only a fixed error category and attempt metadata change. An in-flight refresh loses its write if the connection was removed or already refreshed. No automatic token refresh yet.
- HEY weeks contain expanded occurrences on visible calendars. `calendar_ids: null` follows HEY's visible set, which can include personal calendars. An explicit nonempty list requires visible IDs and identifiable events, otherwise the refresh fails. This selection path is fixture-tested, not verified against a third-party HEY grant. Supply the person's IANA timezone for all-day labels; if the zone or selection changes, reconnect and refresh before trusting coverage.
- `listCalendarBusy` returns a map keyed by Human. No entry means no connection. An entry with `complete: false` is **not free**: at least one connection lacks the requested coverage. `complete` describes coverage, not freshness: check `hasError` and `oldestSync` separately. An empty busy list with complete, fresh coverage means no conflicts. Intervals are clipped, merged UTC instants, start inclusive and end exclusive. See [Phase 3](hey-calendar-phase-3.md) for the scheduler's stale policy and merging with Nopal bookings.
- `disconnectCalendar` removes the owner's local record including credential and snapshot. The future OAuth integration must also revoke the provider grant. No real credentials should be persisted until the provider access and revocation lifecycle are settled.

## Tests

From `fruits/`, run `pnpm exec vitest run app/tests/calendarAvailability.test.ts app/tests/calendarConnections.test.ts app/tests/schedulerSlots.test.ts scripts/hey-busy.test.ts scripts/hey-cli.test.ts scripts/hey-oauth.test.ts`. Set `CALENDAR_TEST_SURREAL` to the absolute path of a SurrealDB 3.3.0 binary to include the storage suite. It starts a short-lived in-memory test database on loopback port 43828, applies the migration twice, and uses synthetic credentials and a fresh key. No app database, HEY login or network calendar read is needed.