// app/routes/org.tsx
//
// The Org tab: the meetings coming up (booked through a scheduler's page,
// `schedule.$schedulerId.tsx`; listed and cancelled by
// `meetings.server.ts`), observed holidays, and named "meeting
// schedulers" built from one or more people's own "professor's hours"
// (`garden/3-growing/professors-hours-and-schedulers.md`). Office hours
// used to live here too, org-wide — superseded 2026-11-03: each Human
// now sets their own weekly availability on their own Profile page
// (`profile.tsx`'s Availability section, `humans.server.ts`'s
// `availability`/`setHumanAvailability`) instead of one shared schedule
// for the whole org. Holidays stay org-wide on purpose (everyone's
// closed the same days); a scheduler composes several people's own
// availability into one named, bookable set (e.g. "Potential Lead" =
// Lucas + Austin). Nothing computes real bookable slots yet — this page
// is purely where holidays/schedulers are defined and edited, feeding
// the larger scheduler chain (`garden/1-seeds/call-scheduler-test.md`,
// the `meet-a-guide-scheduler` bed).
//
// The Organization is the viewer's own (`organizationOf`): everything
// read and written here is that one's, so a Guide of the NopaliTwo test
// Organization sees and changes NopaliTwo, never Nopal.
//
// Gated the same way `guide-projects.tsx` gates "All Projects": a
// platform Admin/Super, or a Human who's specifically a Guide of that
// Organization (not just anyone guiding one project) — see
// `requireOrgAccess` below. The nav tab itself (`AppLayout.tsx`'s
// `showOrg`) uses the identical rule, fed by `navFor`'s `orgGuide` flag,
// so the tab and the page can't drift apart.
import { useEffect, useRef, useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useFetcher, useLoaderData } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { getHumans, isPotentialClient, isStaff, type Human } from "robustness-core/data/humans.server";
import {
  getOrganization,
  getOrganizationMembers,
  getOrganizationRole,
  setOrganizationHolidays,
  setOrganizationMemberRole,
  setOrganizationSchedulers,
  organizationOf,
  NOPAL_ORGANIZATION_ID,
  type MeetingScheduler,
  type OrganizationHoliday,
} from "robustness-core/data/organizations.server";
import {
  durationLabel,
  schedulerSettings,
  schedulerSettingsError,
  SCHEDULER_DURATIONS,
  SCHEDULER_LIMITS,
  type SchedulerSettings,
} from "robustness-core/data/schedulerSlots";
import { newRecordId } from "robustness-core/data/generic.server";
import { withRequestPerf } from "robustness-core/data/requestPerf.server";
import type { Group } from "robustness-core/data/features";
import { cancelMeeting, upcomingMeetings, type MeetingView } from "../data/meetings.server";
import { navFor } from "../data/nav.server";
import { AppLayout } from "../components/AppLayout";
import { NameAndEmail } from "../components/ProjectPeople";
import { CardTabs } from "../components/stamps-candidates/CardTabs";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { Cluster } from "stamps/Cluster";
import { Surface } from "stamps/Surface";
import { surfaceBorderOnly } from "stamps/surface.css";
import { Input } from "stamps/Input";
import { Checkbox } from "stamps/Checkbox";
import { Select, type SelectOption } from "stamps/Select";
import { Badge } from "stamps/Badge";
import { Modal } from "stamps/Modal";
import { button } from "stamps/button.css";
import { textSize } from "stamps/typography.css";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { ORG_TERM, ORG_TERM_SHORT } from "../data/orgBranding";

const DEFAULT_TITLE_NAME = ORG_TERM_SHORT;

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? `${data.organizationName} ${ORG_TERM}` : `${DEFAULT_TITLE_NAME} ${ORG_TERM}` },
];

const subtle = { color: semanticColors.textSubtle };
const subtleText = `${textSize.sm} ${sprinkles({ m: 0 })}`;

async function requireOrgAccess(request: Request) {
  const user = await getUser(request);
  if (!user) throw redirect("/login");
  const { organizationId, role } = await organizationOf(user);
  const allowed = isStaff(user) || role === "Guide";
  if (!allowed) throw data("Forbidden — Guides only", { status: 403 });
  return { user, organizationId };
}

type OrgMember = { id: string; name: string; email: string; role: Group };

// The Members box's three cards (`?tab=`). Clients is the default, so it
// lives at the bare `/org`; anything unrecognised falls back to it.
// Potential clients aren't members of the Organization: they are the
// accounts people made for themselves by booking one of its public
// meeting schedulers (`Human.unverifiedOrganizationId`), which nobody
// has vouched for yet (`Human.unverifiedSince`).
// They are listed here so the people who would vouch for them can see
// who they are; nothing on this page changes one into a client yet.
type MembersTab = "clients" | "potential" | "guides";
const MEMBERS_TABS: { key: MembersTab; label: string; to: string }[] = [
  { key: "clients", label: "Clients", to: "/org" },
  { key: "potential", label: "Potential clients", to: "/org?tab=potential" },
  { key: "guides", label: "Guides", to: "/org?tab=guides" },
];
const MEMBERS_TAB_KEYS = new Set<string>(MEMBERS_TABS.map((t) => t.key));

type PotentialClient = {
  id: string;
  name: string;
  email: string;
  /** The day they booked their way in, in the viewer's timezone. */
  since: string;
  /** Whether they have signed in with a code sent to that address. */
  emailVerified: boolean;
  /** Their next meeting, in words, if they have one coming up. */
  nextMeeting: string | null;
};
// Tall enough for about ten rows before the box scrolls.
const MEMBERS_BOX_MAX_HEIGHT = 360;
const MEETINGS_BOX_MAX_HEIGHT = 460;
type SchedulerView = { id: string; name: string; members: OrgMember[]; settings: SchedulerSettings };

function asOrgMember(human: Human, role: Group): OrgMember {
  return { id: human._id, name: human.name || human.email, email: human.email, role };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { user, organizationId } = await requireOrgAccess(request);
  const url = new URL(request.url);
  const asked = url.searchParams.get("tab") ?? "";
  const tab: MembersTab = MEMBERS_TAB_KEYS.has(asked) ? (asked as MembersTab) : "clients";
  return withRequestPerf(
    { app: "fruits", route: url.pathname, method: request.method, humanId: user._id },
    async () => {
      const nav = await navFor(user._id);
      const organization = await getOrganization(organizationId);
      const holidays = [...(organization?.holidays ?? [])].sort((a, b) => a.date.localeCompare(b.date));

      // Every Human, not just current org members — the "Add a Guide"
      // control needs to offer someone who isn't an org member at all yet
      // too (`setOrganizationMemberRole` adds them on the spot, same as
      // the backfill script's own one-time pass did for everyone else).
      const allHumans = (await getHumans())?.data ?? [];
      const humanById = new Map(allHumans.map((h) => [h._id, h]));

      const orgMemberships = await getOrganizationMembers(organizationId);
      const roleByHumanId = new Map(orgMemberships.map((m) => [m.human_id, m.role]));
      const members: OrgMember[] = orgMemberships
        .map((m) => {
          const human = humanById.get(m.human_id);
          return human ? asOrgMember(human, m.role) : null;
        })
        .filter((m): m is OrgMember => !!m)
        .sort((a, b) => a.name.localeCompare(b.name));

      // Only a Guide reaches every project automatically and is eligible
      // for a meeting scheduler (see `action`'s own `add-scheduler-member`
      // guard) — everyone else on a scheduler would be a silent no-op for
      // booking purposes, so they're never offered there.
      const guides = members.filter((m) => m.role === "Guide");
      const guideIds = new Set(guides.map((g) => g.id));
      // The Clients tab is everyone who isn't a Guide, so a Crafter or
      // Observer still shows up somewhere (their `Badge` says which).
      const clients = members.filter((m) => m.role !== "Guide");
      const addGuideCandidates: SelectOption[] = allHumans
        .filter((h) => !guideIds.has(h._id))
        .map((h) => ({ value: h._id, label: h.name ? `${h.name} (${h.email})` : h.email }))
        .sort((a, b) => a.label.localeCompare(b.label));

      const schedulers: SchedulerView[] = (organization?.schedulers ?? []).map((s) => ({
        settings: schedulerSettings(s),
        id: s.id,
        name: s.name,
        members: s.humanIds
          .map((id) => humanById.get(id))
          .filter((h): h is Human => !!h)
          .map((h) => asOrgMember(h, roleByHumanId.get(h._id) ?? "Client")),
      }));

      // `null` when they couldn't be read: the page says so, rather than "none".
      const meetings = await upcomingMeetings(user).catch((err) => {
        console.error("[org] upcoming meetings couldn't be read:", err);
        return null;
      });

      // The newest first. Each one's next meeting is the first of theirs in
      // `meetings`, which is soonest first.
      const sinceDay = new Intl.DateTimeFormat("en-US", { timeZone: user.timezone || "America/Chicago", month: "long", day: "numeric", year: "numeric" });
      const potentialClients: PotentialClient[] = allHumans
        // This Organization's: one made before a second existed is Nopal's.
        .filter((h) => isPotentialClient(h) && (h.unverifiedOrganizationId || NOPAL_ORGANIZATION_ID) === organizationId)
        .sort((a, b) => (b.unverifiedSince ?? "").localeCompare(a.unverifiedSince ?? ""))
        .map((h) => {
          const next = meetings?.find((m) => m.booker.id === h._id);
          return {
            id: h._id,
            name: h.name || h.email,
            email: h.email,
            since: sinceDay.format(new Date(h.unverifiedSince ?? 0)),
            emailVerified: !!h.emailVerifiedAt,
            nextMeeting: next ? `${next.when} with ${next.guide.own ? "you" : next.guide.name}` : null,
          };
        });

      return {
        user: { name: user.name ?? null, email: user.email, role: user.role },
        ...nav,
        organizationName: organization?.name ?? DEFAULT_TITLE_NAME,
        isAdmin: isStaff(user),
        meetings,
        potentialClients,
        holidays,
        tab,
        clients,
        guides,
        addGuideCandidates,
        schedulers,
      };
    },
  );
}

type ActionResult =
  | {
      ok: true;
      intent:
        | "add-holiday"
        | "remove-holiday"
        | "create-scheduler"
        | "delete-scheduler"
        | "add-scheduler-member"
        | "remove-scheduler-member"
        | "update-scheduler-settings"
        | "add-guide"
        | "remove-guide"
        | "cancel-meeting";
    }
  | { ok: false; intent: string; error: string };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function action({ request }: ActionFunctionArgs): Promise<ActionResult> {
  const { user, organizationId } = await requireOrgAccess(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "cancel-meeting") {
    // Who may cancel which meeting is `cancelMeeting`'s to say.
    const answer = await cancelMeeting(String(form.get("id") ?? ""), user, { origin: new URL(request.url).origin }).catch((err) => {
      console.error("[org] cancelling a meeting failed:", err);
      return { ok: false as const, error: "Something went wrong and the meeting wasn't cancelled. Please try again." };
    });
    return answer.ok ? { ok: true, intent } : { ok: false, intent, error: answer.error };
  }

  if (intent === "add-holiday") {
    const date = String(form.get("date") ?? "").trim();
    const endDate = String(form.get("endDate") ?? "").trim();
    const name = String(form.get("name") ?? "").trim();
    if (!ISO_DATE.test(date)) return { ok: false, intent, error: "Pick a date" };
    if (endDate && !ISO_DATE.test(endDate)) return { ok: false, intent, error: "Pick a valid end date" };
    if (endDate && endDate < date) return { ok: false, intent, error: "End date must be on or after the start date" };
    if (!name) return { ok: false, intent, error: "Name the holiday" };
    const organization = await getOrganization(organizationId);
    const holidays: OrganizationHoliday[] = (organization?.holidays ?? []).filter((h) => h.date !== date);
    holidays.push({ date, name, ...(endDate && endDate !== date ? { endDate } : {}) });
    holidays.sort((a, b) => a.date.localeCompare(b.date));
    await setOrganizationHolidays(holidays, organizationId);
    return { ok: true, intent: "add-holiday" };
  }

  if (intent === "remove-holiday") {
    const date = String(form.get("date") ?? "");
    const organization = await getOrganization(organizationId);
    const holidays = (organization?.holidays ?? []).filter((h) => h.date !== date);
    await setOrganizationHolidays(holidays, organizationId);
    return { ok: true, intent: "remove-holiday" };
  }

  if (intent === "create-scheduler") {
    const name = String(form.get("name") ?? "").trim();
    if (!name) return { ok: false, intent, error: "Name the scheduler" };
    const organization = await getOrganization(organizationId);
    const schedulers: MeetingScheduler[] = [...(organization?.schedulers ?? []), { id: newRecordId(), name, humanIds: [] }];
    await setOrganizationSchedulers(schedulers, organizationId);
    return { ok: true, intent: "create-scheduler" };
  }

  if (intent === "delete-scheduler") {
    const id = String(form.get("id") ?? "");
    const organization = await getOrganization(organizationId);
    const schedulers = (organization?.schedulers ?? []).filter((s) => s.id !== id);
    await setOrganizationSchedulers(schedulers, organizationId);
    return { ok: true, intent: "delete-scheduler" };
  }

  if (intent === "add-scheduler-member") {
    const id = String(form.get("id") ?? "");
    const humanId = String(form.get("humanId") ?? "");
    if (!humanId) return { ok: false, intent, error: "Pick a person" };
    // Re-checked here, not just left to the UI only offering Guides in its
    // own dropdown (`AddSchedulerMemberForm`'s `options`) — only a Guide
    // reaches every project automatically and is meant to be bookable.
    if ((await getOrganizationRole(humanId, organizationId)) !== "Guide") {
      return { ok: false, intent, error: "Only a Guide can be added to a scheduler" };
    }
    const organization = await getOrganization(organizationId);
    const schedulers = (organization?.schedulers ?? []).map((s) =>
      s.id === id && !s.humanIds.includes(humanId) ? { ...s, humanIds: [...s.humanIds, humanId] } : s,
    );
    await setOrganizationSchedulers(schedulers, organizationId);
    return { ok: true, intent: "add-scheduler-member" };
  }

  if (intent === "remove-scheduler-member") {
    const id = String(form.get("id") ?? "");
    const humanId = String(form.get("humanId") ?? "");
    const organization = await getOrganization(organizationId);
    const schedulers = (organization?.schedulers ?? []).map((s) =>
      s.id === id ? { ...s, humanIds: s.humanIds.filter((h) => h !== humanId) } : s,
    );
    await setOrganizationSchedulers(schedulers, organizationId);
    return { ok: true, intent: "remove-scheduler-member" };
  }

  if (intent === "update-scheduler-settings") {
    const id = String(form.get("id") ?? "");
    // An empty field is not a number, rather than `Number("")`'s 0.
    const days = (name: string) => Number(String(form.get(name) ?? "").trim() || NaN);
    const settings: SchedulerSettings = {
      // Anything but "public" is private, the safe side (as `schedulerSettings` reads it back).
      visibility: form.get("visibility") === "public" ? "public" : "private",
      location: String(form.get("location") ?? "").trim(),
      minNoticeDays: days("minNoticeDays"),
      maxDaysAhead: days("maxDaysAhead"),
      durations: SCHEDULER_DURATIONS.filter((minutes) => form.get(`duration-${minutes}`) === "on"),
    };
    const error = schedulerSettingsError(settings);
    if (error) return { ok: false, intent, error };
    const organization = await getOrganization(organizationId);
    const schedulers = (organization?.schedulers ?? []).map((s) => (s.id === id ? { ...s, ...settings } : s));
    await setOrganizationSchedulers(schedulers, organizationId);
    return { ok: true, intent: "update-scheduler-settings" };
  }

  if (intent === "add-guide" || intent === "remove-guide") {
    // Org-wide Guide is the single most powerful role here — it reaches
    // every project in the Organization automatically with no `sharing`
    // entry needed (Phase C, `garden/4-harvested/organizations.md`).
    // Same restriction project-level Sharing Roles already apply to
    // Guide specifically (ADR-024, `promotionRefusal` in
    // `projectSharing.server.ts`): only an admin grants or revokes it.
    if (!isStaff(user)) return { ok: false, intent, error: "Only an admin can add or remove a Guide" };
    const humanId = String(form.get("humanId") ?? "");
    if (!humanId) return { ok: false, intent, error: "Pick a person" };
    const role: Group = intent === "add-guide" ? "Guide" : "Client";
    await setOrganizationMemberRole(humanId, role, organizationId);
    if (intent === "remove-guide") {
      // Keeps "only Guides are on a scheduler" true going forward — a
      // demoted Guide would otherwise linger on any scheduler they were
      // already added to.
      const organization = await getOrganization(organizationId);
      const schedulers = (organization?.schedulers ?? []).map((s) => ({
        ...s,
        humanIds: s.humanIds.filter((id) => id !== humanId),
      }));
      await setOrganizationSchedulers(schedulers, organizationId);
    }
    return { ok: true, intent };
  }

  return { ok: false, intent, error: "Unknown intent" };
}

function formatDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

/** A holiday's own date, or (optional) range — "November 27, 2026" or
 * "November 27, 2026 – November 29, 2026" when `endDate` differs. */
function formatHolidayRange(holiday: OrganizationHoliday): string {
  const end = holiday.endDate && holiday.endDate !== holiday.date ? holiday.endDate : null;
  return end ? `${formatDate(holiday.date)} – ${formatDate(end)}` : formatDate(holiday.date);
}

/** One meeting coming up: when and how long, who booked it and who it is
 * with, the scheduler it came through, and "Cancel" for the Guide it is
 * with or an admin. */
function MeetingRow({ meeting, first }: { meeting: MeetingView; first: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  const isLink = !!meeting.location && /^https?:\/\/\S+$/.test(meeting.location);
  return (
    <Stack
      gap={1}
      className={sprinkles({ py: 3 })}
      style={first ? undefined : { borderTop: `1px solid ${semanticColors.surfaceBorder}` }}
    >
      <Cluster gap={3} align="baseline" wrap={false} style={{ justifyContent: "space-between" }}>
        <span className={textSize.sm} style={{ minWidth: 0 }}>
          <strong>{meeting.when}</strong>, {durationLabel(meeting.minutes)}
        </span>
        {meeting.canCancel && (
          <fetcher.Form
            method="post"
            onSubmit={(e) => {
              const told = meeting.cancelTells.length > 0 ? ` ${meeting.cancelTells.join(" and ")} will be emailed.` : "";
              if (!window.confirm(`Cancel the meeting with ${meeting.booker.name} on ${meeting.when}?${told}`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="intent" value="cancel-meeting" />
            <input type="hidden" name="id" value={meeting.id} />
            <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.xs}`} disabled={pending}>
              {pending ? "Cancelling…" : "Cancel"}
            </button>
          </fetcher.Form>
        )}
      </Cluster>
      <span className={textSize.sm} style={{ overflowWrap: "anywhere" }}>
        {meeting.booker.name}
        {meeting.booker.email && (
          <>
            {" ("}
            <a href={`mailto:${meeting.booker.email}`} style={{ color: semanticColors.textBrand }}>
              {meeting.booker.email}
            </a>
            {")"}
          </>
        )}{" "}
        with {meeting.guide.own ? "you" : meeting.guide.name}
      </span>
      <Cluster gap={2} align="center" className={textSize.xs} style={subtle}>
        <Badge variant={meeting.kind === "public" ? "accent" : "neutral"}>{meeting.kind === "public" ? "Public" : "Private"}</Badge>
        <span>{meeting.schedulerName}</span>
        {meeting.projectName && <span>About {meeting.projectName}</span>}
        {meeting.location &&
          (isLink ? (
            <a href={meeting.location} target="_blank" rel="noreferrer" style={{ color: semanticColors.textBrand, overflowWrap: "anywhere" }}>
              {meeting.location}
            </a>
          ) : (
            <span style={{ overflowWrap: "anywhere" }}>{meeting.location}</span>
          ))}
      </Cluster>
      {error && !pending && (
        <span className={textSize.xs} style={{ color: semanticColors.textDanger }} role="alert">
          {error}
        </span>
      )}
    </Stack>
  );
}

function HolidayRow({ holiday }: { holiday: OrganizationHoliday }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  return (
    // One line, on the text's baseline: a long holiday wraps inside its own
    // span rather than pushing "Remove" onto a line of its own.
    <Cluster gap={3} align="baseline" wrap={false} style={{ justifyContent: "space-between" }}>
      <span className={textSize.sm} style={{ minWidth: 0 }}>
        {formatHolidayRange(holiday)} — {holiday.name}
      </span>
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="remove-holiday" />
        <input type="hidden" name="date" value={holiday.date} />
        <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.xs}`} disabled={pending}>
          Remove
        </button>
      </fetcher.Form>
    </Cluster>
  );
}

function AddHolidayForm() {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const result = fetcher.data?.intent === "add-holiday" ? fetcher.data : null;
  const error = result && !result.ok ? result.error : null;
  const added = result?.ok === true;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (added) formRef.current?.reset();
  }, [added]);
  return (
    <fetcher.Form method="post" ref={formRef}>
      <input type="hidden" name="intent" value="add-holiday" />
      {/* A row of `small` fields beside a `compact` button. Aligned from
          the top, with the button dropped to the bottom, rather than the
          usual `flex-end`: a stamps date field is 2px taller than a text
          field, so `flex-end` would step the "Holiday" label down 2px
          from the other two. */}
      <Cluster gap={2} align="flex-start">
        <Input size="small" type="date" label="Date" name="date" required />
        <Input size="small" type="date" label="End date (optional)" name="endDate" />
        <div style={{ flex: "1 1 160px" }}>
          <Input size="small" label="Holiday" name="name" placeholder="e.g. New Year's Day" required />
        </div>
        <button
          type="submit"
          className={button({ variant: "secondary", size: "compact" })}
          style={{ alignSelf: "flex-end" }}
          disabled={pending}
        >
          Add holiday
        </button>
      </Cluster>
      {error && (
        <p className={`${textSize.xs} ${sprinkles({ mt: 1.5 })}`} style={subtle}>
          {error}
        </p>
      )}
    </fetcher.Form>
  );
}

function SchedulerMemberRow({ schedulerId, member }: { schedulerId: string; member: OrgMember }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  return (
    <Cluster gap={3} align="baseline" wrap={false} style={{ justifyContent: "space-between" }}>
      <NameAndEmail name={member.name} email={member.email} />
      <fetcher.Form method="post">
        <input type="hidden" name="intent" value="remove-scheduler-member" />
        <input type="hidden" name="id" value={schedulerId} />
        <input type="hidden" name="humanId" value={member.id} />
        <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.xs}`} disabled={pending}>
          Remove
        </button>
      </fetcher.Form>
    </Cluster>
  );
}

function AddSchedulerMemberForm({ schedulerId, options }: { schedulerId: string; options: SelectOption[] }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const [humanId, setHumanId] = useState("");
  const added = fetcher.data?.intent === "add-scheduler-member" && fetcher.data.ok === true;
  useEffect(() => {
    if (added) setHumanId("");
  }, [added]);
  if (options.length === 0) return null;
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="add-scheduler-member" />
      <input type="hidden" name="id" value={schedulerId} />
      <Cluster gap={2} align="center">
        <Select
          label="Add a person"
          hideLabel
          size="small"
          name="humanId"
          value={humanId}
          onChange={(e) => setHumanId(e.target.value)}
          placeholder="Add a person…"
          options={options}
        />
        <button type="submit" className={button({ variant: "secondary", size: "compact" })} disabled={pending || !humanId}>
          Add
        </button>
      </Cluster>
    </fetcher.Form>
  );
}

/** A scheduler's settings: who its page is for (private, the default, or
 * public), where its meetings are held, the notice a visitor has to
 * give, how far ahead they can book, and the meeting lengths they choose
 * between. Saved together, on "Save settings"; the rules for what can be
 * saved are `schedulerSettingsError`'s, which `action` runs. */
function SchedulerSettingsForm({ schedulerId, settings }: { schedulerId: string; settings: SchedulerSettings }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const result = fetcher.data?.intent === "update-scheduler-settings" ? fetcher.data : null;
  const error = result && !result.ok ? result.error : null;
  const [visibility, setVisibility] = useState(settings.visibility);
  const [location, setLocation] = useState(settings.location);
  const [minNoticeDays, setMinNoticeDays] = useState(String(settings.minNoticeDays));
  const [maxDaysAhead, setMaxDaysAhead] = useState(String(settings.maxDaysAhead));
  const [durations, setDurations] = useState(settings.durations);
  const dirty =
    visibility !== settings.visibility ||
    location.trim() !== settings.location ||
    minNoticeDays !== String(settings.minNoticeDays) ||
    maxDaysAhead !== String(settings.maxDaysAhead) ||
    durations.join() !== settings.durations.join();
  const toggle = (minutes: number, on: boolean) =>
    setDurations((d) => (on ? [...d, minutes] : d.filter((m) => m !== minutes)).sort((a, b) => a - b));

  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="update-scheduler-settings" />
      <input type="hidden" name="id" value={schedulerId} />
      {/* The stamp radio's own input carries no value, so the choice is sent here. */}
      <input type="hidden" name="visibility" value={visibility} />
      <Stack gap={3}>
        <Stack gap={1} role="radiogroup" aria-label="Who can book">
          <span className={textSize.xs} style={subtle}>
            Who can book
          </span>
          <Cluster gap={4}>
            <Checkbox
              variant="radio"
              name={`visibility-choice-${schedulerId}`}
              label="Private: people who are signed in"
              checked={visibility === "private"}
              onChange={(on) => on && setVisibility("private")}
            />
            <Checkbox
              variant="radio"
              name={`visibility-choice-${schedulerId}`}
              label="Public: anyone with the link"
              checked={visibility === "public"}
              onChange={(on) => on && setVisibility("public")}
            />
          </Cluster>
        </Stack>
        <Input
          size="small"
          label="Where or how to join (a video link, a phone number, an address)"
          name="location"
          placeholder="https://zoom.us/j/..."
          value={location}
          onChange={(e) => setLocation(e.target.value)}
        />
        <Cluster gap={3} align="flex-end">
          <div style={{ width: "10rem" }}>
            <Input
              size="small"
              type="number"
              label="Minimum notice (days)"
              name="minNoticeDays"
              min={SCHEDULER_LIMITS.minNoticeDays.min}
              max={SCHEDULER_LIMITS.minNoticeDays.max}
              step={1}
              value={minNoticeDays}
              onChange={(e) => setMinNoticeDays(e.target.value)}
              required
            />
          </div>
          <div style={{ width: "10rem" }}>
            <Input
              size="small"
              type="number"
              label="Book up to (days ahead)"
              name="maxDaysAhead"
              min={SCHEDULER_LIMITS.maxDaysAhead.min}
              max={SCHEDULER_LIMITS.maxDaysAhead.max}
              step={1}
              value={maxDaysAhead}
              onChange={(e) => setMaxDaysAhead(e.target.value)}
              required
            />
          </div>
        </Cluster>
        <Stack gap={1} role="group" aria-label="Meeting lengths">
          <span className={textSize.xs} style={subtle}>
            Meeting lengths a visitor chooses between
          </span>
          <Cluster gap={4}>
            {SCHEDULER_DURATIONS.map((minutes) => (
              <Checkbox
                key={minutes}
                label={durationLabel(minutes)}
                name={`duration-${minutes}`}
                checked={durations.includes(minutes)}
                onChange={(on) => toggle(minutes, on)}
              />
            ))}
          </Cluster>
        </Stack>
        <Cluster gap={3} align="center">
          <button
            type="submit"
            className={button({ variant: "secondary", size: "compact" })}
            disabled={pending || !dirty}
          >
            {pending ? "Saving…" : "Save settings"}
          </button>
          {error && (
            <span className={textSize.xs} style={subtle}>
              {error}
            </span>
          )}
          {result?.ok && !dirty && !pending && (
            <span className={textSize.xs} style={subtle}>
              Saved.
            </span>
          )}
        </Cluster>
      </Stack>
    </fetcher.Form>
  );
}

/** One scheduler, drawn as a unit inside the Meeting schedulers box: a
 * bordered card whose title row carries its name, whether it is public
 * or private, a link to its booking page and "Delete scheduler", ruled
 * off from its people and the "Add a person" row underneath, and then
 * from its settings. The
 * title row sits on `fieldBg`: white in light mode, and the card's own
 * colour in dark mode. Not `surfaceInset`: in dark mode the quiet
 * "Delete scheduler" link drops to 1.5:1 against it. */
function SchedulerCard({ scheduler, guides }: { scheduler: SchedulerView; guides: OrgMember[] }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const memberIds = new Set(scheduler.members.map((m) => m.id));
  const options: SelectOption[] = guides
    .filter((m) => !memberIds.has(m.id))
    .map((m) => ({ value: m.id, label: m.name }));

  return (
    // `overflow: hidden` keeps the title row's white inside the rounded corners.
    <div className={surfaceBorderOnly} style={{ overflow: "hidden" }}>
      {/* Wraps: on a phone the two links drop under the name. */}
      <Cluster
        gap={3}
        align="baseline"
        className={sprinkles({ px: 4, py: 2 })}
        style={{
          justifyContent: "space-between",
          background: semanticColors.fieldBg,
          borderBottom: `1px solid ${semanticColors.surfaceBorder}`,
        }}
      >
        <Cluster gap={2} align="center">
          <h3 className={`${textSize.base} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{scheduler.name}</h3>
          <Badge variant={scheduler.settings.visibility === "public" ? "accent" : "neutral"}>
            {scheduler.settings.visibility === "public" ? "Public" : "Private"}
          </Badge>
        </Cluster>
        <Cluster gap={3} align="baseline" wrap={false}>
          {/* Where people book: open to anyone when public, behind sign-in when private (`schedule.$schedulerId.tsx`). */}
          <a
            href={`/schedule/${scheduler.id}`}
            target="_blank"
            rel="noreferrer"
            className={`${button({ variant: "quiet" })} ${textSize.xs} ${sprinkles({ whiteSpace: "nowrap" })}`}
          >
            Booking page
          </a>
          <fetcher.Form
            method="post"
            onSubmit={(e) => {
              if (!window.confirm(`Delete the "${scheduler.name}" scheduler? This can't be undone.`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="intent" value="delete-scheduler" />
            <input type="hidden" name="id" value={scheduler.id} />
            <button
              type="submit"
              className={`${button({ variant: "quiet" })} ${textSize.xs} ${sprinkles({ whiteSpace: "nowrap" })}`}
              disabled={pending}
            >
              Delete scheduler
            </button>
          </fetcher.Form>
        </Cluster>
      </Cluster>
      <Stack gap={3} className={sprinkles({ p: 4 })}>
        <Stack gap={2}>
          {scheduler.members.length === 0 ? (
            <p className={subtleText} style={subtle}>
              Nobody yet.
            </p>
          ) : (
            scheduler.members.map((m) => <SchedulerMemberRow key={m.id} schedulerId={scheduler.id} member={m} />)
          )}
        </Stack>
        <AddSchedulerMemberForm schedulerId={scheduler.id} options={options} />
      </Stack>
      <div className={sprinkles({ p: 4 })} style={{ borderTop: `1px solid ${semanticColors.surfaceBorder}` }}>
        <SchedulerSettingsForm schedulerId={scheduler.id} settings={scheduler.settings} />
      </div>
    </div>
  );
}

/** One row of the Members box: name/email, their role as a `Badge`, and
 * — for an admin viewing a current Guide (the Guides tab) — a "Remove as
 * Guide" action right there inline. `action`'s own `remove-guide`
 * re-checks `isStaff` regardless of whether this button is even
 * rendered. */
function MemberRow({ member, isAdmin }: { member: OrgMember; isAdmin: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  return (
    <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
      <NameAndEmail name={member.name} email={member.email} />
      <Cluster gap={3} align="center">
        <Badge variant={member.role === "Guide" ? "accent" : "neutral"}>{member.role}</Badge>
        {isAdmin && member.role === "Guide" && (
          <fetcher.Form
            method="post"
            onSubmit={(e) => {
              if (!window.confirm(`Remove ${member.name} as a Guide? They'll come off every meeting scheduler too.`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="intent" value="remove-guide" />
            <input type="hidden" name="humanId" value={member.id} />
            <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.xs}`} disabled={pending}>
              Remove as Guide
            </button>
          </fetcher.Form>
        )}
      </Cluster>
    </Cluster>
  );
}

/** One tab's worth of current org members (Clients or Guides) — between
 * them they directly answer "it's not clear who is currently a part of
 * an organization", and (for an admin) the Guides tab doubles as where a
 * Guide gets removed; adding one happens from the "Add a Guide" link
 * under the Guides list (a modal), since it can name someone not on
 * either list at all yet. */
function MembersList({ members, isAdmin }: { members: OrgMember[]; isAdmin: boolean }) {
  if (members.length === 0) {
    return (
      <p className={subtleText} style={subtle}>
        None yet.
      </p>
    );
  }
  return (
    <Stack gap={2}>
      {members.map((m) => (
        <MemberRow key={m.id} member={m} isAdmin={isAdmin} />
      ))}
    </Stack>
  );
}

/** The Potential clients tab: who has booked their way in and not been
 * vouched for, newest first, with whether their address is confirmed and
 * their next meeting. Read only: nothing here makes one a client yet. */
function PotentialClientsList({ people, meetingsUnread }: { people: PotentialClient[]; meetingsUnread: boolean }) {
  if (people.length === 0) {
    return (
      <p className={subtleText} style={subtle}>
        None yet. Someone who books a public meeting scheduler shows up here.
      </p>
    );
  }
  return (
    <Stack gap={3}>
      {people.map((p) => (
        <Stack key={p.id} gap={1}>
          <Cluster gap={3} align="center" style={{ justifyContent: "space-between" }}>
            <NameAndEmail name={p.name} email={p.email} />
            <Badge variant={p.emailVerified ? "accent" : "neutral"}>{p.emailVerified ? "Email confirmed" : "Email not confirmed"}</Badge>
          </Cluster>
          <span className={textSize.xs} style={subtle}>
            Since {p.since}. {meetingsUnread ? "" : p.nextMeeting ? `Next meeting: ${p.nextMeeting}.` : "No meeting coming up."}
          </span>
        </Stack>
      ))}
    </Stack>
  );
}

/** The "Add a Guide" modal's content (opened from the link under the
 * Guides tab's list) — every Human not
 * already a Guide (including someone not an org member at all yet;
 * `setOrganizationMemberRole` adds them on the spot), picked from a
 * `Select` since the roster is small. Closes its own modal via `onAdded`
 * once the add actually succeeds. */
function AddGuideForm({ options, onAdded }: { options: SelectOption[]; onAdded: () => void }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const [humanId, setHumanId] = useState("");
  const result = fetcher.data?.intent === "add-guide" ? fetcher.data : null;
  const error = result && !result.ok ? result.error : null;
  const added = result?.ok === true;
  useEffect(() => {
    if (added) {
      setHumanId("");
      onAdded();
    }
  }, [added, onAdded]);
  if (options.length === 0) {
    return (
      <p className={subtleText} style={subtle}>
        Everyone is already a Guide.
      </p>
    );
  }
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="add-guide" />
      <Stack gap={3}>
        <Select
          label="Person"
          name="humanId"
          value={humanId}
          onChange={(e) => setHumanId(e.target.value)}
          placeholder="Pick a person…"
          options={options}
        />
        <Cluster gap={3} align="center">
          <button type="submit" className={button({ variant: "primary" })} disabled={pending || !humanId}>
            {pending ? "Adding…" : "Make Guide"}
          </button>
          {error && (
            <span className={textSize.xs} style={subtle}>
              {error}
            </span>
          )}
        </Cluster>
      </Stack>
    </fetcher.Form>
  );
}

function CreateSchedulerForm() {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const result = fetcher.data?.intent === "create-scheduler" ? fetcher.data : null;
  const error = result && !result.ok ? result.error : null;
  const added = result?.ok === true;
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (added) formRef.current?.reset();
  }, [added]);
  return (
    <fetcher.Form method="post" ref={formRef}>
      <input type="hidden" name="intent" value="create-scheduler" />
      <Cluster gap={2} align="center">
        <div style={{ flex: "1 1 220px" }}>
          <Input size="small" label="Scheduler name" hideLabel name="name" placeholder="e.g. Potential Lead" required />
        </div>
        <button type="submit" className={button({ variant: "secondary", size: "compact" })} disabled={pending}>
          New scheduler
        </button>
      </Cluster>
      {error && (
        <p className={`${textSize.xs} ${sprinkles({ mt: 1.5 })}`} style={subtle}>
          {error}
        </p>
      )}
    </fetcher.Form>
  );
}

export default function Org() {
  const { organizationName, isAdmin, meetings, potentialClients, holidays, tab, clients, guides, addGuideCandidates, schedulers } =
    useLoaderData<typeof loader>();

  const [addGuideOpen, setAddGuideOpen] = useState(false);

  return (
    <AppLayout>
      <CenterContent maxWidth={680}>
        <Stack gap={8}>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>
            {organizationName} {ORG_TERM}
          </h1>

          <Modal open={addGuideOpen} onClose={() => setAddGuideOpen(false)} title="Add a Guide">
            <Stack gap={3}>
              <p className={subtleText} style={subtle}>
                A Guide reaches every project in {organizationName} automatically, and is the only role
                eligible for a meeting scheduler.
              </p>
              <AddGuideForm options={addGuideCandidates} onAdded={() => setAddGuideOpen(false)} />
            </Stack>
          </Modal>

          <Stack gap={3}>
            <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Upcoming meetings</h2>
            {/* Scrolls past about five meetings, so a full week doesn't bury the rest of the page. */}
            <Surface className={sprinkles({ px: 5, py: 2 })} style={{ maxHeight: MEETINGS_BOX_MAX_HEIGHT, overflowY: "auto" }}>
              {meetings === null ? (
                <p className={`${subtleText} ${sprinkles({ py: 3 })}`} style={subtle} role="alert">
                  The meetings couldn't be loaded. Reload the page to try again.
                </p>
              ) : meetings.length === 0 ? (
                <p className={`${subtleText} ${sprinkles({ py: 3 })}`} style={subtle}>
                  None scheduled.
                </p>
              ) : (
                meetings.map((m, i) => <MeetingRow key={m.id} meeting={m} first={i === 0} />)
              )}
            </Surface>
          </Stack>

          <Stack gap={3}>
            <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Members</h2>
            <CardTabs tabs={MEMBERS_TABS} active={tab} label="Members" maxHeight={MEMBERS_BOX_MAX_HEIGHT}>
              <Stack gap={4}>
                {tab === "potential" ? (
                  <PotentialClientsList people={potentialClients} meetingsUnread={meetings === null} />
                ) : (
                  <MembersList members={tab === "guides" ? guides : clients} isAdmin={isAdmin} />
                )}
                {/* A link, not a header button: adding a Guide is rare. */}
                {tab === "guides" && isAdmin && (
                  <button
                    type="button"
                    className={`${button({ variant: "quiet" })} ${textSize.sm}`}
                    style={{ alignSelf: "flex-start" }}
                    onClick={() => setAddGuideOpen(true)}
                  >
                    Add a Guide
                  </button>
                )}
              </Stack>
            </CardTabs>
          </Stack>

          <Stack gap={3}>
            <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Holidays</h2>
            <Surface className={sprinkles({ p: 5 })}>
              <Stack gap={4}>
                <Stack gap={2}>
                  {holidays.length === 0 ? (
                    <p className={subtleText} style={subtle}>
                      None yet.
                    </p>
                  ) : (
                    holidays.map((h) => <HolidayRow key={h.date} holiday={h} />)
                  )}
                </Stack>
                <AddHolidayForm />
              </Stack>
            </Surface>
          </Stack>

          <Stack gap={3}>
            <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Meeting schedulers</h2>
            <Surface className={sprinkles({ p: 5 })}>
              <Stack gap={4}>
                {schedulers.length === 0 ? (
                  <p className={subtleText} style={subtle}>
                    None yet.
                  </p>
                ) : (
                  <Stack gap={3}>
                    {schedulers.map((s) => (
                      <SchedulerCard key={s.id} scheduler={s} guides={guides} />
                    ))}
                  </Stack>
                )}
                <CreateSchedulerForm />
              </Stack>
            </Surface>
          </Stack>
        </Stack>
      </CenterContent>
    </AppLayout>
  );
}
