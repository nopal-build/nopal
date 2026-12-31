// app/routes/schedule.$schedulerId.tsx
// A meeting scheduler's own page (2026-12-04), at one address whichever
// kind it is. The schedulers themselves, and their settings, are set up
// on the Org page (`org.tsx`), which links here. 404 for an id that isn't
// a scheduler.
//
// Two kinds (`schedulerSlots.ts`'s `SchedulerVisibility`):
//   - private (the default): for someone signed in, a client or another
//     Guide. Anyone else is sent to sign in and brought back. It lists
//     each Guide on the scheduler with their own open times.
//   - public: anyone with the link, no login: a new potential client. It
//     lists one set of times, open when any Guide is, and names nobody;
//     the loader hands a public page no Guide's name at all.
//
// A visitor chooses a meeting length (always listed, even when the
// scheduler offers only one), picks a time, and schedules it from under
// that day's times, before the next day: on a
// private page with one press, saying which of their projects it is
// about if they like; on a public page by pressing "Schedule", which
// swaps the lists for a form asking a name and an email (the page's own
// state, not another address). Giving them makes an unverified account
// if the address has none. Then
// the page says the meeting is scheduled, and the visitor and the Guide
// are each emailed it with a calendar file (`meetingEmails.server.ts`).
// What is offered and how it is booked is `schedulerBooking.server.ts`; the
// action books by the same rules the loader showed.
//
// Someone who already has a meeting from this scheduler can move it here:
// their own meetings page (`meetings.tsx`) links to `?change=<meeting>`.
// The page then says which meeting is being changed, and picking a time
// moves it (`moveMeeting`) instead of booking another, and takes them
// back to their meetings, which say it has moved. That needs to know
// who is asking, so it is the one case a public scheduler's page asks for
// a sign-in.
//
// Open times come from each Guide's own weekly hours and timezone (their
// Profile's Availability section) minus holidays, existing bookings and
// synced calendar conflicts. `schedulerOffer` pauses a Guide whose calendar
// coverage is stale or incomplete. The page never receives calendar data.
//
// The loader and the action return explicit lists of fields. A public
// page gets open times and nothing about anyone: no name, id or email,
// before or after booking, and never where the meeting is held (whoever
// typed an address hasn't shown it is theirs; that goes by email). A
// private page gets each Guide's name and id, the visitor's own projects,
// and, once they have booked, where to join.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useFetcher, useLoaderData } from "react-router";
import { combinedSlots, durationLabel } from "robustness-core/data/schedulerSlots";
import { getBooking, type Booking } from "robustness-core/data/bookings.server";
import { displayName } from "robustness-core/data/humanNames";
import { isPotentialClient, type Human } from "robustness-core/data/humans.server";
import { getUser } from "../modules/auth/auth.server";
import {
  bookableProjects,
  bookPrivateMeeting,
  bookPublicMeeting,
  findScheduler,
  moveMeeting,
  knownTimeZone,
  schedulerOffer,
} from "../data/schedulerBooking.server";
import { beginSetup, setupOffer } from "../data/bookingSetup.server";
import { AuthShell } from "../components/AuthShell";
import { button } from "stamps/button.css";
import { Checkbox } from "stamps/Checkbox";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Select } from "stamps/Select";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { colors, semanticColors } from "stamps/tokens";

// What the page shows times in until the visitor's own zone is known (and
// when no Guide on the scheduler has set one): the Profile page's default.
const FALLBACK_TIME_ZONE = "America/Chicago";

const setupLabels = {
  open: "Set up your project",
  login: "Log in to set up your project",
  switch: "Switch accounts to set up your project",
};

const subtle = { color: semanticColors.textSubtle };
const plain = sprinkles({ m: 0 });

/** The scheduler, and who is looking. A private scheduler is for someone
 * signed in: anyone else signs in first and is brought back here
 * (`login.tsx`'s `redirectTo`). It is not for a potential client
 * (`Human.unverifiedSince`: they came in through a public scheduler and
 * nobody has vouched for them yet), who gets the same 404 as for a scheduler that doesn't
 * exist. A public one is the same for everyone: it turns nobody away
 * and shows a Guide trying it what a stranger sees. `visitor`, whoever
 * is signed in on a public one, is only so the form can start with their
 * own name and address (someone booking again from their meetings page
 * shouldn't have to say who they are a second time).
 *
 * `changing` is the meeting being moved (`?change=`) and whose it is:
 * one this person booked through this scheduler, still scheduled and not
 * yet started. Anything else in `?change=` sends them to their meetings. */
async function schedulerFor(request: Request, schedulerId: string | undefined) {
  const found = await findScheduler(schedulerId);
  if (!found) throw new Response("Not Found", { status: 404 });
  const url = new URL(request.url);
  const toSignIn = () => redirect(`/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`);

  const changeId = url.searchParams.get("change");
  let changing: { booking: Booking; by: Human } | null = null;
  if (changeId) {
    const by = await getUser(request);
    if (!by) throw toSignIn();
    const booking = await getBooking(changeId).catch(() => null);
    const theirs =
      booking?.status === "scheduled" &&
      booking.booked_by_id === by._id &&
      booking.scheduler_id === found.scheduler.id &&
      Date.parse(booking.starts_at) > Date.now();
    if (!booking || !theirs) throw redirect(isPotentialClient(by) ? "/onboarding" : "/meetings");
    changing = { booking, by };
  }

  if (found.settings.visibility === "public") return { found, user: null, changing, visitor: changing?.by ?? (await getUser(request)) };
  const user = await getUser(request);
  if (!user) throw toSignIn();
  if (isPotentialClient(user)) throw new Response("Not Found", { status: 404 });
  return { found, user, changing, visitor: null };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { found, user, changing, visitor } = await schedulerFor(request, params.schedulerId);
  const offer = await schedulerOffer(found);
  const { visibility, minNoticeDays, maxDaysAhead, durations } = offer.settings;

  // The whole of what leaves the server. Each start is an ISO UTC instant
  // with the minutes free after it; the page shows them in the visitor's
  // zone and keeps the ones the chosen length fits.
  return {
    schedulerName: offer.scheduler.name,
    organizationName: offer.organization.name,
    visibility,
    minNoticeDays,
    maxDaysAhead,
    durations,
    earliest: offer.earliest.toISOString(),
    latest: offer.latest.toISOString(),
    defaultTimeZone: offer.guides.find((g) => g.human.timezone)?.human.timezone ?? FALLBACK_TIME_ZONE,
    // The lists of times the page draws. Private: one per Guide, named,
    // with the id the booking names them by; the visitor's own list, if
    // they are a Guide on it, is marked. Public: a single list with
    // nobody on it, a time being open when any Guide is (who takes the
    // meeting is decided when it is booked).
    lists: user
      ? offer.guides.map((g) => ({ name: g.name as string | null, guideId: g.human._id as string | null, own: g.human._id === user._id, slots: g.slots }))
      : [{ name: null as string | null, guideId: null as string | null, own: false, slots: combinedSlots(offer.guides.map((g) => g.slots)) }],
    // What a signed-in visitor can say the meeting is about.
    projects: user ? await bookableProjects(user) : [],
    meetingsHref: visitor && isPotentialClient(visitor) ? "/onboarding" : "/meetings",
    // On a public page, the signed-in visitor's own name and address, for the form to start with.
    visitor: visitor ? { name: displayName(visitor), email: visitor.email } : null,
    // The meeting being moved, if one is: theirs, so they know all of this already.
    changing: changing ? {
      start: changing.booking.starts_at,
      minutes: changing.booking.minutes,
      back: isPotentialClient(changing.by) ? `/onboarding?meeting=${encodeURIComponent(changing.booking._id)}` : "/meetings",
    } : null,
  };
}

type ActionResult =
  | { ok: true; booked: { start: string; minutes: number; with: string | null; location: string | null; setup: ReturnType<typeof setupOffer> } }
  | { ok: false; error: string };

export async function action({ request, params }: ActionFunctionArgs): Promise<ActionResult> {
  const { found, user, changing, visitor } = await schedulerFor(request, params.schedulerId);
  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? "");
  if (field("intent") === "setup") {
    if (changing) return { ok: false, error: "Open Your meetings to continue." };
    return { ok: false, error: await beginSetup(request, found, visitor, form) };
  }
  const asked = {
    start: field("start"),
    minutes: Number(field("minutes")),
    timeZone: knownTimeZone(form.get("timeZone")),
    origin: new URL(request.url).origin,
  };

  const offer = await schedulerOffer(found);
  const answer = changing
    ? // On a private page they picked a Guide; on a public one whoever is free takes it.
      await moveMeeting(offer, { ...asked, booker: changing.by, guideId: user ? field("guide") : null, from: changing.booking })
    : user
    ? await bookPrivateMeeting(offer, { ...asked, booker: user, guideId: field("guide"), projectId: field("project") || null })
    : await bookPublicMeeting(offer, {
        ...asked,
        name: field("name"),
        email: field("email"),
        trap: field("website"),
        // The visitor's address, as `server.js` resolved it.
        ip: request.headers.get("x-real-ip") ?? "unknown",
      });
  if (!answer.ok) return answer;
  // A moved meeting is shown where their meetings are. (This page couldn't
  // show it: the meeting in `?change=` is no longer one to change.)
  if (changing) {
    if (isPotentialClient(changing.by)) throw redirect(`/onboarding?meeting=${encodeURIComponent(answer.booking._id)}&moved=1`);
    throw redirect("/meetings?moved=1");
  }

  // The whole of what leaves the server. Someone signed in is told who
  // the meeting is with and where to join; a public booking is told
  // neither here, since whoever typed the address hasn't shown it is theirs.
  return {
    ok: true,
    booked: {
      setup: setupOffer(found, answer.booking, visitor),
      start: answer.booking.starts_at,
      minutes: answer.booking.minutes,
      with: user ? answer.guideName : null,
      location: user ? answer.booking.location : null,
    },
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

/** A place to join: a link when it is one, the words when it isn't. */
function Where({ location }: { location: string }) {
  if (!/^https?:\/\/\S+$/.test(location)) return <>{location}</>;
  return (
    <a href={location} target="_blank" rel="noreferrer" style={{ color: semanticColors.textBrand, textDecoration: "underline" }}>
      {location}
    </a>
  );
}

export default function SchedulerPage() {
  const {
    schedulerName,
    organizationName,
    visibility,
    minNoticeDays,
    maxDaysAhead,
    durations,
    earliest,
    latest,
    defaultTimeZone,
    lists,
    projects,
    visitor,
    meetingsHref,
    changing,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const setup = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const booked = fetcher.data?.ok ? fetcher.data.booked : null;
  // A refusal is about the try it answered: picking a time, or opening or
  // leaving the form, puts it away.
  const [putAway, setPutAway] = useState<unknown>(null);
  const error = fetcher.data && !fetcher.data.ok && fetcher.data !== putAway ? fetcher.data.error : null;

  // The server can't know the visitor's timezone, so the first render
  // uses `defaultTimeZone` (the same on both sides) and the visitor's own
  // takes over once the page is running in their browser.
  const [timeZone, setTimeZone] = useState(defaultTimeZone);
  useEffect(() => {
    const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (own) setTimeZone(own);
  }, []);
  const format = useMemo(() => formatsFor(timeZone), [timeZone]);

  // A meeting being moved starts on its own length, if that is still offered.
  const [duration, setDuration] = useState(changing && durations.includes(changing.minutes) ? changing.minutes : durations[0]);
  const [picked, setPicked] = useState<{ list: number; start: string } | null>(null);
  const [name, setName] = useState(visitor?.name ?? "");
  const [email, setEmail] = useState(visitor?.email ?? "");
  const [project, setProject] = useState("");
  // A public page only: whether the form for a name and an email is up in
  // place of the lists ("Schedule" on a picked time).
  const [detailing, setDetailing] = useState(false);
  const showForm = (on: boolean) => {
    setPutAway(fetcher.data);
    setDetailing(on);
  };
  // Where the picked time is named and scheduled, or refused: under the
  // times of its own day, before the next day. It can open below the
  // bottom of the screen, so it is brought into view.
  const pickedRef = useRef<HTMLDivElement>(null);
  const reveal = (block: ScrollLogicalPosition) =>
    requestAnimationFrame(() => pickedRef.current?.scrollIntoView({ behavior: "smooth", block }));
  const pick = (list: number, start: string) => {
    setPicked({ list, start });
    showForm(false);
    reveal("nearest");
  };
  // A refusal can land far from where the visitor is: a public page comes
  // back from its form at the top, with the time picked days down the list.
  useEffect(() => {
    if (error && !pending) pickedRef.current?.scrollIntoView({ block: "nearest" });
  }, [error, pending]);

  // Each list's start times the chosen length fits.
  const fitting = lists.map((list) => list.slots.filter((slot) => slot.minutes >= duration));
  // A time picked for a shorter meeting may not fit a longer one.
  const current = picked && fitting[picked.list]?.some((slot) => slot.start === picked.start) ? picked : null;
  // The form is for the time it was opened on: once that goes, it is down
  // for good, even if a shorter length would bring the time back.
  const gone = !current;
  useEffect(() => {
    if (gone) setDetailing(false);
  }, [gone]);
  const pickedName = current ? lists[current.list].name : null;
  const openDays = new Set(fitting.flatMap((slots) => slots.map((slot) => format.dateKey(slot.start))));
  const zone = timeZone.replace(/_/g, " ");

  const title = (
    <header>
      <p className={`${textSize.xs} ${plain}`} style={subtle}>
        {organizationName}
      </p>
      <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{schedulerName}</h1>
    </header>
  );

  if (booked) {
    return (
      <AuthShell maxWidth="720px">
        <Stack gap={6}>
          {title}
          <Surface className={sprinkles({ p: 5 })} role="status">
            <Stack gap={2}>
              <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Your meeting is scheduled</h2>
              <p className={`${textSize.sm} ${plain}`}>
                <strong>{format.long(booked.start)}</strong>, {durationLabel(booked.minutes)}
                {booked.with && ` with ${booked.with}`}
              </p>
              {booked.location && (
                <p className={`${textSize.sm} ${plain}`} style={{ overflowWrap: "anywhere" }}>
                  Where: <Where location={booked.location} />
                </p>
              )}
              {/* A public page shows neither who nor where: the email is where they are. */}
              <p className={`${textSize.sm} ${plain}`}>We've emailed you the details and a calendar file.</p>
              {booked.setup && (
                <setup.Form method="post">
                  <input type="hidden" name="intent" value="setup" />
                  <input type="hidden" name="meeting" value={booked.setup.meeting} />
                  <input type="hidden" name="mode" value={booked.setup.mode} />
                  <input type="hidden" name="email" value={email} />
                  <Stack gap={2}>
                    {booked.setup.mode === "switch" && (
                      <span>Continuing signs you out and sends a login code to the email you booked with.</span>
                    )}
                    <div>
                      <button type="submit" className={button({})} disabled={setup.state !== "idle"}>
                        {setup.state === "idle" ? setupLabels[booked.setup.mode] : "Continuing…"}
                      </button>
                    </div>
                    {setup.data && !setup.data.ok && <span role="alert">{setup.data.error}</span>}
                  </Stack>
                </setup.Form>
              )}
              {/* Someone signed in has a page that lists it. */}
              {(visitor || visibility === "private") && booked.setup?.mode !== "open" && (
                <p className={`${textSize.sm} ${plain}`}>
                  <a href={meetingsHref} style={{ color: semanticColors.textBrand, textDecoration: "underline" }}>
                    {meetingsHref === "/onboarding" ? "Back to onboarding" : "Your meetings"}
                  </a>
                </p>
              )}
              <p className={`${textSize.xs} ${plain}`} style={subtle}>
                The time is shown in {zone} time.
              </p>
            </Stack>
          </Surface>
        </Stack>
      </AuthShell>
    );
  }

  // A public page, a time picked and "Schedule" pressed: the form, in place
  // of the lists. If the time goes while it is up (`current` is worked out
  // again after every try), the lists come back with the refusal.
  if (detailing && current) {
    return (
      <AuthShell maxWidth="720px">
        <Stack gap={6}>
          {title}
          <Surface className={sprinkles({ p: 5 })}>
            <fetcher.Form method="post">
              <Stack gap={4}>
                <Stack gap={1}>
                  <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Your details</h2>
                  <p className={`${textSize.sm} ${plain}`}>
                    <strong>{format.long(current.start)}</strong>, {durationLabel(duration)}
                  </p>
                  <p className={`${textSize.xs} ${plain}`} style={subtle}>
                    The time is shown in {zone} time.
                  </p>
                </Stack>
                <input type="hidden" name="start" value={current.start} />
                <input type="hidden" name="minutes" value={duration} />
                <input type="hidden" name="timeZone" value={timeZone} />
                <Cluster gap={3} align="flex-end">
                  <div style={{ flex: "1 1 12rem" }}>
                    <Input label="Your name" name="name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
                  </div>
                  <div style={{ flex: "1 1 14rem" }}>
                    <Input label="Your email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                  </div>
                  {/* A trap for scripts that fill every field: a person never sees or reaches it. */}
                  <input
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    style={{ position: "absolute", left: "-9999px", width: 1, height: 1, opacity: 0 }}
                  />
                </Cluster>
                <Cluster gap={3} align="center">
                  <button type="submit" className={button({ variant: "secondary" })} disabled={pending}>
                    {pending ? "Scheduling…" : "Schedule meeting"}
                  </button>
                  {/* The page's link colour: `quiet`'s own is 2.7:1 on a card in dark mode. */}
                  <button
                    type="button"
                    className={button({ variant: "quiet" })}
                    style={{ color: semanticColors.textBrand }}
                    onClick={() => {
                      showForm(false);
                      // Back to the time that was picked, not the top of the lists.
                      reveal("center");
                    }}
                    disabled={pending}
                  >
                    Pick another time
                  </button>
                  {error && !pending && (
                    <span className={textSize.sm} style={{ color: semanticColors.textDanger }} role="alert">
                      {error}
                    </span>
                  )}
                </Cluster>
              </Stack>
            </fetcher.Form>
          </Surface>
        </Stack>
      </AuthShell>
    );
  }

  const refused = error && !pending && (
    <span className={textSize.sm} style={{ color: semanticColors.textDanger }} role="alert">
      {error}
    </span>
  );
  // Under the picked time's day: what was picked and the way on. A private
  // page schedules from here; a public one goes on to its form.
  const scheduling = current && (
    <div ref={pickedRef} role="group" aria-label="Schedule this time">
      <fetcher.Form method="post">
        <Stack gap={2}>
          <p className={`${textSize.sm} ${plain}`}>
            <strong>{format.long(current.start)}</strong>, {durationLabel(duration)}
            {/* A public page names nobody. */}
            {pickedName && ` with ${pickedName}`}
          </p>
          {/* What is sent from here: a private booking, or a move on either kind of page. */}
          {(visibility === "private" || changing) && (
            <>
              <input type="hidden" name="start" value={current.start} />
              <input type="hidden" name="minutes" value={duration} />
              <input type="hidden" name="timeZone" value={timeZone} />
              <input type="hidden" name="guide" value={lists[current.list].guideId ?? ""} />
              {/* A moved meeting stays about what it was about. */}
              {!changing && projects.length > 0 && (
                <div style={{ maxWidth: "22rem" }}>
                  <Select
                    label="Project (optional)"
                    name="project"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    options={[{ value: "", label: "No project" }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
                  />
                </div>
              )}
            </>
          )}
          <Cluster gap={3} align="center">
            {changing ? (
              <button type="submit" className={button({ variant: "secondary" })} disabled={pending}>
                {pending ? "Moving…" : "Move meeting"}
              </button>
            ) : visibility === "public" ? (
              <button type="button" className={button({ variant: "secondary" })} onClick={() => showForm(true)}>
                Schedule
              </button>
            ) : (
              <button type="submit" className={button({ variant: "secondary" })} disabled={pending}>
                {pending ? "Scheduling…" : "Schedule meeting"}
              </button>
            )}
            {refused}
          </Cluster>
        </Stack>
      </fetcher.Form>
    </div>
  );
  // The time went: the refusal stands where it was picked, with nothing to schedule.
  const wentAway = !current && refused && <div ref={pickedRef}>{refused}</div>;
  const pickedDay = picked ? format.day(picked.start) : null;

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
                are shown in {zone} time.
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

        {changing && (
          <Surface className={sprinkles({ p: 4 })} role="note">
            <p className={`${textSize.sm} ${plain}`}>
              You are changing your meeting on <strong>{format.long(changing.start)}</strong>, {durationLabel(changing.minutes)}. Pick a new
              time below, or{" "}
              <a href={changing.back} style={{ color: semanticColors.textBrand, textDecoration: "underline" }}>
                keep it as it is
              </a>
              .
            </p>
          </Surface>
        )}

        {/* Only a private scheduler with no Guide on it: a public one always has its one list. */}
        {lists.length === 0 && (
          <p className={`${textSize.sm} ${plain}`} style={subtle}>
            Nobody is on this scheduler yet.
          </p>
        )}

        {lists.map((list, listIndex) => {
          const byDay = groupByDay(fitting[listIndex], format.day);
          const pickedHere = picked?.list === listIndex;
          return (
            // Keyed by position: the loader hands over no id for a Guide.
            <Surface key={listIndex} className={sprinkles({ p: 5 })}>
              <Stack gap={3}>
                <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>
                  {list.name ?? "Open times"}
                  {list.own && " (you)"}
                </h2>
                {list.own && (
                  <p className={`${textSize.xs} ${plain}`} style={subtle}>
                    Your own open times, as others see them. You can't book yourself.
                  </p>
                )}
                {/* The day it was picked on has no times left to stand under. */}
                {pickedHere && !byDay.some((d) => d.day === pickedDay) && wentAway}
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
                      <Stack gap={3} style={{ flex: "1 1 0", minWidth: 0 }}>
                        <Cluster gap={2}>
                          {slots.map((slot) => (
                            <Chip
                              key={slot.start}
                              active={current?.list === listIndex && current.start === slot.start}
                              onClick={list.own ? undefined : () => pick(listIndex, slot.start)}
                            >
                              {format.time(slot.start)}
                            </Chip>
                          ))}
                        </Cluster>
                        {pickedHere && day === pickedDay && (scheduling || wentAway)}
                      </Stack>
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
