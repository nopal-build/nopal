-- Guest links authorize one signature, never direct database access.
DEFINE TABLE IF NOT EXISTS pdf_requests TYPE ANY SCHEMALESS PERMISSIONS NONE;
DEFINE INDEX IF NOT EXISTS pdf_requests_sender_file ON TABLE pdf_requests FIELDS senderId, fileId;
