/**
 * Nopal's standard "when" phrase (`stamps/TimeAgo`, 2026-12-15): time ago
 * in words until it is more than three months old, then the date; the
 * exact moment as `YYYY/MM/DD HH:mm:ss`.
 */
import { describe, expect, it } from "vitest";
import { formatTimestamp, timeAgo } from "stamps/TimeAgo";

const now = new Date("2026-12-15T12:00:00");
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("timeAgo", () => {
  it("reads in words, smallest sensible unit first", () => {
    expect(timeAgo(ago(10_000), now)).toBe("just now");
    expect(timeAgo(ago(MIN), now)).toBe("1 minute ago");
    expect(timeAgo(ago(5 * MIN), now)).toBe("5 minutes ago");
    expect(timeAgo(ago(HOUR), now)).toBe("1 hour ago");
    expect(timeAgo(ago(3 * HOUR), now)).toBe("3 hours ago");
    expect(timeAgo(ago(30 * HOUR), now)).toBe("yesterday");
    expect(timeAgo(ago(4 * DAY), now)).toBe("4 days ago");
    expect(timeAgo(ago(8 * DAY), now)).toBe("1 week ago");
    expect(timeAgo(ago(20 * DAY), now)).toBe("2 weeks ago");
    expect(timeAgo(ago(40 * DAY), now)).toBe("1 month ago");
    expect(timeAgo(ago(80 * DAY), now)).toBe("2 months ago");
  });

  it("becomes the date once it is more than three months old", () => {
    expect(timeAgo(new Date("2026-09-16T12:00:00"), now)).toMatch(/months ago$/);
    expect(timeAgo(new Date("2026-09-10T12:00:00"), now)).toBe("Sep 10, 2026");
  });

  it("reads a moment a little in the future as just now, and nothing for no date", () => {
    expect(timeAgo(new Date(now.getTime() + 5000), now)).toBe("just now");
    expect(timeAgo("not a date", now)).toBe("");
  });
});

describe("formatTimestamp", () => {
  it("is YYYY/MM/DD HH:mm:ss in the local timezone, zero-padded", () => {
    expect(formatTimestamp(new Date(2026, 0, 5, 9, 3, 7))).toBe("2026/01/05 09:03:07");
  });
});
