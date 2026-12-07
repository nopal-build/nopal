/**
 * The Budget sheet worked out from its rows (ADR-033), a plain module
 * and pure: the server folds the rows, the screen sums what it is shown,
 * and the tests read both without a database.
 *
 * `budget_changes` is append-only. A row is one thing a guide did:
 *
 *   start     the budget exists on this project
 *   entry     a number, a confidence, a basis, an optional note and its
 *             day, on a line or on a whole group
 *   split     a group's one number spread across its lines; written in
 *             the same statement as the lines' entries (`split_id`), so
 *             there is no saved state between "the group's number" and
 *             "the sum of its lines"
 *   mark      a line is, or is no longer, beyond the build
 *   hide      a line is off this project's sheet; `unhide` puts it back
 *   add-line  a line this project has and the standard list doesn't
 *   payment   an amount somebody paid on a day, on a line; changes no cost
 *   void      takes a payment back; its `target` is the payment row's id
 *
 * A new kind is also added to `KINDS` in `budget.server.ts`, where a
 * row of a kind it doesn't know is dropped on read.
 *
 * No row here is rewritten or removed. (Links are another table, kept as
 * what is linked now: `budgetLinks.server.ts`.) A line's value is its latest entry by day, then
 * by when it was saved. Marks, hides and splits keep their dates for a
 * later time slider; nothing here reads the past except to show an
 * entry's history.
 *
 * Code never changes a guide's number: every figure on a line is an
 * entry a person saved. The support (what the linked documents add up
 * to) is worked out beside it and is never written anywhere.
 */

import { BUDGET_GROUPS, NO_SUMS, isBasis, isValidAmount, isValidConfidence, lowHigh, sumValues, type Basis, type BudgetSums } from "./budgetLines";

export type BudgetChangeKind = "start" | "entry" | "split" | "mark" | "hide" | "unhide" | "add-line" | "payment" | "void";

export type BudgetChange = {
  _id: string;
  project_folder_id: string;
  author_human_id: string;
  kind: BudgetChangeKind;
  /** The day the row stands for: an entry's own day, else the day it was done. */
  date: string;
  created_at: string;
  /** A line id or a group id; on a `void`, the id of the payment row it
   * takes back. Absent on `start`. */
  target?: string;
  amount?: number;
  confidence?: number;
  basis?: Basis;
  note?: string;
  /** `mark`: beyond the build (land, a loan, furniture), or not. */
  beyond_build?: boolean;
  /** `add-line`: the group it is added to, and its words. */
  group_id?: string;
  name?: string;
  /** The split row and the entries written with it. */
  split_id?: string;
  /** `payment`: who paid it. Only `client` for now. */
  paid_by?: PaidBy;
};

/** Who paid a payment. One value today: a cost the client paid
 * themselves (an outside trade, materials) that we would otherwise have
 * no record of. The list grows when a line's payments become its
 * ledger (Austin, 2026-12-02). */
export const PAID_BY = ["client"] as const;
export type PaidBy = (typeof PAID_BY)[number];

/** A payment recorded on a line: an amount somebody paid on a day. It
 * sits under the line's cost and never changes it, or any total. */
export type BudgetPayment = {
  id: string;
  amount: number;
  date: string;
  note: string;
  paidBy: PaidBy;
  createdAt: string;
  authorHumanId: string;
};

export type BudgetEntry = {
  id: string;
  amount: number;
  confidence: number;
  basis: Basis;
  note: string;
  date: string;
  createdAt: string;
  authorHumanId: string;
  /** Written by a split, with the rest of its group's lines. */
  viaSplit: boolean;
};

export type BudgetLine = {
  id: string;
  groupId: string;
  name: string;
  csi: readonly string[];
  /** Added on this project; not on the standard list. */
  added: boolean;
  hidden: boolean;
  beyondBuild: boolean;
  /** The latest entry, or null while the line is empty (counts zero). */
  current: BudgetEntry | null;
  low: number;
  high: number;
  /** Newest first. */
  history: BudgetEntry[];
  /** Payments recorded on the line, newest first; taken-back ones gone. */
  payments: BudgetPayment[];
};

export type BudgetGroup = {
  id: string;
  name: string;
  /** Every line, hidden ones included (a guide can unhide them). */
  lines: BudgetLine[];
  /** The group holds one number of its own and has not been split: its
   * lines take no entries except through the split. */
  carrying: boolean;
  /** The group's own latest entry: what shows while it carries, history after. */
  own: BudgetEntry | null;
  /** Newest first. */
  ownHistory: BudgetEntry[];
  split: { date: string; authorHumanId: string } | null;
};

export type BudgetSheet = {
  /** The day the budget was started. */
  startedOn: string;
  groups: BudgetGroup[];
};

function entryOf(row: BudgetChange): BudgetEntry | null {
  if (!isValidAmount(row.amount) || !isValidConfidence(row.confidence)) return null;
  return {
    id: row._id,
    amount: row.amount,
    confidence: row.confidence,
    basis: isBasis(row.basis) ? row.basis : "guess",
    note: row.note ?? "",
    date: row.date,
    createdAt: row.created_at,
    authorHumanId: row.author_human_id,
    viaSplit: !!row.split_id,
  };
}

/** Newest first: by day, then by when it was saved. An estimate dated
 * the day it came in sits where it belongs even when typed later. */
function newestFirst(a: BudgetEntry, b: BudgetEntry): number {
  return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
}

/** The sheet from its rows. Null until a guide has started one. Pure. */
export function budgetFromChanges(changes: readonly BudgetChange[]): BudgetSheet | null {
  const start = changes.filter((c) => c.kind === "start").sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (!start) return null;
  const saved = [...changes].sort((a, b) => a.created_at.localeCompare(b.created_at));

  const entries = new Map<string, BudgetEntry[]>();
  const marks = new Map<string, boolean>();
  const hidden = new Map<string, boolean>();
  const splits = new Map<string, { date: string; authorHumanId: string }>();
  const added = new Map<string, { id: string; name: string }[]>();
  const payments = new Map<string, BudgetPayment[]>();
  // A `void` names the payment row it takes back.
  const voided = new Set(saved.filter((c) => c.kind === "void" && c.target).map((c) => c.target as string));
  for (const c of saved) {
    if (c.kind === "start") continue;
    if (!c.target) continue;
    if (c.kind === "entry") {
      const e = entryOf(c);
      if (e) entries.set(c.target, [...(entries.get(c.target) ?? []), e]);
    } else if (c.kind === "mark") marks.set(c.target, !!c.beyond_build);
    else if (c.kind === "hide") hidden.set(c.target, true);
    else if (c.kind === "unhide") hidden.set(c.target, false);
    else if (c.kind === "split") {
      if (!splits.has(c.target)) splits.set(c.target, { date: c.date, authorHumanId: c.author_human_id });
    } else if (c.kind === "add-line" && c.group_id && c.name) {
      added.set(c.group_id, [...(added.get(c.group_id) ?? []), { id: c.target, name: c.name }]);
    } else if (c.kind === "payment" && !voided.has(c._id) && isValidAmount(c.amount)) {
      const p: BudgetPayment = { id: c._id, amount: c.amount, date: c.date, note: c.note ?? "", paidBy: c.paid_by ?? "client", createdAt: c.created_at, authorHumanId: c.author_human_id };
      payments.set(c.target, [...(payments.get(c.target) ?? []), p]);
    }
  }

  const groups: BudgetGroup[] = BUDGET_GROUPS.map((def) => {
    const defs = [
      ...def.lines.map((l) => ({ id: l.id, name: l.name, csi: l.csi, added: false, beyondBuild: !!l.beyondBuild, dividedFrom: l.dividedFrom })),
      ...(added.get(def.id) ?? []).map((l) => ({ id: l.id, name: l.name, csi: [] as readonly string[], added: true, beyondBuild: false, dividedFrom: undefined })),
    ];
    const lines: BudgetLine[] = defs.map((l) => {
      const history = [...(entries.get(l.id) ?? [])].sort(newestFirst);
      const current = history[0] ?? null;
      return {
        id: l.id,
        groupId: def.id,
        name: l.name,
        csi: l.csi,
        added: l.added,
        // A line divided from an older one follows that one's hide until
        // a guide hides or unhides it itself.
        hidden: hidden.get(l.id) ?? (l.dividedFrom ? hidden.get(l.dividedFrom) : undefined) ?? false,
        beyondBuild: marks.get(l.id) ?? l.beyondBuild,
        current,
        ...(current ? lowHigh(current) : { low: 0, high: 0 }),
        history,
        payments: [...(payments.get(l.id) ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      };
    });
    const ownHistory = [...(entries.get(def.id) ?? [])].sort(newestFirst);
    const split = splits.get(def.id) ?? null;
    return { id: def.id, name: def.name, lines, carrying: ownHistory.length > 0 && !split, own: ownHistory[0] ?? null, ownHistory, split };
  });
  return { startedOn: start.date, groups };
}

export function findGroup(sheet: BudgetSheet, id: string): BudgetGroup | null {
  return sheet.groups.find((g) => g.id === id) ?? null;
}

export function findLine(sheet: BudgetSheet, id: string): BudgetLine | null {
  for (const g of sheet.groups) {
    const line = g.lines.find((l) => l.id === id);
    if (line) return line;
  }
  return null;
}

/** The lines a group shows: not hidden, and not the client's own when
 * that switch is off. */
export function shownLines(group: BudgetGroup, opts: { beyondBuild: boolean }): BudgetLine[] {
  return group.lines.filter((l) => !l.hidden && (opts.beyondBuild || !l.beyondBuild));
}

/** A group's number, low and high: its own entry while it carries one,
 * the sum of its lines otherwise. With the client's own costs switched
 * off, marked lines are out of the sum; a group still carrying one
 * number is out when every line it shows is marked (the Beyond the build
 * group before it is split), since nothing says how much of one guess
 * is the client's. */
export function groupSums(group: BudgetGroup, opts: { beyondBuild: boolean }): BudgetSums {
  if (group.carrying && group.own) return groupIsShown(group, opts) ? { amount: group.own.amount, ...lowHigh(group.own) } : NO_SUMS;
  return sumValues(shownLines(group, opts).flatMap((l) => (l.current ? [l.current] : [])));
}

/** How sure a group of lines is, taken together: each shown line's
 * confidence weighted by its cost (Austin, 2026-12-07). A $90,000 line
 * at 70% and a $10,000 line at 100% are 73% sure, not 85%. It is the
 * confidence that gives the group's own low and high from its sum, to
 * within rounding: each line's low and high are rounded to a dollar
 * before they are added, and the page shows a whole percent. Worked out
 * for the row and never written. Null while the group carries its own number (that entry has
 * a confidence a guide chose) and while its lines come to nothing. */
export function groupConfidence(group: BudgetGroup, opts: { beyondBuild: boolean }): number | null {
  if (group.carrying && group.own) return null;
  const current = shownLines(group, opts).flatMap((l) => (l.current ? [l.current] : []));
  const amount = current.reduce((t, e) => t + e.amount, 0);
  if (amount <= 0) return null;
  return current.reduce((t, e) => t + e.amount * e.confidence, 0) / amount;
}

/** The sheet's total: the sum of its groups. */
export function sheetSums(sheet: BudgetSheet, opts: { beyondBuild: boolean }): BudgetSums {
  return sheet.groups.reduce<BudgetSums>((t, g) => {
    const s = groupSums(g, opts);
    return { amount: t.amount + s.amount, low: t.low + s.low, high: t.high + s.high };
  }, NO_SUMS);
}

/** How sure the whole sheet is: every cost that counts in the total,
 * its confidence weighted by its size. A group carrying one number
 * counts as that number at the confidence a guide gave it; any other
 * group counts line by line. Like `groupConfidence`, it is the
 * confidence that gives the total's low and high (to within rounding,
 * as there), worked out for the row and never written. Null while the sheet comes to nothing. */
export function sheetConfidence(sheet: BudgetSheet, opts: { beyondBuild: boolean }): number | null {
  const counted = sheet.groups.flatMap((g) => {
    if (g.carrying && g.own) return groupIsShown(g, opts) ? [g.own] : [];
    return shownLines(g, opts).flatMap((l) => (l.current ? [l.current] : []));
  });
  const amount = counted.reduce((t, e) => t + e.amount, 0);
  if (amount <= 0) return null;
  return counted.reduce((t, e) => t + e.amount * e.confidence, 0) / amount;
}

/** Whether a group is on the sheet under this switch: it has at least
 * one line that is neither hidden nor switched off. A group that is not
 * shown counts nothing, its own number included, so the total never
 * holds a figure no row shows. (`refuseHide` keeps a carrying group
 * from losing its last line.) */
export function groupIsShown(group: BudgetGroup, opts: { beyondBuild: boolean }): boolean {
  return shownLines(group, opts).length > 0;
}

// ── What is refused ──────────────────────────────────────────────────────────

export type EntryInput = { amount: unknown; confidence: unknown; basis: unknown; note?: unknown; date: unknown };

export const NOTE_LIMIT = 600;

/** Why these values can't be an entry, or null. `today` is the latest
 * day an entry may carry: an estimate is dated the day it came in, never
 * a day that hasn't happened. */
export function refuseEntryValues(input: EntryInput, today: string): string | null {
  if (!isValidAmount(input.amount)) return "A cost is dollars, zero or more.";
  if (!isValidConfidence(input.confidence)) return "Confidence runs from 0 to 100%.";
  if (!isBasis(input.basis)) return "Say what the cost is based on: a guess, an estimate, an invoice, or paid.";
  if (!isCalendarDay(input.date)) return "The day is a date.";
  if (input.date > today) return "The day can be today or earlier.";
  if (input.note != null && (typeof input.note !== "string" || input.note.length > NOTE_LIMIT)) return `Keep a note under ${NOTE_LIMIT} characters.`;
  return null;
}

export type PaymentInput = { amount: unknown; date: unknown; note?: unknown; paidBy: unknown };

/** Why this can't be recorded as a payment on the line, or null. A
 * payment is money that moved: more than nothing, on a day that has
 * happened. It can sit on any line showing, whatever its group carries. */
export function refusePayment(sheet: BudgetSheet, lineId: string, input: PaymentInput, today: string): string | null {
  const line = findLine(sheet, lineId);
  if (!line) return "That line isn't on this budget.";
  if (line.hidden) return `${line.name} is hidden on this project.`;
  if (!isValidAmount(input.amount) || input.amount <= 0) return "A payment is dollars, more than zero.";
  if (!PAID_BY.includes(input.paidBy as PaidBy)) return "Say who paid it.";
  if (!isCalendarDay(input.date)) return "The day is a date.";
  if (input.date > today) return "The day can be today or earlier.";
  if (input.note != null && (typeof input.note !== "string" || input.note.length > NOTE_LIMIT)) return `Keep a note under ${NOTE_LIMIT} characters.`;
  return null;
}

/** What a line's payments come to. Said beside the line's cost; never
 * added to it. */
export function paymentsTotal(line: Pick<BudgetLine, "payments">): number {
  return line.payments.reduce((t, p) => t + p.amount, 0);
}

/** A day as the rows keep it, `2026-04-22`, and one the calendar has
 * (not `2026-02-31`). */
export function isCalendarDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Why an entry can't land on this line or group, or null. */
export function refuseEntryTarget(sheet: BudgetSheet, target: string): string | null {
  const group = findGroup(sheet, target);
  if (group) {
    if (group.split) return `${group.name} has been split. Its number is the sum of its lines now.`;
    if (group.lines.length < 2) return `${group.name} is one line. Put the number on the line.`;
    // A cost no row would show: every line is hidden.
    if (group.lines.every((l) => l.hidden)) return `Every line of ${group.name} is hidden. Bring one back first.`;
    if (!group.carrying && group.lines.some((l) => l.current)) return `${group.name}'s lines already carry numbers.`;
    // While a group carries one cost its lines aren't drawn, and what
    // is recorded under them would drop out of sight.
    if (!group.carrying && group.lines.some((l) => l.payments.length > 0)) return `${group.name}'s lines already hold payments. Put the cost on the lines.`;
    return null;
  }
  const line = findLine(sheet, target);
  if (!line) return "That line isn't on this budget.";
  if (line.hidden) return `${line.name} is hidden on this project.`;
  const parent = findGroup(sheet, line.groupId)!;
  if (parent.carrying) return `${parent.name} is carrying one number. Split it across its lines first.`;
  return null;
}

/** Why this line can't be hidden, or null. The last line showing in a
 * group that carries one number stays: hidden, the group would be off
 * the sheet with its number still a guide's latest word on it. A line
 * with documents linked stays too, until they are unlinked: hidden, it
 * would hold them where nobody could see or move them. */
export function refuseHide(sheet: BudgetSheet, lineId: string, linkedCount = 0): string | null {
  const line = findLine(sheet, lineId);
  if (!line) return "That line isn't on this budget.";
  if (line.hidden) return null;
  if (linkedCount > 0) return `${line.name} has ${linkedCount === 1 ? "a document" : "documents"} linked. Unlink ${linkedCount === 1 ? "it" : "them"} first.`;
  const group = findGroup(sheet, line.groupId)!;
  if (group.carrying && group.lines.filter((l) => !l.hidden).length === 1) return `${group.name} is carrying one number. Split it or keep a line showing.`;
  return null;
}

export type SplitLineInput = EntryInput & { lineId: unknown };

/** Why this group can't be split this way, or null. A line left out
 * stays empty and counts zero; the lines' numbers need not add up to
 * the group's old one, which was a guess. */
export function refuseSplit(sheet: BudgetSheet, groupId: string, lines: readonly SplitLineInput[], today: string): string | null {
  const group = findGroup(sheet, groupId);
  if (!group) return "That group isn't on this budget.";
  if (group.split) return `${group.name} has already been split.`;
  if (!group.carrying) return `${group.name} isn't carrying a number to split.`;
  if (lines.length === 0) return "Put a cost on at least one line.";
  const seen = new Set<string>();
  for (const l of lines) {
    const line = typeof l.lineId === "string" ? group.lines.find((x) => x.id === l.lineId) : undefined;
    if (!line) return `That line isn't in ${group.name}.`;
    if (line.hidden) return `${line.name} is hidden on this project.`;
    if (seen.has(line.id)) return `${line.name} is there twice.`;
    seen.add(line.id);
    const bad = refuseEntryValues(l, today);
    if (bad) return `${line.name}: ${bad}`;
  }
  return null;
}

// ── Linked documents and their support ───────────────────────────────────────

export const DOCUMENT_KINDS = ["estimate", "bid", "invoice", "receipt"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** What the sheet needs of a cost file: the file-folder row's own
 * fields (`ProjectFileRow`), nothing else. */
export type CostRow = {
  fileId: string;
  kind: string;
  folders: readonly string[];
  cost: { vendor: string | null; amount: string | null; currency: string | null; date: string | null; status: string } | null;
};

/** A link. `vendor` and `kind` are the document's confirmed reading on
 * the day it was linked: what it is called if its reading later goes
 * unconfirmed, for a reader who may not see an unconfirmed reading. */
export type BudgetLinkRow = { file_id: string; line_id: string; vendor?: string; kind?: string };

/** A linked document as the sheet shows it: never its filename, never
 * the lines it was read from. */
export type LinkedDocument = {
  fileId: string;
  vendor: string;
  kind: DocumentKind | "document";
  date: string | null;
  /** Dollars, or null when the reading has none. */
  amount: number | null;
  /** Its current reading is confirmed (ADR-020) and it is still a cost
   * file on this project, worked out now. False too for a confirmed
   * reading that was re-filed out of Costs, or whose file is gone. */
  confirmed: boolean;
};

function dollarsOf(amount: string | null): number | null {
  if (amount === null) return null;
  const n = Number(amount);
  return Number.isFinite(n) ? n : null;
}

function isDocumentKind(k: string): k is DocumentKind {
  return (DOCUMENT_KINDS as readonly string[]).includes(k);
}

/** Whether this cost counts: a cost document whose current reading a
 * person confirmed, in US dollars. */
export function isConfirmedUsd(row: CostRow): boolean {
  return isDocumentKind(row.kind) && !!row.cost && row.cost.status !== "unconfirmed" && row.cost.currency === "USD" && dollarsOf(row.cost.amount) !== null;
}

/** Why this file can't be linked, or null. Only a confirmed cost in US
 * dollars links (ADR-020: nothing reaches a budget unconfirmed). */
export function refuseLink(row: CostRow | undefined): string | null {
  if (!row || !row.folders.includes("costs") || !row.cost) return "That isn't one of this project's cost files.";
  if (row.cost.status === "unconfirmed") return "Confirm that cost first. Only a confirmed cost links to a line.";
  if (row.cost.currency !== "USD") return "The sheet is in US dollars. A document in another currency can't be linked.";
  if (dollarsOf(row.cost.amount) === null) return "That cost has no amount to count.";
  return null;
}

/** Each line's linked documents, from the links and today's cost rows.
 * A link whose file is gone, re-filed out of Costs, or re-read since it
 * was confirmed stays, and reads as unconfirmed. */
export function linkedDocuments(links: readonly BudgetLinkRow[], rows: readonly CostRow[]): Record<string, LinkedDocument[]> {
  const byFile = new Map(rows.map((r) => [r.fileId, r]));
  const out: Record<string, LinkedDocument[]> = {};
  for (const link of links) {
    const row = byFile.get(link.file_id);
    const doc: LinkedDocument = {
      fileId: link.file_id,
      vendor: row?.cost?.vendor ?? "A document",
      kind: row && isDocumentKind(row.kind) ? row.kind : "document",
      date: row?.cost?.date ?? null,
      amount: row?.cost ? dollarsOf(row.cost.amount) : null,
      confirmed: !!row && row.folders.includes("costs") && isConfirmedUsd(row),
    };
    out[link.line_id] = [...(out[link.line_id] ?? []), doc];
  }
  for (const docs of Object.values(out)) docs.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.vendor.localeCompare(b.vendor));
  return out;
}

export type Support = { kind: DocumentKind; total: number; count: number };

/** What a line's confirmed documents add up to, one sum for each kind
 * and never a sum across kinds: a bid and the invoice for the same
 * work, or an invoice and its receipt, would count twice. The guide
 * reads it and makes the call. */
export function supportFor(docs: readonly LinkedDocument[]): Support[] {
  return DOCUMENT_KINDS.flatMap((kind) => {
    const of = docs.filter((d) => d.confirmed && d.kind === kind && d.amount !== null);
    return of.length ? [{ kind, total: of.reduce((t, d) => t + (d.amount ?? 0), 0), count: of.length }] : [];
  });
}

/** A document as a reader without `costs` is sent it (a Client): a
 * confirmed one by its vendor, kind, date and amount. An unconfirmed
 * one carries nothing of its current reading, which nobody has checked:
 * it goes by the vendor and kind that were confirmed when it was linked
 * (the link's own), with no date and no amount. */
export function documentForClient(doc: LinkedDocument, link: BudgetLinkRow | undefined): LinkedDocument {
  if (doc.confirmed) return doc;
  return { fileId: doc.fileId, vendor: link?.vendor || "A document", kind: link?.kind && isDocumentKind(link.kind) ? link.kind : "document", date: null, amount: null, confirmed: false };
}

/** A cost a guide can pick for a line: confirmed, in dollars, and not
 * on a line already. */
export function linkableDocuments(rows: readonly CostRow[], links: readonly BudgetLinkRow[]): LinkedDocument[] {
  const taken = new Set(links.map((l) => l.file_id));
  const picks = rows.filter((r) => r.folders.includes("costs") && isConfirmedUsd(r) && !taken.has(r.fileId)).map((r) => ({ file_id: r.fileId, line_id: "" }));
  return linkedDocuments(picks, rows)[""] ?? [];
}

// ── What a reader is sent ────────────────────────────────────────────────────

export type BudgetPage = {
  sheet: BudgetSheet;
  /** Each line's linked documents, by line id. */
  documents: Record<string, LinkedDocument[]>;
  /** Costs a guide can still link. Empty for everyone else. */
  linkable: LinkedDocument[];
  /** The reader writes the sheet (`budget`). */
  canWrite: boolean;
};

/** The sheet as one reader is sent it. Everyone who reads it gets every
 * line that is on the sheet and its documents. What differs:
 *   - hidden lines, with their history and notes, go only to whoever
 *     writes (a guide can bring one back); for everyone else they are
 *     not on the sheet and not in the page;
 *   - a reader without `costs` (a Client) gets a confirmed document's
 *     vendor, kind, date and amount and nothing of an unconfirmed
 *     reading (`documentForClient`);
 *   - the list to pick from goes to whoever writes.
 * No file row, filename or the lines a reading was read from leaves
 * here. Pure. */
export function budgetPageFor(input: { sheet: BudgetSheet; links: readonly BudgetLinkRow[]; rows: readonly CostRow[]; features: readonly string[] }): BudgetPage {
  const canWrite = input.features.includes("budget");
  const seesCosts = input.features.includes("costs");
  const sheet: BudgetSheet = canWrite ? input.sheet : { ...input.sheet, groups: input.sheet.groups.map((g) => ({ ...g, lines: g.lines.filter((l) => !l.hidden) })) };
  const onSheet = new Set(sheet.groups.flatMap((g) => g.lines.map((l) => l.id)));
  const links = input.links.filter((l) => onSheet.has(l.line_id));
  const linkOf = new Map(links.map((l) => [l.file_id, l]));
  const documents = linkedDocuments(links, input.rows);
  return {
    sheet,
    documents: seesCosts ? documents : Object.fromEntries(Object.entries(documents).map(([line, docs]) => [line, docs.map((d) => documentForClient(d, linkOf.get(d.fileId)))])),
    linkable: canWrite && seesCosts ? linkableDocuments(input.rows, input.links) : [],
    canWrite,
  };
}

/** Whether a linked file may be opened through the sheet's gate: its
 * line is on the sheet (not hidden) and its reading is confirmed now. */
export function linkedFileIsOpen(sheet: BudgetSheet, link: BudgetLinkRow, row: CostRow | undefined): boolean {
  const line = findLine(sheet, link.line_id);
  return !!line && !line.hidden && !!row && row.folders.includes("costs") && isConfirmedUsd(row);
}
