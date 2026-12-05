-- =============================================================================
-- 0017_bookings — meetings booked through a meeting scheduler
-- (`bookings.server.ts`).
--
-- `bookings`: one row per meeting, kept when it is cancelled (`status`).
-- `booking_locks`: one row per person, written by every transaction that
--   books them. It holds nothing worth reading: two bookings of the same
--   person at the same moment both write it, so SurrealDB lets only one
--   of them commit, and the other looks again and finds the time taken.
--   That, with the overlap check inside the same transaction, is what
--   stops a double booking. No unique index does (overlapping meetings of
--   different lengths share no key), so nothing here has to be applied
--   before the rule holds: the module also defines both tables on first
--   use, as `budget_links` does.
--
-- The indexes are for reading: what is coming up (the Org page, and a
-- person's busy times on a scheduler's page) and a project's meetings.
-- =============================================================================

DEFINE TABLE IF NOT EXISTS bookings TYPE ANY SCHEMALESS PERMISSIONS NONE;
DEFINE TABLE IF NOT EXISTS booking_locks TYPE ANY SCHEMALESS PERMISSIONS NONE;

DEFINE INDEX IF NOT EXISTS bookings_starts_at ON bookings FIELDS starts_at;
DEFINE INDEX IF NOT EXISTS bookings_project ON bookings FIELDS project_id;
