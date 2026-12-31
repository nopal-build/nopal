// April's estimate (This Healthy House, 2026-04-22), fitted to the
// Budget's standard lines: the figures two samples start from, in one
// place. "Budget walk" is seeded with them (`budget-walk.ts`), and a
// camps sample carries them when it has no copied figures to carry
// (`camps-walk.ts`).
//
// Fitted, not copied: design splits between Nopal's own fees and outside
// engineering; structure + performance layers and cladding + roofing
// split evenly (invented); finishes and appliances are one guess for all
// of Interiors; general conditions is one guess for the Contractor.
// April's contingency ($120,000) lands nowhere: the sheet has no
// contingency line, the bands replace it.
//
// `carried` marks a number nothing writes through the Budget's own acts
// any more: a group's own number, as saved before 2026-12-13 (a cost
// goes on a line now, and the API refuses a group), and the taxes line's
// typed cost from before 2026-12-15, when taxes became a rate. A seed
// puts those rows straight in the table, shaped as `budget.server.ts`
// appends one, so a sample shows what an old sheet still holds.

export const APRIL_DAY = "2026-04-22";

export type AprilFigure = { target: string; amount: number; confidence: number; basis?: "guess" | "invoice"; note?: string; carried?: true };

export const APRIL_ESTIMATE: readonly AprilFigure[] = [
  { target: "guide.fees", amount: 35000, confidence: 0.9 },
  { target: "design.outside", amount: 11000, confidence: 0.9 },
  { target: "permits.fees", amount: 12000, confidence: 0.8 },
  { target: "site.demo", amount: 60000, confidence: 0.7 },
  { target: "structure.foundation", amount: 90000, confidence: 0.7 },
  { target: "structure.framing", amount: 7500, confidence: 0.7 },
  { target: "envelope.layers", amount: 7500, confidence: 0.7 },
  { target: "envelope.roofing", amount: 15000, confidence: 0.6 },
  { target: "envelope.cladding", amount: 15000, confidence: 0.6 },
  { target: "envelope.windows", amount: 30000, confidence: 0.6 },
  { target: "systems.hvac", amount: 75000, confidence: 0.8 },
  { target: "systems.plumbing", amount: 35000, confidence: 0.6 },
  { target: "systems.electrical", amount: 40000, confidence: 0.6 },
  { target: "interiors", amount: 54000, confidence: 0.5, carried: true },
  { target: "outside.landscape", amount: 30000, confidence: 0.5 },
  { target: "contractor", amount: 108000, confidence: 0.8, note: "One number until the GC's contract is in.", carried: true },
  // Typed before 2026-12-15, when taxes took a cost: nothing writes one now.
  { target: "taxes.taxes", amount: 30000, confidence: 0.8, carried: true },
  // Not in April: a remodel has no land. Made up, so the switch has a line to turn off.
  { target: "beyond.land", amount: 420000, confidence: 1, basis: "invoice" },
];
