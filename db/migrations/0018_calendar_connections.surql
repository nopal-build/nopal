-- One private record per connection. A bounded availability snapshot lives
-- with its coverage and credential so replacement and disconnect are atomic.
DEFINE TABLE IF NOT EXISTS calendar_connections TYPE ANY SCHEMALESS PERMISSIONS NONE;
DEFINE INDEX IF NOT EXISTS calendar_connections_human ON calendar_connections FIELDS human_id;
