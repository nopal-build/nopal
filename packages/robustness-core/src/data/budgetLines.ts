/**
 * The Budget's standard list and its arithmetic (ADR-033, amending
 * ADR-028), a plain module: the screen and the server read the same
 * list and work out the same numbers.
 *
 * Thirteen groups holding forty-eight lines (twelve and thirty-one at
 * first, thirty-four after ADR-035, then divided by ADR-036), in the order a house goes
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

/** The phase of a project a cost belongs to. Every line has one, set
 * here and not a guide's to change (Austin, 2026-12-15): the sheet can
 * be read by any of them, alone or together. The Budget is the first module to say
 * them; the rest of O.No is meant to share them, and the words may move
 * when it does. */
export const PHASES = ["discovery", "design", "build"] as const;
export type Phase = (typeof PHASES)[number];
/** As the sheet's chips say them: no capitals, like the rest of its quiet words. */
export const PHASE_WORDS: Record<Phase, string> = { discovery: "discovery", design: "design and permitting", build: "build" };

export function isPhase(v: unknown): v is Phase {
  return typeof v === "string" && (PHASES as readonly string[]).includes(v);
}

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
  /** The day it was divided off. Only a hide of the older line done on
   * or before this day is followed: hiding the older line after that is
   * about that line alone, and must not take this one (and whatever
   * cost, payments or documents it holds) off the sheet with it. */
  dividedOn?: string;
  /** Starts marked as beyond the build: a cost of the whole home that
   * is not our work (land, a loan, furniture). Who paid a cost is a
   * different question and is not this. */
  beyondBuild?: boolean;
  /** Its phase, where it isn't its group's. */
  phase?: Phase;
  /** Whether it starts as paid through the GC, where that isn't its
   * group's answer. */
  gc?: boolean;
};

/** `phase` is the phase of every line that doesn't name its own, of a
 * line a project adds to the group, and of the group's one number while
 * it still carries one. */
export type BudgetGroupDef = {
  id: string;
  name: string;
  phase: Phase;
  /** Its lines start as paid through the general contractor: the money
   * TPT is worked out on once a project has a rate (ADR-036). A guide
   * flips a line on a project; a line a project adds takes this too. */
  gc?: boolean;
  lines: readonly BudgetLineDef[];
};

/** The line the worked-out TPT shows on. */
export const TAX_LINE = "taxes.taxes";

/** A project's TPT rate, in percent of what goes through the GC: typed
 * by a guide, never in code (the rate and what it applies to change
 * by city and by year). Zero is no rate: taxes are typed. */
export const TAX_RATE_MAX = 25;
export function isValidTaxRate(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= TAX_RATE_MAX;
}

export const BUDGET_GROUPS: readonly BudgetGroupDef[] = [
  {
    id: "guide",
    name: "Nopal guide",
    phase: "build",
    lines: [
      // Until 2026-12-07 this was the group's one line, "Nopal guide and
      // design", holding the whole fee. It keeps its id so every row
      // written to it still shows (a row on an id the list doesn't have
      // is dropped by the fold, and the total would move with no entry).
      // That keeps the total and nothing else: a sheet from before then
      // shows the whole fee, its notes and its history under the first
      // line until a guide enters the other parts, and nothing on
      // the page says so. Where the old line was hidden, the new one is
      // too (`dividedFrom`).
      { id: "guide.fees", name: "discovery", csi: [], phase: "discovery" },
      // The fee by phase, one line each (Austin, 2026-12-15). Before
      // that `guide.fees` was "Discovery and design" and `guide.build`
      // "Procurement and construction"; both keep their ids, so a design
      // fee saved on `guide.fees` reads under Discovery until a guide
      // moves it.
      { id: "guide.permitting", name: "design and permitting", csi: [], phase: "design", dividedFrom: "guide.fees", dividedOn: "2026-12-15" },
      { id: "guide.build", name: "build", csi: [], dividedFrom: "guide.fees", dividedOn: "2026-12-07" },
    ],
  },
  { id: "design", name: "design and engineering", phase: "design", lines: [{ id: "design.outside", name: "outside design and engineering", csi: ["01400", "02010"] }] },
  { id: "permits", name: "permits and fees", phase: "design", lines: [{ id: "permits.fees", name: "permits and fees", csi: ["17000"] }] },
  {
    id: "site",
    name: "site",
    phase: "build",
    gc: true,
    lines: [
      // One line, "demo and remediation", until 2026-12-15 (Austin: "these need to be
      // separate line items"). The old id is remediation, since that is what the costs and
      // payments saved on it in production were for; demo is the new line, and follows the
      // old one's hide until a guide says otherwise.
      { id: "site.demo", name: "remediation", csi: [] },
      // The contractor's demolition code goes with demo.
      { id: "site.demolition", name: "demo", csi: ["01900"], dividedFrom: "site.demo", dividedOn: "2026-12-15" },
      { id: "site.prep", name: "site prep and earthwork", csi: ["02050", "02300", "02600", "02610"] },
      { id: "site.utilities", name: "site utilities", csi: ["02500", "13910", "13920", "15700", "15800", "16050", "16100"] },
    ],
  },
  {
    id: "structure",
    name: "structure",
    phase: "build",
    gc: true,
    lines: [
      { id: "structure.foundation", name: "foundation and slab", csi: ["03300", "03310", "03320", "03330"] },
      // One line, "framing and structure", until 2026-12-15 (Austin: "should have a masonry
      // line as well as wood framing"). The old id is wood framing; masonry (with rammed
      // earth) and steel are new lines, so every cost code still has one line to sit on.
      { id: "structure.framing", name: "wood framing", csi: ["06100"] },
      { id: "structure.masonry", name: "masonry", csi: ["03900", "04300"], dividedFrom: "structure.framing", dividedOn: "2026-12-15" },
      { id: "structure.steel", name: "steel and metal framing", csi: ["05100", "05250", "05400"], dividedFrom: "structure.framing", dividedOn: "2026-12-15" },
    ],
  },
  {
    id: "envelope",
    name: "enclosure",
    phase: "build",
    gc: true,
    lines: [
      // One line, "air, water and thermal layers", until 2026-12-15 (Austin: air and water
      // together, insulation apart). The old id is air and water.
      { id: "envelope.layers", name: "air and water", csi: ["07100"] },
      { id: "envelope.insulation", name: "insulation", csi: ["07200"], dividedFrom: "envelope.layers", dividedOn: "2026-12-15" },
      { id: "envelope.roofing", name: "roofing", csi: ["07300", "08600"] },
      { id: "envelope.windows", name: "windows and exterior doors", csi: ["08000", "08800"] },
    ],
  },
  {
    // Its own group since 2026-12-15 (Austin: the four are "under the cladding line item",
    // and the sheet has groups and lines, nothing between). Stucco keeps the id cladding had
    // as one line of the enclosure, "envelope.cladding": the one line whose id doesn't begin
    // with its group's, so what was saved on it stays.
    id: "cladding",
    name: "cladding",
    phase: "build",
    gc: true,
    lines: [
      // One line, "cladding", until then. The old id is stucco. Stone has no line of its
      // own and sits with stucco, the other applied masonry finish.
      { id: "envelope.cladding", name: "stucco", csi: ["09400", "09700"] },
      { id: "cladding.metal", name: "metal", csi: ["05710"], dividedFrom: "envelope.cladding", dividedOn: "2026-12-15" },
      { id: "cladding.wood", name: "wood", csi: [], dividedFrom: "envelope.cladding", dividedOn: "2026-12-15" },
      { id: "cladding.trim", name: "trim and flashing", csi: [], dividedFrom: "envelope.cladding", dividedOn: "2026-12-15" },
    ],
  },
  {
    id: "systems",
    name: "systems",
    phase: "build",
    gc: true,
    lines: [
      { id: "systems.hvac", name: "HVAC", csi: ["15100", "15200", "15300", "15450"] },
      // Fixtures beyond what the trade's bid already holds (Austin, 2026-12-15: an electrical
      // bid "includes lights and switches"; pendants, fans, special valves are apart). Each
      // follows its trade's line when that one is hidden.
      { id: "systems.plumbing", name: "plumbing", csi: ["13930", "15900"] },
      { id: "systems.plumbing-fixtures", name: "plumbing fixtures", csi: ["10800"], dividedFrom: "systems.plumbing", dividedOn: "2026-12-15" },
      { id: "systems.electrical", name: "electrical and low voltage", csi: ["13850", "16200", "16700"] },
      { id: "systems.electrical-fixtures", name: "electrical fixtures", csi: ["16300"], dividedFrom: "systems.electrical", dividedOn: "2026-12-15" },
    ],
  },
  {
    id: "interiors",
    name: "interiors",
    phase: "build",
    gc: true,
    lines: [
      { id: "interiors.drywall", name: "drywall", csi: ["09200", "09500", "09800"] },
      // One line, "doors, trim, cabinets and counters", until 2026-12-15 (Austin: "way too
      // much in one line"). The old id is cabinets, usually the largest of the four, so what
      // was saved on the one line reads there until a guide moves it. Specialties went
      // to appliances ("fixtures and appliances" until the same day) and restroom
      // accessories to plumbing fixtures.
      { id: "interiors.doors", name: "interior doors", csi: ["08000", "08700"], dividedFrom: "interiors.millwork", dividedOn: "2026-12-15" },
      { id: "interiors.trim", name: "case and base", csi: ["05720", "06200"], dividedFrom: "interiors.millwork", dividedOn: "2026-12-15" },
      { id: "interiors.millwork", name: "cabinets", csi: ["06400"] },
      { id: "interiors.counters", name: "counters", csi: [], dividedFrom: "interiors.millwork", dividedOn: "2026-12-15" },
      // One line, "flooring and tile", until 2026-12-15 (Austin: wood floor, showers and
      // tile, tile flooring). The old id is wood floor.
      { id: "interiors.flooring", name: "wood floor", csi: ["09600", "09650"] },
      { id: "interiors.showers", name: "showers and tile", csi: ["09300"], dividedFrom: "interiors.flooring", dividedOn: "2026-12-15" },
      { id: "interiors.tile-floor", name: "tile flooring", csi: [], dividedFrom: "interiors.flooring", dividedOn: "2026-12-15" },
      { id: "interiors.paint", name: "paint", csi: ["09900"] },
      { id: "interiors.fixtures", name: "appliances", csi: ["10000", "11000", "14000"] },
    ],
  },
  {
    id: "outside",
    name: "outside",
    phase: "build",
    gc: true,
    lines: [
      { id: "outside.flatwork", name: "driveway, patios and decks", csi: ["02400", "03100", "03200", "04200", "05700"] },
      { id: "outside.landscape", name: "landscape, fences and gates", csi: ["02900"] },
    ],
  },
  {
    id: "contractor",
    name: "contractor",
    phase: "build",
    gc: true,
    lines: [
      // The contractor's work before the build: integrated design during
      // design, preconstruction during permitting (one phase here).
      // Not through the GC to start with: design under its own contract is
      // outside what TPT is worked out on (ADR-036). The rest of the group is.
      { id: "contractor.design", name: "integrated design", csi: [], phase: "design", gc: false },
      { id: "contractor.precon", name: "preconstruction", csi: [], phase: "design", gc: false },
      { id: "contractor.conditions", name: "general conditions", csi: ["01000", "01500"] },
      // "supervision" until 2026-12-15 (Austin: whoever is fully in charge of keeping the
      // project moving, at a desk or on site). The id stays, so what is saved on it stays.
      { id: "contractor.supervision", name: "running the job", csi: ["01300"] },
      { id: "contractor.fee", name: "overhead and fee", csi: ["18000"] },
      { id: "contractor.insurance", name: "builder's risk insurance", csi: [] },
    ],
  },
  { id: "taxes", name: "taxes", phase: "build", lines: [{ id: "taxes.taxes", name: "taxes", csi: ["19000"] }] },
  {
    id: "beyond",
    name: "beyond the build",
    phase: "build",
    lines: [
      { id: "beyond.land", name: "land and closing", csi: [], beyondBuild: true },
      { id: "beyond.financing", name: "financing and carrying costs", csi: [], beyondBuild: true },
      { id: "beyond.furnishings", name: "furnishings, moving and temporary housing", csi: ["12000"], beyondBuild: true },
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
