import crypto from "node:crypto";
import { RecordId } from "surrealdb";
import {
  Data,
  Collection,
  query,
  select,
  formatRecord,
  upsert,
  merge,
  remove,
} from "./generic.server";

const EMAIL_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const EMAIL_CODE_MAX_ATTEMPTS = 5;

export type Role = "Super" | "Admin" | "Human";

export type Human = Data & {
  email: string;
  name: string;
  role: Role;
  /** Optional note left by the inviter, shown to the invitee for context. */
  inviteNote?: string;
  /** Human id of whoever invited/created this human, if any. */
  invitedByHumanId?: string;
  /**
   * Single-use token embedded in the welcome email, letting a brand new
   * invitee set up a passkey before they've ever logged in — i.e. before
   * we'd otherwise have any session to authorize them with.
   */
  inviteToken?: string;
  inviteTokenExpiresAt?: string;
  /**
   * When the welcome/invite email was last sent (initial invite or a later
   * resend). Used to throttle resends — see `canResendInvite` in
   * invites.server.ts.
   */
  inviteSentAt?: string;
  /**
   * Other email addresses that also sign in to this same account — e.g. if
   * someone was invited under a second address that turned out to belong
   * to an existing human.
   */
  aliasEmails?: string[];
  /**
   * A pending, not-yet-verified email address being added as an alias or
   * swapped in as the primary. Only one pending change is tracked at a
   * time — starting a new one invalidates any previous code.
   */
  pendingEmail?: string;
  pendingEmailType?: "alias" | "primary";
  pendingEmailCode?: string;
  pendingEmailCodeExpiresAt?: string;
  pendingEmailAttempts?: number;
  /**
   * Bumped to "now" by `forceLogoutHuman`/`suspendHuman` to immediately
   * invalidate every outstanding browser session for this human. Sessions
   * are plain signed cookies with no server-side revocation list, so
   * `getUser` in auth.server.ts is what actually enforces this, by
   * comparing it against the session's own `sessionIssuedAt` on every
   * request.
   */
  sessionsInvalidatedAt?: string;
  /**
   * When set, this account is suspended: immediately logged out (see
   * `sessionsInvalidatedAt`, always bumped alongside this) and blocked
   * from logging back in — by TOTP code, passkey, or API/CLI token —
   * until an Admin/Super lifts it via `unsuspendHuman`.
   */
  suspendedAt?: string;
  /** Who suspended this account, for the audit trail shown alongside it. */
  suspendedBy?: string;
  /**
   * Set while nobody at the Organization has vouched for this account:
   * it is a POTENTIAL CLIENT (`isPotentialClient`), made by someone
   * typing their own name and email into a public meeting scheduler
   * (`createUnverifiedHuman`). The value is when it was made.
   *
   * An account is "human verified" when someone invited it or a Guide
   * has approved it (Gerald, 2026-12-07). Every invited account is, so
   * this is absent on them. Nothing approves a potential client yet:
   * how one becomes a client isn't designed.
   *
   * Not the same question as whether the address is theirs: that is
   * `emailVerifiedAt`.
   *
   * A potential client can sign in and is boxed in: `getUser`
   * (`auth/auth.server.ts`) gives a route their account only on the few
   * pages the app lists for them, and nothing at all through a token.
   */
  unverifiedSince?: string | null;
  /**
   * The Organization this account came in through: the one whose project
   * they were invited to (`inviteHuman`, fruits), or whose public
   * scheduler they booked (`createUnverifiedHuman`). It is the one they
   * are in until someone adds them to one (`organizationOf`,
   * `organizations.server.ts`), so it decides whose Org page lists a
   * potential client and whose rule about email applies to them
   * (`mailDomainsOf`). Absent on an account made before there was a
   * second Organization (2026-12-07): those are Nopal's.
   */
  originOrganizationId?: string | null;
  /**
   * When this account first signed in with a code emailed to its primary
   * address, which shows the address is theirs. Absent until then, and on
   * accounts that signed in before this was recorded (2026-12-07), so its
   * absence proves nothing about an older account.
   */
  emailVerifiedAt?: string | null;
  /** IANA timezone (e.g. `"America/Phoenix"`) every `availability`
   * start/end is interpreted in. `null`/absent until this Human first
   * sets their own "professor's hours" (the Profile page's Availability
   * section) — see `garden/3-growing/professors-hours-and-schedulers.md`. */
  timezone?: string | null;
  /** This Human's own recurring weekly "professor's hours" — when
   * they're generally available for a meeting, at most one block per
   * day (today's UI only ever writes one; a day with none is closed).
   * `null`/absent/empty means "not yet set", not "never available".
   * Not a booking/access gate by itself — nothing computes real
   * bookable slots yet; a future scheduler reads this (and the
   * Organization's own shared `holidays`, `organizations.server.ts`) to
   * do that. One or more Humans' availability composed together is a
   * `MeetingScheduler` (`organizations.server.ts`). */
  availability?: AvailabilityBlock[] | null;
};

export const AVAILABILITY_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
export type AvailabilityDay = (typeof AVAILABILITY_DAYS)[number];

export type AvailabilityBlock = {
  day: AvailabilityDay;
  /** 24-hour "HH:MM" clock time, in this Human's own `timezone`. */
  start: string;
  end: string;
};

export type Humans = Collection<Human>;

export async function getHumans(): Promise<Humans | undefined> {
  return select<Human>(`humans`);
}

/**
 * The LOGIN path (login.tsx, auth.server.ts, webauthn.server.ts), so which
 * row this returns decides which identity a session is bound to.
 *
 * It used to take `result[0][0]` off an unordered SELECT. With two rows
 * sharing an address — routine locally, where `make reset` seeded fixture
 * humans at the team's real emails and `pull-daily-logs.ts` then added a
 * second row at the real production id — that was a coin flip, and it
 * could land differently between machines and between resets on the same
 * machine. `ORDER BY id` makes it a decision instead of an accident.
 *
 * `id`, not a timestamp: `humans` rows carry no creation time at all, so
 * ordering by one would sort every row by the same missing value and
 * change nothing. The id is stable, present on every row, and identical
 * across machines, which is the property actually wanted here.
 *
 * `db/migrations/0010_humans_email_unique.surql` should make the >1 case
 * unreachable — which is exactly why the warning below is worth keeping.
 * If it ever fires, something got past the index.
 */
export async function getHumanByEmail(
  email: string,
): Promise<Human | undefined> {
  const result = await query<[Human[]]>(
    `SELECT * FROM humans WHERE string::lowercase(email) = $email OR aliasEmails CONTAINS $email ORDER BY id ASC;`,
    {
      email: email.trim().toLowerCase(),
    },
  );

  const matches = result?.[0] ?? [];
  if (matches.length > 1) {
    console.warn(
      `getHumanByEmail: ${matches.length} humans rows share "${email.trim().toLowerCase()}" (${matches
        .map((h) => String(h.id?.id ?? h._id))
        .join(", ")}). The unique index on humans.email should make this impossible — logging in as the lowest id. See ADR-015.`,
    );
  }

  const record = matches[0] || undefined;
  return record ? formatRecord(record) : undefined;
}

export async function createHuman(data: {
  email: string;
  name: string;
  role: Role;
  inviteNote?: string;
  invitedByHumanId?: string;
  originOrganizationId?: string;
}): Promise<Human | undefined> {
  const result = await upsert("humans", {
    ...data,
    email: data.email.trim().toLowerCase(),
  });
  const record = Array.isArray(result) ? result[0] : result;
  return record ? formatRecord(record as unknown as Human) : undefined;
}

/** Whether nobody has vouched for this account yet (`Human.unverifiedSince`). */
export function isPotentialClient(human: Pick<Human, "unverifiedSince">): boolean {
  return !!human.unverifiedSince;
}

/** Records that this account's primary address is theirs, the first time
 * they show it (`Human.emailVerifiedAt`). */
export async function markEmailVerified(id: string): Promise<void> {
  await merge("humans", id, { emailVerifiedAt: new Date().toISOString() });
}

/**
 * Makes an account for someone who gave their own name and email on a
 * public meeting scheduler (`schedule.$schedulerId.tsx`), a potential
 * client (`Human.unverifiedSince`). Quiet on purpose, unlike
 * `inviteHuman` (fruits' `invites.server.ts`): no welcome email, no
 * invite token, no vault, no Organization membership, no project. It
 * does keep which Organization's scheduler it was (`organizationId`, as
 * `Human.originOrganizationId`). The caller has already looked for an
 * account with this address (`getHumanByEmail`); `undefined` when the
 * write was refused, as it is when someone else made that address's
 * account a moment ago.
 */
export async function createUnverifiedHuman(data: { email: string; name: string; organizationId: string }): Promise<Human | undefined> {
  const result = await upsert("humans", {
    email: data.email.trim().toLowerCase(),
    name: data.name.trim(),
    role: "Human" satisfies Role,
    unverifiedSince: new Date().toISOString(),
    originOrganizationId: data.organizationId,
  });
  const record = Array.isArray(result) ? result[0] : result;
  return record ? formatRecord(record as unknown as Human) : undefined;
}

export async function updateHuman(
  id: string,
  data: { email: string; name: string; role: Role },
): Promise<Human | undefined> {
  const result = await upsert(`humans:${id}`, {
    ...data,
    email: data.email.trim().toLowerCase(),
  });
  const record = Array.isArray(result) ? result[0] : result;
  return record ? formatRecord(record as unknown as Human) : undefined;
}

export async function updateHumanRole(
  id: string,
  role: Role,
): Promise<Human | undefined> {
  await merge("humans", id, { role });
  return getHumanById(id);
}

/** Immediately invalidates every outstanding browser session for this human — see `getUser` in auth.server.ts, which is what enforces it. */
export async function forceLogoutHuman(id: string): Promise<Human | undefined> {
  await merge("humans", id, {
    sessionsInvalidatedAt: new Date().toISOString(),
  });
  return getHumanById(id);
}

/**
 * Suspends this human's account: forces an immediate logout (see
 * `forceLogoutHuman`) and, until `unsuspendHuman` is called, blocks any
 * future login (TOTP, passkey, or API/CLI token — see `getUser` and
 * `resolveBearerHuman` in auth.server.ts).
 */
export async function suspendHuman(
  id: string,
  suspendedBy: string,
): Promise<Human | undefined> {
  const now = new Date().toISOString();
  await merge("humans", id, {
    suspendedAt: now,
    suspendedBy,
    sessionsInvalidatedAt: now,
  });
  return getHumanById(id);
}

export async function unsuspendHuman(id: string): Promise<Human | undefined> {
  await merge("humans", id, { suspendedAt: null, suspendedBy: null });
  return getHumanById(id);
}

export async function deleteHuman(id: string): Promise<void> {
  await remove("humans", id);
}

export async function getHumanById(id: string): Promise<Human | undefined> {
  return select<Human>(new RecordId("humans", id));
}

export async function setInviteToken(
  id: string,
  inviteToken: string,
  inviteTokenExpiresAt: string,
): Promise<void> {
  await merge("humans", id, {
    inviteToken,
    inviteTokenExpiresAt,
    inviteSentAt: new Date().toISOString(),
  });
}

export async function getHumanByInviteToken(
  token: string,
): Promise<Human | undefined> {
  // Note: the bind parameter is deliberately NOT named `$token` — SurrealDB
  // reserves that name for its own auth/JWT system and rejects queries that
  // try to set it ("'token' is a protected variable and cannot be set"),
  // which silently failed this lookup every time.
  const result = await query<[Human[]]>(
    `SELECT * FROM humans WHERE inviteToken = $inviteToken;`,
    { inviteToken: token },
  );
  const record = result?.[0]?.[0] || undefined;
  return record ? formatRecord(record) : undefined;
}

/** Single-use: clear the token once it's been used to set up a passkey. */
export async function consumeInviteToken(id: string): Promise<void> {
  await merge("humans", id, {
    inviteToken: null,
    inviteTokenExpiresAt: null,
  });
}

export function isInviteTokenValid(human: Human): boolean {
  return Boolean(
    human.inviteToken &&
      human.inviteTokenExpiresAt &&
      new Date(human.inviteTokenExpiresAt).getTime() > Date.now(),
  );
}

/**
 * Record that `aliasEmail` also signs in to `id`'s account. Used when
 * someone was invited under a second address that turns out to belong to an
 * existing human, so they can merge instead of ending up with two accounts.
 */
export async function addAliasEmail(
  id: string,
  aliasEmail: string,
): Promise<Human | undefined> {
  const human = await getHumanById(id);
  if (!human) return undefined;

  const normalized = aliasEmail.trim().toLowerCase();
  const aliasEmails = Array.from(
    new Set([...(human.aliasEmails ?? []), normalized]),
  );
  await merge("humans", id, { aliasEmails });
  return getHumanById(id);
}

export async function removeAliasEmail(
  id: string,
  aliasEmail: string,
): Promise<Human | undefined> {
  const human = await getHumanById(id);
  if (!human) return undefined;

  const normalized = aliasEmail.trim().toLowerCase();
  const aliasEmails = (human.aliasEmails ?? []).filter(
    (e) => e !== normalized,
  );
  await merge("humans", id, { aliasEmails });
  return getHumanById(id);
}

export async function updateHumanName(
  id: string,
  name: string,
): Promise<Human | undefined> {
  await merge("humans", id, { name: name.trim() });
  return getHumanById(id);
}

/** Replaces this Human's whole weekly `availability` ("professor's
 * hours") and `timezone` together — the Profile page always writes both
 * at once, since a block's "HH:MM" is meaningless without knowing which
 * zone it's in. The one intended writer of either field. */
export async function setHumanAvailability(
  id: string,
  availability: AvailabilityBlock[],
  timezone: string,
): Promise<Human | undefined> {
  await merge("humans", id, { availability, timezone });
  return getHumanById(id);
}

/** Whether `when` (defaults to now) falls inside this Human's own
 * declared weekly availability ("professor's hours"). `null` when they
 * haven't set any yet — nothing to check against, not "never
 * available". Pure/timezone-aware (`Intl.DateTimeFormat`) so a caller
 * can check many instants cheaply once it has the Human row; doesn't
 * know about the Organization's own shared `holidays`
 * (`organizations.server.ts`'s `isOrganizationHoliday`) — a caller
 * wanting the full picture ANDs the two together. Nothing in this
 * codebase calls this yet (see `garden/3-growing/
 * professors-hours-and-schedulers.md`) — it exists so a future
 * scheduling feature reads ONE correct implementation rather than
 * re-deriving the day/time logic itself. */
export function isWithinAvailability(
  human: Pick<Human, "timezone" | "availability">,
  when: Date = new Date(),
): boolean | null {
  const { timezone, availability } = human;
  if (!timezone || !availability || availability.length === 0) return null;

  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const parts = fmt.formatToParts(when);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const day = get("weekday") as AvailabilityDay;
  const time = `${get("hour")}:${get("minute")}`;

  return availability.some((block) => block.day === day && time >= block.start && time < block.end);
}

/**
 * True if `email` is already the primary or an alias of a *different*
 * human. Checked before sending a verification code, and again right
 * before applying it, so two accounts never end up sharing a login
 * address.
 */
export async function isEmailTakenByAnotherHuman(
  email: string,
  excludeHumanId: string,
): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  const result = await query<[Human[]]>(
    `SELECT * FROM humans WHERE (string::lowercase(email) = $email OR aliasEmails CONTAINS $email) AND id != $excludeId;`,
    { email: normalized, excludeId: new RecordId("humans", excludeHumanId) },
  );
  return (result?.[0]?.length ?? 0) > 0;
}

/**
 * Start a pending email change: generates a fresh 6-digit code, stores it
 * (overwriting any previous pending change), and returns it so the caller
 * can email it. Nothing about the account changes until the code is
 * verified via `applyPendingEmailChange`.
 */
export async function startEmailChange(
  id: string,
  email: string,
  type: "alias" | "primary",
): Promise<{ human: Human; code: string } | undefined> {
  const normalized = email.trim().toLowerCase();
  const code = crypto.randomInt(100000, 1000000).toString();
  const codeExpiresAt = new Date(Date.now() + EMAIL_CODE_TTL_MS).toISOString();

  await merge("humans", id, {
    pendingEmail: normalized,
    pendingEmailType: type,
    pendingEmailCode: code,
    pendingEmailCodeExpiresAt: codeExpiresAt,
    pendingEmailAttempts: 0,
  });

  const human = await getHumanById(id);
  return human ? { human, code } : undefined;
}

export function isPendingEmailCodeValid(human: Human): boolean {
  return Boolean(
    human.pendingEmail &&
      human.pendingEmailCode &&
      human.pendingEmailCodeExpiresAt &&
      new Date(human.pendingEmailCodeExpiresAt).getTime() > Date.now(),
  );
}

export async function clearPendingEmailChange(id: string): Promise<void> {
  await merge("humans", id, {
    pendingEmail: null,
    pendingEmailType: null,
    pendingEmailCode: null,
    pendingEmailCodeExpiresAt: null,
    pendingEmailAttempts: null,
  });
}

/** Record a failed code attempt; clears the pending change once the cap is hit. */
export async function recordFailedEmailCodeAttempt(
  human: Human,
): Promise<{ attemptsRemaining: number }> {
  const attempts = (human.pendingEmailAttempts ?? 0) + 1;
  if (attempts >= EMAIL_CODE_MAX_ATTEMPTS) {
    await clearPendingEmailChange(human._id);
    return { attemptsRemaining: 0 };
  }
  await merge("humans", human._id, { pendingEmailAttempts: attempts });
  return { attemptsRemaining: EMAIL_CODE_MAX_ATTEMPTS - attempts };
}

/**
 * Apply a verified pending email change. For an alias, add it. For a
 * primary change, swap the primary email and demote the old one to an
 * alias so it still logs in — nobody gets locked out of their own account
 * by an email edit.
 */
export async function applyPendingEmailChange(
  human: Human,
): Promise<Human | undefined> {
  if (!human.pendingEmail || !human.pendingEmailType) return undefined;

  if (human.pendingEmailType === "alias") {
    await addAliasEmail(human._id, human.pendingEmail);
    await clearPendingEmailChange(human._id);
    // Re-fetch after both writes so the returned record reflects the new
    // alias AND the cleared pending state — `addAliasEmail`'s own return
    // value is a snapshot taken before `clearPendingEmailChange` runs, so
    // returning it directly would leave `pendingEmail` looking still-set.
    return getHumanById(human._id);
  }

  const oldEmail = human.email.trim().toLowerCase();
  const aliasEmails = Array.from(
    new Set([...(human.aliasEmails ?? []), oldEmail]),
  ).filter((e) => e !== human.pendingEmail);

  await merge("humans", human._id, {
    email: human.pendingEmail,
    aliasEmails,
    pendingEmail: null,
    pendingEmailType: null,
    pendingEmailCode: null,
    pendingEmailCodeExpiresAt: null,
    pendingEmailAttempts: null,
  });
  return getHumanById(human._id);
}

/**
 * True once a human has finished onboarding — i.e. no longer has a
 * pending invite token — and their account isn't suspended. Passkey setup
 * (`consumeInviteToken`) is what clears the token; a human who only ever
 * signs in via the emailed TOTP code never consumes it, so this is a
 * heuristic ("has this account been fully activated") rather than a
 * strict "has this human ever logged in" check.
 */
export function isHumanActive(human: Human): boolean {
  return !human.suspendedAt && !human.inviteToken;
}

/** True while a human's invite is still pending completion — see `isHumanActive`. */
/** Admin or Super: the people the Maker's stats, the CLI and the API are
 * for, and who make Guides. One place for the check (2026-09-29). */
export function isStaff(human: Pick<Human, "role"> | { role?: string | null } | null | undefined): boolean {
  return human?.role === "Admin" || human?.role === "Super";
}

export function isHumanInvited(human: Human): boolean {
  return Boolean(human.inviteToken);
}

export async function getHumansById(ids: string[]): Promise<Human[]> {
  if (!ids.length) return [];
  const result = await query<[Human[]]>(
    `SELECT * FROM humans WHERE id IN $ids`,
    { ids: ids.map((id) => new RecordId("humans", id)) },
  );
  return (result?.[0] ?? []).map(formatRecord);
}
