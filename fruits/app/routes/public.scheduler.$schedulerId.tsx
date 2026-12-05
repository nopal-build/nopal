// app/routes/public.scheduler.$schedulerId.tsx
// A meeting scheduler's public page (first pass, 2026-12-04): anyone with
// the URL sees each Guide on the scheduler and their open times, no
// login. The schedulers themselves, and their settings, are set up on the
// Org page (`org.tsx`), which links here. 404 for an id that isn't a
// scheduler.
//
// What a visitor can do so far: choose a meeting length (always listed,
// even when the scheduler offers only one), pick a time, and see it
// named back.
// There is no booking from this page yet, and this module exports no
// action: nothing is written, sent or reserved here. Open times come from
// each Guide's own weekly hours and timezone (their Profile's
// Availability section) minus the Organization's holidays and the
// meetings they are already in (`bookings.server.ts`), between the
// scheduler's minimum notice and how far ahead it books
// (`schedulerSlots.ts`); nobody's real calendar is consulted.
//
// The loader returns an explicit list of fields: a Guide's name and
// their open times, never an id or an email.
import { useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData } from "react-router";
import { getHumanById, type Human } from "robustness-core/data/humans.server";
import { displayName } from "robustness-core/data/humanNames";
import {
  getOrganization,
  getOrganizationRolesForHumans,
  isOrganizationHoliday,
  NOPAL_ORGANIZATION_ID,
} from "robustness-core/data/organizations.server";
import { availableSlots, durationLabel, schedulerSettings } from "robustness-core/data/schedulerSlots";
import { listBusy } from "robustness-core/data/bookings.server";
import { AuthShell } from "../components/AuthShell";
import { button } from "stamps/button.css";
import { Checkbox } from "stamps/Checkbox";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { colors, semanticColors } from "stamps/tokens";

// What the page shows times in until the visitor's own zone is known (and
// when no Guide on the scheduler has set one): the Profile page's default.
const FALLBACK_TIME_ZONE = "America/Chicago";
const DAY_MS = 24 * 60 * 60 * 1000;

const subtle = { color: semanticColors.textSubtle };
const plain = sprinkles({ m: 0 });

export async function loader({ params }: LoaderFunctionArgs) {
  const organization = await getOrganization(NOPAL_ORGANIZATION_ID);
  const scheduler = (organization?.schedulers ?? []).find((s) => s.id === params.schedulerId);
  if (!organization || !scheduler) throw new Response("Not Found", { status: 404 });

  // Only a current, unsuspended Guide is shown. The Org page already keeps
  // a scheduler to Guides; this is the public page's own check.
  const [roles, humans] = await Promise.all([
    getOrganizationRolesForHumans(scheduler.humanIds),
    Promise.all(scheduler.humanIds.map((id) => getHumanById(id))),
  ]);
  const guides = humans.filter((h): h is Human => !!h && !h.suspendedAt && roles.get(h._id) === "Guide");

  const { minNoticeDays, maxDaysAhead, durations } = schedulerSettings(scheduler);
  // Both ends are counted from this moment, in 24-hour days.
  const now = Date.now();
  const earliest = new Date(now + minNoticeDays * DAY_MS);
  const latest = new Date(now + maxDaysAhead * DAY_MS);
  // A failed read throws rather than offering a booked time again.
  const busy = await listBusy(
    guides.map((g) => g._id),
    earliest,
    // A meeting that starts after the last bookable start can still cut short the room before it.
    new Date(latest.getTime() + DAY_MS),
  );

  // The whole of what leaves the server.
  return {
    schedulerName: scheduler.name,
    organizationName: organization.name,
    minNoticeDays,
    maxDaysAhead,
    durations,
    earliest: earliest.toISOString(),
    latest: latest.toISOString(),
    defaultTimeZone: guides.find((g) => g.timezone)?.timezone ?? FALLBACK_TIME_ZONE,
    guides: guides.map((g) => ({
      name: displayName(g),
      // Each start is an ISO UTC instant with the minutes free after it;
      // the page shows them in the visitor's zone and keeps the ones the
      // chosen length fits.
      slots: availableSlots(g, {
        earliest,
        latest,
        minMinutes: durations[0],
        isClosed: (date) => isOrganizationHoliday(organization, date),
        busy: busy.get(g._id),
      }),
    })),
  };
}

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data) return [{ title: "Not found" }];
  return [
    { title: `${data.schedulerName} · ${data.organizationName}` },
    { name: "description", content: `Pick a time to meet with ${data.organizationName}.` },
  ];
};

/** Formatters for one timezone. A fixed locale, so the server's render
 * and the browser's first render read the same. */
function formatsFor(timeZone: string) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
  const longDay = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", month: "long", day: "numeric" });
  const ymd = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return {
    day: (iso: string) => day.format(new Date(iso)),
    time: (iso: string) => time.format(new Date(iso)),
    long: (iso: string) => `${longDay.format(new Date(iso))} at ${time.format(new Date(iso))}`,
    /** The calendar date an instant falls on in this zone: "YYYY-MM-DD". */
    dateKey: (iso: string) => {
      const p: Record<string, string> = {};
      for (const part of ymd.formatToParts(new Date(iso))) p[part.type] = part.value;
      return `${p.year}-${p.month}-${p.day}`;
    },
  };
}

/** Ascending slots, grouped under the day each falls on in the zone being shown. */
function groupByDay<T extends { start: string }>(slots: T[], dayOf: (iso: string) => string): { day: string; slots: T[] }[] {
  const days: { day: string; slots: T[] }[] = [];
  for (const slot of slots) {
    const day = dayOf(slot.start);
    const last = days[days.length - 1];
    if (last && last.day === day) last.slots.push(slot);
    else days.push({ day, slots: [slot] });
  }
  return days;
}

const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"];
const monthTitle = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });

/** Every month from the one `firstKey` is in through the one `lastKey` is in. */
function monthsBetween(firstKey: string, lastKey: string): { year: number; month: number }[] {
  let [year, month] = firstKey.split("-").map(Number);
  const [lastYear, lastMonth] = lastKey.split("-").map(Number);
  const months: { year: number; month: number }[] = [];
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    months.push({ year, month });
    if (month === 12) {
      year += 1;
      month = 1;
    } else {
      month += 1;
    }
  }
  return months;
}

/**
 * A month at a time, with the days that have an open time shaded and the
 * picked time's day filled. It shows; it doesn't choose: the times are
 * picked from the lists below. Only the months that can be booked in are
 * offered, the first of them to begin with.
 */
function OpenDaysCalendar({
  firstKey,
  lastKey,
  openDays,
  pickedDay,
}: {
  /** The first and last bookable calendar dates ("YYYY-MM-DD"). */
  firstKey: string;
  lastKey: string;
  openDays: Set<string>;
  pickedDay: string | null;
}) {
  const months = monthsBetween(firstKey, lastKey);
  const [index, setIndex] = useState(0);
  const shown = Math.min(index, months.length - 1);
  const { year, month } = months[shown];
  const first = new Date(Date.UTC(year, month - 1, 1));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cell = { width: "1.75rem", height: "1.75rem" };
  const pager = `${button({ variant: "quiet" })} ${textSize.base}`;
  // An arrow, not a word: `quiet`'s underline would sit under it like a second mark.
  const pagerStyle = { textDecoration: "none", padding: "0 4px" };

  return (
    <Surface className={sprinkles({ p: 3 })} style={{ flex: "0 0 auto" }}>
      <Stack gap={2}>
        <Cluster gap={2} align="center" wrap={false} style={{ justifyContent: "space-between" }}>
          <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })}`}>{monthTitle.format(first)}</span>
          {months.length > 1 && (
            <Cluster gap={1} align="center" wrap={false}>
              <button
                type="button"
                className={pager}
                style={pagerStyle}
                aria-label="Previous month"
                disabled={shown === 0}
                onClick={() => setIndex(shown - 1)}
              >
                ‹
              </button>
              <button
                type="button"
                className={pager}
                style={pagerStyle}
                aria-label="Next month"
                disabled={shown === months.length - 1}
                onClick={() => setIndex(shown + 1)}
              >
                ›
              </button>
            </Cluster>
          )}
        </Cluster>
        <div
          className={`${textSize.xs} ${sprinkles({ textAlign: "center" })}`}
          style={{ display: "grid", gridTemplateColumns: "repeat(7, 1.75rem)", gap: 2 }}
        >
          {WEEKDAY_INITIALS.map((initial, i) => (
            <span key={i} style={subtle} aria-hidden="true">
              {initial}
            </span>
          ))}
          {Array.from({ length: first.getUTCDay() }, (_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const key = `${year}-${pad(month)}-${pad(i + 1)}`;
            const open = openDays.has(key);
            const picked = key === pickedDay;
            const bookable = key >= firstKey && key <= lastKey;
            return (
              <span
                key={key}
                title={open ? "Has open times" : undefined}
                data-open={open || undefined}
                className={sprinkles({ display: "flex", alignItems: "center", justifyContent: "center" })}
                style={{
                  ...cell,
                  borderRadius: 9999,
                  // The picked day takes the picked time's own colours (`Chip`'s `active`).
                  ...(picked
                    ? { background: colors.purple, color: colors.white, fontWeight: 700 }
                    : open
                      ? { background: semanticColors.surfaceInset, color: semanticColors.textPrimary, fontWeight: 700 }
                      : { color: semanticColors.textSubtle, opacity: bookable ? 1 : 0.5 }),
                }}
              >
                {i + 1}
              </span>
            );
          })}
        </div>
        <span className={textSize.xs} style={subtle}>
          Shaded days have open times.
        </span>
      </Stack>
    </Surface>
  );
}

export default function PublicScheduler() {
  const { schedulerName, organizationName, minNoticeDays, maxDaysAhead, durations, earliest, latest, defaultTimeZone, guides } =
    useLoaderData<typeof loader>();

  // The server can't know the visitor's timezone, so the first render
  // uses `defaultTimeZone` (the same on both sides) and the visitor's own
  // takes over once the page is running in their browser.
  const [timeZone, setTimeZone] = useState(defaultTimeZone);
  useEffect(() => {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (own) setTimeZone(own);
  }, []);
  const format = useMemo(() => formatsFor(timeZone), [timeZone]);

  const [duration, setDuration] = useState(durations[0]);
  const [picked, setPicked] = useState<{ guide: number; start: string } | null>(null);

  // Each Guide's start times the chosen length fits.
  const fitting = guides.map((guide) => guide.slots.filter((slot) => slot.minutes >= duration));
  // A time picked for a shorter meeting may not fit a longer one.
  const current = picked && fitting[picked.guide]?.some((slot) => slot.start === picked.start) ? picked : null;
  const openDays = new Set(fitting.flatMap((slots) => slots.map((slot) => format.dateKey(slot.start))));

  return (
    <AuthShell maxWidth="720px">
      <Stack gap={6}>
        <Cluster gap={6} align="flex-start" style={{ justifyContent: "space-between" }}>
          <Stack gap={4} style={{ flex: "1 1 18rem", minWidth: 0 }}>
            <header>
              <p className={`${textSize.xs} ${plain}`} style={subtle}>
                {organizationName}
              </p>
              <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{schedulerName}</h1>
              <p className={`${textSize.sm} ${sprinkles({ m: 0, mt: 1 })}`} style={subtle}>
                Book {minNoticeDays > 0 && `at least ${days(minNoticeDays)} and `}up to {days(maxDaysAhead)} ahead. Times
                are shown in {timeZone.replace(/_/g, " ")} time.
              </p>
            </header>
            {/* Listed even when there is only one length, so it's clear what
                is being booked. Radios rather than `Chip`s: out here on the
                page itself a chosen chip is purple on purple in dark mode. */}
            <Stack gap={2} role="radiogroup" aria-label="Meeting length">
              <span className={textSize.xs} style={subtle}>
                Meeting length
              </span>
              <Cluster gap={4}>
                {durations.map((minutes) => (
                  <Checkbox
                    key={minutes}
                    variant="radio"
                    name="duration"
                    className={textSize.sm}
                    label={durationLabel(minutes)}
                    checked={minutes === duration}
                    onChange={(on) => on && setDuration(minutes)}
                  />
                ))}
              </Cluster>
            </Stack>
          </Stack>
          <OpenDaysCalendar
            firstKey={format.dateKey(earliest)}
            lastKey={format.dateKey(latest)}
            openDays={openDays}
            pickedDay={current ? format.dateKey(current.start) : null}
          />
        </Cluster>

        <Surface className={sprinkles({ p: 4 })} aria-live="polite">
          {current ? (
            <Stack gap={1}>
              <p className={`${textSize.sm} ${plain}`}>
                <strong>{format.long(current.start)}</strong>, {durationLabel(duration)} with {guides[current.guide].name}
              </p>
              <p className={`${textSize.xs} ${plain}`} style={subtle}>
                Booking isn't set up yet, so nothing has been sent or reserved.
              </p>
            </Stack>
          ) : (
            <p className={`${textSize.sm} ${plain}`} style={subtle}>
              Pick a time below.
            </p>
          )}
        </Surface>

        {guides.length === 0 && (
          <p className={`${textSize.sm} ${plain}`} style={subtle}>
            Nobody is on this scheduler yet.
          </p>
        )}

        {guides.map((guide, guideIndex) => {
          const byDay = groupByDay(fitting[guideIndex], format.day);
          return (
            // Keyed by position: the loader hands over no id for a Guide.
            <Surface key={guideIndex} className={sprinkles({ p: 5 })}>
              <Stack gap={3}>
                <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{guide.name}</h2>
                {byDay.length === 0 ? (
                  <p className={`${textSize.sm} ${plain}`} style={subtle}>
                    No open times for a {durationLabel(duration)} meeting in the next {days(maxDaysAhead)}.
                  </p>
                ) : (
                  byDay.map(({ day, slots }) => (
                    <Cluster key={day} gap={3} align="flex-start" wrap={false}>
                      <span className={textSize.sm} style={{ flex: "0 0 6.5rem" }}>
                        {day}
                      </span>
                      <Cluster gap={2}>
                        {slots.map((slot) => (
                          <Chip
                            key={slot.start}
                            active={current?.guide === guideIndex && current.start === slot.start}
                            onClick={() => setPicked({ guide: guideIndex, start: slot.start })}
                          >
                            {format.time(slot.start)}
                          </Chip>
                        ))}
                      </Cluster>
                    </Cluster>
                  ))
                )}
              </Stack>
            </Surface>
          );
        })}
      </Stack>
    </AuthShell>
  );
}

export function ErrorBoundary() {
  return (
    <AuthShell maxWidth="600px">
      <div style={{ textAlign: "center" }}>
        <h1 className={`${textSize.xl} ${sprinkles({ fontWeight: "bold" })}`} style={{ color: semanticColors.textBrand }}>
          Not found
        </h1>
        <p className={`${textSize.sm} ${sprinkles({ fontFamily: "mono" })}`} style={subtle}>
          This scheduler doesn't exist.
        </p>
      </div>
    </AuthShell>
  );
}
