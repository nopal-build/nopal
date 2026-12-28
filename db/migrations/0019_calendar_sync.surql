-- Pre-worker connections start due. Repeat runs must not reset retry delays.
UPDATE calendar_connections SET next_sync_at = '1970-01-01T00:00:00.000Z', failures = 0
  WHERE next_sync_at = NONE;
DEFINE INDEX IF NOT EXISTS calendar_connections_due ON calendar_connections FIELDS next_sync_at;
