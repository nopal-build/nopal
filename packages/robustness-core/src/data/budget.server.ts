/**
 * The Budget's rows (ADR-033, amending ADR-028): every project's costs
 * on one sheet, each line a number and a confidence, and everything a
 * guide does to it kept with its date and who did it.
 *
 * One table, `budget_changes`, append-only: what a row is and how the
 * sheet is worked out from the rows is `budgetSheet.ts`, which is pure.
 * This file reads the rows and appends to them, and refuses what the
 * sheet's rules refuse. Nothing is ever rewritten.
 *
 * Kept apart from everything that travels: not a file, not a mark, not a
 * node, never on the Efforts page. Who reads and who writes is the
 * features list's (`budgetSheet` reads, `budget` writes), checked by the
 * page and the API; nothing here checks a role. A seed wipe
 * (`seed.server.ts`) touches vault files and graph days and never this
 * table. Linked documents are `budgetLinks.server.ts`.
 *
 * "While a group carries its number, its lines take no entries" is a
 * read and then a write: two guides saving in the same moment could both
 * pass the read. Accepted (2026-12-02); the split itself is one
 * statement. Two guides splitting the same group in the same moment both
 * pass too: the first split row stands and every entry from both is
 * kept, so the lines can hold a mix of the two. Accepted the same way.
 */

import { RecordId } from "surrealdb";
import { defineTable, newRecordId, query } from "./generic.server";
import { TAX_LINE, TAX_RATE_MAX, isBasis, isEntryBasis, isValidTaxRate, type Basis } from "./budgetLines";
import {
  budgetFromChanges,
  findGroup,
  findLine,
  refuseEntryTarget,
  refuseEntryValues,
  refuseHide,
  refusePayment,
  refuseSplit,
  isCalendarDay,
  isRoute,
  paymentsTotal,
  type Route,
  type BudgetChange,
  type BudgetChangeKind,
  type BudgetSheet,
  type SplitLineInput,
} from "./budgetSheet";

const TABLE = "budget_changes";
const KINDS: readonly BudgetChangeKind[] = ["start", "entry", "split", "mark", "hide", "unhide", "add-line", "payment", "void", "close", "reopen", "tax-rate", "gc"];
export const LINE_NAME_LIMIT = 80;

let tableEnsured = false;
async function ensureTable(): Promise<void> {
  if (tableEnsured) return;
  // Selecting from a table SurrealDB has never seen is an error, and the
  // project page reads this table before anyone has started a budget.
  await defineTable(TABLE);
  tableEnsured = true;
}

function formatChange(raw: Record<string, unknown>): BudgetChange | null {
  const id = raw.id as { id?: string } | string | undefined;
  const kind = raw.kind as BudgetChangeKind;
  // Rows from before 2026-12-02 (`kind: change`, a slug for a key) are
  // not this sheet's; no production budget held any.
  if (!KINDS.includes(kind)) return null;
  if (kind === "start" && raw.line_key !== undefined) return null;
  return {
    _id: typeof id === "string" ? id : String(id?.id ?? raw._id ?? ""),
    project_folder_id: String(raw.project_folder_id),
    author_human_id: String(raw.author_human_id),
    kind,
    date: String(raw.date),
    created_at: String(raw.created_at),
    ...(typeof raw.target === "string" ? { target: raw.target } : {}),
    ...(typeof raw.amount === "number" ? { amount: raw.amount } : {}),
    ...(typeof raw.confidence === "number" ? { confidence: raw.confidence } : {}),
    ...(isBasis(raw.basis) ? { basis: raw.basis } : {}),
    ...(typeof raw.note === "string" ? { note: raw.note } : {}),
    ...(typeof raw.beyond_build === "boolean" ? { beyond_build: raw.beyond_build } : {}),
    ...(typeof raw.group_id === "string" ? { group_id: raw.group_id } : {}),
    ...(typeof raw.name === "string" ? { name: raw.name } : {}),
    ...(typeof raw.split_id === "string" ? { split_id: raw.split_id } : {}),
    ...(isRoute(raw.route) ? { route: raw.route } : {}),
    ...(typeof raw.through_gc === "boolean" ? { through_gc: raw.through_gc } : {}),
    ...(raw.paid_by === "client" ? { paid_by: "client" as const } : {}),
  };
}

/** Every row on a project, oldest first. Throws when the read failed:
 * `query` answers a failed query with an empty list, which here would
 * read as "no budget started" (a guide offered Start, a client with no
 * tab) on a project that has one. One statement always answers with one
 * result, so no result is a failure and never an empty project. */
export async function listBudgetChanges(projectFolderId: string): Promise<BudgetChange[]> {
  await ensureTable();
  const result = await query<[Record<string, unknown>[]]>(
    `SELECT * FROM ${TABLE} WHERE project_folder_id = $projectFolderId ORDER BY created_at ASC`,
    { projectFolderId },
  );
  if (!Array.isArray(result?.[0])) throw new Error("budget: the read failed");
  return result[0].flatMap((r) => formatChange(r) ?? []);
}

/** The sheet as it stands, or as of an earlier day (`asOf`). Every
 * write reads it as it stands. */
export async function loadBudget(projectFolderId: string, opts: { asOf?: string } = {}): Promise<BudgetSheet | null> {
  return budgetFromChanges(await listBudgetChanges(projectFolderId), opts);
}

type NewRow = Omit<BudgetChange, "_id" | "created_at" | "project_folder_id" | "author_human_id">;

/** Appends rows in one statement, all saved at the same instant: a
 * failure leaves none of them (SurrealDB's own guarantee for one
 * statement; nothing here tests it).
 *
 * `query` sends a statement again when its answer was lost. If the first
 * try went in, the second is refused (the ids exist) and reads as a
 * failure, and the guide would save it twice. So a short answer is
 * checked against the table before it is called a failure. */
async function append(projectFolderId: string, authorHumanId: string, rows: NewRow[]): Promise<boolean> {
  await ensureTable();
  const now = new Date().toISOString();
  const records = rows.map((r) => ({ id: new RecordId(TABLE, newRecordId()), project_folder_id: projectFolderId, author_human_id: authorHumanId, created_at: now, ...r }));
  const result = await query<[unknown[]]>(`INSERT INTO ${TABLE} $rows`, { rows: records });
  if ((result?.[0]?.length ?? 0) === records.length) return true;
  const there = await query<[unknown[]]>(`SELECT id FROM ${TABLE} WHERE id IN $ids`, { ids: records.map((r) => r.id) });
  return (there?.[0]?.length ?? 0) === records.length;
}

/** What an act came to. A refusal comes back as a value; a read of the
 * sheet that fails is thrown (`listBudgetChanges`), and the route turns
 * that into its own answer. */
export type BudgetResult = { ok: true } | { ok: false; error: string; status: 400 | 404 | 409 | 500 };

function saved(wrote: boolean): BudgetResult {
  return wrote ? { ok: true } : { ok: false, error: "That didn't save. Try again.", status: 500 };
}

const isDay = isCalendarDay;

type Who = { projectFolderId: string; authorHumanId: string; /** The writer's own day. */ today: string };

/** The budget exists from here, on the standard list, every line empty.
 * Refused when the project already has one. */
export async function startBudget(input: Who): Promise<BudgetResult> {
  if (!isDay(input.today)) return { ok: false, error: "The day is a date.", status: 400 };
  if (await loadBudget(input.projectFolderId)) return { ok: false, error: "This project already has a budget.", status: 409 };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "start", date: input.today }]));
}

async function sheetFor(projectFolderId: string): Promise<BudgetSheet | { ok: false; error: string; status: 404 }> {
  return (await loadBudget(projectFolderId)) ?? { ok: false, error: "This project has no budget yet.", status: 404 };
}

/** A number on a line (a group takes none: `refuseEntryTarget`). The
 * guide's own: nothing in code sets or changes it. On a line of a group
 * still carrying one number from before, it is that group's split, of
 * this one line: the split row and the entry go in together, so there
 * is never a saved state with both the group's number and a line's. */
export async function saveEntry(input: Who & { target: string; amount: number; confidence: number; basis: Basis; note?: string; date?: string }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const values = { amount: input.amount, confidence: input.confidence, basis: input.basis, note: input.note, date: input.date ?? input.today };
  const bad = refuseEntryValues(values, input.today) ?? refuseEntryTarget(sheet, input.target);
  if (bad) return { ok: false, error: bad, status: 400 };
  const parent = sheet.groups.find((g) => g.lines.some((l) => l.id === input.target));
  if (parent?.carrying) {
    return splitGroup({ projectFolderId: input.projectFolderId, authorHumanId: input.authorHumanId, today: input.today, groupId: parent.id, lines: [{ lineId: input.target, ...values }] });
  }
  const note = (input.note ?? "").trim();
  return saved(
    await append(input.projectFolderId, input.authorHumanId, [
      { kind: "entry", target: input.target, amount: input.amount, confidence: input.confidence, basis: input.basis, date: values.date, ...(note ? { note } : {}) },
    ]),
  );
}

/** A group's one number spread across its lines, in one act: the split
 * row and every line's entry go in together, so the sheet never shows
 * part of the lines with the rest of the guess lost. */
export async function splitGroup(input: Who & { groupId: string; lines: SplitLineInput[]; date?: string }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const date = input.date ?? input.today;
  if (!isDay(date) || date > input.today) return { ok: false, error: "The day can be today or earlier.", status: 400 };
  const lines = input.lines.map((l) => ({ ...l, date: l.date || date }));
  const bad = refuseSplit(sheet, input.groupId, lines, input.today);
  if (bad) return { ok: false, error: bad, status: 400 };
  const splitId = newRecordId();
  const rows: NewRow[] = [
    { kind: "split", target: input.groupId, date, split_id: splitId },
    ...lines.map((l): NewRow => {
      const note = typeof l.note === "string" ? l.note.trim() : "";
      return { kind: "entry", target: l.lineId as string, amount: l.amount as number, confidence: l.confidence as number, basis: l.basis as Basis, date: l.date as string, split_id: splitId, ...(note ? { note } : {}) };
    }),
  ];
  return saved(await append(input.projectFolderId, input.authorHumanId, rows));
}

/** A line is beyond the build (a cost of the whole home that is not
 * our work), or no longer is. */
export async function markBeyondBuild(input: Who & { lineId: string; beyondBuild: boolean }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const line = findLine(sheet, input.lineId);
  if (!line) return { ok: false, error: "That line isn't on this budget.", status: 404 };
  if (line.beyondBuild === input.beyondBuild) return { ok: true };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "mark", target: line.id, beyond_build: input.beyondBuild, date: input.today }]));
}

/** A line off this project's sheet, or back on it. Hidden, it shows
 * nothing and counts nothing; its history stays. `linkedCount` is how
 * many documents are linked to it, read by the caller and required, so
 * no caller hides a line without counting: a line holding documents is
 * not hidden until they are unlinked. */
export async function hideLine(input: Who & { lineId: string; hidden: boolean; linkedCount: number }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const line = findLine(sheet, input.lineId);
  if (!line) return { ok: false, error: "That line isn't on this budget.", status: 404 };
  if (line.hidden === input.hidden) return { ok: true };
  const bad = input.hidden ? refuseHide(sheet, line.id, input.linkedCount) : null;
  if (bad) return { ok: false, error: bad, status: 400 };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: input.hidden ? "hide" : "unhide", target: line.id, date: input.today }]));
}

/** A payment on a line: an amount paid on a day and the route it took.
 * Kept under the line's cost; it changes no cost and no total of costs,
 * and counts toward the line's paid to date. */
export async function addPayment(input: Who & { lineId: string; amount: number; date?: string; note?: string; route: string }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const date = input.date ?? input.today;
  const bad = refusePayment(sheet, input.lineId, { amount: input.amount, date, note: input.note, route: input.route }, input.today);
  if (bad) return { ok: false, error: bad, status: 400 };
  const note = (input.note ?? "").trim();
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "payment", target: input.lineId, amount: input.amount, date, route: input.route as Route, ...(note ? { note } : {}) }]));
}

/** A line is closed out (nothing more is expected on it), or open
 * again. A mark and nothing else: the cost stays the guide's, the
 * payments stay what was paid, and neither has to match the other.
 *
 * Closing can carry one payment (the rest of what was paid, said in
 * the same breath): the payment and the mark are written together or
 * not at all, so a refused payment never leaves the line closed. */
export async function closeOutLine(input: Who & { lineId: string; closedOut: boolean; payment?: { amount: number; date?: string; note?: string; route: string }; under?: boolean }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const line = findLine(sheet, input.lineId);
  if (!line) return { ok: false, error: "That line isn't on this budget.", status: 404 };
  if (line.hidden) return { ok: false, error: `${line.name} is hidden on this project.`, status: 400 };
  const pay = input.payment;
  // Closed under its cost (Austin, 2026-12-15): the cost comes down to
  // what was paid, at 100%, and the close row keeps the figure it came
  // down from, so the total holds the saving and the line still says
  // it came in under. One write, like a close with its payment.
  if (input.under) {
    if (!input.closedOut || pay) return { ok: false, error: "Closing a line under its cost is one thing on its own.", status: 400 };
    if (line.closedOut) return { ok: false, error: `${line.name} is already closed out.`, status: 409 };
    const cost = line.current;
    if (cost?.workedOut) return { ok: false, error: "This line is worked out, so there is no cost to bring down. Close it out as it is.", status: 400 };
    // To the cent: payments are summed as floats.
    const paid = Math.round(paymentsTotal(line) * 100) / 100;
    if (!cost) return { ok: false, error: `${line.name} has no cost to come in under.`, status: 400 };
    if (paid <= 0) return { ok: false, error: `Nothing is down as paid on ${line.name} yet.`, status: 400 };
    if (Math.round(paid * 100) >= Math.round(cost.amount * 100)) return { ok: false, error: `${line.name} isn't under its cost.`, status: 400 };
    return saved(
      await append(input.projectFolderId, input.authorHumanId, [
        // Dated no earlier than the cost it replaces (another writer's day can be a day ahead),
        // or it would sort under that cost and change nothing. The cost's basis and note stand; a basis from before 2026-12-07 ("paid") can't be written again.
        { kind: "entry", target: line.id, amount: paid, confidence: 1, basis: isEntryBasis(cost.basis) ? cost.basis : "invoice", date: cost.date > input.today ? cost.date : input.today, ...(cost.note ? { note: cost.note } : {}) },
        { kind: "close", target: line.id, date: input.today, amount: cost.amount },
      ]),
    );
  }
  if (pay) {
    if (!input.closedOut) return { ok: false, error: "A payment goes with closing a line out, not with opening it again.", status: 400 };
    // Answering "ok" here would drop the payment without a word.
    if (line.closedOut) return { ok: false, error: `${line.name} is already closed out. Add the payment on its own.`, status: 409 };
    const date = pay.date ?? input.today;
    const bad = refusePayment(sheet, line.id, { amount: pay.amount, date, note: pay.note, route: pay.route }, input.today);
    if (bad) return { ok: false, error: bad, status: 400 };
    const note = (pay.note ?? "").trim();
    return saved(
      await append(input.projectFolderId, input.authorHumanId, [
        { kind: "payment", target: line.id, amount: pay.amount, date, route: pay.route as Route, ...(note ? { note } : {}) },
        { kind: "close", target: line.id, date: input.today },
      ]),
    );
  }
  if (line.closedOut === input.closedOut) return { ok: true };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: input.closedOut ? "close" : "reopen", target: line.id, date: input.today }]));
}

/** Takes a payment back. The row stays (the table is append-only) and a
 * `void` row naming it is added; the sheet shows neither. The void is
 * dated the payment's own day, not today: read as of any earlier day,
 * a payment that was typed wrong and removed is not there either. */
export async function voidPayment(input: Who & { paymentId: string }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const found = sheet.groups.flatMap((g) => g.lines.flatMap((l) => l.payments)).find((p) => p.id === input.paymentId);
  if (!found) return { ok: false, error: "That payment isn't on this budget.", status: 404 };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "void", target: input.paymentId, date: found.date }]));
}

/** A line this project has and the standard list doesn't. It takes its
 * words here and carries no CSI codes. */
export async function addLine(input: Who & { groupId: string; name: string }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const group = findGroup(sheet, input.groupId);
  if (!group) return { ok: false, error: "That group isn't on this budget.", status: 404 };
  const name = input.name.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "Give the line a few words.", status: 400 };
  if (name.length > LINE_NAME_LIMIT) return { ok: false, error: `Keep a line's words under ${LINE_NAME_LIMIT} characters.`, status: 400 };
  if (group.lines.some((l) => l.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `${group.name} already has that line.`, status: 400 };
  // The dot keeps a line's id apart from every group's.
  const id = `${group.id}.x-${newRecordId().slice(0, 10)}`;
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "add-line", target: id, group_id: group.id, name, date: input.today }]));
}

/** The project's TPT rate, in percent of what goes through the GC
 * (ADR-036). With one, the taxes line is worked out from the other
 * lines and takes no typed cost; zero takes the rate away and the line
 * is typed again, showing whatever was last typed on it. */
export async function setTaxRate(input: Who & { rate: number }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  if (!isValidTaxRate(input.rate)) return { ok: false, error: `A TPT rate is a percentage from 0 to ${TAX_RATE_MAX}.`, status: 400 };
  if ((sheet.tax?.rate ?? 0) === input.rate) return { ok: true };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "tax-rate", amount: input.rate, date: input.today }]));
}

/** A line is paid through the general contractor, or isn't: whether
 * TPT is worked out on its cost. */
export async function markThroughGc(input: Who & { lineId: string; gc: boolean }): Promise<BudgetResult> {
  const sheet = await sheetFor(input.projectFolderId);
  if ("ok" in sheet) return sheet;
  const line = findLine(sheet, input.lineId);
  if (!line) return { ok: false, error: "That line isn't on this budget.", status: 404 };
  if (line.id === TAX_LINE) return { ok: false, error: "The taxes line is the tax itself.", status: 400 };
  if (line.gc === input.gc) return { ok: true };
  return saved(await append(input.projectFolderId, input.authorHumanId, [{ kind: "gc", target: line.id, through_gc: input.gc, date: input.today }]));
}
