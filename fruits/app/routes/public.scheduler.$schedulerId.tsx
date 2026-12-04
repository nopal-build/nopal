// app/routes/public.scheduler.$schedulerId.tsx
// A meeting scheduler's public page (first pass, 2026-12-04): anyone with
// the URL sees each Guide on the scheduler and their open times, no
// login. The schedulers themselves are set up on the Org page (`org.tsx`),
// which links here. 404 for an id that isn't a scheduler.
//
// What a visitor can do so far: pick a time and see it named back. There
// is no booking yet, and this module exports no action: nothing is
// written, sent or reserved, so a slot never gets used up. Open times
// come from each Guide's own weekly hours and timezone (their Profile's
// Availability section) minus the Organization's holidays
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
import { availableSlotStarts, SCHEDULER_DAYS_AHEAD, SCHEDULER_SLOT_MINUTES } from "robustness-core/data/schedulerSlots";
import { AuthShell } from "../components/AuthShell";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

// What the page shows times in until the visitor's own zone is known (and
// when no Guide on the scheduler has set one): the Profile page's default.
const FALLBACK_TIME_ZONE = "America/Chicago";

const subtle = { color: semanticColors.textSubtle };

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

  const now = new Date();
  // The whole of what leaves the server.
  return {
    schedulerName: scheduler.name,
    organizationName: organization.name,
    slotMinutes: SCHEDULER_SLOT_MINUTES,
    daysAhead: SCHEDULER_DAYS_AHEAD,
    defaultTimeZone: guides.find((g) => g.timezone)?.timezone ?? FALLBACK_TIME_ZONE,
    guides: guides.map((g) => ({
      name: displayName(g),
      // ISO UTC instants; the page shows them in the visitor's zone.
      slots: availableSlotStarts(g, { from: now, isClosed: (date) => isOrganizationHoliday(organization, date) }),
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
  return {
    day: (iso: string) => day.format(new Date(iso)),
    time: (iso: string) => time.format(new Date(iso)),
    long: (iso: string) => `${longDay.format(new Date(iso))} at ${time.format(new Date(iso))}`,
  };
}

/** Ascending slots, grouped under the day each falls on in the zone being shown. */
function groupByDay(slots: string[], dayOf: (iso: string) => string): { day: string; slots: string[] }[] {
  const days: { day: string; slots: string[] }[] = [];
  for (const slot of slots) {
    const day = dayOf(slot);
    const last = days[days.length - 1];
    if (last && last.day === day) last.slots.push(slot);
    else days.push({ day, slots: [slot] });
  }
  return days;
}

export default function PublicScheduler() {
  const { schedulerName, organizationName, slotMinutes, daysAhead, defaultTimeZone, guides } =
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

  const [picked, setPicked] = useState<{ guide: number; slot: string } | null>(null);

  return (
    <AuthShell maxWidth="720px">
      <Stack gap={6}>
        <header>
          <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={subtle}>
            {organizationName}
          </p>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{schedulerName}</h1>
          <p className={`${textSize.sm} ${sprinkles({ m: 0, mt: 1 })}`} style={subtle}>
            {slotMinutes}-minute meetings over the next {daysAhead} days. Times are shown in{" "}
            {timeZone.replace(/_/g, " ")} time.
          </p>
        </header>

        <Surface className={sprinkles({ p: 4 })} aria-live="polite">
          {picked ? (
            <Stack gap={1}>
              <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`}>
                <strong>{format.long(picked.slot)}</strong> with {guides[picked.guide].name}
              </p>
              <p className={`${textSize.xs} ${sprinkles({ m: 0 })}`} style={subtle}>
                Booking isn't set up yet, so nothing has been sent or reserved.
              </p>
            </Stack>
          ) : (
            <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
              Pick a time below.
            </p>
          )}
        </Surface>

        {guides.length === 0 && (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
            Nobody is on this scheduler yet.
          </p>
        )}

        {guides.map((guide, guideIndex) => {
          const days = groupByDay(guide.slots, format.day);
          return (
            // Keyed by position: the loader hands over no id for a Guide.
            <Surface key={guideIndex} className={sprinkles({ p: 5 })}>
              <Stack gap={3}>
                <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{guide.name}</h2>
                {days.length === 0 ? (
                  <p className={`${textSize.sm} ${sprinkles({ m: 0 })}`} style={subtle}>
                    No open times in the next {daysAhead} days.
                  </p>
                ) : (
                  days.map(({ day, slots }) => (
                    <Cluster key={day} gap={3} align="flex-start" wrap={false}>
                      <span className={textSize.sm} style={{ flex: "0 0 6.5rem" }}>
                        {day}
                      </span>
                      <Cluster gap={2}>
                        {slots.map((slot) => (
                          <Chip
                            key={slot}
                            active={picked?.guide === guideIndex && picked.slot === slot}
                            onClick={() => setPicked({ guide: guideIndex, slot })}
                          >
                            {format.time(slot)}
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
