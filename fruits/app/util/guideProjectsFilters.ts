// app/util/guideProjectsFilters.ts
// The "Last activity" filter on the Guide Projects board
// (`components/guide-projects/GuideProjectsBoard.tsx`). Pure and
// client-safe, so the board, its stored preference
// (`useGuideProjectsFilterPrefs`) and a test all share one definition.
//
// Two kinds of option: "Last N Days" keeps projects active WITHIN that
// window; "> N" keeps projects whose last activity is OLDER than it (the
// ones going quiet). The "> N" options are plain thresholds, not bands:
// "> 60 Days" includes a project last touched two years ago.

const DAY_MS = 86_400_000;

type ActivityFilterDef = {
  value: string;
  label: string;
  /** `within`: active in the last `days`. `olderThan`: nothing for more than `days`. */
  kind: "within" | "olderThan";
  days: number;
};

const ACTIVITY_FILTERS = [
  { value: "7d", label: "Last 7 Days", kind: "within", days: 7 },
  { value: "30d", label: "Last 30 Days", kind: "within", days: 30 },
  { value: "60d", label: "Last 60 Days", kind: "within", days: 60 },
  { value: "over-60d", label: "> 60 Days", kind: "olderThan", days: 60 },
  { value: "over-6mo", label: "> 6 Months", kind: "olderThan", days: 183 },
  { value: "over-1y", label: "> 1 Year", kind: "olderThan", days: 365 },
] as const satisfies readonly ActivityFilterDef[];

export type ActivityFilter = (typeof ACTIVITY_FILTERS)[number]["value"];

export const DEFAULT_ACTIVITY_FILTER: ActivityFilter = "30d";

export const ACTIVITY_FILTER_OPTIONS: { value: ActivityFilter; label: string }[] = ACTIVITY_FILTERS.map(
  ({ value, label }) => ({ value, label }),
);

export function isActivityFilter(value: unknown): value is ActivityFilter {
  return ACTIVITY_FILTERS.some((f) => f.value === value);
}

/** Whether a project last active at `lastActivityAt` (an ISO timestamp)
 * belongs under `filter`, as of `now` (ms). A missing or unreadable
 * timestamp counts as "no activity on record": it fails every "Last N
 * Days" option and passes every "> N" one, so such a card is always
 * findable somewhere rather than hidden under all six. */
export function matchesActivityFilter(
  lastActivityAt: string | null,
  filter: ActivityFilter,
  now: number = Date.now(),
): boolean {
  const def: ActivityFilterDef | undefined = ACTIVITY_FILTERS.find((f) => f.value === filter);
  if (!def) return true;
  const at = lastActivityAt ? new Date(lastActivityAt).getTime() : NaN;
  if (Number.isNaN(at)) return def.kind === "olderThan";
  const age = now - at;
  return def.kind === "within" ? age <= def.days * DAY_MS : age > def.days * DAY_MS;
}
