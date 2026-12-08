import { describe, expect, it } from "vitest";
import {
  ACTIVITY_FILTER_OPTIONS,
  DEFAULT_ACTIVITY_FILTER,
  isActivityFilter,
  matchesActivityFilter,
} from "../util/guideProjectsFilters";

const NOW = new Date("2026-12-08T12:00:00Z").getTime();
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

describe("guide projects last-activity filter", () => {
  it("offers the six options, defaulting to the last 30 days", () => {
    expect(ACTIVITY_FILTER_OPTIONS.map((o) => o.label)).toEqual([
      "Last 7 Days",
      "Last 30 Days",
      "Last 60 Days",
      "> 60 Days",
      "> 6 Months",
      "> 1 Year",
    ]);
    expect(DEFAULT_ACTIVITY_FILTER).toBe("30d");
  });

  it("keeps projects active within a 'Last N Days' window", () => {
    expect(matchesActivityFilter(daysAgo(3), "7d", NOW)).toBe(true);
    expect(matchesActivityFilter(daysAgo(8), "7d", NOW)).toBe(false);
    expect(matchesActivityFilter(daysAgo(8), "30d", NOW)).toBe(true);
    expect(matchesActivityFilter(daysAgo(31), "30d", NOW)).toBe(false);
    expect(matchesActivityFilter(daysAgo(59), "60d", NOW)).toBe(true);
    expect(matchesActivityFilter(daysAgo(61), "60d", NOW)).toBe(false);
  });

  it("keeps projects quiet for longer than a '> N' threshold", () => {
    expect(matchesActivityFilter(daysAgo(59), "over-60d", NOW)).toBe(false);
    expect(matchesActivityFilter(daysAgo(61), "over-60d", NOW)).toBe(true);
    expect(matchesActivityFilter(daysAgo(61), "over-6mo", NOW)).toBe(false);
    expect(matchesActivityFilter(daysAgo(200), "over-6mo", NOW)).toBe(true);
    expect(matchesActivityFilter(daysAgo(200), "over-1y", NOW)).toBe(false);
    expect(matchesActivityFilter(daysAgo(400), "over-1y", NOW)).toBe(true);
    // Thresholds, not bands: a year-old project is also "> 60 Days".
    expect(matchesActivityFilter(daysAgo(400), "over-60d", NOW)).toBe(true);
  });

  it("treats a missing date as no activity on record", () => {
    expect(matchesActivityFilter(null, "30d", NOW)).toBe(false);
    expect(matchesActivityFilter("not a date", "30d", NOW)).toBe(false);
    expect(matchesActivityFilter(null, "over-1y", NOW)).toBe(true);
  });

  it("recognises only its own stored values", () => {
    expect(isActivityFilter("over-6mo")).toBe(true);
    expect(isActivityFilter("90d")).toBe(false);
    expect(isActivityFilter(undefined)).toBe(false);
  });
});
