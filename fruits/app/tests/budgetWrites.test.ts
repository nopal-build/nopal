// The Budget's writes (ADR-033), against a stand-in for the database:
// `budget.server.ts` reads `budget_changes` with one SELECT and appends
// with one INSERT per act, and this holds how those go in. A split is
// one INSERT call carrying the split row and every line's entry; that
// one statement is all or nothing is SurrealDB's, and not tested here. A refusal writes nothing. No row is ever
// changed or removed. What the sheet then shows is the pure fold's
// (`webapp/app/tests/graphlog/budget.test.ts`).
import { beforeEach, describe, expect, it, vi } from "vitest";

// `down` stands for a read that failed: the real `query` logs it and
// answers with an empty list, no result in it.
const db = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[], statements: [] as string[], down: (() => false) as () => boolean }));
vi.mock("robustness-core/data/generic.server", () => ({
  defineTable: async () => {},
  newRecordId: () => `id${db.rows.length}${Math.random().toString(36).slice(2, 8)}`,
  query: async (sql: string, vars: { rows?: Record<string, unknown>[]; projectFolderId?: string }) => {
    db.statements.push(sql.trim().split(/\s+/)[0]);
    if (sql.trim().startsWith("INSERT")) {
      db.rows.push(...(vars.rows ?? []));
      return [vars.rows ?? []];
    }
    if (db.down()) return [];
    return [db.rows.filter((r) => r.project_folder_id === vars.projectFolderId)];
  },
}));

import { addLine, addPayment, closeOutLine, hideLine, loadBudget, voidPayment, markBeyondBuild, markThroughGc, saveEntry, setTaxRate, splitGroup, startBudget } from "robustness-core/data/budget.server";
import { findGroup, findLine, groupSums, lineUnder, paymentsTotal, sheetSums } from "robustness-core/data/budgetSheet";

const who = { projectFolderId: "p", authorHumanId: "austin", today: "2026-12-02" };
const inserts = () => db.statements.filter((s) => s === "INSERT").length;
const entry = (target: string, amount: number, confidence = 0.5) => saveEntry({ ...who, target, amount, confidence, basis: "guess", date: "2026-04-22" });
/** A group's own number, as saved before 2026-12-13, when a group could
 * carry one cost ahead of its lines. Nothing writes one now, so it is
 * put straight into the table, shaped like the row that started the
 * budget. */
const carried = (target: string, amount: number, confidence = 0.5) => {
  const first = db.rows[0] as { id: { constructor: new (table: string, id: string) => unknown } };
  db.rows.push({ ...first, id: new first.id.constructor("budget_changes", `carried${db.rows.length}`), kind: "entry", target, amount, confidence, basis: "guess", date: "2026-04-22" });
};

beforeEach(async () => {
  db.rows.length = 0;
  db.statements.length = 0;
  db.down = () => false;
  await startBudget(who);
});

describe("a read that fails", () => {
  it("is not a project with no budget: the read throws, and a start writes nothing", async () => {
    db.down = () => true;
    await expect(loadBudget("p")).rejects.toThrow();
    const n = inserts();
    await expect(startBudget(who)).rejects.toThrow();
    expect(inserts()).toBe(n);
  });

  it("after a write went in does not undo the answer: the write is not read back", async () => {
    const n = inserts();
    db.down = () => inserts() > n;
    expect(await entry("systems.hvac", 75000, 0.8)).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
  });
});

describe("starting a budget", () => {
  it("writes one row, and a second start is refused and writes nothing", async () => {
    expect(db.rows.map((r) => r.kind)).toEqual(["start"]);
    const again = await startBudget(who);
    expect(again).toMatchObject({ ok: false, status: 409 });
    expect(db.rows).toHaveLength(1);
  });
});

describe("an entry", () => {
  it("is appended with what the guide sent, and nothing else's number moves", async () => {
    await entry("systems.hvac", 75000, 0.8);
    const before = JSON.stringify(db.rows);
    const result = await saveEntry({ ...who, target: "systems.plumbing", amount: 35000, confidence: 0.6, basis: "estimate", note: "  From the bid.  " });
    expect(result.ok).toBe(true);
    expect(JSON.stringify(db.rows.slice(0, -1))).toBe(before);
    expect(db.rows[db.rows.length - 1]).toMatchObject({ kind: "entry", target: "systems.plumbing", amount: 35000, confidence: 0.6, basis: "estimate", note: "From the bid.", date: "2026-12-02", author_human_id: "austin" });
  });

  it("on a line of a group still carrying its number is that group's split: one statement, the split row and the entry, and the group is its lines from then", async () => {
    carried("interiors", 54000);
    const n = inserts();
    const count = db.rows.length;
    expect(await entry("interiors.paint", 6000)).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    expect(db.rows.slice(count).map((r) => r.kind)).toEqual(["split", "entry"]);
    expect(db.rows[count + 1]).toMatchObject({ target: "interiors.paint", amount: 6000, split_id: db.rows[count].split_id });
    const interiors = findGroup((await loadBudget("p"))!, "interiors")!;
    expect(interiors.carrying).toBe(false);
    expect(groupSums(interiors, { beyondBuild: true }).amount).toBe(6000);
    // The number it carried is kept, as what it was before.
    expect(interiors.ownHistory.map((e) => e.amount)).toEqual([54000]);
    // A second line is a plain entry.
    expect(await entry("interiors.flooring", 10000)).toEqual({ ok: true });
    expect(db.rows[db.rows.length - 1]).toMatchObject({ kind: "entry", target: "interiors.flooring" });
    expect(db.rows[db.rows.length - 1].split_id).toBeUndefined();
  });

  it("with a bad value on such a line is refused, writes nothing, and the group still shows its number", async () => {
    carried("interiors", 54000);
    const n = inserts();
    expect(await saveEntry({ ...who, target: "interiors.paint", amount: -5, confidence: 0.5, basis: "guess" })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
    expect(findGroup((await loadBudget("p"))!, "interiors")!.carrying).toBe(true);
  });

  it("on a group is refused, and writes nothing: one carrying a number from before, and one that never did", async () => {
    carried("interiors", 54000);
    const n = inserts();
    expect(await entry("interiors", 60000)).toMatchObject({ ok: false, status: 400 });
    expect(await entry("systems", 100000)).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
    expect(groupSums(findGroup((await loadBudget("p"))!, "interiors")!, { beyondBuild: true }).amount).toBe(54000);
  });

  it("with a bad value or a day that hasn't happened is refused, and writes nothing", async () => {
    const n = inserts();
    expect((await saveEntry({ ...who, target: "systems.hvac", amount: -5, confidence: 0.8, basis: "guess" })).ok).toBe(false);
    expect((await saveEntry({ ...who, target: "systems.hvac", amount: 5, confidence: 0.8, basis: "guess", date: "2026-12-03" })).ok).toBe(false);
    expect((await saveEntry({ ...who, target: "systems.hvac", amount: 5, confidence: 0.8, basis: "hunch" as never })).ok).toBe(false);
    expect(inserts()).toBe(n);
  });
});

describe("splitting a group", () => {
  const lines = [
    { lineId: "interiors.drywall", amount: 12000, confidence: 0.6, basis: "guess", date: undefined },
    { lineId: "interiors.millwork", amount: 22000, confidence: 0.7, basis: "estimate", date: undefined },
  ];

  it("is one statement: the split row and every line's entry go in together, saved at one instant, sharing one split id", async () => {
    carried("interiors", 54000);
    const n = inserts();
    const count = db.rows.length;
    const result = await splitGroup({ ...who, groupId: "interiors", date: "2026-09-10", lines });
    expect(result.ok).toBe(true);
    expect(inserts()).toBe(n + 1);
    const written = db.rows.slice(count);
    expect(written.map((r) => r.kind)).toEqual(["split", "entry", "entry"]);
    expect(new Set(written.map((r) => r.created_at)).size).toBe(1);
    expect(new Set(written.map((r) => r.split_id)).size).toBe(1);
    expect(written.every((r) => r.date === "2026-09-10")).toBe(true);
    const interiors = findGroup((await loadBudget("p"))!, "interiors")!;
    expect(interiors.carrying).toBe(false);
    expect(groupSums(interiors, { beyondBuild: true }).amount).toBe(34000);
    expect(interiors.ownHistory.map((h) => h.amount)).toEqual([54000]);
  });

  it("refused (a bad line, a second split, nothing to split) writes nothing, and the group still shows its number", async () => {
    carried("interiors", 54000);
    const n = inserts();
    expect((await splitGroup({ ...who, groupId: "interiors", lines: [{ ...lines[0], confidence: 2 }, lines[1]] })).ok).toBe(false);
    expect((await splitGroup({ ...who, groupId: "interiors", lines: [] })).ok).toBe(false);
    expect((await splitGroup({ ...who, groupId: "systems", lines })).ok).toBe(false);
    expect(inserts()).toBe(n);
    expect(groupSums(findGroup((await loadBudget("p"))!, "interiors")!, { beyondBuild: true }).amount).toBe(54000);
    await splitGroup({ ...who, groupId: "interiors", lines });
    const after = inserts();
    expect((await splitGroup({ ...who, groupId: "interiors", lines })).ok).toBe(false);
    expect(inserts()).toBe(after);
  });
});

describe("marks, hides and added lines", () => {
  it("are rows of their own, dated, and saying the same thing twice writes nothing", async () => {
    await markBeyondBuild({ ...who, lineId: "design.outside", beyondBuild: true });
    await hideLine({ ...who, lineId: "site.utilities", hidden: true, linkedCount: 0 });
    await addLine({ ...who, groupId: "interiors", name: "  Increase   family room " });
    expect(db.rows.slice(1).map((r) => [r.kind, r.date])).toEqual([["mark", "2026-12-02"], ["hide", "2026-12-02"], ["add-line", "2026-12-02"]]);
    expect(db.rows[3]).toMatchObject({ group_id: "interiors", name: "Increase family room" });
    expect(String(db.rows[3].target).startsWith("interiors.x-")).toBe(true);
    const n = inserts();
    await markBeyondBuild({ ...who, lineId: "design.outside", beyondBuild: true });
    await hideLine({ ...who, lineId: "site.utilities", hidden: true, linkedCount: 0 });
    expect((await addLine({ ...who, groupId: "interiors", name: "increase family room" })).ok).toBe(false);
    expect(inserts()).toBe(n);
  });

  it("a line holding documents, or the last line showing in a group carrying a number, is not hidden", async () => {
    carried("contractor", 108000, 0.8);
    for (const l of ["design", "precon", "conditions", "supervision", "fee"]) await hideLine({ ...who, lineId: `contractor.${l}`, hidden: true, linkedCount: 0 });
    const n = inserts();
    expect(await hideLine({ ...who, lineId: "contractor.insurance", hidden: true, linkedCount: 0 })).toMatchObject({ ok: false, status: 400 });
    expect(await hideLine({ ...who, lineId: "site.demo", hidden: true, linkedCount: 1 })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
  });
});

describe("payments and closing out", () => {
  it("a payment is one row with its route, and changes no cost", async () => {
    await entry("systems.hvac", 75000, 0.8);
    const n = inserts();
    expect(await addPayment({ ...who, lineId: "systems.hvac", amount: 20000, date: "2026-08-01", note: " Deposit ", route: "gc" })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    const written = db.rows[db.rows.length - 1];
    expect([written.kind, written.target, written.amount, written.date, written.route, written.note, written.paid_by]).toEqual(["payment", "systems.hvac", 20000, "2026-08-01", "gc", "Deposit", undefined]);
    const sheet = (await loadBudget("p"))!;
    expect(paymentsTotal(findLine(sheet, "systems.hvac")!)).toBe(20000);
    expect(findLine(sheet, "systems.hvac")!.current!.amount).toBe(75000);
  });

  it("a payment with no route, or one that isn't a route, is refused and writes nothing", async () => {
    const n = inserts();
    for (const route of ["", "client paid", "paid"]) expect(await addPayment({ ...who, lineId: "systems.hvac", amount: 20000, route })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
  });

  it("an entry based on paid is refused and writes nothing", async () => {
    const n = inserts();
    expect(await saveEntry({ ...who, target: "systems.hvac", amount: 75000, confidence: 1, basis: "paid" })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
  });

  it("closing out and reopening are rows of their own; saying the same thing twice, or closing a hidden line, writes nothing", async () => {
    const n = inserts();
    expect(await closeOutLine({ ...who, lineId: "systems.hvac", closedOut: true })).toEqual({ ok: true });
    expect(await closeOutLine({ ...who, lineId: "systems.hvac", closedOut: true })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    expect(findLine((await loadBudget("p"))!, "systems.hvac")!.closedOut).toBe(true);
    expect(await closeOutLine({ ...who, lineId: "systems.hvac", closedOut: false })).toEqual({ ok: true });
    expect(db.rows.slice(-2).map((r) => r.kind)).toEqual(["close", "reopen"]);
    await hideLine({ ...who, lineId: "systems.plumbing", hidden: true, linkedCount: 0 });
    const m = inserts();
    expect(await closeOutLine({ ...who, lineId: "systems.plumbing", closedOut: true })).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "no.such", closedOut: true })).toMatchObject({ ok: false, status: 404 });
    expect(inserts()).toBe(m);
  });

  it("closing out under the cost brings the cost down to what was paid, at 100%, and keeps the figure it came from", async () => {
    await saveEntry({ ...who, target: "interiors.paint", amount: 9000, confidence: 0.7, basis: "estimate", note: "Two coats", date: "2026-11-01" });
    const n = inserts();
    // Nothing paid: there is nothing to come in at.
    expect(await closeOutLine({ ...who, lineId: "interiors.paint", closedOut: true, under: true })).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "interiors.drywall", closedOut: true, under: true })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
    await addPayment({ ...who, lineId: "interiors.paint", amount: 8200, route: "gc" });
    const before = sheetSums((await loadBudget("p"))!, { beyondBuild: true }).amount;
    const m = inserts();
    expect(await closeOutLine({ ...who, lineId: "interiors.paint", closedOut: true, under: true, payment: { amount: 800, route: "gc" } })).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "interiors.paint", closedOut: true, under: true })).toEqual({ ok: true });
    expect(inserts()).toBe(m + 1);
    expect(db.rows.slice(-2).map((r) => [r.kind, r.amount])).toEqual([["entry", 8200], ["close", 9000]]);
    const sheet = (await loadBudget("p"))!;
    const line = findLine(sheet, "interiors.paint")!;
    expect([line.closedOut, line.current!.amount, line.current!.confidence, line.current!.basis, line.current!.note]).toEqual([true, 8200, 1, "estimate", "Two coats"]);
    expect(lineUnder(line)).toBe(800);
    expect(sheetSums(sheet, { beyondBuild: true }).amount).toBe(before - 800);
    // Paid in full or past the cost is not under.
    await saveEntry({ ...who, target: "interiors.flooring", amount: 1000, confidence: 1, basis: "invoice" });
    await addPayment({ ...who, lineId: "interiors.flooring", amount: 1000, route: "gc" });
    expect(await closeOutLine({ ...who, lineId: "interiors.flooring", closedOut: true, under: true })).toMatchObject({ ok: false, status: 400 });
  });

  it("closing out can carry the rest as one payment: both rows in one write, or neither", async () => {
    await saveEntry({ ...who, target: "systems.electrical", amount: 20000, confidence: 1, basis: "invoice" });
    const n = inserts();
    // A payment that is refused leaves the line open.
    expect(await closeOutLine({ ...who, lineId: "systems.electrical", closedOut: true, payment: { amount: 20000, route: "" } })).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "systems.electrical", closedOut: true, payment: { amount: 0, route: "nopal" } })).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "systems.electrical", closedOut: false, payment: { amount: 20000, route: "nopal" } })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
    expect(findLine((await loadBudget("p"))!, "systems.electrical")!.closedOut).toBe(false);
    expect(await closeOutLine({ ...who, lineId: "systems.electrical", closedOut: true, payment: { amount: 20000, route: "nopal", note: "In full" } })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    expect(db.rows.slice(-2).map((r) => r.kind)).toEqual(["payment", "close"]);
    const line = findLine((await loadBudget("p"))!, "systems.electrical")!;
    expect(line.closedOut).toBe(true);
    expect(line.payments.map((p) => [p.amount, p.route, p.note])).toEqual([[20000, "nopal", "In full"]]);
    // On a line already closed the payment is refused out loud, never dropped.
    const m = inserts();
    expect(await closeOutLine({ ...who, lineId: "systems.electrical", closedOut: true, payment: { amount: 500, route: "nopal" } })).toMatchObject({ ok: false, status: 409 });
    expect(inserts()).toBe(m);
  });

  it("taking a payment back is a row dated the payment's own day, so it is gone from every day's view", async () => {
    await addPayment({ ...who, lineId: "systems.hvac", amount: 35000, date: "2026-05-01", route: "gc" });
    const made = findLine((await loadBudget("p"))!, "systems.hvac")!.payments[0];
    expect(await voidPayment({ ...who, paymentId: made.id })).toEqual({ ok: true });
    const written = db.rows[db.rows.length - 1];
    expect([written.kind, written.target, written.date]).toEqual(["void", made.id, "2026-05-01"]);
    expect(paymentsTotal(findLine((await loadBudget("p", { asOf: "2026-06-01" }))!, "systems.hvac")!)).toBe(0);
    expect(paymentsTotal(findLine((await loadBudget("p"))!, "systems.hvac")!)).toBe(0);
  });

  it("the sheet as of an earlier day is read from the same rows", async () => {
    await entry("systems.hvac", 75000, 0.8);
    await addPayment({ ...who, lineId: "systems.hvac", amount: 20000, date: "2026-08-01", route: "gc" });
    expect(paymentsTotal(findLine((await loadBudget("p", { asOf: "2026-07-31" }))!, "systems.hvac")!)).toBe(0);
    expect(paymentsTotal(findLine((await loadBudget("p", { asOf: "2026-08-01" }))!, "systems.hvac")!)).toBe(20000);
  });
});

describe("the TPT rate and what goes through the GC", () => {
  it("a rate is one row, and saying the same rate again writes nothing", async () => {
    await entry("systems.hvac", 75000, 0.8);
    const n = inserts();
    expect(await setTaxRate({ ...who, rate: 5 })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    const written = db.rows[db.rows.length - 1];
    expect([written.kind, written.amount, written.target, written.date]).toEqual(["tax-rate", 5, undefined, "2026-12-02"]);
    expect(await setTaxRate({ ...who, rate: 5 })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    expect((await loadBudget("p"))!.tax).toMatchObject({ rate: 5, amount: 3750 });
  });

  it("a rate that isn't a percentage up to 25 is refused and writes nothing", async () => {
    const n = inserts();
    for (const rate of [-1, 26, Number.NaN, "5" as unknown as number]) expect(await setTaxRate({ ...who, rate })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
  });

  it("the taxes line takes no typed cost, with a rate or without, and can't be closed under while worked out", async () => {
    await entry("systems.hvac", 75000, 0.8);
    await setTaxRate({ ...who, rate: 5 });
    await addPayment({ ...who, lineId: "taxes.taxes", amount: 100, route: "gc" });
    const n = inserts();
    expect(await entry("taxes.taxes", 9000)).toMatchObject({ ok: false, status: 400 });
    expect(await closeOutLine({ ...who, lineId: "taxes.taxes", closedOut: true, under: true })).toMatchObject({ ok: false, status: 400 });
    expect(inserts()).toBe(n);
    expect(await setTaxRate({ ...who, rate: 0 })).toEqual({ ok: true });
    expect(await entry("taxes.taxes", 9000)).toMatchObject({ ok: false, status: 400 });
    expect((await loadBudget("p"))!.tax).toBeNull();
  });

  it("a line marked not through the GC is one row; the same answer again, and the taxes line, write nothing", async () => {
    const n = inserts();
    expect(await markThroughGc({ ...who, lineId: "systems.hvac", gc: false })).toEqual({ ok: true });
    expect(inserts()).toBe(n + 1);
    const written = db.rows[db.rows.length - 1];
    expect([written.kind, written.target, written.through_gc]).toEqual(["gc", "systems.hvac", false]);
    expect(await markThroughGc({ ...who, lineId: "systems.hvac", gc: false })).toEqual({ ok: true });
    expect(await markThroughGc({ ...who, lineId: "taxes.taxes", gc: true })).toMatchObject({ ok: false, status: 400 });
    expect(await markThroughGc({ ...who, lineId: "nope", gc: true })).toMatchObject({ ok: false, status: 404 });
    expect(inserts()).toBe(n + 1);
    expect(findLine((await loadBudget("p"))!, "systems.hvac")!.gc).toBe(false);
  });
});

describe("nothing is rewritten", () => {
  it("every act is a SELECT or an INSERT; no row written earlier is changed by a later act", async () => {
    carried("interiors", 54000);
    await entry("systems.hvac", 75000, 0.8);
    const first = JSON.stringify(db.rows);
    const count = db.rows.length;
    await saveEntry({ ...who, target: "systems.hvac", amount: 71500, confidence: 0.85, basis: "estimate" });
    await splitGroup({ ...who, groupId: "interiors", lines: [{ lineId: "interiors.paint", amount: 6000, confidence: 0.6, basis: "guess", date: undefined }] });
    await markBeyondBuild({ ...who, lineId: "systems.hvac", beyondBuild: true });
    await hideLine({ ...who, lineId: "site.prep", hidden: true, linkedCount: 0 });
    expect(JSON.stringify(db.rows.slice(0, count))).toBe(first);
    expect(new Set(db.statements)).toEqual(new Set(["SELECT", "INSERT"]));
    expect(findLine((await loadBudget("p"))!, "systems.hvac")!.history.map((h) => h.amount)).toEqual([71500, 75000]);
  });
});
