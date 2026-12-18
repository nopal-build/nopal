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
 *   payment   an amount paid on a day, on a line, and the route the
 *             money took (`route`); changes no cost, and counts toward
 *             the line's paid to date
 *   void      takes a payment back; its `target` is the payment row's id
 *   close     a line is closed out: nothing more is expected on it;
 *             `reopen` takes that back
 *   tax-rate  the project's TPT rate, in percent (`amount`); zero takes
 *             it away. No target
 *   gc        a line is, or is no longer, paid through the GC
 *             (`through_gc`): whether TPT is worked out on its cost
 *
 * A new kind is also added to `KINDS` in `budget.server.ts`, where a
 * row of a kind it doesn't know is dropped on read.
 *
 * No row here is rewritten or removed. (Links are another table, kept as
 * what is linked now: `budgetLinks.server.ts`.) A line's value is its latest entry by day, then
 * by when it was saved. Marks, hides and splits keep their dates for a
 * reading the sheet as of an earlier day (`asOf`), which folds only the
 * rows dated on or before it.
 *
 * Code never changes a guide's number: every figure on a line is an
 * entry a person saved, with one exception (ADR-036): while a project
 * has a TPT rate, the taxes line's `current` is worked out here on each
 * read. It is no row, is not in the line's `history`, and is marked
 * `workedOut`. The support (what the linked documents add up
 * to) is worked out beside it and is never written anywhere.
 */

import { BUDGET_GROUPS, NO_SUMS, TAX_LINE, isValidTaxRate, isBasis, isEntryBasis, isValidAmount, isValidConfidence, lowHigh, sumValues, PHASES, type Basis, type BudgetSums, type Phase } from "./budgetLines";

export type BudgetChangeKind = "start" | "entry" | "split" | "mark" | "hide" | "unhide" | "add-line" | "payment" | "void" | "close" | "reopen" | "tax-rate" | "gc";

export type BudgetChange = {
  _id: string;
  project_folder_id: string;
  author_human_id: string;
  kind: BudgetChangeKind;
  /** The day the row stands for: an entry's or a payment's own day (the
   * guide's), a void's payment's day, else the day it was done. */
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
  /** `payment`: the route the money took. */
  route?: Route;
  /** `gc`: the line is paid through the general contractor, or not. */
  through_gc?: boolean;
  /** `payment`, rows from before 2026-12-07 only: who paid it, when the
   * one answer was `client`. Read as the route `client`; never written
   * now. */
  paid_by?: "client";
};

/** The route a payment took (Austin, 2026-12-07: "this isn't so much
 * about who paid as much as tracking what has been paid and what needs
 * tax treatment"). Picked by the guide on each payment. The values are
 * written to rows and stay; their words are `ROUTE_WORDS`.
 *
 *   nopal        paid to Nopal: our own fee
 *   coordinated  a professional Nopal helped hire and works with (a
 *                partner designer, a structural engineer); the client
 *                pays them directly
 *   client       the client's own: someone they hired and manage (an
 *                interior designer); recorded so the total is whole
 *   gc           through the general contractor: construction, and the
 *                money TPT is owed on
 */
export const ROUTES = ["nopal", "coordinated", "client", "gc"] as const;
export type Route = (typeof ROUTES)[number];

export function isRoute(v: unknown): v is Route {
  return typeof v === "string" && (ROUTES as readonly string[]).includes(v);
}

/** A route as the sheet says it, after "paid $2,500". */
export const ROUTE_WORDS: Record<Route, string> = {
  nopal: "to Nopal",
  coordinated: "directly, coordinated by Nopal",
  client: "by the client, their own",
  gc: "through the GC",
};

/** A payment recorded on a line: an amount paid on a day and the route
 * it took. It never changes the line's cost or any total of costs; it
 * counts toward what has been paid to date. */
export type BudgetPayment = {
  id: string;
  amount: number;
  date: string;
  note: string;
  route: Route;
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
  /** Not a row: the taxes line's cost while the project has a TPT rate,
   * worked out from the other lines on every read (ADR-036). One
   * number, with no confidence of its own to show. */
  workedOut?: boolean;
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
  /** A guide closed the line out: nothing more is expected on it. Its
   * cost stays what the guide last said; what was paid is the payments.
   * Paid need not equal the cost (less is a saving, more an overrun). */
  closedOut: boolean;
  /** Closed out under its cost: what the cost was when it closed. The
   * close wrote the cost down to what was paid, at 100%, and this is
   * the figure it came down from, so the saving is said and not only
   * in the history. Null on an open line and on one closed any other way. */
  closedFrom: number | null;
  phase: Phase;
  /** Paid through the general contractor: the list's answer for the
   * line, or a guide's on this project. */
  gc: boolean;
  /** The TPT worked out on this line, to the cent; 0 with no rate, on a
   * hidden line and on the taxes line itself. */
  tpt: number;
};

export type BudgetGroup = {
  id: string;
  name: string;
  /** The phase of the group's own number while it carries one. */
  phase: Phase;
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
  /** The project's TPT, while a guide has given it a rate: the rate in
   * percent, what it is worked out on, what it comes to, and how much
   * of that is on money already paid through the GC. Null with no rate:
   * the taxes line is then a typed cost like any other. */
  tax: { rate: number; base: number; amount: number; onPaid: number } | null;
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

/** The sheet from its rows. Null until a guide has started one. Pure.
 *
 * `asOf` reads it as of that day: only rows dated on or before it are
 * folded (an entry by the day it stands for, everything else by the day
 * it was done), so a cost entered later for an earlier day is there. A
 * payment is folded by the day the guide gave it. Two kinds of row are
 * not filtered by day. A payment taken back is out of every day's view,
 * whenever it was taken back: removing one says it was wrong, not that
 * it stopped being true. And a line the project added is on the list on
 * every day.
 * The start row is always kept: a day before the budget began shows the
 * standard list, empty. */
export function budgetFromChanges(all: readonly BudgetChange[], opts: { asOf?: string } = {}): BudgetSheet | null {
  const start = all.filter((c) => c.kind === "start").sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  if (!start) return null;
  const asOf = opts.asOf;
  // A line a project added is on the list on every day, as the standard
  // lines are: a cost dated before the line was added would otherwise
  // have nowhere to be.
  const changes = asOf ? all.filter((c) => c.kind === "start" || c.kind === "add-line" || c.date <= asOf) : all;
  const saved = [...changes].sort((a, b) => a.created_at.localeCompare(b.created_at));

  const entries = new Map<string, BudgetEntry[]>();
  const marks = new Map<string, boolean>();
  const hidden = new Map<string, boolean>();
  /** The day of the latest hide or unhide on a line. */
  const hiddenOn = new Map<string, string>();
  const splits = new Map<string, { date: string; authorHumanId: string }>();
  const added = new Map<string, { id: string; name: string }[]>();
  const payments = new Map<string, BudgetPayment[]>();
  const closed = new Map<string, boolean>();
  const closedFrom = new Map<string, number>();
  // A `void` names the payment row it takes back, and takes it out of
  // every day's view: read from all the rows, whatever day is shown and
  // whatever day the void carries (ones written before 2026-12-08 are
  // dated the day they were made, later ones the payment's own day).
  const voided = new Set(all.filter((c) => c.kind === "void" && c.target).map((c) => c.target as string));
  const throughGc = new Map<string, boolean>();
  let rateRow: BudgetChange | null = null;
  for (const c of saved) {
    if (c.kind === "start") continue;
    if (c.kind === "tax-rate") {
      // A row that is no rate at all changes nothing.
      if (isValidTaxRate(c.amount)) rateRow = c.amount > 0 ? c : null;
      continue;
    }
    if (!c.target) continue;
    if (c.kind === "entry") {
      const e = entryOf(c);
      if (e) entries.set(c.target, [...(entries.get(c.target) ?? []), e]);
    } else if (c.kind === "mark") marks.set(c.target, !!c.beyond_build);
    else if (c.kind === "gc") throughGc.set(c.target, !!c.through_gc);
    else if (c.kind === "hide" || c.kind === "unhide") {
      hidden.set(c.target, c.kind === "hide");
      hiddenOn.set(c.target, c.date);
    }
    else if (c.kind === "close") {
      closed.set(c.target, true);
      // A close that came in under carries the cost it came down from.
      if (isValidAmount(c.amount)) closedFrom.set(c.target, c.amount);
      else closedFrom.delete(c.target);
    } else if (c.kind === "reopen") {
      closed.set(c.target, false);
      closedFrom.delete(c.target);
    }
    else if (c.kind === "split") {
      if (!splits.has(c.target)) splits.set(c.target, { date: c.date, authorHumanId: c.author_human_id });
    } else if (c.kind === "add-line" && c.group_id && c.name) {
      added.set(c.group_id, [...(added.get(c.group_id) ?? []), { id: c.target, name: c.name }]);
    } else if (c.kind === "payment" && !voided.has(c._id) && isValidAmount(c.amount)) {
      const p: BudgetPayment = { id: c._id, amount: c.amount, date: c.date, note: c.note ?? "", route: isRoute(c.route) ? c.route : "client", createdAt: c.created_at, authorHumanId: c.author_human_id };
      payments.set(c.target, [...(payments.get(c.target) ?? []), p]);
    }
  }

  const groups: BudgetGroup[] = BUDGET_GROUPS.map((def) => {
    const defs = [
      ...def.lines.map((l) => ({ id: l.id, name: l.name, csi: l.csi, added: false, beyondBuild: !!l.beyondBuild, dividedFrom: l.dividedFrom, dividedOn: l.dividedOn, phase: l.phase ?? def.phase, gc: l.gc ?? !!def.gc })),
      ...(added.get(def.id) ?? []).map((l) => ({ id: l.id, name: l.name, csi: [] as readonly string[], added: true, beyondBuild: false, dividedFrom: undefined, dividedOn: undefined, phase: def.phase, gc: !!def.gc })),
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
        // A line divided from an older one follows a hide of that one
        // from before the division, until a guide hides or unhides it
        // itself. A hide of the older line since is that line's alone.
        hidden: hidden.get(l.id) ?? (l.dividedFrom && (hiddenOn.get(l.dividedFrom) ?? "") <= (l.dividedOn ?? "") ? hidden.get(l.dividedFrom) : undefined) ?? false,
        beyondBuild: marks.get(l.id) ?? l.beyondBuild,
        current,
        ...(current ? lowHigh(current) : { low: 0, high: 0 }),
        history,
        payments: [...(payments.get(l.id) ?? [])].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
        closedOut: closed.get(l.id) ?? false,
        closedFrom: (closed.get(l.id) && closedFrom.get(l.id)) || null,
        phase: l.phase,
        gc: l.id === TAX_LINE ? false : (throughGc.get(l.id) ?? l.gc),
        tpt: 0,
      };
    });
    const ownHistory = [...(entries.get(def.id) ?? [])].sort(newestFirst);
    const split = splits.get(def.id) ?? null;
    return { id: def.id, name: def.name, phase: def.phase, lines, carrying: ownHistory.length > 0 && !split, own: ownHistory[0] ?? null, ownHistory, split };
  });
  return { startedOn: start.date, groups, tax: rateRow ? workOutTax(groups, rateRow) : null };
}

/** What TPT is worked out on, for one line (ADR-036). A line through
 * the GC: its cost, less whatever was paid on it some other way (the
 * client bought it, and any tax is in what they paid), and never less
 * than what has gone through the GC already. Any other line: only what
 * was paid on it through the GC. So the figure starts as a forecast
 * from the costs and follows the payments as they are recorded. */
export function taxBase(line: Pick<BudgetLine, "id" | "hidden" | "gc" | "current" | "payments">): number {
  if (line.hidden || line.id === TAX_LINE) return 0;
  const through = line.payments.filter((p) => p.route === "gc").reduce((t, p) => t + p.amount, 0);
  if (!line.gc) return through;
  const other = paymentsTotal(line) - through;
  return Math.max(through, (line.current?.amount ?? 0) - other, 0);
}

/** Puts the TPT on every line and the sum on the taxes line, as its
 * cost. Each line's is rounded to the cent and the total is their sum,
 * so the lines add up to what the taxes line says. A group still
 * carrying one number of its own has no line to work it out on: that
 * number is not taxed until it is on lines. */
function workOutTax(groups: BudgetGroup[], rateRow: BudgetChange): NonNullable<BudgetSheet["tax"]> {
  const rate = rateRow.amount as number;
  const cents = (n: number) => Math.round(n * rate);
  let base = 0;
  let amount = 0;
  let onPaid = 0;
  for (const line of groups.flatMap((g) => g.lines)) {
    const on = taxBase(line);
    line.tpt = cents(on) / 100;
    base += on;
    amount += cents(on);
    if (!line.hidden && line.id !== TAX_LINE) onPaid += cents(line.payments.filter((p) => p.route === "gc").reduce((t, p) => t + p.amount, 0));
  }
  const tax = { rate, base, amount: amount / 100, onPaid: onPaid / 100 };
  const line = groups.flatMap((g) => g.lines).find((l) => l.id === TAX_LINE);
  if (line) {
    // What a guide typed before the rate stays in the line's history.
    line.current = { id: `worked-out:${rateRow._id}`, amount: tax.amount, confidence: 1, basis: "estimate", note: "", date: rateRow.date, createdAt: rateRow.created_at, authorHumanId: rateRow.author_human_id, viaSplit: false, workedOut: true };
    line.low = line.high = Math.round(tax.amount);
  }
  return tax;
}

/** The first day any row is dated, or null with no rows: where the
 * sheet's timeline begins. Earlier than the day the budget was started
 * when a guide has entered a cost for a day before it. */
export function firstDayOf(changes: readonly BudgetChange[]): string | null {
  const days = changes.map((c) => c.date).filter((d) => isCalendarDay(d) && d >= EARLIEST_DAY);
  return days.length === 0 ? null : days.reduce((a, b) => (a < b ? a : b));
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

/** What of the sheet is being read: with or without the lines beyond
 * the build, and which phases of the project (all of them when none
 * are named). The two mix. */
export type Shown = { beyondBuild: boolean; phases?: readonly Phase[] };

function inPhase(opts: Shown, phase: Phase): boolean {
  return !opts.phases || opts.phases.includes(phase);
}

/** Whether the whole project is being read: every phase. */
export function everyPhase(opts: Shown): boolean {
  return !opts.phases || PHASES.every((p) => opts.phases!.includes(p));
}

/** The lines a group shows: not hidden, not the client's own when
 * that switch is off, and in one of the phases being read. A line beyond the build is
 * outside the phases (Austin, 2026-12-15: land is beyond the build, not
 * discovery): its chip alone decides it. */
export function shownLines(group: BudgetGroup, opts: Shown): BudgetLine[] {
  return group.lines.filter((l) => !l.hidden && (l.beyondBuild ? opts.beyondBuild : inPhase(opts, l.phase)));
}

/** Whether a group's one number is what it shows here: it still carries
 * one, it is on the sheet, and the group's own phase is among those
 * being read. One guess for a whole group can't be divided by phase, so
 * it counts in the group's phase and in no other, and read without that
 * phase the group is the lines it has in the others. */
export function carriesHere(group: BudgetGroup, opts: Shown): boolean {
  // A group whose showing lines are all beyond the build (the beyond group) is outside the
  // phases, as those lines are.
  const outside = group.lines.every((l) => l.hidden || l.beyondBuild);
  return !!(group.carrying && group.own) && groupIsShown(group, opts) && (outside || inPhase(opts, group.phase));
}

/** What closed lines came in under their costs, over the lines shown. */
export function cameInUnder(lines: readonly BudgetLine[]): number {
  return lines.reduce((t, l) => t + lineUnder(l), 0);
}

/** How far under its cost a line closed, or 0. */
export function lineUnder(line: BudgetLine): number {
  // A worked-out cost came down from nothing a guide closed.
  if (!line.closedOut || line.closedFrom === null || !line.current || line.current.workedOut) return 0;
  return Math.max(0, Math.round(line.closedFrom * 100) - Math.round(line.current.amount * 100)) / 100;
}

/** A group's number, low and high: its own entry while it carries one,
 * the sum of its lines otherwise. With the client's own costs switched
 * off, marked lines are out of the sum; a group still carrying one
 * number is out when every line it shows is marked (the Beyond the build
 * group before it is split), since nothing says how much of one guess
 * is the client's. */
export function groupSums(group: BudgetGroup, opts: Shown): BudgetSums {
  if (carriesHere(group, opts)) return { amount: group.own!.amount, ...lowHigh(group.own!) };
  if (group.carrying && group.own && everyPhase(opts)) return NO_SUMS;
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
export function groupConfidence(group: BudgetGroup, opts: Shown): number | null {
  if (carriesHere(group, opts)) return null;
  // The worked-out taxes have no confidence of their own.
  const current = shownLines(group, opts).flatMap((l) => (l.current && !l.current.workedOut ? [l.current] : []));
  const amount = current.reduce((t, e) => t + e.amount, 0);
  if (amount <= 0) return null;
  return current.reduce((t, e) => t + e.amount * e.confidence, 0) / amount;
}

/** The sheet's total: the sum of its groups. */
export function sheetSums(sheet: BudgetSheet, opts: Shown): BudgetSums {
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
 * as there), worked out for the row and never written. Null while the sheet comes to nothing.
 * The worked-out taxes are left out: they are one number with no
 * confidence, counted the same in the low, the cost and the high. */
export function sheetConfidence(sheet: BudgetSheet, opts: Shown): number | null {
  const counted = sheet.groups.flatMap((g) => {
    if (carriesHere(g, opts)) return [g.own!];
    if (g.carrying && g.own && everyPhase(opts)) return [];
    return shownLines(g, opts).flatMap((l) => (l.current && !l.current.workedOut ? [l.current] : []));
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
export function groupIsShown(group: BudgetGroup, opts: Shown): boolean {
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
  if (!isBasis(input.basis)) return "Say what the cost is based on: a guess, an estimate or an invoice.";
  if (!isEntryBasis(input.basis)) return "Paid isn't something a cost is based on now. Record what was paid as a payment, and say whether the cost is a guess, an estimate or an invoice.";
  if (!isCalendarDay(input.date)) return "The day is a date.";
  if (input.date > today) return "The day can be today or earlier.";
  if (input.date < EARLIEST_DAY) return "That year looks mistyped. The day is in this century.";
  if (input.note != null && (typeof input.note !== "string" || input.note.length > NOTE_LIMIT)) return `Keep a note under ${NOTE_LIMIT} characters.`;
  return null;
}

/** No cost or payment is dated before this. A date box given a
 * two-digit year makes the year 26, and the table keeps what it is
 * given: one of those would stretch the sheet's timeline to the Romans
 * for good. */
export const EARLIEST_DAY = "2000-01-01";

export type PaymentInput = { amount: unknown; date: unknown; note?: unknown; route: unknown };

/** Why this can't be recorded as a payment on the line, or null. A
 * payment is money that moved: more than nothing, on a day that has
 * happened. It can sit on any line showing, whatever its group carries. */
export function refusePayment(sheet: BudgetSheet, lineId: string, input: PaymentInput, today: string): string | null {
  const line = findLine(sheet, lineId);
  if (!line) return "That line isn't on this budget.";
  if (line.hidden) return `${line.name} is hidden on this project.`;
  if (!isValidAmount(input.amount) || input.amount <= 0) return "A payment is dollars, more than zero.";
  if (!isRoute(input.route)) return "Say which way it was paid.";
  if (!isCalendarDay(input.date)) return "The day is a date.";
  if (input.date > today) return "The day can be today or earlier.";
  if (input.date < EARLIEST_DAY) return "That year looks mistyped. The day is in this century.";
  if (input.note != null && (typeof input.note !== "string" || input.note.length > NOTE_LIMIT)) return `Keep a note under ${NOTE_LIMIT} characters.`;
  return null;
}

/** What a line's payments come to: its paid to date. Said beside the
 * line's cost; never added to it. */
export function paymentsTotal(line: Pick<BudgetLine, "payments">): number {
  return line.payments.reduce((t, p) => t + p.amount, 0);
}

/** A group's paid to date: its shown lines' payments. A group carrying
 * one number counts them too (its lines aren't drawn, their payments
 * are still money that moved). */
export function groupPaid(group: BudgetGroup, opts: Shown): number {
  return shownLines(group, opts).reduce((t, l) => t + paymentsTotal(l), 0);
}

/** The sheet's paid to date. */
export function sheetPaid(sheet: BudgetSheet, opts: Shown): number {
  return sheet.groups.reduce((t, g) => t + groupPaid(g, opts), 0);
}

/** Whether every line a group shows is closed out (and it shows one). */
export function groupClosedOut(group: BudgetGroup, opts: Shown): boolean {
  const shown = shownLines(group, opts);
  return shown.length > 0 && shown.every((l) => l.closedOut);
}

// ── Signals: what has been paid against what was expected ───────────────────

/** How far what was paid has run past what the guide said it would
 * cost, by the band the line already carries (so no threshold is
 * anyone's to keep): past the low end, past the cost, past the high
 * end. `no-cost` is money paid on a line nobody has put a cost on. */
export type SignalLevel = "past-yay" | "past-cost" | "past-oops" | "no-cost";

export type BudgetSignal = {
  /** The line, or the group while it carries one number. */
  target: string;
  name: string;
  level: SignalLevel;
  paid: number;
  /** The cost it is measured against; null for `no-cost`. */
  cost: number | null;
  /** The figure paid has passed: the low end, the cost or the high end;
   * null for `no-cost`. */
  past: number | null;
};

type Band = { amount: number; low: number; high: number };

/** Compared in whole cents: a sum of payments with cents is not exact
 * in floating point, and "paid to the cent" must not read as over. */
function levelOf(paid: number, cost: Band | null): SignalLevel | null {
  const cents = (n: number) => Math.round(n * 100);
  if (cents(paid) <= 0) return null;
  if (!cost) return "no-cost";
  if (cents(paid) > cents(cost.high)) return "past-oops";
  if (cents(paid) > cents(cost.amount)) return "past-cost";
  if (cents(paid) > cents(cost.low)) return "past-yay";
  return null;
}

function pastOf(level: SignalLevel, cost: Band | null): number | null {
  if (!cost || level === "no-cost") return null;
  return level === "past-oops" ? cost.high : level === "past-cost" ? cost.amount : cost.low;
}

/** The band to the cent. A line's `low` and `high` are rounded to a
 * dollar for the page; measured against those, an invoice of $1,000.30
 * paid to the cent would read as past its high end. */
function bandFor(v: { amount: number; confidence: number }): Band {
  return { amount: v.amount, low: v.amount * v.confidence, high: v.amount * (2 - v.confidence) };
}

function bandOf(line: BudgetLine): Band | null {
  return line.current ? bandFor(line.current) : null;
}

/** A line's signal, or null: nothing paid, paid within the low end, or
 * closed out (a guide has said the line is done; an overrun there is
 * history, not something to watch). Worked out, never written. */
export function lineSignal(line: BudgetLine): SignalLevel | null {
  // The worked-out taxes have no band, and move with every other line.
  if (line.hidden || line.closedOut || line.current?.workedOut) return null;
  return levelOf(paymentsTotal(line), bandOf(line));
}

/** Every signal on the sheet, in the sheet's order: one per line that
 * has one, and for a group carrying one number, one for the group (its
 * lines' payments against its own cost). Hidden lines raise none.
 * Counts every line whatever a viewer's switch says: a guide should
 * hear about land running over too. */
export function budgetSignals(sheet: BudgetSheet): BudgetSignal[] {
  const all = { beyondBuild: true };
  return sheet.groups.flatMap((g): BudgetSignal[] => {
    if (g.carrying && g.own) {
      if (groupClosedOut(g, all)) return [];
      const paid = groupPaid(g, all);
      const band = bandFor(g.own);
      const level = levelOf(paid, band);
      return level ? [{ target: g.id, name: g.name, level, paid, cost: g.own.amount, past: pastOf(level, band) }] : [];
    }
    return g.lines.flatMap((l): BudgetSignal[] => {
      const level = lineSignal(l);
      return level ? [{ target: l.id, name: l.name, level, paid: paymentsTotal(l), cost: l.current?.amount ?? null, past: pastOf(level, bandOf(l)) }] : [];
    });
  });
}

/** A day as the rows keep it, `2026-04-22`, and one the calendar has
 * (not `2026-02-31`). */
export function isCalendarDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Why an entry can't land here, or null. A cost goes on a line and
 * nowhere else: a group is what its lines come to (Austin, 2026-12-13:
 * "editing a line made up of other lines creates a mess"). Until then
 * a group could carry one number before its lines did (ADR-033). A
 * group that still does keeps it, read as saved, and takes no new one.
 * Its lines are on the page like any group's and take a cost: the
 * first one retires the group's number (`saveEntry` writes it as a
 * split of that one line), and from then the group is its lines. */
export function refuseEntryTarget(sheet: BudgetSheet, target: string): string | null {
  const group = findGroup(sheet, target);
  if (group) {
    if (group.split) return `${group.name} has been split. Its number is the sum of its lines now.`;
    if (group.lines.length < 2) return `${group.name} is one line. Put the number on the line.`;
    if (group.carrying) return `${group.name} is one number for all of its lines. Put a cost on one of its lines to replace it.`;
    return `${group.name} is what its lines come to. Put the cost on a line.`;
  }
  const line = findLine(sheet, target);
  if (!line) return "That line isn't on this budget.";
  if (line.hidden) return `${line.name} is hidden on this project.`;
  // The rate is the one thing entered for taxes (Austin, 2026-12-15: a
  // typed cost and a worked-out one would compete). A cost typed before
  // then still shows on a project with no rate.
  if (line.id === TAX_LINE) return line.current?.workedOut ? "Taxes are worked out from the costs that go through the GC. Change the TPT rate to change them." : "Taxes are worked out, not typed. Give the project a TPT rate.";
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
  if (group.carrying && group.lines.filter((l) => !l.hidden).length === 1) return `${group.name} is carrying one number. Put a cost on one of its lines first, or keep a line showing.`;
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
  /** The reader writes the sheet (`budget`) and is looking at it as it
   * stands. Nobody writes to an earlier day's view. */
  canWrite: boolean;
  /** The reader holds `budget`, whatever day they are looking at. */
  keepsBudget: boolean;
  /** The first day anything on the sheet is dated: where its timeline
   * begins. A cost can be dated before the budget was started. */
  since: string;
  /** The day the sheet is read as of, or null for as it stands. The
   * costs, payments, marks and closes are that day's; so are the hides,
   * except that a reader without `budget` is also not sent a line
   * hidden since. The linked documents are today's (links keep no
   * history). */
  asOf: string | null;
};

/** The sheet as one reader is sent it. Everyone who reads it gets every
 * line that is on the sheet and its documents. What differs:
 *   - hidden lines, with their history and notes, go only to whoever
 *     holds `budget` (a guide can bring one back); for everyone else
 *     they are not on the sheet and not in the page. Read as of an
 *     earlier day, a line hidden since is still left out for them
 *     (`current`): a hide takes a line out of every day's view, not
 *     only the days after it;
 *   - a reader without `costs` (a Client) gets a confirmed document's
 *     vendor, kind, date and amount and nothing of an unconfirmed
 *     reading (`documentForClient`);
 *   - the list to pick from goes to whoever writes.
 * No file row, filename or the lines a reading was read from leaves
 * here. Pure. */
export function budgetPageFor(input: {
  sheet: BudgetSheet;
  links: readonly BudgetLinkRow[];
  rows: readonly CostRow[];
  features: readonly string[];
  asOf?: string | null;
  /** The sheet as it stands, when `sheet` is an earlier day's. Required
   * with `asOf`: without it a line hidden since would be sent. */
  current?: BudgetSheet;
  /** The first day any row is dated (`firstDayOf`). */
  since?: string;
}): BudgetPage {
  const asOf = input.asOf ?? null;
  if (asOf && !input.current) throw new Error("budget: an as-of page needs the sheet as it stands");
  const holdsBudget = input.features.includes("budget");
  const canWrite = holdsBudget && !asOf;
  // Hidden on the day shown, or hidden now.
  const hiddenNow = new Set((input.current ?? input.sheet).groups.flatMap((g) => g.lines.filter((l) => l.hidden).map((l) => l.id)));
  const seesCosts = input.features.includes("costs");
  const sheet: BudgetSheet = holdsBudget ? input.sheet : { ...input.sheet, groups: input.sheet.groups.map((g) => ({ ...g, lines: g.lines.filter((l) => !l.hidden && !hiddenNow.has(l.id)) })) };
  const onSheet = new Set(sheet.groups.flatMap((g) => g.lines.map((l) => l.id)));
  const links = input.links.filter((l) => onSheet.has(l.line_id));
  const linkOf = new Map(links.map((l) => [l.file_id, l]));
  const documents = linkedDocuments(links, input.rows);
  return {
    sheet,
    documents: seesCosts ? documents : Object.fromEntries(Object.entries(documents).map(([line, docs]) => [line, docs.map((d) => documentForClient(d, linkOf.get(d.fileId)))])),
    linkable: canWrite && seesCosts ? linkableDocuments(input.rows, input.links) : [],
    canWrite,
    keepsBudget: holdsBudget,
    since: input.since ?? input.sheet.startedOn,
    asOf,
  };
}

/** Whether a linked file may be opened through the sheet's gate: its
 * line is on the sheet (not hidden) and its reading is confirmed now. */
export function linkedFileIsOpen(sheet: BudgetSheet, link: BudgetLinkRow, row: CostRow | undefined): boolean {
  const line = findLine(sheet, link.line_id);
  return !!line && !line.hidden && !!row && row.folders.includes("costs") && isConfirmedUsd(row);
}
