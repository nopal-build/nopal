/**
 * Documents linked to budget lines (ADR-033). A guide picks a confirmed
 * cost file (a receipt, an invoice, an estimate, a bid) and links it to
 * the line it belongs to; the sheet shows what a line's documents add up
 * to beside the guide's number (`budgetSheet.ts`, `supportFor`).
 *
 * A document is linked to one line at most on a project: the rule
 * against counting it twice. The data holds it, not a check in a route:
 * a link's record id is the project and the file, so a second link for
 * the same file is a record that already exists and SurrealDB refuses to
 * create it, whichever line it names and however close together two
 * guides press.
 *
 * This table is what is linked now. Unlinking deletes the row; moving a
 * document is unlink, then link. No history of links is kept: nothing
 * reads one (the sheet's own history is `budget_changes`).
 *
 * The file id is the original's (`ProjectFileRow.fileId`), which a
 * re-sync never changes; the copy that is served is looked up when the
 * file is opened.
 */

import { RecordId } from "surrealdb";
import { defineTable, query } from "./generic.server";

const TABLE = "budget_links";

export type BudgetLink = {
  project_folder_id: string;
  file_id: string;
  line_id: string;
  /** The document's confirmed vendor and kind on the day it was linked:
   * what a reader who may not see an unconfirmed reading is told it is,
   * if its reading is later read again (`documentForClient`). */
  vendor: string;
  kind: string;
  author_human_id: string;
  created_at: string;
};

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  await defineTable(TABLE);
  tableEnsured = true;
}

/** One link per file per project. */
function linkId(projectFolderId: string, fileId: string): RecordId {
  return new RecordId(TABLE, `${projectFolderId}_${fileId}`);
}

function formatLink(raw: Record<string, unknown>): BudgetLink {
  return {
    project_folder_id: String(raw.project_folder_id),
    file_id: String(raw.file_id),
    line_id: String(raw.line_id),
    vendor: typeof raw.vendor === "string" ? raw.vendor : "",
    kind: typeof raw.kind === "string" ? raw.kind : "",
    author_human_id: String(raw.author_human_id),
    created_at: String(raw.created_at),
  };
}

/** Every link on a project. Throws when the read failed, as
 * `listBudgetChanges` does: `query` answers a failed read with an empty
 * list, and "no links" would let a line holding documents be hidden and
 * draw the sheet with its documents gone. */
export async function listBudgetLinks(projectFolderId: string): Promise<BudgetLink[]> {
  await ensureTable();
  const result = await query<[Record<string, unknown>[]]>(`SELECT * FROM ${TABLE} WHERE project_folder_id = $projectFolderId ORDER BY created_at ASC`, { projectFolderId });
  if (!Array.isArray(result?.[0])) throw new Error("budget links: the read failed");
  return result[0].map(formatLink);
}

export async function getBudgetLink(projectFolderId: string, fileId: string): Promise<BudgetLink | null> {
  await ensureTable();
  const result = await query<[Record<string, unknown>[]]>(`SELECT * FROM $id`, { id: linkId(projectFolderId, fileId) });
  if (!Array.isArray(result?.[0])) throw new Error("budget links: the read failed");
  const row = result[0][0];
  return row ? formatLink(row) : null;
}

export type LinkResult = { ok: true } | { ok: false; reason: "taken"; lineId: string } | { ok: false; reason: "failed" };

type NewLink = { projectFolderId: string; fileId: string; lineId: string; authorHumanId: string; vendor: string; kind: string };

/** The write itself: CREATE, never an upsert, so a record that already
 * exists is refused by SurrealDB. True when the link was made. Exported
 * for the walk, which proves the refusal with no check in front of it. */
export async function createBudgetLink(input: NewLink): Promise<boolean> {
  await ensureTable();
  const row: BudgetLink = {
    project_folder_id: input.projectFolderId,
    file_id: input.fileId,
    line_id: input.lineId,
    vendor: input.vendor,
    kind: input.kind,
    author_human_id: input.authorHumanId,
    created_at: new Date().toISOString(),
  };
  const created = await query<[unknown[]]>(`CREATE $id CONTENT $row`, { id: linkId(input.projectFolderId, input.fileId), row });
  return (created?.[0]?.length ?? 0) > 0;
}

/** Links a file to a line. `taken` when the file is already on a line of
 * this project, naming it. The caller has checked the file is a
 * confirmed cost and the line is on the sheet.
 *
 * It looks first, so the ordinary refusal is a plain answer. The look is
 * a courtesy, not the rule: two guides linking the same file in the same
 * moment both pass it, and the second CREATE is what fails (`query`
 * logs that as a failed query and reconnects; rare, and correct). */
export async function linkDocument(input: NewLink): Promise<LinkResult> {
  const before = await getBudgetLink(input.projectFolderId, input.fileId);
  if (before) return { ok: false, reason: "taken", lineId: before.line_id };
  if (await createBudgetLink(input)) return { ok: true };
  const existing = await getBudgetLink(input.projectFolderId, input.fileId);
  if (!existing) return { ok: false, reason: "failed" };
  // Nothing was there a moment ago and the same guide's link to the same
  // line is there now: this request made it, and its answer was lost
  // (`query` sent the CREATE again and the second was refused).
  if (existing.line_id === input.lineId && existing.author_human_id === input.authorHumanId) return { ok: true };
  return { ok: false, reason: "taken", lineId: existing.line_id };
}

/** Takes a file off the line it is on. True when there was a link. */
export async function unlinkDocument(projectFolderId: string, fileId: string): Promise<boolean> {
  await ensureTable();
  const result = await query<[unknown[]]>(`DELETE $id RETURN BEFORE`, { id: linkId(projectFolderId, fileId) });
  return (result?.[0]?.length ?? 0) > 0;
}
