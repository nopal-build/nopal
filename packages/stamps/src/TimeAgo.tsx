// packages/stamps/src/TimeAgo.tsx
import { useEffect, useState } from "react";

/**
 * Nopal's standard "when" phrase (2026-12-15): how long ago, in words,
 * until it is more than three months old, and from then on the date
 * itself. The exact moment is always one hover away (`title`), as
 * `YYYY/MM/DD HH:mm:ss` in the reader's own timezone.
 *
 *   just now · 1 minute ago · 5 minutes ago · 1 hour ago · 3 hours ago ·
 *   yesterday · 4 days ago · 1 week ago · 2 weeks ago · 1 month ago ·
 *   2 months ago · 3 months ago · then "Sep 2, 2026"
 *
 * A moment in the future (a clock a little ahead) reads "just now".
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

/** The phrase for `date` as of `now`. Pure: the same inputs give the same words. */
export function timeAgo(date: Date | string | number, now: Date | number = Date.now()): string {
  const then = new Date(date);
  const nowMs = typeof now === "number" ? now : now.getTime();
  const ms = nowMs - then.getTime();
  if (Number.isNaN(ms)) return "";
  // More than three calendar months back: the date itself.
  const threeMonthsAgo = new Date(nowMs);
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
  if (then < threeMonthsAgo) return then.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  if (ms < 45_000) return "just now";
  if (ms < HOUR) return plural(Math.max(1, Math.round(ms / MINUTE)), "minute");
  if (ms < DAY) return plural(Math.round(ms / HOUR), "hour");
  const days = Math.floor(ms / DAY);
  if (days === 1) return "yesterday";
  if (days < 7) return plural(days, "day");
  if (days < 30) return plural(Math.floor(days / 7), "week");
  return plural(Math.max(1, Math.floor(days / 30)), "month");
}

/** `YYYY/MM/DD HH:mm:ss`, in the timezone of whoever runs it. */
export function formatTimestamp(date: Date | string | number): string {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/**
 * `timeAgo` as a `<time>` element: the phrase, the exact moment on hover,
 * and kept current (once a minute) while the page is open.
 *
 * The phrase depends on the reader's clock and timezone, which the
 * server doesn't share, so the server and the first render in the browser
 * draw the plain date (in UTC, the same on both) and the phrase takes
 * over once the page is running. No mismatch, and no layout jump beyond
 * the words themselves.
 */
export function TimeAgo({ date, className, style }: { date: Date | string | number; className?: string; style?: React.CSSProperties }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), MINUTE);
    return () => window.clearInterval(timer);
  }, []);
  const d = new Date(date);
  const iso = Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  const words = now === null ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : timeAgo(d, now);
  return (
    <time dateTime={iso} title={now === null ? undefined : formatTimestamp(d)} className={className} style={style} data-time-ago>
      {words}
    </time>
  );
}
