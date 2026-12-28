// app/data/schedulerBooking.server.ts
// What a meeting scheduler's page (`schedule.$schedulerId.tsx`) offers and
// how a meeting gets booked from it (2026-12-04). The page's loader and
// its action both read the offer here, so a time is booked by the same
// rules it was shown by: the action works the open times out again and
// only books one that is still on the list.
//
// Two ways in, by the scheduler's kind (`SchedulerVisibility`):
//   - private (`bookPrivateMeeting`): someone signed in books the Guide
//     they picked, and may say which of their own projects it is about.
//   - public (`bookPublicMeeting`): someone gives a name and an email.
//     They get an account if the address has none (`createUnverifiedHuman`,
//     quiet: no email, no access to anything), the meeting goes to the
//     first Guide by name who is free, and no project is set.
//
// Either way, once the meeting is written the booker and the Guide are
// each emailed it, with a calendar file (`meetingEmails.server.ts`).
//
// Someone who has a meeting can also move it (`moveMeeting`): they pick
// another time on the same page, which books the new time and then gives
// the old one back.
import { cancelBooking, createBooking, listUpcomingBookings, listBusy, type Booking } from "robustness-core/data/bookings.server";
import { calendarUsable, listCalendarBusy } from "robustness-core/data/calendarConnections.server";
import { calendarFreeForBooking } from "robustness-core/data/calendarSync.server";
import { heyCalendar } from "robustness-core/data/heyCalendar.server";
import { displayName } from "robustness-core/data/humanNames";
import { createUnverifiedHuman, deleteHuman, getHumanByEmail, getHumanById, type Human } from "robustness-core/data/humans.server";
import {
  getOrganizations,
  getOrganization,
  getOrganizationsForHuman,
  getOrganizationRolesForHumans,
  isOrganizationHoliday,
  type MeetingScheduler,
  type Organization,
} from "robustness-core/data/organizations.server";
import { listProjectsFor } from "robustness-core/data/projectSharing.server";
import { getFoldersByIds } from "robustness-core/data/vault.server";
import { availableSlots, pickPerson, schedulerSettings, type OpenSlot, type SchedulerSettings } from "robustness-core/data/schedulerSlots";
import { sendMeetingEmails } from "./meetingEmails.server";

const DAY_MS = 24 * 60 * 60 * 1000;

export type FoundScheduler = { organization: Organization; scheduler: MeetingScheduler; settings: SchedulerSettings };

/** The scheduler with this id, the Organization it is one of, and its
 * settings, or `null`. Cheap: the page decides who may see it before
 * working out any times. Its address names no Organization (a
 * scheduler's id is its own), so every Organization's are looked
 * through; what is booked there is that Organization's. */
export async function findScheduler(schedulerId: string | undefined): Promise<FoundScheduler | null> {
  for (const organization of await getOrganizations()) {
    const scheduler = (organization.schedulers ?? []).find((s) => s.id === schedulerId);
    if (scheduler) return { organization, scheduler, settings: schedulerSettings(scheduler) };
  }
  return null;
}

export type SchedulerOffer = FoundScheduler & {
  /** The first and last moment a meeting may start. */
  earliest: Date;
  latest: Date;
  /** Each Guide on the scheduler, in its own order, with their open times. */
  guides: { human: Human; name: string; slots: OpenSlot[] }[];
};

/** Every time the scheduler offers right now: each Guide's weekly hours
 * between the minimum notice and how far ahead it books, minus holidays
 * and conflicts from Nopal meetings and synced calendars. */
export async function schedulerOffer(found: FoundScheduler, now = Date.now()): Promise<SchedulerOffer> {
  const { organization, scheduler, settings } = found;
  // Only a current, unsuspended Guide is offered. The Org page already
  // keeps a scheduler to Guides; this is the page's own check.
  const [roles, humans] = await Promise.all([
    getOrganizationRolesForHumans(scheduler.humanIds, organization._id),
    Promise.all(scheduler.humanIds.map((id) => getHumanById(id))),
  ]);
  const guides = humans.filter((h): h is Human => !!h && !h.suspendedAt && roles.get(h._id) === "Guide");

  const { earliest, latest, slotsFor } = await offerWindow(organization, settings, guides, now);
  return {
    ...found, earliest, latest,
    guides: guides.map(human => ({ human, name: displayName(human), slots: slotsFor(human) ?? [] })),
  };
}

/** Keep missing coverage distinct from a fully booked window for the owner's preview. */
async function offerWindow(organization: Pick<Organization, "holidays">, settings: SchedulerSettings, guides: Human[], now: number) {
  // Both ends are counted from this moment, in 24-hour days.
  const earliest = new Date(now + settings.minNoticeDays * DAY_MS);
  const latest = new Date(now + settings.maxDaysAhead * DAY_MS);
  // A failed read throws rather than offering a booked time again.
  const ids = guides.map((g) => g._id);
  // A conflict after the last bookable start can still cut short the room before it.
  const until = new Date(latest.getTime() + DAY_MS);
  const [bookings, calendars] = await Promise.all([
    listBusy(ids, earliest, until),
    listCalendarBusy(ids, earliest, until),
  ]);

  return {
    earliest,
    latest,
    slotsFor(human: Human) {
      const calendar = calendars.get(human._id);
      return calendarUsable(calendar) ? availableSlots(human, {
        earliest,
        latest,
        minMinutes: settings.durations[0],
        isClosed: (date) => isOrganizationHoliday(organization, date),
        busy: [...(bookings.get(human._id) ?? []), ...(calendar?.busy ?? [])],
      }) : null;
    },
  };
}

/** A private view of saved hours, never a pooled offer or a list of conflicts. */
export async function availabilityPreview(owner: string, requested: string | null, now = Date.now()) {
  const [human, memberships] = await Promise.all([getHumanById(owner), getOrganizationsForHuman(owner)]);
  if (!human || human.suspendedAt) throw new Error("Unavailable account");
  if (!human.timezone || !human.availability?.length) return { message: "Save your timezone and office hours to see available times." };

  const organizations = await Promise.all(memberships.map(m => getOrganization(m.organization_id)));
  if (organizations.some(org => !org)) throw new Error("Unavailable organization");
  const choices = organizations.flatMap((org, i) => !org || memberships[i].role !== "Guide" ? [] :
    (org.schedulers ?? []).filter(s => s.humanIds.includes(owner)).map(scheduler => ({ org, scheduler })));
  const choice = choices.find(c => c.scheduler.id === requested) ?? choices[0];
  const settings = schedulerSettings(choice?.scheduler ?? {});
  const window = await offerWindow(choice?.org ?? organizations[0] ?? {}, settings, [human], now);
  const slots = window.slotsFor(human);
  return {
    timezone: human.timezone,
    schedulers: choices.map(({ scheduler }) => ({ value: scheduler.id, label: scheduler.name })),
    selected: choice?.scheduler.id ?? null,
    minNoticeDays: settings.minNoticeDays,
    maxDaysAhead: settings.maxDaysAhead,
    blocked: slots === null,
    durations: settings.durations.map(minutes => {
      const matching = slots?.filter(slot => slot.minutes >= minutes) ?? [];
      return { minutes, starts: matching.slice(0, 40).map(slot => slot.start), more: matching.length > 40 };
    }),
  };
}

export type BookingAnswer = { ok: true; booking: Booking; guideName: string } | { ok: false; error: string };

const GONE = "That time is no longer open. Pick another.";
const FAILED = "Something went wrong and the meeting wasn't scheduled. Please try again.";

/** What was asked for, read off a form, and the address the app was
 * asked at ("https://o.nopal.build"), for the links in the emails. */
export type Asked = { start: string; minutes: number; timeZone: string | null; origin: string };

/** The IANA timezone a browser said it is in, or `null` for anything `Intl` doesn't know. */
export function knownTimeZone(value: unknown): string | null {
  if (typeof value !== "string" || value === "" || value.length > 64) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return value;
  } catch {
    return null;
  }
}

type Project = { id: string; name: string } | null;
type Written = { ok: true; booking: Booking; guide: SchedulerOffer["guides"][number] } | { ok: false; error: string };

/** Writes the meeting `asked` for, with whichever of `candidates` takes
 * it (`pickPerson`), for `booker`. The one place a meeting is written
 * from this page. Tells nobody: that is the caller's. */
async function write(offer: SchedulerOffer, asked: Asked, booker: Human, candidates: SchedulerOffer["guides"], project: Project): Promise<Written> {
  const startMs = Date.parse(asked.start);
  if (Number.isNaN(startMs) || !offer.settings.durations.includes(asked.minutes)) return { ok: false, error: GONE };
  const start = new Date(startMs);
  const end = new Date(startMs + asked.minutes * 60_000);
  // One provider time budget for the whole submission, including public fallback.
  // A private submission has only the chosen Guide in candidates.
  const deadline = AbortSignal.timeout(8_000);
  let guide = pickPerson(candidates, start.toISOString(), asked.minutes);
  try {
    while (guide) {
      if (await calendarFreeForBooking(guide.human._id, start, end, heyCalendar, deadline)) break;
      candidates = candidates.filter((candidate) => candidate !== guide);
      guide = pickPerson(candidates, start.toISOString(), asked.minutes);
    }
  } catch {
    // A failed snapshot read isn't an empty calendar. Return through normal cleanup.
    return { ok: false, error: FAILED };
  }
  if (!guide) return { ok: false, error: GONE };

  const result = await createBooking({
    organizationId: offer.organization._id,
    schedulerId: offer.scheduler.id,
    schedulerName: offer.scheduler.name,
    kind: offer.settings.visibility,
    guideId: guide.human._id,
    bookedById: booker._id,
    startsAt: start,
    minutes: asked.minutes,
    projectId: project?.id ?? null,
    location: offer.settings.location,
    bookerTimezone: asked.timeZone,
  });
  if (!result.ok) return { ok: false, error: result.reason === "taken" ? GONE : FAILED };
  return { ok: true, booking: result.booking, guide };
}

/** Books `asked` for `booker` and emails them and the Guide who took it. */
async function book(offer: SchedulerOffer, asked: Asked, booker: Human, candidates: SchedulerOffer["guides"], project: Project): Promise<BookingAnswer> {
  const written = await write(offer, asked, booker, candidates, project);
  if (!written.ok) return written;
  // Only the try that got the time reaches here, so each meeting is emailed once.
  await sendMeetingEmails({
    booking: written.booking,
    guide: written.guide.human,
    booker,
    organizationName: offer.organization.name,
    projectName: project?.name ?? null,
    origin: asked.origin,
  });
  return { ok: true, booking: written.booking, guideName: written.guide.name };
}

/**
 * Moves a meeting `booker` booked (`from`) to the time `asked` for, on
 * the scheduler it was booked through. `guideId` is the Guide they
 * picked on a private scheduler's page; without one (a public page) it
 * goes to whichever Guide is free, as a new booking does, so it may
 * change hands. The project it was about comes with it.
 *
 * The new time is booked first and the old one given back after, so
 * they are never left with neither. The cost: while both stand, the old
 * one still takes its Guide's time, so a new time that overlaps the old
 * one with the same Guide isn't offered (an hour at 10:00 can't move to
 * 10:30). The caller has checked `from` is theirs and still scheduled.
 */
export async function moveMeeting(
  offer: SchedulerOffer,
  asked: Asked & { booker: Human; guideId: string | null; from: Booking },
): Promise<BookingAnswer> {
  const { booker, from } = asked;
  const candidates = offer.guides.filter((g) =>
    g.human._id !== booker._id && (offer.settings.visibility === "public" || g.human._id === asked.guideId),
  );
  const [folder] = from.project_id ? await getFoldersByIds([from.project_id]) : [];
  const written = await write(offer, asked, booker, candidates, folder ? { id: folder._id, name: folder.name } : null);
  if (!written.ok) return written;

  // Nothing to give back when the old one went in the meantime (its Guide
  // cancelled it): they keep the new one either way.
  try {
    await cancelBooking(from._id, booker._id);
  } catch (err) {
    console.error(`[meeting] meeting ${from._id} was moved to ${written.booking._id} but is still scheduled:`, err);
  }

  const guide = written.guide.human;
  await sendMeetingEmails({
    booking: written.booking,
    guide,
    booker,
    organizationName: offer.organization.name,
    projectName: folder?.name ?? null,
    origin: asked.origin,
    movedFrom: { booking: from, guide: from.guide_id === guide._id ? guide : ((await getHumanById(from.guide_id)) ?? null) },
  });
  return { ok: true, booking: written.booking, guideName: written.guide.name };
}

/** The projects someone can say a meeting is about: the ones they are on. */
export async function bookableProjects(human: Human): Promise<{ id: string; name: string }[]> {
  return (await listProjectsFor(human._id)).map((p) => ({ id: p.folder._id, name: p.folder.name }));
}

/** A signed-in person books the Guide they picked. `projectId`, when
 * given, has to be a project of their own. */
export async function bookPrivateMeeting(
  offer: SchedulerOffer,
  asked: Asked & { booker: Human; guideId: string; projectId: string | null },
): Promise<BookingAnswer> {
  if (asked.guideId === asked.booker._id) return { ok: false, error: "You can't book a meeting with yourself." };
  const guide = offer.guides.find((g) => g.human._id === asked.guideId);
  if (!guide) return { ok: false, error: GONE };
  const project = asked.projectId ? (await bookableProjects(asked.booker)).find((p) => p.id === asked.projectId) : null;
  if (asked.projectId && !project) return { ok: false, error: "That project isn't one of yours. Pick another, or none." };
  return book(offer, asked, asked.booker, [guide], project ?? null);
}

// ── Public bookings ─────────────────────────────────────────────────────────

const NAME_MAX = 120;
const EMAIL_MAX = 254;
// One "@", something either side, a dot in the domain: enough to catch a
// slip, not a proof the address exists.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// How many public bookings one address (IP) may try in a stretch of time.
// In memory, per machine, like `server.js`'s own limiters: enough to slow
// one visitor filling a calendar, not a defence against many.
const ATTEMPTS = 5;
const ATTEMPTS_WINDOW_MS = 10 * 60 * 1000;
const attempts = new Map<string, number[]>();

/** Counts one try from `ip`; false once it has had too many lately. */
export function allowAttempt(ip: string, now = Date.now()): boolean {
  const recent = (attempts.get(ip) ?? []).filter((at) => now - at < ATTEMPTS_WINDOW_MS);
  if (recent.length >= ATTEMPTS) {
    attempts.set(ip, recent);
    return false;
  }
  recent.push(now);
  attempts.set(ip, recent);
  // Keep the map from growing without end: drop addresses that have gone quiet.
  if (attempts.size > 5000) {
    for (const [key, times] of attempts) if (times.every((at) => now - at >= ATTEMPTS_WINDOW_MS)) attempts.delete(key);
  }
  return true;
}

/**
 * Someone not signed in books a public scheduler with a name and an email.
 *
 * The answer never says whether the address already had an account: an
 * address with one is booked under it, silently, and one without gets an
 * unverified account made for it. Refused, in order: a filled bot trap
 * (`trap`, a field a person never sees), too many tries from one address,
 * a name or email that can't be right, a time no longer open, and an
 * email that already has a meeting coming up on this scheduler.
 */
export async function bookPublicMeeting(
  offer: SchedulerOffer,
  asked: Asked & { name: string; email: string; trap: string; ip: string },
): Promise<BookingAnswer> {
  if (asked.trap !== "") return { ok: false, error: FAILED };
  if (!allowAttempt(asked.ip)) return { ok: false, error: "Too many tries. Please wait a few minutes and try again." };

  const name = asked.name.trim();
  const email = asked.email.trim().toLowerCase();
  if (!name) return { ok: false, error: "Add your name." };
  if (name.length > NAME_MAX) return { ok: false, error: `Your name has to be ${NAME_MAX} characters or fewer.` };
  if (!EMAIL.test(email) || email.length > EMAIL_MAX) return { ok: false, error: "Add an email address we can reach you at." };

  // Before any account is made: is the time still there at all?
  const startMs = Date.parse(asked.start);
  const start = Number.isNaN(startMs) ? "" : new Date(startMs).toISOString();
  if (!offer.settings.durations.includes(asked.minutes) || !pickPerson(offer.guides, start, asked.minutes)) {
    return { ok: false, error: GONE };
  }

  const existing = await getHumanByEmail(email);
  if (existing?.suspendedAt) return { ok: false, error: FAILED };
  const made = existing ? undefined : await createUnverifiedHuman({ email, name, organizationId: offer.organization._id });
  // Refused: someone made this address's account in the same moment. Use theirs.
  const booker = existing ?? made ?? (await getHumanByEmail(email));
  if (!booker) return { ok: false, error: FAILED };

  const upcoming = await listUpcomingBookings({ organizationId: offer.organization._id, from: new Date() });
  if (upcoming.some((b) => b.scheduler_id === offer.scheduler.id && b.booked_by_id === booker._id)) {
    return { ok: false, error: "This email already has a meeting scheduled here." };
  }

  // Not with themselves, should a Guide on the scheduler try their own address.
  const answer = await book(
    offer,
    asked,
    booker,
    offer.guides.filter((g) => g.human._id !== booker._id),
    null,
  );
  // An account made for a meeting that then wasn't booked is nobody's: take it
  // back. Unless it has a meeting after all: the same form sent twice in one
  // moment books under one account, and the press that lost must leave it.
  if (!answer.ok && made) {
    const now = await listUpcomingBookings({ organizationId: offer.organization._id, from: new Date() });
    if (!now.some((b) => b.booked_by_id === made._id)) await deleteHuman(made._id);
  }
  return answer;
}
