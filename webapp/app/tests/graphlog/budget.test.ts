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
import { BUDGET_GROUPS, PHASES, type Phase, CSI_CODES, CSI_SHARED, CSI_UNMAPPED, budgetLine, lowHigh, parseDollars, parsePercent } from "robustness-core/data/budgetLines";
import {
  budgetFromChanges,
  budgetPageFor,
  documentForClient,
  ROUTES,
  budgetSignals,
  firstDayOf,
  findGroup,
  groupClosedOut,
  groupConfidence,
  groupPaid,
  lineSignal,
  sheetPaid,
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
  cameInUnder,
  carriesHere,
  lineUnder,
  taxBase,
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
  it("is 13 groups holding 48 lines, in the order a house goes together", () => {
    expect(BUDGET_GROUPS.map((g) => g.name)).toEqual([
      "Nopal guide",
      "design and engineering",
      "permits and fees",
      "site",
      "structure",
      "enclosure",
      "cladding",
      "systems",
      "interiors",
      "outside",
      "contractor",
      "taxes",
      "beyond the build",
    ]);
    expect(BUDGET_GROUPS.flatMap((g) => g.lines)).toHaveLength(48);
  });

  it("keeps what was saved on Nopal's one line when the list gave it two (2026-12-07)", () => {
    // `guide.fees` was the whole fee on one line. The id stays on the
    // first of the two, so the number and the total don't move.
    const sheet = budgetFromChanges([start(), entry("guide.fees", 35000, 1, { basis: "paid" })])!;
    const guide = findGroup(sheet, "guide")!;
    expect(guide.lines.map((l) => l.name)).toEqual(["discovery", "design and permitting", "build"]);
    expect(guide.lines.map((l) => l.current?.amount ?? null)).toEqual([35000, null, null]);
    expect(guide.carrying).toBe(false);
    expect(sheetSums(sheet, ON).amount).toBe(35000);
  });

  it("keeps Nopal off a sheet that hid the one line, until a guide says otherwise about the new one", () => {
    const hid = budgetFromChanges([start(), row("hide", { target: "guide.fees" })])!;
    expect(findGroup(hid, "guide")!.lines.map((l) => l.hidden)).toEqual([true, true, true]);
    expect(groupIsShown(findGroup(hid, "guide")!, ON)).toBe(false);
    const back = budgetFromChanges([start(), row("hide", { target: "guide.fees" }), row("unhide", { target: "guide.build" })])!;
    expect(findGroup(back, "guide")!.lines.map((l) => l.hidden)).toEqual([true, true, false]);
    const one = budgetFromChanges([start(), row("hide", { target: "guide.build" })])!;
    expect(findGroup(one, "guide")!.lines.map((l) => l.hidden)).toEqual([false, false, true]);
  });

  it("gives every line one phase, and reads the sheet by any of them, alone or together", () => {
    const sheet = budgetFromChanges([start(), entry("guide.fees", 10000, 1), entry("guide.permitting", 12000, 1), entry("guide.build", 54000, 0.8), entry("contractor.precon", 5000, 1), entry("systems.hvac", 70000, 1), entry("beyond.land", 300000, 1)])!;
    const lines = sheet.groups.flatMap((g) => g.lines);
    expect(lines.every((l) => PHASES.includes(l.phase))).toBe(true);
    expect(findGroup(sheet, "guide")!.lines.map((l) => l.phase)).toEqual(["discovery", "design", "build"]);
    expect(findLine(sheet, "contractor.design")!.phase).toBe("design");
    expect(findLine(sheet, "contractor.precon")!.phase).toBe("design");
    const of = (phase: Phase, beyondBuild = false) => sheetSums(sheet, { beyondBuild, phases: [phase] }).amount;
    expect(of("discovery")).toBe(10000);
    expect(of("design")).toBe(17000);
    expect(of("build")).toBe(124000);
    // A line beyond the build is outside the phases: its own chip decides it, whatever phases are on.
    expect(of("discovery", true)).toBe(310000);
    expect(of("build", true)).toBe(424000);
    // Phases read together add up, and all three are the whole project.
    expect(sheetSums(sheet, { beyondBuild: true, phases: ["discovery", "build"] }).amount).toBe(434000);
    expect(sheetSums(sheet, { beyondBuild: false, phases: ["discovery", "build"] }).amount).toBe(134000);
    expect(sheetSums(sheet, { beyondBuild: true, phases: [...PHASES] })).toEqual(sheetSums(sheet, ON));
    expect(sheetSums(sheet, { beyondBuild: false, phases: [] }).amount).toBe(0);
    // The phases come to the whole: nothing is counted twice or left out.
    expect(of("discovery") + of("design") + of("build")).toBe(sheetSums(sheet, { beyondBuild: false }).amount);
    expect(shownLines(findGroup(sheet, "contractor")!, { beyondBuild: true, phases: ["design"] }).map((l) => l.name)).toEqual(["integrated design", "preconstruction"]);
    // A line a project adds takes its group's phase.
    const added = budgetFromChanges([start(), row("add-line", { target: "design.x-1", group_id: "design", name: "Survey" })])!;
    expect(findLine(added, "design.x-1")!.phase).toBe("design");
  });

  it("counts a group's one number in the group's own phase and no other", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8)])!;
    const contractor = findGroup(sheet, "contractor")!;
    expect(contractor.carrying).toBe(true);
    expect(groupSums(contractor, { beyondBuild: true, phases: ["build"] }).amount).toBe(108000);
    expect(groupSums(contractor, { beyondBuild: true, phases: ["design"] }).amount).toBe(0);
    expect(carriesHere(contractor, { beyondBuild: true, phases: ["design"] })).toBe(false);
    expect(groupSums(contractor, { beyondBuild: true, phases: ["discovery", "build"] }).amount).toBe(108000);
    // The beyond group's one number is outside the phases, as its lines are.
    const land = budgetFromChanges([start(), entry("beyond", 400000, 1)])!;
    expect(sheetSums(land, { beyondBuild: true, phases: ["discovery"] }).amount).toBe(400000);
    expect(sheetSums(land, { beyondBuild: false, phases: ["build"] }).amount).toBe(0);
    expect(sheetSums(sheet, { beyondBuild: true, phases: ["design"] }).amount + sheetSums(sheet, { beyondBuild: true, phases: ["build"] }).amount).toBe(108000);
  });

  it("has no contingency line: the band on each line replaces it", () => {
    expect(BUDGET_GROUPS.flatMap((g) => [g.name, ...g.lines.map((l) => l.name)]).some((name) => /contingency/i.test(name))).toBe(false);
  });

  it("keeps every id unique, a line's apart from every group's, and never made from its words", () => {
    const groups = BUDGET_GROUPS.map((g) => g.id);
    const lines = BUDGET_GROUPS.flatMap((g) => g.lines.map((l) => l.id));
    expect(new Set([...groups, ...lines]).size).toBe(groups.length + lines.length);
    // One line moved group and kept its id, so its saved rows stay: cladding's first line.
    const moved = ["envelope.cladding"];
    for (const g of BUDGET_GROUPS) for (const l of g.lines) expect(moved.includes(l.id) || l.id.startsWith(`${g.id}.`)).toBe(true);
    expect(BUDGET_GROUPS.find((g) => g.id === "cladding")!.lines.map((l) => l.id)).toEqual(["envelope.cladding", "cladding.metal", "cladding.wood", "cladding.trim"]);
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
    expect(sheet.groups).toHaveLength(13);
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

  it("takes a cost on one of its lines (the write makes it that group's split)", () => {
    const sheet = budgetFromChanges(carrying)!;
    expect(refuseEntryTarget(sheet, "interiors.paint")).toBeNull();
    expect(refuseEntryTarget(sheet, "systems.plumbing")).toBeNull();
  });

  it("takes no number of its own: not a new one over the one it carries, and not a first one", () => {
    const sheet = budgetFromChanges(carrying)!;
    // Still carrying one from before: read as saved, changed only by splitting.
    expect(refuseEntryTarget(sheet, "interiors")).toMatch(/Put a cost on one of its lines to replace it/);
    // Lines with costs, lines with nothing, and a sheet just started: a cost goes on a line.
    expect(refuseEntryTarget(sheet, "systems")).toMatch(/Put the cost on a line/);
    expect(refuseEntryTarget(sheet, "outside")).toMatch(/Put the cost on a line/);
    expect(refuseEntryTarget(budgetFromChanges([start()])!, "outside")).toMatch(/Put the cost on a line/);
    expect(refuseEntryTarget(sheet, "taxes")).toMatch(/Put the number on the line/);
    expect(refuseEntryTarget(sheet, "nonsense")).toMatch(/isn't on this budget/);
    // Every group on the list, on a fresh sheet: none takes an entry.
    const fresh = budgetFromChanges([start()])!;
    for (const g of fresh.groups) expect(refuseEntryTarget(fresh, g.id), g.id).not.toBeNull();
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
    expect(refuseSplit(sheet, "interiors", [{ ...one, lineId: "systems.hvac" }], "2026-12-02")).toMatch(/isn't in interiors/);
    expect(refuseSplit(sheet, "interiors", [], "2026-12-02")).toMatch(/at least one line/);
    expect(refuseSplit(sheet, "interiors", [{ ...one, confidence: 1.2 }], "2026-12-02")).toMatch(/paint: Confidence/);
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

  it("needs no linked document for any basis", () => {
    for (const basis of ["guess", "estimate", "invoice"]) expect(refuseEntryValues({ ...ok, basis }, "2026-12-02")).toBeNull();
  });

  it("no longer takes paid as a basis: what was paid is a payment (2026-12-07)", () => {
    expect(refuseEntryValues({ ...ok, basis: "paid" }, "2026-12-02")).toMatch(/Record what was paid as a payment/);
    // An entry saved as paid before then still reads as it was saved.
    const sheet = budgetFromChanges([start(), entry("guide.fees", 35000, 1, { basis: "paid" })])!;
    expect(findLine(sheet, "guide.fees")!.current!.basis).toBe("paid");
  });
});

describe("a payment on a line", () => {
  const pay = (id: string, target: string, amount: number, fields: Partial<BudgetChange> = {}) => ({ ...row("payment", { target, amount, route: "gc", ...fields }), _id: id });
  const rows = [start(), entry("site.demo", 41000, 0.95, { basis: "invoice" }), entry("systems.hvac", 75000, 0.8)];

  it("is kept on its line, newest first, with its day and what it was", () => {
    const sheet = budgetFromChanges([...rows, pay("p1", "site.demo", 2500, { date: "2026-07-14", note: "Air testing" }), pay("p2", "site.demo", 900, { date: "2026-08-02" })])!;
    const line = findLine(sheet, "site.demo")!;
    expect(line.payments.map((p) => [p.id, p.amount, p.date, p.note, p.route])).toEqual([
      ["p2", 900, "2026-08-02", "", "gc"],
      ["p1", 2500, "2026-07-14", "Air testing", "gc"],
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

  it("is refused off the sheet, on a hidden line, for nothing, for a day that hasn't happened, or with no route", () => {
    const sheet = budgetFromChanges([...rows, row("hide", { target: "site.utilities" })])!;
    const ok = { amount: 2500, date: "2026-07-14", route: "coordinated" };
    expect(refusePayment(sheet, "site.demo", ok, "2026-12-02")).toBeNull();
    // A line with no cost yet still takes one: it may be the first we hear of it.
    expect(refusePayment(sheet, "site.prep", ok, "2026-12-02")).toBeNull();
    expect(refusePayment(sheet, "no.such", ok, "2026-12-02")).toMatch(/isn't on this budget/);
    expect(refusePayment(sheet, "site", ok, "2026-12-02")).toMatch(/isn't on this budget/);
    expect(refusePayment(sheet, "site.utilities", ok, "2026-12-02")).toMatch(/hidden/);
    for (const amount of [0, -5, Number.NaN, "2500"]) expect(refusePayment(sheet, "site.demo", { ...ok, amount }, "2026-12-02")).toMatch(/more than zero/);
    expect(refusePayment(sheet, "site.demo", { ...ok, date: "2026-12-03" }, "2026-12-02")).toMatch(/today or earlier/);
    for (const route of ["someone", "", undefined, "paid"]) expect(refusePayment(sheet, "site.demo", { ...ok, route }, "2026-12-02")).toMatch(/which way it was paid/);
    for (const route of ROUTES) expect(refusePayment(sheet, "site.demo", { ...ok, route }, "2026-12-02")).toBeNull();
  });

  it("reads a payment from before routes (the client paid it) as the client's own", () => {
    const sheet = budgetFromChanges([...rows, { ...row("payment", { target: "site.demo", amount: 2500, paid_by: "client" }), _id: "old" }])!;
    expect(findLine(sheet, "site.demo")!.payments.map((p) => p.route)).toEqual(["client"]);
  });

  it("lands on a line of a group still carrying one cost", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), pay("p1", "contractor.fee", 1200)])!;
    const id = "contractor.fee";
    expect(findLine(sheet, id)!.payments).toHaveLength(1);
    expect(refusePayment(sheet, id, { amount: 1200, date: "2026-07-14", route: "gc" }, "2026-12-02")).toBeNull();
  });
});

describe("paid to date: what the payments come to", () => {
  const pay = (id: string, target: string, amount: number, fields: Partial<BudgetChange> = {}) => ({ ...row("payment", { target, amount, route: "gc", ...fields }), _id: id });
  const rows = [
    start(),
    entry("systems.hvac", 75000, 0.8),
    entry("systems.plumbing", 35000, 0.6),
    entry("beyond.land", 400000, 1),
    pay("p1", "systems.hvac", 20000),
    pay("p2", "systems.hvac", 15000),
    pay("p3", "systems.plumbing", 5000),
    pay("p4", "beyond.land", 400000, { route: "client" }),
  ];

  it("sums a line's payments, a group's lines and the sheet, and leaves out what a taken-back payment was", () => {
    const sheet = budgetFromChanges([...rows, row("void", { target: "p2" })])!;
    expect(paymentsTotal(findLine(sheet, "systems.hvac")!)).toBe(20000);
    expect(groupPaid(findGroup(sheet, "systems")!, ON)).toBe(25000);
    expect(sheetPaid(sheet, ON)).toBe(425000);
  });

  it("follows the switch and a hide, as the costs do", () => {
    const sheet = budgetFromChanges([...rows, row("hide", { target: "systems.plumbing" })])!;
    expect(groupPaid(findGroup(sheet, "systems")!, ON)).toBe(35000);
    expect(sheetPaid(sheet, OFF)).toBe(35000);
  });

  it("counts payments under a group still carrying one number", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), pay("p1", "contractor.fee", 1200)])!;
    expect(groupPaid(findGroup(sheet, "contractor")!, ON)).toBe(1200);
  });
});

describe("a line closed out", () => {
  it("says what it came in under when the close carried the cost it came down from; reopening forgets it", () => {
    const rows = [start(), entry("site.demo", 50000, 0.8), row("payment", { target: "site.demo", amount: 46000, route: "gc" }), entry("site.demo", 46000, 1), row("close", { target: "site.demo", amount: 50000 })];
    const closed = findLine(budgetFromChanges(rows)!, "site.demo")!;
    expect(closed.closedFrom).toBe(50000);
    expect(lineUnder(closed)).toBe(4000);
    expect(cameInUnder([closed])).toBe(4000);
    const plain = findLine(budgetFromChanges([...rows.slice(0, 4), row("close", { target: "site.demo" })])!, "site.demo")!;
    expect(lineUnder(plain)).toBe(0);
    const again = findLine(budgetFromChanges([...rows, row("reopen", { target: "site.demo" }), row("close", { target: "site.demo" })])!, "site.demo")!;
    expect(again.closedOut).toBe(true);
    expect(lineUnder(again)).toBe(0);
  });

  it("is a mark a guide sets and takes back; the cost and what was paid stay as they are", () => {
    const rows = [start(), entry("site.demo", 41000, 0.95), { ...row("payment", { target: "site.demo", amount: 38000, route: "gc" }), _id: "p1" }];
    const open = budgetFromChanges(rows)!;
    const closed = budgetFromChanges([...rows, row("close", { target: "site.demo" })])!;
    expect(findLine(open, "site.demo")!.closedOut).toBe(false);
    expect(findLine(closed, "site.demo")!.closedOut).toBe(true);
    expect(findLine(closed, "site.demo")!.current!.amount).toBe(41000);
    expect(paymentsTotal(findLine(closed, "site.demo")!)).toBe(38000);
    expect(sheetSums(closed, ON)).toEqual(sheetSums(open, ON));
    const again = budgetFromChanges([...rows, row("close", { target: "site.demo" }), row("reopen", { target: "site.demo" })])!;
    expect(findLine(again, "site.demo")!.closedOut).toBe(false);
  });

  it("closes a group only when every line it shows is closed", () => {
    const rows = [start(), entry("structure.foundation", 90000, 0.7), entry("structure.framing", 7500, 0.7), row("hide", { target: "structure.masonry" }), row("hide", { target: "structure.steel" }), row("close", { target: "structure.foundation" })];
    expect(groupClosedOut(findGroup(budgetFromChanges(rows)!, "structure")!, ON)).toBe(false);
    expect(groupClosedOut(findGroup(budgetFromChanges([...rows, row("close", { target: "structure.framing" })])!, "structure")!, ON)).toBe(true);
    expect(groupClosedOut(findGroup(budgetFromChanges([...rows, row("hide", { target: "structure.framing" })])!, "structure")!, ON)).toBe(true);
  });
});

describe("signals: paid against the band the line already carries", () => {
  const pay = (target: string, amount: number) => row("payment", { target, amount, route: "gc" });
  // $100,000 at 80%: yay! $80,000, oops $120,000.
  const base = [start(), entry("systems.hvac", 100000, 0.8)];
  const level = (...more: BudgetChange[]) => lineSignal(findLine(budgetFromChanges([...base, ...more])!, "systems.hvac")!);

  it("says nothing until paid passes the low end, then past the cost, then past the high end", () => {
    expect(level()).toBeNull();
    expect(level(pay("systems.hvac", 80000))).toBeNull();
    expect(level(pay("systems.hvac", 80001))).toBe("past-yay");
    expect(level(pay("systems.hvac", 100000))).toBe("past-yay");
    expect(level(pay("systems.hvac", 100001))).toBe("past-cost");
    expect(level(pay("systems.hvac", 120000))).toBe("past-cost");
    expect(level(pay("systems.hvac", 120001))).toBe("past-oops");
  });

  it("says nothing for a line paid exactly what a sure cost said", () => {
    const sheet = budgetFromChanges([start(), entry("guide.fees", 35000, 1), pay("guide.fees", 35000)])!;
    expect(lineSignal(findLine(sheet, "guide.fees")!)).toBeNull();
  });

  it("measures to the cent: an invoice with cents, paid to the cent, is not past anything", () => {
    for (const amount of [1000.3, 1000.4, 1000.6, 0.1 + 0.2]) {
      const sheet = budgetFromChanges([start(), entry("guide.fees", amount, 1), pay("guide.fees", amount)])!;
      expect(lineSignal(findLine(sheet, "guide.fees")!)).toBeNull();
    }
    // Three payments whose floating-point sum is a hair over the cost.
    const split = budgetFromChanges([start(), entry("guide.fees", 0.3, 1), pay("guide.fees", 0.1), pay("guide.fees", 0.1), pay("guide.fees", 0.1)])!;
    expect(lineSignal(findLine(split, "guide.fees")!)).toBeNull();
    // Thirty cents over a sure cost is past its high end, whichever way the dollars round.
    const over = budgetFromChanges([start(), entry("guide.fees", 1000.6, 1), pay("guide.fees", 1000.9)])!;
    expect(lineSignal(findLine(over, "guide.fees")!)).toBe("past-oops");
  });

  it("says so when money is paid on a line with no cost", () => {
    const sheet = budgetFromChanges([start(), pay("site.prep", 900)])!;
    expect(lineSignal(findLine(sheet, "site.prep")!)).toBe("no-cost");
  });

  it("goes quiet when the cost is raised, the line is closed out, or the line is hidden", () => {
    expect(level(pay("systems.hvac", 110000), entry("systems.hvac", 140000, 0.8, { date: "2026-05-01" }))).toBeNull();
    expect(level(pay("systems.hvac", 110000), row("close", { target: "systems.hvac" }))).toBeNull();
    expect(level(pay("systems.hvac", 110000), row("hide", { target: "systems.hvac" }))).toBeNull();
  });

  it("lists every signal on the sheet in its order, a carrying group as one, whatever the switch", () => {
    const sheet = budgetFromChanges([
      ...base,
      pay("systems.hvac", 130000),
      entry("contractor", 50000, 1),
      pay("contractor.fee", 30000),
      pay("contractor.supervision", 30000),
      entry("beyond.land", 400000, 1),
      pay("beyond.land", 410000),
      entry("taxes.taxes", 30000, 0.8),
      pay("taxes.taxes", 1000),
    ])!;
    expect(budgetSignals(sheet).map((s) => [s.target, s.level, s.paid, s.cost])).toEqual([
      ["systems.hvac", "past-oops", 130000, 100000],
      ["contractor", "past-oops", 60000, 50000],
      ["beyond.land", "past-oops", 410000, 400000],
    ]);
  });
});

describe("the sheet as of an earlier day", () => {
  const rows = [
    row("start", { date: "2026-04-22" }),
    entry("systems.hvac", 75000, 0.8, { date: "2026-04-22" }),
    entry("systems.hvac", 71500, 0.85, { date: "2026-07-20" }),
    { ...row("payment", { target: "systems.hvac", amount: 20000, route: "gc", date: "2026-08-01" }), _id: "p1" },
    row("void", { target: "p1", date: "2026-09-01" }),
    row("hide", { target: "systems.plumbing", date: "2026-06-01" }),
    row("close", { target: "systems.hvac", date: "2026-10-01" }),
    row("add-line", { target: "systems.x-1", group_id: "systems", name: "Solar", date: "2026-08-15" }),
  ];
  const at = (asOf: string) => budgetFromChanges(rows, { asOf })!;
  const hvac = (asOf: string) => findLine(at(asOf), "systems.hvac")!;

  it("shows each line's cost as it stood that day", () => {
    expect(hvac("2026-05-01").current!.amount).toBe(75000);
    expect(hvac("2026-07-20").current!.amount).toBe(71500);
    expect(hvac("2026-05-01").history).toHaveLength(1);
  });

  it("leaves a payment taken back out of every day's view, whatever day the void carries", () => {
    // The void here is dated a month after its payment, as ones written before 2026-12-08 are.
    for (const asOf of ["2026-07-31", "2026-08-15", "2026-09-01"]) expect(paymentsTotal(hvac(asOf))).toBe(0);
    // One that stands is counted from its own day.
    const stands = [...rows, { ...row("payment", { target: "systems.hvac", amount: 5000, route: "gc", date: "2026-08-10" }), _id: "p2" }];
    const paidOn = (asOf: string) => paymentsTotal(findLine(budgetFromChanges(stands, { asOf })!, "systems.hvac")!);
    expect([paidOn("2026-08-09"), paidOn("2026-08-10")]).toEqual([0, 5000]);
    // And a reader who doesn't keep the budget is not sent the removed one, its amount or its words.
    const noted = [...rows.filter((r) => r._id !== "p1"), { ...row("payment", { target: "systems.hvac", amount: 9999, route: "gc", date: "2026-08-01", note: "typed on the wrong line" }), _id: "p1" }];
    const page = budgetPageFor({ sheet: budgetFromChanges(noted, { asOf: "2026-08-15" })!, links: [], rows: [], features: ["budgetSheet"], asOf: "2026-08-15", current: budgetFromChanges(noted)! });
    expect(JSON.stringify(page)).not.toMatch(/9999|wrong line/);
  });

  it("starts its timeline at the first day anything is dated, and takes no day from another century", () => {
    expect(firstDayOf(rows)).toBe("2026-04-22");
    expect(firstDayOf([...rows, entry("systems.hvac", 1, 1, { date: "0026-04-22" })])).toBe("2026-04-22");
    expect(firstDayOf([])).toBeNull();
    const ok = { amount: 1, confidence: 1, basis: "guess", date: "0026-04-22" };
    expect(refuseEntryValues(ok, "2026-12-08")).toMatch(/mistyped/);
    expect(refusePayment(budgetFromChanges(rows)!, "systems.electrical", { amount: 1, date: "1999-12-31", route: "gc" }, "2026-12-08")).toMatch(/mistyped/);
  });

  it("has hides and closes only from the day they were done; a line the project added is on the list every day", () => {
    expect(findLine(at("2026-05-31"), "systems.plumbing")!.hidden).toBe(false);
    expect(findLine(at("2026-06-01"), "systems.plumbing")!.hidden).toBe(true);
    expect(hvac("2026-09-30").closedOut).toBe(false);
    expect(hvac("2026-10-01").closedOut).toBe(true);
    expect(findLine(at("2026-08-14"), "systems.x-1")!.name).toBe("Solar");
    expect(findLine(at("2026-08-15"), "systems.x-1")!.name).toBe("Solar");
    // So a cost dated before the line was added has somewhere to be.
    const early = [...rows, entry("systems.x-1", 9000, 0.5, { date: "2026-05-01" })];
    expect(findLine(budgetFromChanges(early, { asOf: "2026-06-01" })!, "systems.x-1")!.current!.amount).toBe(9000);
  });

  it("sends a reader who doesn't keep the budget no line hidden since, with its cost, note and payments", () => {
    // Hidden on 6/01; a cost, a note and a payment on it before then.
    const private_ = [
      ...rows,
      entry("systems.plumbing", 12345, 0.6, { date: "2026-05-01", note: "a private note" }),
      { ...row("payment", { target: "systems.plumbing", amount: 777, route: "gc", date: "2026-05-02", note: "a private payment" }), _id: "pp" },
    ];
    const current = budgetFromChanges(private_)!;
    const may = budgetFromChanges(private_, { asOf: "2026-05-31" })!;
    expect(findLine(may, "systems.plumbing")!.hidden).toBe(false);
    for (const features of [["budgetSheet"], ["budgetSheet", "costs"]]) {
      const page = budgetPageFor({ sheet: may, links: [], rows: [], features, asOf: "2026-05-31", current });
      expect(findLine(page.sheet, "systems.plumbing")).toBeNull();
      expect(JSON.stringify(page)).not.toMatch(/private|12345|777/);
    }
    const guide = budgetPageFor({ sheet: may, links: [], rows: [], features: ["budgetSheet", "costs", "budget"], asOf: "2026-05-31", current });
    expect(findLine(guide.sheet, "systems.plumbing")!.current!.amount).toBe(12345);
    // An as-of page without the sheet as it stands can't know: it refuses.
    expect(() => budgetPageFor({ sheet: may, links: [], rows: [], features: ["budgetSheet"], asOf: "2026-05-31" })).toThrow();
  });

  it("is a page nobody writes from, a guide included", () => {
    const current = budgetFromChanges(rows)!;
    const guide = ["budgetSheet", "costs", "budget"];
    expect(budgetPageFor({ sheet: current, links: [], rows: [], features: guide }).canWrite).toBe(true);
    const then = budgetPageFor({ sheet: at("2026-05-31"), links: [], rows: [], features: guide, asOf: "2026-05-31", current });
    expect([then.canWrite, then.asOf, then.linkable]).toEqual([false, "2026-05-31", []]);
  });

  it("puts a cost typed later for an earlier day where its day is", () => {
    // Saved last, dated May: there as of June, though nobody had typed it then.
    const late = [...rows, { ...entry("systems.electrical", 40000, 0.6, { date: "2026-05-10" }), created_at: "2026-11-30T00:00:00.000Z" }];
    expect(findLine(budgetFromChanges(late, { asOf: "2026-06-01" })!, "systems.electrical")!.current!.amount).toBe(40000);
  });

  it("is the standard list, empty, on a day before the budget began; and the sheet as it stands with no day", () => {
    const before = at("2026-01-01");
    expect(before.groups).toHaveLength(13);
    expect(sheetSums(before, ON).amount).toBe(0);
    expect(budgetFromChanges(rows)).toEqual(budgetFromChanges(rows, {}));
    expect(findLine(budgetFromChanges(rows)!, "systems.hvac")!.closedOut).toBe(true);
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
    expect(shownLines(site, ON).map((l) => l.id)).toEqual(["site.demo", "site.demolition", "site.prep"]);
    expect(groupSums(site, ON).amount).toBe(60000);
    expect(findLine(sheet, "site.utilities")!.history).toHaveLength(1);
    expect(refuseEntryTarget(sheet, "site.utilities")).toMatch(/hidden/);
  });

  it("comes back, with its number, when a guide unhides it", () => {
    const sheet = budgetFromChanges([...rows, row("unhide", { target: "site.utilities" })])!;
    expect(groupSums(findGroup(sheet, "site")!, ON).amount).toBe(68000);
  });

  it("a group carrying one number keeps a line showing, and a line holding documents is not hidden", () => {
    const sheet = budgetFromChanges([start(), entry("contractor", 108000, 0.8), row("hide", { target: "contractor.design" }), row("hide", { target: "contractor.precon" }), row("hide", { target: "contractor.conditions" }), row("hide", { target: "contractor.supervision" }), row("hide", { target: "contractor.fee" })])!;
    expect(refuseHide(sheet, "contractor.insurance")).toMatch(/carrying one number/);
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo")).toBeNull();
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo", 2)).toMatch(/documents linked. Unlink them first/);
    expect(refuseHide(budgetFromChanges(rows)!, "site.demo", 1)).toMatch(/a document linked. Unlink it first/);
    expect(refuseHide(budgetFromChanges(rows)!, "nonsense")).toMatch(/isn't on this budget/);
  });

  it("a group with no line showing counts nothing, its own number included: the total never holds a figure no row shows", () => {
    // Rows a refusal would not let a guide write; the fold still must not count them.
    const all = ["design", "precon", "conditions", "supervision", "fee", "insurance"].map((l) => row("hide", { target: `contractor.${l}` }));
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

describe("TPT, worked out from the lines that go through the GC", () => {
  const pay = (target: string, amount: number, route: BudgetChange["route"]) => row("payment", { target, amount, route });
  const rate = (amount: number, fields: Partial<BudgetChange> = {}) => row("tax-rate", { amount, ...fields });
  // HVAC goes through the GC by the list; outside design does not.
  const rows = () => [start(), entry("systems.hvac", 75000, 0.8), entry("design.outside", 10000, 1), entry("taxes.taxes", 9000, 0.5)];

  it("with no rate, taxes are the cost a guide typed and no line carries any", () => {
    const sheet = budgetFromChanges(rows())!;
    expect(sheet.tax).toBeNull();
    expect(findLine(sheet, "taxes.taxes")!.current).toMatchObject({ amount: 9000, confidence: 0.5 });
    expect(sheet.groups.flatMap((g) => g.lines).every((l) => l.tpt === 0)).toBe(true);
  });

  it("with a rate, the taxes line is the rate on the costs through the GC, and what was typed stays in its history", () => {
    const sheet = budgetFromChanges([...rows(), rate(5)])!;
    expect(sheet.tax).toEqual({ rate: 5, base: 75000, amount: 3750, onPaid: 0 });
    const taxes = findLine(sheet, "taxes.taxes")!;
    expect(taxes.current).toMatchObject({ amount: 3750, workedOut: true });
    expect([taxes.low, taxes.high]).toEqual([3750, 3750]);
    expect(taxes.history.map((h) => h.amount)).toEqual([9000]);
    expect(findLine(sheet, "systems.hvac")!.tpt).toBe(3750);
    expect(findLine(sheet, "design.outside")!.tpt).toBe(0);
    expect(sheetSums(sheet, ON).amount).toBe(75000 + 10000 + 3750);
  });

  it("the contractor's design and preconstruction start as not through the GC; the rest of the contractor does", () => {
    const sheet = budgetFromChanges([start(), entry("contractor.design", 10000, 1), entry("contractor.precon", 5000, 1), entry("contractor.supervision", 100000, 1), entry("contractor.fee", 20000, 1), rate(5)])!;
    expect(findLine(sheet, "contractor.design")!.gc).toBe(false);
    expect(findLine(sheet, "contractor.precon")!.gc).toBe(false);
    expect(findLine(sheet, "contractor.design")!.tpt).toBe(0);
    expect(findLine(sheet, "contractor.precon")!.tpt).toBe(0);
    for (const id of ["contractor.conditions", "contractor.supervision", "contractor.fee", "contractor.insurance"]) expect(findLine(sheet, id)!.gc).toBe(true);
    expect(sheet.tax).toMatchObject({ base: 120000, amount: 6000 });
  });

  it("is one number with no confidence: it counts the same low and high, and how sure the sheet is leaves it out", () => {
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 75000, 0.8), rate(5)])!;
    expect(sheetSums(sheet, ON)).toEqual({ amount: 78750, low: 60000 + 3750, high: 90000 + 3750 });
    expect(sheetConfidence(sheet, ON)).toBeCloseTo(0.8);
    expect(groupConfidence(findGroup(sheet, "taxes")!, ON)).toBeNull();
  });

  it("what the client paid some other way is not taxed again", () => {
    const sheet = budgetFromChanges([...rows(), rate(5), pay("systems.hvac", 20000, "client")])!;
    expect(findLine(sheet, "systems.hvac")!.tpt).toBe(2750);
    expect(sheet.tax).toMatchObject({ base: 55000, amount: 2750, onPaid: 0 });
  });

  it("follows what has gone through the GC: past the cost, and on a line that isn't the GC's", () => {
    const sheet = budgetFromChanges([...rows(), rate(5), pay("systems.hvac", 80000, "gc"), pay("design.outside", 4000, "gc"), pay("design.outside", 1000, "coordinated")])!;
    expect(findLine(sheet, "systems.hvac")!.tpt).toBe(4000);
    expect(findLine(sheet, "design.outside")!.tpt).toBe(200);
    expect(sheet.tax).toEqual({ rate: 5, base: 84000, amount: 4200, onPaid: 4200 });
  });

  it("a guide says a line is or isn't through the GC on this project", () => {
    const sheet = budgetFromChanges([...rows(), rate(5), row("gc", { target: "systems.hvac", through_gc: false }), row("gc", { target: "design.outside", through_gc: true })])!;
    expect([findLine(sheet, "systems.hvac")!.gc, findLine(sheet, "design.outside")!.gc]).toEqual([false, true]);
    expect(sheet.tax).toMatchObject({ base: 10000, amount: 500 });
  });

  it("a hidden line carries none, and the taxes line is never taxed itself", () => {
    const sheet = budgetFromChanges([...rows(), rate(5), row("hide", { target: "systems.hvac" }), pay("taxes.taxes", 500, "gc")])!;
    expect(sheet.tax).toMatchObject({ base: 0, amount: 0, onPaid: 0 });
    expect(taxBase(findLine(sheet, "taxes.taxes")!)).toBe(0);
    expect(findLine(sheet, "taxes.taxes")!.gc).toBe(false);
  });

  it("the lines' TPT adds up to the taxes line, to the cent", () => {
    const sheet = budgetFromChanges([start(), entry("systems.hvac", 1234.56, 1), entry("systems.plumbing", 777.77, 1), entry("site.prep", 0.11, 1), rate(5.46)])!;
    const lines = sheet.groups.flatMap((g) => g.lines);
    expect(Math.round(lines.reduce((t, l) => t + l.tpt, 0) * 100)).toBe(Math.round(sheet.tax!.amount * 100));
    expect(findLine(sheet, "systems.hvac")!.tpt).toBe(67.41);
  });

  it("the worked-out line raises no signal and never reads as closed under", () => {
    const sheet = budgetFromChanges([...rows(), pay("taxes.taxes", 8000, "gc"), row("close", { target: "taxes.taxes", amount: 9000 }), rate(5)])!;
    const taxes = findLine(sheet, "taxes.taxes")!;
    expect(lineUnder(taxes)).toBe(0);
    const open = findLine(budgetFromChanges([...rows(), pay("taxes.taxes", 8000, "gc"), rate(5)])!, "taxes.taxes")!;
    expect(lineSignal(open)).toBeNull();
  });

  it("a rate row that is no rate changes nothing", () => {
    expect(budgetFromChanges([...rows(), rate(5), rate(400)])!.tax).toMatchObject({ rate: 5 });
  });

  it("a rate of zero takes it away, and the typed cost shows again", () => {
    const sheet = budgetFromChanges([...rows(), rate(5), rate(0)])!;
    expect(sheet.tax).toBeNull();
    expect(findLine(sheet, "taxes.taxes")!.current).toMatchObject({ amount: 9000 });
  });

  it("read as of a day before the rate, taxes are what was typed then", () => {
    const all = [...rows(), rate(5, { date: "2026-06-01" })];
    expect(budgetFromChanges(all, { asOf: "2026-05-01" })!.tax).toBeNull();
    expect(budgetFromChanges(all, { asOf: "2026-06-01" })!.tax).toMatchObject({ amount: 3750 });
  });

  it("no cost is typed on the taxes line, with a rate or without: the rate is the one thing entered", () => {
    expect(refuseEntryTarget(budgetFromChanges([...rows(), rate(5)])!, "taxes.taxes")).toMatch(/worked out/);
    expect(refuseEntryTarget(budgetFromChanges(rows())!, "taxes.taxes")).toMatch(/TPT rate/);
  });

  it("every group of trades starts through the GC but for the contractor's design and preconstruction; the guide, design, permits, taxes and beyond the build do not", () => {
    const sheet = budgetFromChanges([start()])!;
    const not = sheet.groups.filter((g) => g.lines.every((l) => !l.gc)).map((g) => g.id);
    expect(not).toEqual(["guide", "design", "permits", "taxes", "beyond"]);
    const offInAGcGroup = sheet.groups.filter((g) => !not.includes(g.id)).flatMap((g) => g.lines.filter((l) => !l.gc).map((l) => l.id));
    expect(offInAGcGroup).toEqual(["contractor.design", "contractor.precon"]);
  });
});

describe("a divided line follows only a hide from before it was divided", () => {
  it("hidden with the older line when that was hidden before the division", () => {
    const sheet = budgetFromChanges([start(), row("hide", { target: "envelope.cladding", date: "2026-12-10" })])!;
    expect(["envelope.cladding", "cladding.metal", "cladding.wood", "cladding.trim"].map((id) => findLine(sheet, id)!.hidden)).toEqual([true, true, true, true]);
  });

  it("left on the sheet, cost and all, when the older line is hidden after", () => {
    const sheet = budgetFromChanges([start(), entry("cladding.metal", 30000, 0.8), row("hide", { target: "envelope.cladding", date: "2026-12-20" })])!;
    expect(findLine(sheet, "envelope.cladding")!.hidden).toBe(true);
    expect(findLine(sheet, "cladding.metal")!.hidden).toBe(false);
    expect(sheetSums(sheet, ON).amount).toBe(30000);
  });

  it("every divided line says the day it was divided", () => {
    const divided = BUDGET_GROUPS.flatMap((g) => g.lines).filter((l) => l.dividedFrom);
    expect(divided.length).toBeGreaterThan(0);
    expect(divided.every((l) => /^\d{4}-\d{2}-\d{2}$/.test(l.dividedOn ?? ""))).toBe(true);
  });
});
