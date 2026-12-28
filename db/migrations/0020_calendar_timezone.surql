-- All-day busy intervals depend on the owner's local dates. Invalidate them
-- in the same write as a timezone change, including an in-flight refresh.
-- Keep the statement on one line for the SurrealDB CLI migration runner.
DEFINE EVENT IF NOT EXISTS calendar_timezone ON TABLE humans WHEN $event = 'UPDATE' AND $after.timezone != $before.timezone AND $after.timezone IS NOT NONE THEN { LET $owner = <string>record::id($after.id); LET $zone = $after.timezone; UPDATE calendar_connections SET timezone = $zone, revision += 1, snapshot = NONE, last_synced_at = null, status = 'pending', lease_until = null, next_sync_at = '1970-01-01T00:00:00.000Z' WHERE human_id = $owner AND timezone != $zone; };
