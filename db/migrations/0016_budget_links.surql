-- =============================================================================
-- 0016_budget_links — documents linked to budget lines (ADR-033).
--
-- One row per linked cost file, what is linked now: unlinking deletes it.
-- The record id is the project and the file (`budgetLinks.server.ts`), so
-- a file is on one line at most per project by the id alone; no unique
-- index is needed for that and none is defined. The module also defines
-- the table on first use, as `budget_changes` does.
--
-- `budget_changes` itself needs nothing new: it is schemaless, and the
-- kinds of row added on 2026-12-02 (entry, split, mark, hide, unhide,
-- add-line, payment, void) are fields on new rows. Its old (project, line_key) index
-- matches no new row; the project index below is the one the sheet reads.
-- =============================================================================

DEFINE TABLE IF NOT EXISTS budget_links TYPE ANY SCHEMALESS PERMISSIONS NONE;
DEFINE INDEX IF NOT EXISTS budget_links_project ON budget_links FIELDS project_folder_id;
DEFINE INDEX IF NOT EXISTS budget_changes_project ON budget_changes FIELDS project_folder_id;
