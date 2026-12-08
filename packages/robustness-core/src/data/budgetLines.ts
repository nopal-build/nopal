/**
 * The Budget's standard list and its arithmetic (ADR-033, amending
 * ADR-028), a plain module: the screen and the server read the same
 * list and work out the same numbers.
 *
 * Twelve groups holding thirty-one lines, in the order a house goes
 * together (Austin, 2026-12-02: "the homeowner and generally logical
 * divisions should win out"). A group with one line shows as that line.
 *
 * A line is its `id`, never its words. The id is written to every row
 * a line ever gets and does not change; `name` is what the sheet shows
 * and Austin rewords it any time, by a pull request, without touching a
 * row. Each line carries the CSI codes it covers from Gerald's control
 * estimate (the 73 below), out of sight, so a contractor's schedule of
 * values can be mapped onto it.
 *
 * A number with a confidence, 0 to 1 (shown as a percentage): low is
 * the number times the confidence, high the number times two minus the
 * confidence. HVAC at $75,000 and 80% runs $60,000 to $90,000. There is
 * no contingency line; the band on each line is the contingency.
 */

export type BudgetLineDef = {
  id: string;
  name: string;
  /** CSI codes this line covers. Hidden; for a contractor's mapping. */
  csi: readonly string[];
  /** A line the list made by dividing an older one (its id): where a
   * project hid the older line and has said nothing about this one, this
   * one is hidden too, so a divided line never puts back what a guide
   * took off the sheet. */
  dividedFrom?: string;
  /** Starts marked as beyond the build: a cost of the whole home that
   * is not our work (land, a loan, furniture). Who paid a cost is a
   * different question and is not this. */
  beyondBuild?: boolean;
};

export type BudgetGroupDef = { id: string; name: string; lines: readonly BudgetLineDef[] };

export const BUDGET_GROUPS: readonly BudgetGroupDef[] = [
  {
    id: "guide",
    name: "Nopal guide",
    lines: [
      // Until 2026-12-07 this was the group's one line, "Nopal guide and
      // design", holding the whole fee. It keeps its id so every row
      // written to it still shows (a row on an id the list doesn't have
      // is dropped by the fold, and the total would move with no entry).
      // That keeps the total and nothing else: a sheet from before then
      // shows the whole fee, its notes and its history under "Discovery
      // and design" until a guide enters the two parts, and nothing on
      // the page says so. Where the old line was hidden, the new one is
      // too (`dividedFrom`).
      { id: "guide.fees", name: "Discovery and design", csi: [] },
      { id: "guide.build", name: "Procurement and construction", csi: [], dividedFrom: "guide.fees" },
    ],
  },
  { id: "design", name: "Design and engineering", lines: [{ id: "design.outside", name: "Outside design and engineering", csi: ["01400", "02010"] }] },
  { id: "permits", name: "Permits and fees", lines: [{ id: "permits.fees", name: "Permits and fees", csi: ["17000"] }] },
  {
    id: "site",
    name: "Site",
    lines: [
      { id: "site.demo", name: "Demo and remediation", csi: ["01900"] },
      { id: "site.prep", name: "Site prep and earthwork", csi: ["02050", "02300", "02600", "02610"] },
      { id: "site.utilities", name: "Site utilities", csi: ["02500", "13910", "13920", "15700", "15800", "16050", "16100"] },
    ],
  },
  {
    id: "structure",
    name: "Structure",
    lines: [
      { id: "structure.foundation", name: "Foundation and slab", csi: ["03300", "03310", "03320", "03330"] },
      { id: "structure.framing", name: "Framing and structure", csi: ["03900", "04300", "05100", "05250", "05400", "06100"] },
    ],
  },
  {
    id: "envelope",
    name: "Envelope",
    lines: [
      { id: "envelope.layers", name: "Air, water and thermal layers", csi: ["07100", "07200"] },
      { id: "envelope.roofing", name: "Roofing", csi: ["07300", "08600"] },
      { id: "envelope.cladding", name: "Cladding", csi: ["05710", "09400", "09700"] },
      { id: "envelope.windows", name: "Windows and exterior doors", csi: ["08000", "08800"] },
    ],
  },
  {
    id: "systems",
    name: "Systems",
    lines: [
      { id: "systems.hvac", name: "HVAC", csi: ["15100", "15200", "15300", "15450"] },
      { id: "systems.plumbing", name: "Plumbing", csi: ["13930", "15900"] },
      { id: "systems.electrical", name: "Electrical and low voltage", csi: ["13850", "16200", "16700"] },
    ],
  },
  {
    id: "interiors",
    name: "Interiors",
    lines: [
      { id: "interiors.drywall", name: "Drywall", csi: ["09200", "09500", "09800"] },
      { id: "interiors.millwork", name: "Doors, trim, cabinets and counters", csi: ["05720", "06200", "06400", "08000", "08700", "10000", "10800"] },
      { id: "interiors.flooring", name: "Flooring and tile", csi: ["09300", "09600", "09650"] },
      { id: "interiors.paint", name: "Paint", csi: ["09900"] },
      { id: "interiors.fixtures", name: "Fixtures and appliances", csi: ["11000", "14000", "16300"] },
    ],
  },
  {
    id: "outside",
    name: "Outside",
    lines: [
      { id: "outside.flatwork", name: "Driveway, patios and decks", csi: ["02400", "03100", "03200", "04200", "05700"] },
      { id: "outside.landscape", name: "Landscape, fences and gates", csi: ["02900"] },
    ],
  },
  {
    id: "contractor",
    name: "Contractor",
    lines: [
      { id: "contractor.conditions", name: "General conditions", csi: ["01000", "01500"] },
      { id: "contractor.supervision", name: "Supervision", csi: ["01300"] },
      { id: "contractor.fee", name: "Overhead and fee", csi: ["18000"] },
      { id: "contractor.insurance", name: "Builder's risk insurance", csi: [] },
    ],
  },
  { id: "taxes", name: "Taxes", lines: [{ id: "taxes.taxes", name: "Taxes", csi: ["19000"] }] },
  {
    id: "beyond",
    name: "Beyond the build",
    lines: [
      { id: "beyond.land", name: "Land and closing", csi: [], beyondBuild: true },
      { id: "beyond.financing", name: "Financing and carrying costs", csi: [], beyondBuild: true },
      { id: "beyond.furnishings", name: "Furnishings, moving and temporary housing", csi: ["12000"], beyondBuild: true },
    ],
  },
];

/** Gerald's control estimate's cost codes (1995-style CSI, from the
 * Sunny V1 sheet). A test holds that every one sits on a line or on
 * `CSI_UNMAPPED`. */
export const CSI_CODES: Readonly<Record<string, string>> = {
  "00000": "Contingency",
  "01000": "General Requirements",
  "01300": "Project Management",
  "01400": "Inspections",
  "01500": "Temporary Facilities",
  "01900": "Demolition",
  "02010": "Field Engineering",
  "02050": "Basic Site",
  "02300": "Trenching + Boring",
  "02400": "Parking Surface",
  "02500": "Utility Service",
  "02600": "Grading + Drainage",
  "02610": "Storm Water",
  "02900": "Landscape",
  "03100": "Concrete - Off-Site",
  "03200": "Concrete - On-Site",
  "03300": "Concrete - BLDG - Foundations",
  "03310": "Concrete - BLDG - Walls",
  "03320": "Concrete - BLDG - Slabs",
  "03330": "Concrete - Misc.",
  "03900": "Rammed Earth",
  "04200": "Masonry - On-Site",
  "04300": "Masonry - BLDG",
  "05100": "Struct Steel",
  "05250": "Struct Steel - Shipping Containers",
  "05400": "Cold Formed Metal Framing",
  "05700": "Arch Metals - Site",
  "05710": "Arch Metals - BLDG - Exterior",
  "05720": "Arch Metals - BLDG - Interior",
  "06100": "Rough Carpentry",
  "06200": "Finish Carpentry",
  "06400": "Arch Woodwork",
  "07100": "Waterproofing",
  "07200": "Thermal Protection",
  "07300": "Roofing",
  "08000": "Doors",
  "08600": "Skylights",
  "08700": "Hardware",
  "08800": "Glazing",
  "09200": "Interior Wall Finishes",
  "09300": "Tile",
  "09400": "Stone",
  "09500": "Ceilings",
  "09600": "Flooring",
  "09650": "Access Flooring",
  "09700": "Exterior Wall Finishes",
  "09800": "Acoustical Treatment",
  "09900": "Paints + Coatings",
  "10000": "Specialties",
  "10800": "Restroom Accessories",
  "11000": "Equipment",
  "12000": "Furnishings",
  "13000": "Special Construction",
  "13850": "Alarm + Security",
  "13910": "Fire Suppression - Off-Site",
  "13920": "Fire Suppression - On-Site",
  "13930": "Fire Suppression - BLDG",
  "14000": "Conveying Systems",
  "15100": "HVAC - Equipment",
  "15200": "HVAC - Air Distribution",
  "15300": "HVAC - Instrumentation + Controls",
  "15450": "HVAC - Test + Balance",
  "15700": "Plumbing - Off-Site",
  "15800": "Plumbing - On-Site",
  "15900": "Plumbing - BLDG",
  "16050": "Electrical - Off-Site",
  "16100": "Electrical - On-Site",
  "16200": "Electrical - BLDG",
  "16300": "Electrical - Fixture Package",
  "16700": "Communications",
  "17000": "Fees",
  "18000": "Contracting Services",
  "19000": "Taxes",
};

/** Codes on no line, on purpose: contingency (the bands replace it) and
 * special construction (nothing a house's standard list holds). */
export const CSI_UNMAPPED: readonly string[] = ["00000", "13000"];

/** Codes that sit on two lines: doors, outside and in. */
export const CSI_SHARED: readonly string[] = ["08000"];

/** What a number is based on. The number's colour follows it. None of
 * them needs a linked document. `paid` is read and never written now:
 * until 2026-12-07 a guide could pick it, and it meant both "this is
 * final" and "this money moved". What was paid is the line's payments
 * and done is the line closed out (ADR-034); entries saved as `paid`
 * before then still show as they were saved. */
export const BASES = ["guess", "estimate", "invoice", "paid"] as const;
export type Basis = (typeof BASES)[number];

/** What a guide picks from for a new cost. */
export const ENTRY_BASES = ["guess", "estimate", "invoice"] as const;
export type EntryBasis = (typeof ENTRY_BASES)[number];

export function isBasis(v: unknown): v is Basis {
  return typeof v === "string" && (BASES as readonly string[]).includes(v);
}

export function isEntryBasis(v: unknown): v is EntryBasis {
  return typeof v === "string" && (ENTRY_BASES as readonly string[]).includes(v);
}

export function budgetGroup(id: string): BudgetGroupDef | null {
  return BUDGET_GROUPS.find((g) => g.id === id) ?? null;
}

/** A standard line by id, with its group. */
export function budgetLine(id: string): { group: BudgetGroupDef; line: BudgetLineDef } | null {
  for (const group of BUDGET_GROUPS) {
    const line = group.lines.find((l) => l.id === id);
    if (line) return { group, line };
  }
  return null;
}

export type BudgetValues = { amount: number; confidence: number };

/** Low and high, in whole dollars. */
export function lowHigh(v: BudgetValues): { low: number; high: number } {
  return {
    low: Math.round(v.amount * v.confidence),
    high: Math.round(v.amount * (2 - v.confidence)),
  };
}

export type BudgetSums = { amount: number; low: number; high: number };

export const NO_SUMS: BudgetSums = { amount: 0, low: 0, high: 0 };

/** Each column summed: numbers, lows and highs. */
export function sumValues(values: readonly BudgetValues[]): BudgetSums {
  return values.reduce<BudgetSums>((t, v) => {
    const { low, high } = lowHigh(v);
    return { amount: t.amount + v.amount, low: t.low + low, high: t.high + high };
  }, NO_SUMS);
}

/** Dollars, zero or more, and under a billion: no house is, and sums of
 * anything larger stop being numbers. */
export function isValidAmount(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 1_000_000_000;
}

export function isValidConfidence(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1;
}

/** `$46,000`, `46000`, `46,000.50`: a number of dollars, or null. */
export function parseDollars(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** `80`, `80%`, ` 80 % `: a confidence from 0 to 1, or null. People
 * type and read the percentage; rows hold the fraction. */
export function parsePercent(raw: string): number | null {
  const cleaned = raw.replace(/[%\s]/g, "");
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned) / 100;
  return isValidConfidence(n) ? n : null;
}
