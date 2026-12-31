/**
 * Organizations — foundation only (garden/3-growing/organizations.md,
 * Phase A). An Organization groups Humans (membership + role) and Projects.
 * No access-control behavior lives here yet: that's Phase B (org role
 * pre-fills a project's `sharing` entry) and Phase C (an org Guide reaches
 * every one of the org's projects automatically) — see the seed.
 *
 * Nopal (migration `0014_organizations.surql` seeds its row) is the
 * default anywhere an Organization isn't named. There is a second one,
 * NopaliTwo, for trying sign-ups and onboarding in production without
 * adding to Nopal (the "Ensure Test Organization" admin script makes it).
 * Which of them a person is in is `organizationOf`. NopaliTwo's mail goes
 * only to addresses at nopal.build (`mailDomainsOf`).
 */

import {
  Data,
  query,
  select,
  formatRecord,
  upsert,
  merge,
  remove,
} from "./generic.server";
import { RecordId } from "surrealdb";
import type { Group } from "./features";

export type Organization = Data & {
  name: string;
  created_at: string;
  /** The `vault_folders` id of this Organization's `kanban-garden` Projects
   * board anchor (`org/kanban-projects/` — see `garden/3-growing/
   * guide-projects-phases.md`). `null`/absent until the "Ensure Org Kanban
   * Board" admin script provisions it — the Organization entity stays
   * DB-only (no reversal of this module's own Phase A decision); this is
   * just a pointer TO a vault folder, not the Organization living there. */
  kanban_folder_id?: string | null;
  /** Specific dates this Organization observes and is closed for — org-
   * wide, on top of whatever any individual Human's own "professor's
   * hours" (`humans.server.ts`'s `availability`) otherwise say. (Office
   * hours used to live here too, org-wide — superseded 2026-11-03: each
   * Human now sets their own on their Profile page instead, see
   * `garden/3-growing/professors-hours-and-schedulers.md`.) */
  holidays?: OrganizationHoliday[] | null;
  /** Named, multi-person meeting schedulers this Organization has set up
   * — see `MeetingScheduler`'s own doc. `null`/absent/empty means none
   * yet. */
  schedulers?: MeetingScheduler[] | null;
  /** Named groups of this Organization's Guides — see
   * `OrganizationTeam`'s own doc. `null`/absent/empty means none yet. */
  teams?: OrganizationTeam[] | null;
};

/**
 * A named team inside an Organization (2026-12-14), e.g. Nopal's
 * "Leadership" (Gerald, Austin, Lucas). Only Guides are on a team for now:
 * `org.tsx`'s `add-team-member` re-checks it, and removing someone as a
 * Guide takes them off every team (`withoutHuman`). Teams are meant to
 * become flexible later; today they are just a name and who's on it. A
 * letter addressed to an Organization will be able to name one of these to
 * narrow who reads it, which is why the id is stable while the name may
 * change.
 */
export type OrganizationTeam = {
  /** Stable id (`newRecordId()`), same reason as `MeetingScheduler.id`. */
  id: string;
  name: string;
  humanIds: string[];
  /** Who made it and when. Absent on a team made before 2026-12-15. */
  createdBy?: string | null;
  createdAt?: string | null;
  /** Set when the team is deleted (2026-12-15). A deleted team stays on
   * the record: letters sent to it still name it and still reach the
   * people who were on it, it can be brought back, and the record says
   * who deleted it. It is offered nowhere new (`liveTeams`). A team
   * removed outright before this left its letters addressed to nobody. */
  deletedAt?: string | null;
  deletedBy?: string | null;
};

/** The teams that haven't been deleted: what the Org page lists and what
 * a new letter may be addressed to. Pure. */
export function liveTeams(org: Pick<Organization, "teams"> | null | undefined): OrganizationTeam[] {
  return (org?.teams ?? []).filter((t) => !t.deletedAt);
}

export type OrganizationHoliday = {
  /** "YYYY-MM-DD" (a plain calendar date, not tied to any one timezone)
   * — the first (or only) day excluded. */
  date: string;
  /** "YYYY-MM-DD", inclusive — the last day of a multi-day holiday
   * (e.g. a long weekend). `null`/absent/equal-to-`date` means a single
   * day, same as before this field existed. */
  endDate?: string | null;
  name: string;
};

export type MeetingScheduler = {
  /** Stable id (`newRecordId()`), since a scheduler's own `name` can
   * change — what `remove-scheduler`/`add-scheduler-member`/
   * `remove-scheduler-member` (`org.tsx`) key off of. */
  id: string;
  name: string;
  /** Which Humans' own "professor's hours" (`humans.server.ts`'s
   * `availability`) compose this scheduler — e.g. a "Potential Lead"
   * scheduler naming Lucas and Austin, or a "Building" scheduler naming
   * Gerald and Austin. Every Human already has an implicit scheduler of
   * their own (just their own availability, shown on their own Profile)
   * — this is specifically for a NAMED, multi-person one. */
  humanIds: string[];
  /** Who its page (`schedule.$schedulerId.tsx`) is for, where its
   * meetings are held, and how it offers times — every one of these
   * `null`/absent on a scheduler that has never had its settings saved;
   * read them through `schedulerSettings` (`schedulerSlots.ts`), which
   * fills in the defaults and owns what each one means. */
  visibility?: "public" | "private" | null;
  /** Opt-in for potential clients booking this public scheduler. */
  projectOnboarding?: "project-n03" | null;
  location?: string | null;
  minNoticeDays?: number | null;
  maxDaysAhead?: number | null;
  /** Meeting lengths a visitor chooses between, in minutes. */
  durations?: number[] | null;
};

/** The default Organization — see this module's own doc above. */
export const NOPAL_ORGANIZATION_ID = "nopal";

/** The test Organization — see this module's own doc above. */
export const NOPALITWO_ORGANIZATION_ID = "nopalitwo";

// In code, not on the Organization's row: a rule that keeps test mail
// from reaching strangers shouldn't be one a failed read, or an edit to
// the row, can switch off.
const MAIL_DOMAINS: Record<string, readonly string[]> = {
  [NOPALITWO_ORGANIZATION_ID]: ["nopal.build"],
};

/**
 * The domains an Organization's mail may go to, or `null` when it may go
 * anywhere (Nopal, and any Organization not named here).
 *
 * NopaliTwo is for trying things in production, where a made-up address
 * ("test@frank.com") is somebody's real one. So nothing that comes out
 * of it is sent anywhere but nopal.build: an invite to one of its
 * projects, a meeting booked through one of its schedulers, a bill on
 * one of its projects, a sign-in code for an account that is its own.
 * A `+tag` address ("gerald+client@nopal.build") is at nopal.build, so
 * there are as many test addresses as anyone needs.
 *
 * Kept by `sendEmail` (fruits' `email.server.ts`), the one place mail
 * leaves the app from, which every sender tells which Organization the
 * mail is from.
 */
export function mailDomainsOf(organizationId: string): readonly string[] | null {
  return MAIL_DOMAINS[organizationId] ?? null;
}

/** Whether an Organization's mail may go to this address (`mailDomainsOf`).
 * The whole domain has to match: "x@nopal.build.example" and
 * "x@mail.nopal.build" are somewhere else. */
export function mayEmail(organizationId: string, address: string): boolean {
  const domains = mailDomainsOf(organizationId);
  if (!domains) return true;
  const at = address.lastIndexOf("@");
  if (at < 1 || /[\s<>,;]/.test(address)) return false;
  return domains.includes(address.slice(at + 1).toLowerCase());
}

export type OrganizationMember = Data & {
  organization_id: string;
  human_id: string;
  /** Reuses the existing project-role vocabulary (`features.ts`'s
   * `GROUPS`) rather than a role invented for Organizations. */
  role: Group;
  created_at: string;
  updated_at: string;
};

export async function getOrganization(
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Organization | undefined> {
  return select<Organization>(new RecordId("organizations", organizationId));
}

export async function getOrganizations(): Promise<Organization[]> {
  const result = await query<[Organization[]]>(`SELECT * FROM organizations ORDER BY name ASC`);
  return (result?.[0] ?? []).map(formatRecord);
}

/** Makes an Organization at this exact id, or returns the one already
 * there untouched (its name, holidays and schedulers included). */
export async function ensureOrganization(organizationId: string, name: string): Promise<Organization | undefined> {
  const existing = await getOrganization(organizationId);
  if (existing) return existing;
  const result = await upsert(new RecordId("organizations", organizationId), { name, created_at: new Date().toISOString() });
  const record = Array.isArray(result) ? result[0] : result;
  return record ? formatRecord(record as unknown as Organization) : undefined;
}

async function findMembership(
  humanId: string,
  organizationId: string,
): Promise<OrganizationMember | undefined> {
  const result = await query<[OrganizationMember[]]>(
    `SELECT * FROM organization_members WHERE human_id = $humanId AND organization_id = $organizationId LIMIT 1`,
    { humanId, organizationId },
  );
  const [row] = result?.[0] ?? [];
  return row ? formatRecord(row) : undefined;
}

/** A Human's role on an Organization, or `null` if they're not a member of
 * it at all. Defaults to Nopal, the one Organization that exists today. */
export async function getOrganizationRole(
  humanId: string,
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Group | null> {
  const member = await findMembership(humanId, organizationId);
  return member?.role ?? null;
}

/**
 * The Organization `human` is in, and their role in it: whose Org page,
 * All Projects board and schedulers they see, and which Organization a
 * project they start belongs to.
 *
 * It is the first Organization they were added to. Someone added to none
 * (role `null`) is in the one they came in through
 * (`Human.originOrganizationId`: whose project they were invited to, or
 * whose scheduler they booked), and Nopal's when that isn't recorded, as
 * everyone was before there was a second one. Nobody chooses between two
 * yet: someone added to a second Organization goes on acting in the
 * first.
 *
 * Pass the account itself where there is one: given only an id, someone
 * added to no Organization reads as Nopal's.
 */
export async function organizationOf(human: {
  _id: string;
  originOrganizationId?: string | null;
}): Promise<{ organizationId: string; role: Group | null }> {
  const [first] = await getOrganizationsForHuman(human._id);
  if (first) return { organizationId: first.organization_id, role: first.role };
  return { organizationId: human.originOrganizationId || NOPAL_ORGANIZATION_ID, role: null };
}

/** Every Organization id `humanId` is a Guide on. Used everywhere Phase
 * C's "an org Guide reaches every one of their Organization's projects,
 * no `sharing` entry needed" (garden/3-growing/organizations.md) has to
 * check several projects/folders at once rather than one. */
export async function getOrganizationIdsWhereGuide(humanId: string): Promise<string[]> {
  const result = await query<[OrganizationMember[]]>(
    `SELECT * FROM organization_members WHERE human_id = $humanId AND role = "Guide"`,
    { humanId },
  );
  return (result?.[0] ?? []).map(formatRecord).map((m) => m.organization_id);
}

/** Batched `getOrganizationRole` for several Humans at once — one query,
 * not one per person (e.g. a candidates list a Guide picks a collaborator
 * from). Anyone with no membership is simply absent from the returned map,
 * never a `null` entry. */
export async function getOrganizationRolesForHumans(
  humanIds: string[],
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Map<string, Group>> {
  if (humanIds.length === 0) return new Map();
  const result = await query<[OrganizationMember[]]>(
    `SELECT * FROM organization_members WHERE organization_id = $organizationId AND human_id IN $humanIds`,
    { organizationId, humanIds },
  );
  const rows = (result?.[0] ?? []).map(formatRecord);
  return new Map(rows.map((m) => [m.human_id, m.role]));
}

export async function getOrganizationMembers(
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<OrganizationMember[]> {
  const result = await query<[OrganizationMember[]]>(
    `SELECT * FROM organization_members WHERE organization_id = $organizationId ORDER BY created_at ASC`,
    { organizationId },
  );
  return (result?.[0] ?? []).map(formatRecord);
}

/** Every Organization a Human belongs to. */
export async function getOrganizationsForHuman(humanId: string): Promise<OrganizationMember[]> {
  const result = await query<[OrganizationMember[]]>(
    `SELECT * FROM organization_members WHERE human_id = $humanId ORDER BY created_at ASC`,
    { humanId },
  );
  return (result?.[0] ?? []).map(formatRecord);
}

/** Adds a Human to an Organization, or changes their role if already a
 * member — the only intended writer of `organization_members`. */
export async function setOrganizationMemberRole(
  humanId: string,
  role: Group,
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<OrganizationMember | undefined> {
  const now = new Date().toISOString();
  const existing = await findMembership(humanId, organizationId);
  const result = await upsert(existing ? new RecordId("organization_members", existing._id) : "organization_members", {
    organization_id: organizationId,
    human_id: humanId,
    role,
    created_at: existing?.created_at ?? now,
    updated_at: now,
  });
  const record = Array.isArray(result) ? result[0] : result;
  return record ? formatRecord(record as unknown as OrganizationMember) : undefined;
}

/** Points this Organization at its `kanban-garden` Projects board anchor
 * once the "Ensure Org Kanban Board" admin script has created one — the
 * one intended writer of this field. */
export async function setOrganizationKanbanFolderId(
  folderId: string,
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Organization | undefined> {
  // `merge`, not `upsert` — this row already exists (seeded by migration
  // `0014_organizations.surql`); `upsert`'s `CONTENT` semantics would
  // REPLACE the whole record (wiping `name`/`created_at`), same pitfall
  // `merge`'s own precedent elsewhere in this codebase exists to avoid.
  const record = await merge("organizations", organizationId, { kanban_folder_id: folderId });
  return record ? formatRecord(record as unknown as Organization) : undefined;
}

/** Replaces this Organization's whole `holidays` list — the Org page
 * (`org.tsx`) reads the current list, adds/removes one, and writes the
 * result back here. The one intended writer of this field. */
export async function setOrganizationHolidays(
  holidays: OrganizationHoliday[],
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Organization | undefined> {
  const record = await merge("organizations", organizationId, { holidays });
  return record ? formatRecord(record as unknown as Organization) : undefined;
}

/** Whether `date` (an ISO "YYYY-MM-DD") falls on an observed holiday —
 * pure, no DB call. Callers compare against whichever calendar day
 * actually matters to them (e.g. a Human's own `timezone`, when checking
 * their own availability against the org's shared holidays — holidays
 * themselves carry no timezone of their own, see `OrganizationHoliday`'s
 * own doc). */
export function isOrganizationHoliday(organization: Pick<Organization, "holidays">, date: string): boolean {
  return (organization.holidays ?? []).some((h) => date >= h.date && date <= (h.endDate || h.date));
}

/** Replaces this Organization's whole `schedulers` list — the Org page
 * (`org.tsx`) reads the current list, adds/renames/removes one or
 * changes its members, and writes the result back here, same
 * "read, change in memory, write the whole array" shape
 * `setOrganizationHolidays` uses. The one intended writer of this field. */
export async function setOrganizationSchedulers(
  schedulers: MeetingScheduler[],
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Organization | undefined> {
  const record = await merge("organizations", organizationId, { schedulers });
  return record ? formatRecord(record as unknown as Organization) : undefined;
}

/** Replaces this Organization's whole `teams` list, the same "read,
 * change in memory, write the whole array" shape as
 * `setOrganizationSchedulers`. The one intended writer of this field. */
export async function setOrganizationTeams(
  teams: OrganizationTeam[],
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<Organization | undefined> {
  const record = await merge("organizations", organizationId, { teams });
  return record ? formatRecord(record as unknown as Organization) : undefined;
}

/** Every scheduler or team with `humanId` taken off it. Pure. */
export function withoutHuman<T extends { humanIds: string[] }>(groups: readonly T[], humanId: string): T[] {
  return groups.map((g) => ({ ...g, humanIds: g.humanIds.filter((id) => id !== humanId) }));
}

export async function removeOrganizationMember(
  humanId: string,
  organizationId: string = NOPAL_ORGANIZATION_ID,
): Promise<void> {
  const existing = await findMembership(humanId, organizationId);
  if (!existing) return;
  await remove("organization_members", existing._id);
}
