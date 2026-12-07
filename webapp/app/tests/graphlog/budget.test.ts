/**
 * The Budget sheet (ADR-033, amending ADR-028): the standard list, the
 * arithmetic, groups that carry a number and split, entries kept, the
 * client's own costs switched on and off, hidden and added lines, and
 * linked documents with their support. All of it is pure
 * (`budgetLines.ts`, `budgetSheet.ts`). That the writes go in as they
 * should (a split in one statement, a refusal writing nothing) is
 * `fruits/app/tests/budgetWrites.test.ts`, against a stand-in for the
 * database; what only a database can hold (a second link refused, the
 * gate) is `fruits/scripts/budget-walk.ts --check` on a running stack.
 */

import { describe, expect, it } from "vitest";
import { BUDGET_GROUPS, CSI_CODES, CSI_SHARED, CSI_UNMAPPED, budgetLine, lowHigh, parseDollars, parsePercent } from "robustness-core/data/budgetLines";
import {
  budgetFromChanges,
  budgetPageFor,
  documentForClient,
  findGroup,
  groupConfidence,
  findLine,
  groupIsShown,
  groupSums,
  linkableDocuments,
  linkedDocuments,
  linkedFileIsOpen,
  paymentsTotal,
  refuseEntryTarget,
  refuseEntryValues,
  refuseHide,
  refuseLink,
  refusePayment,
  refuseSplit,
  sheetConfidence,
  sheetSums,
  shownLines,
  supportFor,
  type BudgetChange,
  type CostRow,
} from "robustness-core/data/budgetSheet";

let n = 0;
/** A row, saved one second after the one before. */
function row(kind: BudgetChange["kind"], fields: Partial<BudgetChange> = {}): BudgetChange {
  n += 1;
  return {
    _id: `r${n}`,
    project_folder_id: "p",
    author_human_id: "austin",
    kind,
    date: "2026-04-22",
    created_at: new Date(Date.UTC(2026, 3, 22, 12, 0, n)).toISOString(),
    ...fields,
  };
}
const start = () => row("start");
const entry = (target: string, amount: number, confidence: number, fields: Partial<BudgetChange> = {}) => row("entry", { target, amount, confidence, basis: "guess", ...fields });
const ON = { beyondBuild: true };
const OFF = { beyondBuild: false };

describe("the standard list", () => {
  it("is 12 groups holding 31 lines, in the order a house goes together", () => {
    expect(BUDGET_GROUPS.map((g) => g.name)).toEqual([
      "Nopal guide",
      "Design and engineering",
      "Permits and fees",
      "Site",
      "Structure",
      "Envelope",
      "Systems",
      "Interiors",
      "Outside",
      "Contractor",
      "Taxes",
      "Beyond the build",
    ]);
    expect(BUDGET_GROUPS.flatMap((g) => g.lines)).toHaveLength(31);
  });

  it("keeps what was saved on Nopal's one line when the list gave it two (2026-12-07)", () => {
    // `guide.fees` was the whole fee on one line. The id stays on the
    // first of the two, so the number and the total don't move.
    const sheet = budgetFromChanges([start(), entry("guide.fees", 35000, 1, { basis: "paid" })])!;
    const guide = findGroup(sheet, "guide")!;
    expect(guide.lines.map((l) => l.name)).toEqual(["Discovery and design", "Procurement and construction"]);
    expect(guide.lines.map((l) => l.current?.amount ?? null)).toEqual([35000, null]);
    expect(guide.carrying).toBe(false);
    expect(sheetSums(sheet, ON).amount).toBe(35000);
  });

  it("keeps Nopal off a sheet that hid the one line, until a guide says otherwise about the new one", () => {
    const hid = budgetFromChanges([start(), row("hide", { target: "guide.fees" })])!;
    expect(findGroup(hid, "guide")!.lines.map((l) => l.hidden)).toEqual([true, true]);
    expect(groupIsShown(findGroup(hid, "guide")!, ON)).toBe(false);
    const back = budgetFromChanges([start(), row("hide", { target: "guide.fees" }), row("unhide", { target: "guide.build" })])!;
    expect(findGroup(back, "guide")!.lines.map((l) => l.hidden)).toEqual([true, false]);
    const one = budgetFromChanges([start(), row("hide", { target: "guide.build" })])!;
    expect(findGroup(one, "guide")!.lines.map((l) => l.hidden)).toEqual([false, true]);
  });

  it("has no contingency line: the band on each line replaces it", () => {
    expect(BUDGET_GROUPS.flatMap((g) => [g.name, ...g.lines.map((l) => l.name)]).some((name) => /contingency/i.test(name))).toBe(false);
  });

  it("keeps every id unique, a line's apart from every group's, and never made from its words", () => {
    const groups = BUDGET_GROUPS.map((g) => g.id);
    const lines = BUDGET_GROUPS.flatMap((g) => g.lines.map((l) => l.id));
    expect(new Set([...groups, ...lines]).size).toBe(groups.length + lines.length);
    for (const g of BUDGET_GROUPS) for (const l of g.lines) expect(l.id.startsWith(`${g.id}.`)).toBe(true);
    for (const id of groups) expect(id).not.toContain(".");
  });

  it("starts the Beyond the build lines, and only those, marked", () => {
    expect(BUDGET_GROUPS.filter((g) => g.lines.some((l) => l.beyondBuild)).map((g) => g.id)).toEqual(["beyond"]);
    expect(BUDGET_GROUPS.find((g) => g.id === "beyond")!.lines.every((l) => l.beyondBuild)).toBe(true);
  });

  it("puts every one of Gerald's 73 CSI codes on a line or on the unmapped list, once, doors aside", () => {
    expect(Object.keys(CSI_CODES)).toHaveLength(73);
    const onLines = BUDGET_GROUPS.flatMap((g) => g.lines.flatMap((l) => l.csi));
    for (const code of onLines) expect(CSI_CODES[code], code).toBeDefined();
    for (const code of Object.keys(CSI_CODES)) {
      const count = onLines.filter((c) => c === code).length;
      const want = CSI_UNMAPPED.includes(code) ? 0 : CSI_SHARED.includes(code) ? 2 : 1;
      expect(count, `${code} ${CSI_CODES[code]}`).toBe(want);
    }
    expect(CSI_UNMAPPED).toEqual(["00000", "13000"]);
  });
});

describe("low and high are the number with the confidence applied either way", () => {
  it("HVAC at $75,000 and 80% runs $60,000 to $90,000", () => {
    expect(lowHigh({ amount: 75000, confidence: 0.8 })).toEqual({ low: 60000, high: 90000 });
  });

  it("at 100% the three are the same number, and at 0% low is nothing and high is double", () => {
    expect(lowHigh({ amount: 41000, confidence: 1 })).toEqual({ low: 41000, high: 41000 });
    expect(lowHigh({ amount: 10000, confidence: 0 })).toEqual({ low: 0, high: 20000 });
  });

  it("reads dollars and percentages the way people type them", () => {
    expect(parseDollars("$46,000")).toBe(46000);
    expect(parseDollars("about 46k")).toBeNull();
    expect(parsePercent("80%")).toBe(0.8);
    expect(parsePercent("80")).toBe(0.8);
    expect(parsePercent("120")).toBeNull();
    expect(parsePercent("sure")).toBeNull();
  });
});

describe("how sure a group of lines is, together", () => {
  it("weights each line's confidence by its cost, and agrees with the group's low and high", () => {
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 90000, 0.7), entry("systems.plumbing", 10000, 1)])!;
    const systems = findGroup(sheet, "systems")!;
    expect(groupConfidence(systems, ON)).toBeCloseTo(0.73, 10);
  });

  it("gives the group's low and high from its sum, to within a dollar a line (each line's are rounded first)", () => {
    // Figures that don't round evenly: $41,333 at 95%, $7,519 at 70%, $12,001 at 33%.
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 41333, 0.95), entry("systems.plumbing", 7519, 0.7), entry("systems.electrical", 12001, 0.33)])!;
    const systems = findGroup(sheet, "systems")!;
    const sure = groupConfidence(systems, ON)!;
    const sums = groupSums(systems, ON);
    expect(Math.abs(sums.low - sums.amount * sure)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(sums.high - sums.amount * (2 - sure))).toBeLessThanOrEqual(1.5);
  });

  it("leaves out hidden lines and, with the switch off, lines beyond the build", () => {
    const hidden = budgetFromChanges([start(), entry("systems.hvac", 90000, 0.7), entry("systems.plumbing", 10000, 1), row("hide", { target: "systems.hvac" })])!;
    expect(groupConfidence(findGroup(hidden, "systems")!, ON)).toBe(1);
    const marked = budgetFromChanges([start(), entry("systems.hvac", 90000, 0.7), entry("systems.plumbing", 10000, 1), row("mark", { target: "systems.plumbing", beyond_build: true })])!;
    expect(groupConfidence(findGroup(marked, "systems")!, OFF)).toBeCloseTo(0.7, 10);
    expect(groupConfidence(findGroup(marked, "systems")!, ON)).toBeCloseTo(0.73, 10);
  });

  it("says nothing while the lines come to nothing, or while the group carries a number a guide gave it", () => {
    expect(groupConfidence(findGroup(budgetFromChanges([start()])!, "systems")!, ON)).toBeNull();
    expect(groupConfidence(findGroup(budgetFromChanges([start(), entry("systems.hvac", 0, 0.5)])!, "systems")!, ON)).toBeNull();
    expect(groupConfidence(findGroup(budgetFromChanges([start(), entry("contractor", 108000, 0.8)])!, "contractor")!, ON)).toBeNull();
  });
});

describe("how sure the whole sheet is", () => {
  it("weights every counted cost, a carrying group as its one number, and agrees with the total's low and high", () => {
    // Systems by its lines (73% of $100,000) and Contractor carrying $100,000 at 80%.
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 90000, 0.7), entry("systems.plumbing", 10000, 1), entry("contractor", 100000, 0.8)])!;
    const sure = sheetConfidence(sheet, ON)!;
    expect(sure).toBeCloseTo(0.765, 10);
    const total = sheetSums(sheet, ON);
    expect(Math.abs(total.low - total.amount * sure)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(total.high - total.amount * (2 - sure))).toBeLessThanOrEqual(1.5);
  });

  it("follows the switch, and says nothing while the sheet comes to nothing", () => {
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 100000, 0.7), entry("beyond.land", 300000, 1)])!;
    expect(sheetConfidence(sheet, ON)).toBeCloseTo(0.925, 10);
    expect(sheetConfidence(sheet, OFF)).toBeCloseTo(0.7, 10);
    expect(sheetConfidence(budgetFromChanges([start()])!, ON)).toBeNull();
  });
});

describe("a budget exists once a guide starts it", () => {
  it("is nothing before a start row, whatever else is there", () => {
    expect(budgetFromChanges([])).toBeNull();
    expect(budgetFromChanges([entry("systems.hvac", 75000, 0.8)])).toBeNull();
  });

  it("starts as the standard list with every line empty, counting zero", () => {
    const sheet = budgetFromChanges([start()])!;
    expect(sheet.groups).toHaveLength(12);
    expect(sheet.groups.flatMap((g) => g.lines).every((l) => l.current === null && !l.hidden)).toBe(true);
    expect(sheetSums(sheet, ON)).toEqual({ amount: 0, low: 0, high: 0 });
  });
});

describe("every entry is kept, and a line's value is its latest", () => {
  const rows = [
    start(),
    entry("site.demo", 60000, 0.7),
    entry("site.demo", 41000, 0.95, { date: "2026-07-14", basis: "invoice", note: "Trent's final invoice." }),
  ];

  it("shows the latest and keeps the first", () => {
    const line = findLine(budgetFromChanges(rows)!, "site.demo")!;
    expect(line.current).toMatchObject({ amount: 41000, confidence: 0.95, basis: "invoice", note: "Trent's final invoice." });
    expect(line.low).toBe(38950);
    expect(line.high).toBe(43050);
    expect(line.history.map((h) => h.amount)).toEqual([41000, 60000]);
  });

  it("is latest by day, then by when it was saved: an estimate typed late with its own earlier day does not win", () => {
    const late = entry("site.demo", 55000, 0.8, { date: "2026-06-01", basis: "estimate" });
    const line = findLine(budgetFromChanges([...rows, late])!, "site.demo")!;
    expect(line.current!.amount).toBe(41000);
    expect(line.history.map((h) => h.amount)).toEqual([41000, 55000, 60000]);
    // Same day: the one saved later.
    const sameDay = entry("site.demo", 42000, 0.95, { date: "2026-07-14", basis: "paid" });
    expect(findLine(budgetFromChanges([...rows, sameDay])!, "site.demo")!.current!.amount).toBe(42000);
  });

  it("never changes a saved number: the fold reads rows and returns the amounts they hold", () => {
    const before = JSON.stringify(rows);
    const sheet = budgetFromChanges(rows)!;
    expect(JSON.stringify(rows)).toBe(before);
    expect(findLine(sheet, "site.demo")!.history.map((h) => h.amount).sort()).toEqual([41000, 60000]);
  });
});

describe("a group carries its own number until it is split, and is the sum of its lines after", () => {
  const carrying = [start(), entry("interiors", 54000, 0.5), entry("systems.hvac", 75000, 0.8)];

  it("shows its own entry while it carries one", () => {
    const sheet = budgetFromChanges(carrying)!;
    const interiors = findGroup(sheet, "interiors")!;
    expect(interiors.carrying).toBe(true);
    expect(groupSums(interiors, ON)).toEqual({ amount: 54000, low: 27000, high: 81000 });
  });

  it("refuses an entry on one of its lines except through the split", () => {
    const sheet = budgetFromChanges(carrying)!;
    expect(refuseEntryTarget(sheet, "interiors.paint")).toMatch(/Split it across its lines first/);
    // Another group's line is untouched by it, and the group itself takes a new guess.
    expect(refuseEntryTarget(sheet, "systems.plumbing")).toBeNull();
    expect(refuseEntryTarget(sheet, "interiors")).toBeNull();
  });

  it("refuses a group number once its lines carry their own, and on a group of one line", () => {
    const sheet = budgetFromChanges(carrying)!;
    expect(refuseEntryTarget(sheet, "systems")).toMatch(/already carry numbers/);
    expect(refuseEntryTarget(sheet, "taxes")).toMatch(/Put the number on the line/);
    expect(refuseEntryTarget(sheet, "nonsense")).toMatch(/isn't on this budget/);
  });

  it("refuses a group number no row would show: every line hidden, or a line already holding a payment", () => {
    const outside = findGroup(budgetFromChanges([start()])!, "outside")!.lines.map((l) => l.id);
    const allHidden = budgetFromChanges([start(), ...outside.map((id) => row("hide", { target: id }))])!;
    expect(refuseEntryTarget(allHidden, "outside")).toMatch(/Bring one back first/);
    const paid = budgetFromChanges([start(), row("payment", { target: outside[0], amount: 500, paid_by: "client" })])!;
    expect(refuseEntryTarget(paid, "outside")).toMatch(/already hold payments/);
    expect(refuseEntryTarget(budgetFromChanges([start()])!, "outside")).toBeNull();
  });

  it("takes only a day the calendar has, and a cost under a billion", () => {
    const ok = { amount: 41000, confidence: 0.9, basis: "guess", date: "2026-02-28" };
    expect(refuseEntryValues(ok, "2026-12-02")).toBeNull();
    expect(refuseEntryValues({ ...ok, date: "2026-02-31" }, "2026-12-02")).toMatch(/is a date/);
    expect(refuseEntryValues({ ...ok, amount: 1e12 }, "2026-12-02")).toMatch(/dollars/);
    expect(refuseEntryValues({ ...ok, note: null }, "2026-12-02")).toBeNull();
  });

  const split = [
    ...carrying,
    row("split", { target: "interiors", date: "2026-09-10", split_id: "s1", created_at: "2026-09-10T18:00:00.000Z" }),
    row("entry", { target: "interiors.drywall", amount: 12000, confidence: 0.6, basis: "estimate", date: "2026-09-10", split_id: "s1", created_at: "2026-09-10T18:00:00.000Z" }),
    row("entry", { target: "interiors.millwork", amount: 22000, confidence: 0.7, basis: "estimate", date: "2026-09-10", split_id: "s1", created_at: "2026-09-10T18:00:00.000Z" }),
  ];

  it("is the sum of its lines after, a line left empty counting zero, and the sum need not match the guess", () => {
    const interiors = findGroup(budgetFromChanges(split)!, "interiors")!;
    expect(interiors.carrying).toBe(false);
    expect(interiors.split).toEqual({ date: "2026-09-10", authorHumanId: "austin" });
    expect(groupSums(interiors, ON)).toEqual({ amount: 34000, low: 7200 + 15400, high: 16800 + 28600 });
    expect(findLine(budgetFromChanges(split)!, "interiors.paint")!.current).toBeNull();
  });

  it("keeps the group's own entries as history", () => {
    const interiors = findGroup(budgetFromChanges(split)!, "interiors")!;
    expect(interiors.ownHistory.map((h) => h.amount)).toEqual([54000]);
    expect(findLine(budgetFromChanges(split)!, "interiors.drywall")!.current!.viaSplit).toBe(true);
  });

  it("reads the group's number before the split's rows and the lines' sum with them", () => {
    // That the split row and its entries are written in one statement,
    // so no save leaves some of them, is `budgetWrites.test.ts`. Here:
    // what the sheet shows on either side of that one write.
    expect(groupSums(findGroup(budgetFromChanges(carrying)!, "interiors")!, ON).amount).toBe(54000);
    expect(groupSums(findGroup(budgetFromChanges(split)!, "interiors")!, ON).amount).toBe(34000);
  });

  it("takes lines after the split and refuses the group, and a second split", () => {
    const sheet = budgetFromChanges(split)!;
    expect(refuseEntryTarget(sheet, "interiors.paint")).toBeNull();
    expect(refuseEntryTarget(sheet, "interiors")).toMatch(/has been split/);
    expect(refuseSplit(sheet, "interiors", [{ lineId: "interiors.paint", amount: 1, confidence: 1, basis: "guess", date: "2026-09-11" }], "2026-12-02")).toMatch(/already been split/);
  });

  it("refuses a split of a group that carries nothing, of a line twice, of another group's line, and of nothing", () => {
    const sheet = budgetFromChanges(carrying)!;
    const one = { lineId: "interiors.paint", amount: 6000, confidence: 0.6, basis: "guess", date: "2026-09-10" };
    expect(refuseSplit(sheet, "interiors", [one], "2026-12-02")).toBeNull();
    expect(refuseSplit(sheet, "systems", [one], "2026-12-02")).toMatch(/isn't carrying a number/);
    expect(refuseSplit(sheet, "interiors", [one, one], "2026-12-02")).toMatch(/twice/);
    expect(refuseSplit(sheet, "interiors", [{ ...one, lineId: "systems.hvac" }], "2026-12-02")).toMatch(/isn't in Interiors/);
    expect(refuseSplit(sheet, "interiors", [], "2026-12-02")).toMatch(/at least one line/);
    expect(refuseSplit(sheet, "interiors", [{ ...one, confidence: 1.2 }], "2026-12-02")).toMatch(/Paint: Confidence/);
  });

  it("totals the sheet as the sum of its groups", () => {
    const sheet = budgetFromChanges(split)!;
    const sums = sheet.groups.map((g) => groupSums(g, ON));
    expect(sheetSums(sheet, ON)).toEqual({
      amount: sums.reduce((t, s) => t + s.amount, 0),
      low: sums.reduce((t, s) => t + s.low, 0),
      high: sums.reduce((t, s) => t + s.high, 0),
    });
    expect(sheetSums(sheet, ON).amount).toBe(34000 + 75000);
  });
});

describe("what an entry may be", () => {
  const ok = { amount: 1000, confidence: 0.8, basis: "estimate", date: "2026-12-02" };
  it("is a number of dollars, a confidence from 0 to 100%, one of four bases, and a day that has happened", () => {
    expect(refuseEntryValues(ok, "2026-12-02")).toBeNull();
    expect(refuseEntryValues({ ...ok, date: "2026-04-22" }, "2026-12-02")).toBeNull();
    expect(refuseEntryValues({ ...ok, amount: -1 }, "2026-12-02")).toMatch(/dollars/);
    expect(refuseEntryValues({ ...ok, confidence: 1.01 }, "2026-12-02")).toMatch(/0 to 100%/);
    expect(refuseEntryValues({ ...ok, basis: "hunch" }, "2026-12-02")).toMatch(/based on/);
    expect(refuseEntryValues({ ...ok, date: "2026-12-03" }, "2026-12-02")).toMatch(/today or earlier/);
    expect(refuseEntryValues({ ...ok, note: "x".repeat(601) }, "2026-12-02")).toMatch(/under 600/);
  });

  it("needs no linked document for any basis: paid is the guide's word", () => {
    for (const basis of ["guess", "estimate", "invoice", "paid"]) expect(refuseEntryValues({ ...ok, basis }, "2026-12-02")).toBeNull();
  });
});

describe("a payment on a line: a cost the client paid themselves", () => {
  const pay = (id: string, target: string, amount: number, fields: Partial<BudgetChange> = {}) => ({ ...row("payment", { target, amount, paid_by: "client", ...fields }), _id: id });
  const rows = [start(), entry("site.demo", 41000, 0.95, { basis: "invoice" }), entry("systems.hvac", 75000, 0.8)];

  it("is kept on its line, newest first, with its day and what it was", () => {
    const sheet = budgetFromChanges([...rows, pay("p1", "site.demo", 2500, { date: "2026-07-14", note: "Air testing" }), pay("p2", "site.demo", 900, { date: "2026-08-02" })])!;
    const line = findLine(sheet, "site.demo")!;
    expect(line.payments.map((p) => [p.id, p.amount, p.date, p.note, p.paidBy])).toEqual([
      ["p2", 900, "2026-08-02", "", "client"],
      ["p1", 2500, "2026-07-14", "Air testing", "client"],
    ]);
    expect(paymentsTotal(line)).toBe(3400);
    expect(findLine(sheet, "systems.hvac")!.payments).toEqual([]);
  });

  it("never changes the line's cost, its history, or any total", () => {
    const without = budgetFromChanges(rows)!;
    const withPay = budgetFromChanges([...rows, pay("p1", "site.demo", 2500), pay("p2", "systems.hvac", 99999)])!;
    for (const on of [true, false]) expect(sheetSums(withPay, { beyondBuild: on })).toEqual(sheetSums(without, { beyondBuild: on }));
    expect(findLine(withPay, "site.demo")!.current).toEqual(findLine(without, "site.demo")!.current);
    expect(findLine(withPay, "site.demo")!.history).toEqual(findLine(without, "site.demo")!.history);
  });

  it("taken back, it is off the sheet, and only that one", () => {
    const sheet = budgetFromChanges([...rows, pay("p1", "site.demo", 2500), pay("p2", "site.demo", 900), row("void", { target: "p1" })])!;
    expect(findLine(sheet, "site.demo")!.payments.map((p) => p.id)).toEqual(["p2"]);
  });

  it("is refused off the sheet, on a hidden line, for nothing, for a day that hasn't happened, or with nobody named", () => {
    const sheet = budgetFromChanges([...rows, row("hide", { target: "site.utilities" })])!;
    const ok = { amount: 2500, date: "2026-07-14", paidBy: "client" };
    expect(refusePayment(sheet, "site.demo", ok, "2026-12-02")).toBeNull();
    // A line with no cost yet still takes one: it may be the first we hear of it.
    expect(refusePayment(sheet, "site.prep", ok, "2026-12-02")).toBeNull();
    expect(refusePayment(sheet, "no.such", ok, "2026-12-02")).toMatch(/isn't on this budget/);
    expect(refusePayment(sheet, "site", ok, "2026-12-02")).toMatch(/isn't on this budget/);
    expect(refusePayment(sheet, "site.utilities", ok, "2026-12-02")).toMatch(/hidden/);
    for (const amount of [0, -5, Number.NaN, "2500"]) expect(refusePayment(sheet, "site.demo", { ...ok, amount }, "2026-12-02")).toMatch(/more than zero/);
    expect(refusePayment(sheet, "site.demo", { ...ok, date: "2026-12-03" }, "2026-12-02")).toMatch(/today or earlier/);
    expect(refusePayment(sheet, "site.demo", { ...ok, paidBy: "someone" }, "2026-12-02")).toMatch(/who paid/);
  });

  it("lands on a line of a group still carrying one cost, where an entry would be refused", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), pay("p1", "contractor.fee", 1200)])!;
    const id = "contractor.fee";
    expect(findLine(sheet, id)!.payments).toHaveLength(1);
    expect(refuseEntryTarget(sheet, id)).toMatch(/carrying/);
    expect(refusePayment(sheet, id, { amount: 1200, date: "2026-07-14", paidBy: "client" }, "2026-12-02")).toBeNull();
  });
});

describe("beyond the build", () => {
  const rows = [
    start(),
    entry("beyond.land", 400000, 1, { basis: "paid" }),
    entry("design.outside", 11000, 0.9),
    entry("systems.hvac", 75000, 0.8),
    row("mark", { target: "design.outside", beyond_build: true }),
  ];

  it("with the switch on, marked lines are on the sheet and in every total", () => {
    const sheet = budgetFromChanges(rows)!;
    expect(findLine(sheet, "design.outside")!.beyondBuild).toBe(true);
    expect(sheetSums(sheet, ON).amount).toBe(486000);
    expect(shownLines(findGroup(sheet, "beyond")!, ON)).toHaveLength(3);
  });

  it("with it off, they are gone from the sheet, their group's sum and the total", () => {
    const sheet = budgetFromChanges(rows)!;
    expect(shownLines(findGroup(sheet, "beyond")!, OFF)).toHaveLength(0);
    expect(shownLines(findGroup(sheet, "design")!, OFF)).toHaveLength(0);
    expect(groupSums(findGroup(sheet, "beyond")!, OFF)).toEqual({ amount: 0, low: 0, high: 0 });
    expect(groupSums(findGroup(sheet, "design")!, OFF).amount).toBe(0);
    expect(sheetSums(sheet, OFF)).toEqual({ amount: 75000, low: 60000, high: 90000 });
  });

  it("a mark can be taken off again, and the latest one stands", () => {
    const sheet = budgetFromChanges([...rows, row("mark", { target: "design.outside", beyond_build: false }), row("mark", { target: "beyond.land", beyond_build: false })])!;
    expect(findLine(sheet, "design.outside")!.beyondBuild).toBe(false);
    expect(sheetSums(sheet, OFF).amount).toBe(486000);
  });

  it("a group still carrying one guess is out with the switch off only when every line it shows is marked", () => {
    const direct = budgetFromChanges([start(), entry("beyond", 500000, 0.9)])!;
    expect(sheetSums(direct, ON).amount).toBe(500000);
    expect(sheetSums(direct, OFF).amount).toBe(0);
    const mixed = budgetFromChanges([start(), entry("interiors", 54000, 0.5), row("mark", { target: "interiors.paint", beyond_build: true })])!;
    expect(sheetSums(mixed, OFF).amount).toBe(54000);
  });
});

describe("lines a project hides and adds", () => {
  const rows = [
    start(),
    entry("site.utilities", 8000, 0.5),
    entry("site.demo", 60000, 0.7),
    row("hide", { target: "site.utilities" }),
    row("add-line", { target: "interiors.x-abc", group_id: "interiors", name: "Increase family room" }),
    entry("interiors.x-abc", 50000, 0.6),
  ];

  it("a hidden line shows nothing and counts nothing, and keeps its history", () => {
    const sheet = budgetFromChanges(rows)!;
    const site = findGroup(sheet, "site")!;
    expect(shownLines(site, ON).map((l) => l.id)).toEqual(["site.demo", "site.prep"]);
    expect(groupSums(site, ON).amount).toBe(60000);
    expect(findLine(sheet, "site.utilities")!.history).toHaveLength(1);
    expect(refuseEntryTarget(sheet, "site.utilities")).toMatch(/hidden/);
  });

  it("comes back, with its number, when a guide unhides it", () => {
    const sheet = budgetFromChanges([...rows, row("unhide", { target: "site.utilities" })])!;
    expect(groupSums(findGroup(sheet, "site")!, ON).amount).toBe(68000);
  });

  it("a group carrying one number keeps a line showing, and a line holding documents is not hidden", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), row("hide", { target: "contractor.conditions" }), row("hide", { target: "contractor.supervision" }), row("hide", { target: "contractor.fee" })])!;
    expect(refuseHide(sheet, "contractor.insurance")).toMatch(/carrying one number/);
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo")).toBeNull();
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo", 2)).toMatch(/documents linked. Unlink them first/);
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo", 1)).toMatch(/a document linked. Unlink it first/);
    expect(refuseHide(budgetFromChanges(rows)!, "nonsense")).toMatch(/isn't on this budget/);
  });

  it("a group with no line showing counts nothing, its own number included: the total never holds a figure no row shows", () => {
    // Rows a refusal would not let a guide write; the fold still must not count them.
    const all = ["conditions", "supervision", "fee", "insurance"].map((l) => row("hide", { target: `contractor.${l}` }));
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), entry("taxes.taxes", 30000, 0.8), ...all])!;
    const contractor = findGroup(sheet, "contractor")!;
    expect(groupIsShown(contractor, ON)).toBe(false);
    expect(groupSums(contractor, ON)).toEqual({ amount: 0, low: 0, high: 0 });
    expect(sheetSums(sheet, ON).amount).toBe(30000);
  });

  it("an added line sits in its group after the standard ones, carries no CSI codes, and counts like any other", () => {
    const sheet = budgetFromChanges(rows)!;
    const interiors = findGroup(sheet, "interiors")!;
    const added = interiors.lines[interiors.lines.length - 1];
    expect(added).toMatchObject({ id: "interiors.x-abc", name: "Increase family room", added: true, csi: [] });
    expect(groupSums(interiors, ON)).toEqual({ amount: 50000, low: 30000, high: 70000 });
    expect(sheetSums(sheet, ON).amount).toBe(110000);
  });
});

describe("a line's history hangs off its id, so its words can change", () => {
  it("rows name a line by its id and never hold its words; the sheet takes the words from the list as it stands", () => {
    const def = budgetLine("site.demo")!.line;
    const rows = [start(), entry(def.id, 60000, 0.7), entry(def.id, 41000, 0.95, { date: "2026-07-14" })];
    expect(JSON.stringify(rows)).not.toContain(def.name);
    // The sheet takes the words from the list as it stands today: reword
    // the list and the same rows show under the new words.
    const line = findLine(budgetFromChanges(rows)!, def.id)!;
    expect(line.name).toBe(def.name);
    expect(line.history).toHaveLength(2);
  });
});

describe("linked documents and their support", () => {
  const cost = (fileId: string, kind: string, amount: string, fields: Partial<NonNullable<CostRow["cost"]>> = {}, folders = ["costs"]): CostRow => ({
    fileId,
    kind,
    folders,
    cost: { vendor: `Vendor ${fileId}`, amount, currency: "USD", date: "2026-09-09", status: "correct", ...fields },
  });
  const rows: CostRow[] = [
    cost("bid", "bid", "28000.00"),
    cost("inv1", "invoice", "14200.00"),
    cost("inv2", "invoice", "800.00", { status: "accepted" }),
    cost("rec", "receipt", "14200.00"),
    cost("stale", "estimate", "11800.00", { status: "unconfirmed" }),
    cost("cad", "invoice", "500.00", { currency: "CAD" }),
    { fileId: "photo", kind: "photo", folders: ["gallery"], cost: null },
  ];
  const links = ["bid", "inv1", "inv2", "rec", "stale"].map((file_id) => ({ file_id, line_id: "interiors.millwork" }));

  it("only a confirmed cost in US dollars can be linked", () => {
    expect(refuseLink(rows[0])).toBeNull();
    expect(refuseLink(rows[2])).toBeNull();
    expect(refuseLink(rows[4])).toMatch(/Confirm that cost first/);
    expect(refuseLink(rows[5])).toMatch(/US dollars/);
    expect(refuseLink(rows[6])).toMatch(/isn't one of this project's cost files/);
    expect(refuseLink(undefined)).toMatch(/isn't one of this project's cost files/);
  });

  it("is one sum per kind over a line's confirmed documents, never a sum across kinds", () => {
    const support = supportFor(linkedDocuments(links, rows)["interiors.millwork"]);
    expect(support).toEqual([
      { kind: "bid", total: 28000, count: 1 },
      { kind: "invoice", total: 15000, count: 2 },
      { kind: "receipt", total: 14200, count: 1 },
    ]);
    // The bid, its invoices and the receipt for one of them are the same
    // work three times; nothing here adds them together.
    expect(support.some((s) => s.total === 28000 + 15000 + 14200)).toBe(false);
  });

  it("a linked document whose confirmation goes stale stays linked, reads unconfirmed, and drops out of the support", () => {
    const docs = linkedDocuments(links, rows)["interiors.millwork"];
    expect(docs.find((d) => d.fileId === "stale")).toMatchObject({ confirmed: false, kind: "estimate" });
    expect(supportFor(docs).find((s) => s.kind === "estimate")).toBeUndefined();
    // Confirmed again, it counts again; the link never moved.
    const again = rows.map((r) => (r.fileId === "stale" ? cost("stale", "estimate", "11800.00") : r));
    expect(supportFor(linkedDocuments(links, again)["interiors.millwork"]).find((s) => s.kind === "estimate")).toEqual({ kind: "estimate", total: 11800, count: 1 });
  });

  it("a link whose file is gone or re-filed out of Costs reads unconfirmed too", () => {
    const gone = linkedDocuments([{ file_id: "nowhere", line_id: "site.demo" }], rows)["site.demo"][0];
    expect(gone).toMatchObject({ confirmed: false, amount: null, kind: "document" });
    const refiled = linkedDocuments([{ file_id: "inv1", line_id: "site.demo" }], [{ ...rows[1], kind: "drawing", folders: ["documents"] }])["site.demo"][0];
    expect(refiled.confirmed).toBe(false);
  });

  it("never changes the guide's number: the support is worked out beside the sheet, from links and cost rows alone", () => {
    const changes = [start(), entry("interiors.millwork", 22000, 0.7)];
    const before = JSON.stringify(changes);
    const sheet = budgetFromChanges(changes)!;
    const support = supportFor(linkedDocuments(links, rows)["interiors.millwork"]);
    expect(support.map((s) => s.total)).not.toContain(22000);
    expect(findLine(sheet, "interiors.millwork")!.current!.amount).toBe(22000);
    expect(JSON.stringify(changes)).toBe(before);
    expect(sheetSums(sheet, ON).amount).toBe(22000);
  });

  it("offers a guide only confirmed dollar costs that are not on a line yet", () => {
    expect(linkableDocuments(rows, links)).toEqual([]);
    expect(linkableDocuments(rows, links.slice(0, 1)).map((d) => d.fileId).sort()).toEqual(["inv1", "inv2", "rec"]);
  });

  it("sends a reader without costs a confirmed document's vendor, kind, date and amount, and nothing of an unconfirmed reading", () => {
    const docs = linkedDocuments(links, rows)["interiors.millwork"];
    const confirmed = documentForClient(docs.find((d) => d.fileId === "inv1")!, undefined);
    expect(Object.keys(confirmed).sort()).toEqual(["amount", "confirmed", "date", "fileId", "kind", "vendor"]);
    expect(confirmed).toMatchObject({ vendor: "Vendor inv1", kind: "invoice", date: "2026-09-09", amount: 14200, confirmed: true });
    // Read again since it was linked: the new reading names another
    // vendor and kind. A client is told what was confirmed at the link.
    const reread = linkedDocuments([{ file_id: "stale", line_id: "x" }], [cost("stale", "bid", "99000.00", { status: "unconfirmed", vendor: "Somebody Else LLC" })])["x"][0];
    expect(reread).toMatchObject({ vendor: "Somebody Else LLC", kind: "bid", amount: 99000 });
    expect(documentForClient(reread, { file_id: "stale", line_id: "x", vendor: "Saguaro Floors", kind: "estimate" })).toEqual({ fileId: "stale", vendor: "Saguaro Floors", kind: "estimate", date: null, amount: null, confirmed: false });
    // A link from before it carried a name: nothing of the reading at all.
    expect(documentForClient(reread, { file_id: "stale", line_id: "x" })).toEqual({ fileId: "stale", vendor: "A document", kind: "document", date: null, amount: null, confirmed: false });
  });

  describe("the sheet as each reader is sent it", () => {
    const changes = [start(), entry("interiors.millwork", 22000, 0.7), entry("site.utilities", 8000, 0.5, { note: "Old guess." }), row("hide", { target: "site.utilities" })];
    const sheet = budgetFromChanges(changes)!;
    const named = [...links.map((l) => ({ ...l, vendor: "Linked As", kind: "estimate" })), { file_id: "inv1-hidden", line_id: "site.utilities", vendor: "Hidden Co", kind: "invoice" }];
    const all = [...rows, cost("inv1-hidden", "invoice", "700.00")];
    const client = budgetPageFor({ sheet, links: named, rows: all, features: ["budgetSheet"] });
    const crafter = budgetPageFor({ sheet, links: named, rows: all, features: ["budgetSheet", "costs"] });
    const guide = budgetPageFor({ sheet, links: named, rows: all, features: ["budgetSheet", "costs", "budget"] });

    it("a client gets no unconfirmed reading, no list to pick from, and can't write", () => {
      expect(client.canWrite).toBe(false);
      expect(client.linkable).toEqual([]);
      const stale = client.documents["interiors.millwork"].find((d) => d.fileId === "stale")!;
      expect(stale).toEqual({ fileId: "stale", vendor: "Linked As", kind: "estimate", date: null, amount: null, confirmed: false });
      expect(JSON.stringify(client)).not.toContain("11800");
      expect(JSON.stringify(client)).not.toContain("Vendor stale");
      // Confirmed ones in full.
      expect(client.documents["interiors.millwork"].find((d) => d.fileId === "bid")).toMatchObject({ amount: 28000, confirmed: true });
    });

    it("a hidden line, its history, its note and its documents go only to whoever writes", () => {
      for (const page of [client, crafter]) {
        expect(findLine(page.sheet, "site.utilities")).toBeNull();
        expect(page.documents["site.utilities"]).toBeUndefined();
        expect(JSON.stringify(page)).not.toContain("Old guess.");
        expect(JSON.stringify(page)).not.toContain("Hidden Co");
      }
      expect(findLine(guide.sheet, "site.utilities")!.hidden).toBe(true);
      expect(guide.documents["site.utilities"]).toHaveLength(1);
    });

    it("someone with costs who doesn't write sees current readings and still gets no list; a guide gets both", () => {
      expect(crafter.documents["interiors.millwork"].find((d) => d.fileId === "stale")).toMatchObject({ vendor: "Vendor stale", amount: 11800, confirmed: false });
      expect(crafter.linkable).toEqual([]);
      expect(crafter.canWrite).toBe(false);
      expect(guide.canWrite).toBe(true);
      expect(guide.linkable.map((d) => d.fileId)).toEqual([]);
      expect(budgetPageFor({ sheet, links: named.slice(0, 1), rows: all, features: ["budgetSheet", "costs", "budget"] }).linkable.length).toBeGreaterThan(0);
    });

    it("the gate opens a linked file only when its line is on the sheet and its reading is confirmed now", () => {
      const row = (id: string) => all.find((r) => r.fileId === id);
      expect(linkedFileIsOpen(sheet, { file_id: "inv1", line_id: "interiors.millwork" }, row("inv1"))).toBe(true);
      expect(linkedFileIsOpen(sheet, { file_id: "stale", line_id: "interiors.millwork" }, row("stale"))).toBe(false);
      expect(linkedFileIsOpen(sheet, { file_id: "inv1-hidden", line_id: "site.utilities" }, row("inv1-hidden"))).toBe(false);
      expect(linkedFileIsOpen(sheet, { file_id: "inv1", line_id: "no.such" }, row("inv1"))).toBe(false);
      expect(linkedFileIsOpen(sheet, { file_id: "gone", line_id: "interiors.millwork" }, undefined)).toBe(false);
    });
  });
});
