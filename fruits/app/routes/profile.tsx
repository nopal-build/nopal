// app/routes/profile.tsx
import { useState, useEffect } from "react";
import { navFor } from "../data/nav.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  data,
  redirect,
  useActionData,
  useLoaderData,
  useRevalidator,
  useFetcher,
  Form,
  Link,
} from "react-router";
import {
  startRegistration,
  startAuthentication,
} from "@simplewebauthn/browser";
import { getUser, isImpersonating, updateUserSession } from "../modules/auth/auth.server";
import {
  getHumanById,
  updateHumanName,
  updateHumanRole,
  forceLogoutHuman,
  suspendHuman,
  unsuspendHuman,
  isEmailTakenByAnotherHuman,
  startEmailChange,
  isPendingEmailCodeValid,
  clearPendingEmailChange,
  recordFailedEmailCodeAttempt,
  applyPendingEmailChange,
  removeAliasEmail,
  setHumanAvailability,
  AVAILABILITY_DAYS,
  type AvailabilityBlock,
  type AvailabilityDay,
  type Human,
  type Role,
} from "robustness-core/data/humans.server";
import { sendEmail } from "../util/email.server";
import { ConfirmEmail } from "../emails/confirmEmail";
import { EmailChangeNotice } from "../emails/emailChangeNotice";
import {
  createRelationship,
  revokeRelationship,
  relationshipExists,
  getRelatedHumans,
  getRelationshipsForHuman,
} from "robustness-core/data/relationships.server";
import {
  canResendInvite,
  resendInvite,
} from "../data/invites.server";
import {
  getLegalDocumentsByEmail,
  type LegalDocumentRecord,
} from "robustness-core/data/legalDocuments.server";
import {
  getPasskeysByHuman,
  getPasskeyById,
  deletePasskey,
  type Passkey,
} from "robustness-core/data/passkeys.server";
import {
  createPersonalAccessToken,
  getApiTokensByHuman,
  revokeApiToken,
  type ApiToken,
} from "robustness-core/data/apiTokens.server";
import {
  getOrganization,
  getOrganizationsForHuman,
  mailDomainsOf,
  mayEmail,
  organizationOf,
} from "robustness-core/data/organizations.server";
import { AppLayout } from "../components/AppLayout";
import { CardTabs } from "../components/stamps-candidates/CardTabs";
import { ProfilePayments, type ProfileCharge, type ProfilePlan } from "../components/ProfilePayments";
import { listPlans } from "robustness-core/data/billingPlans.server";
import { describePlan } from "../data/billingNotices.server";
import { listChargesForProjects } from "robustness-core/data/billing.server";
import { clientProjectsFor } from "../data/payments.server";
import { MENU_PLANS, MENU_PLAN_LABELS, formatUsd, refundNote } from "robustness-core/data/billingRules";
import { useHome } from "../hooks/useUser";
import { displayName } from "robustness-core/data/humanNames";
import { Input } from "stamps/Input";
import { Badge } from "stamps/Badge";
import { Chip } from "stamps/Chip";
import { Stack } from "stamps/Stack";
import { Cluster } from "stamps/Cluster";
import { sprinkles } from "stamps/sprinkles.css";
import { semanticColors } from "stamps/tokens";
import { listCalendarConnections } from "robustness-core/data/calendarConnections.server";
import { calendarPollingEnabled, calendarSyncEnabled } from "robustness-core/data/calendarSync.server";
import { heyConnectionErrors, type HeyConnectionError } from "../data/heyConnectionErrors";
import { heyCallback, isCalendarGuide } from "../data/heyIntegration.server";
import { CALENDAR_STALE_MS, CALENDAR_SYNC_MINUTES, type CalendarChoice } from "robustness-core/data/calendarAvailability";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import { knownTimeZone } from "../data/schedulerBooking.server";
import type { loader as previewLoader } from "./api.calendar.availability";
import { Checkbox } from "stamps/Checkbox";
import { Modal } from "stamps/Modal";
import { MoreMenu } from "stamps/MoreMenu";
import { Select, type SelectOption } from "stamps/Select";
import { button } from "stamps/button.css";
import { surfaceBase } from "stamps/surface.css";
import { link } from "stamps/link.css";
import { textSize } from "stamps/typography.css";
import { ORG_TERM } from "../data/orgBranding";
import {
  getKnownAccounts,
  rememberAccount,
  forgetAccount,
  type KnownAccount,
} from "../util/knownAccounts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const NOPAL_CLI_INSTALL_COMMAND =
  "curl --proto '=https' --tlsv1.2 -LsSf https://github.com/gwing33/nopal/releases/latest/download/nopal-installer.sh | sh";

function isAdminOrSuper(user: Human): boolean {
  return user.role === "Admin" || user.role === "Super";
}

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const viewingAs = await isImpersonating(request);
  const [waivers, relatedHumans, passkeys, relationships, apiTokens, organizationMemberships, clientProjects, connections] =
    await Promise.all([
      getLegalDocumentsByEmail(user.email),
      getRelatedHumans(user, { includeRevoked: true }),
      getPasskeysByHuman(user._id),
      getRelationshipsForHuman(user._id),
      getApiTokensByHuman(user._id),
      getOrganizationsForHuman(user._id),
      clientProjectsFor(user._id),
      viewingAs ? null : listCalendarConnections(user._id).catch(() => null),
    ]);
  // Static, informational only (not editable here) — which Organization
  // this Human belongs to. Nopal is the one Organization that exists
  // today, but this reads it generally rather than hard-coding the name,
  // so a second Organization needs no change here (garden/3-growing/
  // organizations.md). `undefined` only if the backfill hasn't reached
  // this Human yet.
  const organization = organizationMemberships[0]
    ? await getOrganization(organizationMemberships[0].organization_id)
    : undefined;

  // The bills on every project this person is a Client on. Withdrawn
  // ones aren't shown.
  const projectNames = new Map(clientProjects.map((f) => [f._id, f.name]));
  const charges = (await listChargesForProjects(clientProjects.map((f) => f._id))).filter(
    (c) => c.status !== "canceled",
  );
  // Each Client project's plan, once its guide has picked one.
  const plans: ProfilePlan[] = (await listPlans(clientProjects.map((f) => f._id)))
    .filter((p) => p.status !== "none")
    .map((p) => ({ folderId: p._id, project: projectNames.get(p._id) ?? "A project", view: describePlan(p, "client") }));
  const billing: ProfileCharge[] = charges.map((c) => ({
    id: c._id,
    label: c.label,
    amount: formatUsd(c.amount_cents),
    status: c.status,
    refunded: refundNote(c.amount_cents, c.refunded_cents),
    project: projectNames.get(c.project_folder_id) ?? "A project",
  }));

  // Revoked relationships are excluded from `relatedHumans` for regular
  // Human accounts, but Admins/Supers see *everyone* regardless of
  // relationship state — so without this, revoking someone from an
  // admin account would look like it did nothing. Map otherHumanId ->
  // whoever revoked it, so the UI can show a distinct "Revoked" state
  // instead of rendering the row as if nothing had ever happened.
  const revokedRelationships: Record<string, string> = {};
  for (const r of relationships) {
    if (!r.revokedAt || !r.revokedBy) continue;
    const otherId = r.humanAId === user._id ? r.humanBId : r.humanAId;
    revokedRelationships[otherId] = r.revokedBy;
  }

  const url = new URL(request.url);
  const inviteExpired = url.searchParams.get("inviteExpired") === "1";
  const availabilityTab = url.searchParams.has("hey") ? "calendars" : url.searchParams.get("availability");
  return {
    user,
    // The nav reads these (`useVaultHidden`, `useHome`).
    ...(await navFor(user._id)),
    waivers,
    relatedHumans,
    passkeys,
    apiTokens,
    inviteExpired,
    revokedRelationships,
    organizationName: organization?.name ?? null,
    canManageAvailability: !viewingAs && organizationMemberships.some(m => m.role === "Guide"),
    syncEnabled: calendarSyncEnabled(),
    pollingEnabled: calendarPollingEnabled(),
    canConnectHey: !!heyCallback(request),
    heyResult: url.searchParams.get("hey"),
    heyNeedsRevocation: url.searchParams.get("revoke") === "1",
    availabilityTab: AVAILABILITY_TABS.find(tab => tab.key === availabilityTab)?.key ?? "office-hours",
    calendars: connections?.map(c => ({
      id: c._id,
      count: c.calendar_ids?.length ?? null,
      synced: c.last_synced_at,
      status: c.status === "connected" && !(Date.parse(c.last_synced_at ?? "") > Date.now() - CALENDAR_STALE_MS)
        ? "stale" as const : c.status,
    })) ?? null,
    availabilityTimezone: knownTimeZone(user.timezone) ?? "America/Chicago",
    availabilityRows: computeAvailabilityRows(user.availability),
    billing,
    plans,
    planLevels: MENU_PLANS.map((p) => ({ value: p, label: MENU_PLAN_LABELS[p] })),
  };
}

// ─── Action ───────────────────────────────────────────────────────────────────

async function handleUpdateName(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const name = String(form.get("name") ?? "").trim();
  if (!name) {
    return data(
      { intent: "update-name" as const, error: "Name is required." },
      { status: 400 },
    );
  }

  const updated = await updateHumanName(user._id, name);
  if (!updated) {
    return data(
      { intent: "update-name" as const, error: "Failed to update name." },
      { status: 500 },
    );
  }

  const setCookie = await updateUserSession(request, updated);
  return data(
    { intent: "update-name" as const, success: true, human: updated },
    { headers: { "Set-Cookie": setCookie } },
  );
}

/** Saves this Human's own weekly "professor's hours" (`availability`)
 * and `timezone` together — see `humans.server.ts`'s own doc on why
 * those two travel as one write. Refreshes the session cookie
 * (`updateUserSession`) same as `handleUpdateName`, since `getUser`
 * reads the CACHED Human off the session, not a fresh DB row. */
async function handleUpdateAvailability(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  if (await isImpersonating(request) || !await isCalendarGuide(user._id)) {
    throw new Response(null, { status: 403 });
  }

  const timezone = String(form.get("timezone") ?? "").trim();
  if (!knownTimeZone(timezone)) {
    return data(
      { intent: "update-availability" as const, error: "Pick a timezone." },
      { status: 400 },
    );
  }
  const availability: AvailabilityBlock[] = [];
  for (const day of AVAILABILITY_DAYS) {
    if (form.get(`open-${day}`) !== "on") continue;
    const start = String(form.get(`start-${day}`) ?? "");
    const end = String(form.get(`end-${day}`) ?? "");
    if (!start || !end) continue;
    if (start >= end) {
      return data(
        { intent: "update-availability" as const, error: `${day}: closing time must be after opening time` },
        { status: 400 },
      );
    }
    availability.push({ day, start, end });
  }

  const updated = await setHumanAvailability(user._id, availability, timezone);
  if (!updated) {
    return data(
      { intent: "update-availability" as const, error: "Failed to save." },
      { status: 500 },
    );
  }
  const setCookie = await updateUserSession(request, updated);
  return data(
    { intent: "update-availability" as const, success: true, human: updated },
    { headers: { "Set-Cookie": setCookie } },
  );
}

async function handleRequestEmailChange(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const email = String(form.get("email") ?? "")
    .trim()
    .toLowerCase();
  const mode = form.get("mode") === "primary" ? "primary" : "alias";

  if (!email || !EMAIL_RE.test(email)) {
    return data(
      {
        intent: "request-email-change" as const,
        error: "Please enter a valid email address.",
      },
      { status: 400 },
    );
  }

  const alreadyOwn =
    email === user.email.trim().toLowerCase() ||
    (user.aliasEmails ?? []).includes(email);
  if (alreadyOwn) {
    return data(
      {
        intent: "request-email-change" as const,
        error: "That's already one of your emails.",
      },
      { status: 400 },
    );
  }

  if (await isEmailTakenByAnotherHuman(email, user._id)) {
    return data(
      {
        intent: "request-email-change" as const,
        error: "That email is already in use by another account.",
      },
      { status: 400 },
    );
  }

  // Said here, before a code is made: `sendEmail` would leave the code
  // unsent, and they would wait for one that never comes.
  const { organizationId } = await organizationOf(user);
  if (!mayEmail(organizationId, email)) {
    return data(
      {
        intent: "request-email-change" as const,
        error: `This account can only use an email address at ${(mailDomainsOf(organizationId) ?? []).join(" or ")}.`,
      },
      { status: 400 },
    );
  }

  const started = await startEmailChange(user._id, email, mode);
  if (!started) {
    return data(
      {
        intent: "request-email-change" as const,
        error: "Failed to start email verification.",
      },
      { status: 500 },
    );
  }

  try {
    await sendEmail({
      organizationId,
      to: [email],
      subject: "Confirm your email for Nopal",
      react: ConfirmEmail({ code: started.code, type: mode }),
    });
  } catch (err) {
    console.error("Failed to send email confirmation code:", err);
    return data(
      {
        intent: "request-email-change" as const,
        error: "Failed to send the confirmation email. Please try again.",
      },
      { status: 502 },
    );
  }

  const setCookie = await updateUserSession(request, started.human);
  return data(
    {
      intent: "request-email-change" as const,
      success: true,
      human: started.human,
    },
    { headers: { "Set-Cookie": setCookie } },
  );
}

async function handleVerifyEmailChange(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const code = String(form.get("code") ?? "").trim();

  if (!isPendingEmailCodeValid(user)) {
    return data(
      {
        intent: "verify-email-change" as const,
        error: "That code has expired. Request a new one.",
      },
      { status: 400 },
    );
  }

  if (code !== user.pendingEmailCode) {
    const { attemptsRemaining } = await recordFailedEmailCodeAttempt(user);
    return data(
      {
        intent: "verify-email-change" as const,
        error:
          attemptsRemaining > 0
            ? `That code isn't right. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? "" : "s"} left.`
            : "Too many incorrect attempts. Request a new code.",
      },
      { status: 400 },
    );
  }

  // Re-check availability right before applying, in case someone else
  // claimed the address while this code was pending.
  if (await isEmailTakenByAnotherHuman(user.pendingEmail!, user._id)) {
    await clearPendingEmailChange(user._id);
    return data(
      {
        intent: "verify-email-change" as const,
        error: "That email is now in use by another account.",
      },
      { status: 400 },
    );
  }

  const pendingType = user.pendingEmailType;
  const pendingEmail = user.pendingEmail!;
  const updated = await applyPendingEmailChange(user);
  if (!updated) {
    return data(
      {
        intent: "verify-email-change" as const,
        error: "Failed to confirm email.",
      },
      { status: 500 },
    );
  }

  // Notify the address that was already on the account (not the one that
  // just got added), so account changes always leave a trail somewhere an
  // attacker with a hijacked session wouldn't control. Best-effort: the
  // email/alias change itself has already succeeded above, so a notice
  // delivery hiccup shouldn't fail the whole confirmation (and shouldn't
  // force the user to retry, re-applying an already-applied change).
  try {
    await sendEmail({
      organizationId: (await organizationOf(user)).organizationId,
      to: [user.email.trim().toLowerCase()],
      subject: "Your Nopal account's login email changed",
      react: EmailChangeNotice({
        changedEmail: pendingEmail,
        reason: pendingType === "primary" ? "primary-changed" : "alias-added",
      }),
    });
  } catch (err) {
    console.error("Failed to send email change notice:", err);
  }

  const setCookie = await updateUserSession(request, updated);
  return data(
    { intent: "verify-email-change" as const, success: true, human: updated },
    { headers: { "Set-Cookie": setCookie } },
  );
}

async function handleCancelEmailChange(request: Request) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  await clearPendingEmailChange(user._id);
  const updated = { ...user };
  delete updated.pendingEmail;
  delete updated.pendingEmailType;
  delete updated.pendingEmailCode;
  delete updated.pendingEmailCodeExpiresAt;
  delete updated.pendingEmailAttempts;

  const setCookie = await updateUserSession(request, updated);
  return data(
    { intent: "cancel-email-change" as const, success: true, human: updated },
    { headers: { "Set-Cookie": setCookie } },
  );
}

async function handleRemoveAlias(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const aliasEmail = String(form.get("aliasEmail") ?? "")
    .trim()
    .toLowerCase();
  const updated = await removeAliasEmail(user._id, aliasEmail);
  if (!updated) {
    return data(
      { intent: "remove-alias" as const, error: "Failed to remove alias." },
      { status: 500 },
    );
  }

  const setCookie = await updateUserSession(request, updated);
  return data(
    { intent: "remove-alias" as const, success: true, human: updated },
    { headers: { "Set-Cookie": setCookie } },
  );
}

async function handleResendInvite(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");
  if (!humanId) {
    return data(
      { intent: "resend-invite" as const, error: "Missing human id.", humanId },
      { status: 400 },
    );
  }

  if (!isAdminOrSuper(user) && !(await relationshipExists(user._id, humanId))) {
    return data(
      {
        intent: "resend-invite" as const,
        error: "That person could not be found.",
        humanId,
      },
      { status: 404 },
    );
  }

  const target = await getHumanById(humanId);
  if (!target) {
    return data(
      {
        intent: "resend-invite" as const,
        error: "That person could not be found.",
        humanId,
      },
      { status: 404 },
    );
  }

  if (!canResendInvite(target)) {
    return data(
      {
        intent: "resend-invite" as const,
        error:
          "An invite was just sent \u2014 please wait a minute before resending.",
        humanId,
      },
      { status: 429 },
    );
  }

  const resent = await resendInvite(target, request);
  if (!resent) {
    return data(
      {
        intent: "resend-invite" as const,
        error: "Failed to resend the invite.",
        humanId,
      },
      { status: 500 },
    );
  }

  return data({
    intent: "resend-invite" as const,
    success: true,
    name: resent.name,
    humanId,
  });
}

async function handleRevokeRelationship(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");
  if (!humanId || humanId === user._id) {
    return data(
      {
        intent: "revoke-relationship" as const,
        error: "Invalid request.",
        humanId,
      },
      { status: 400 },
    );
  }

  await revokeRelationship(user._id, humanId, user._id);
  return data({
    intent: "revoke-relationship" as const,
    success: true,
    humanId,
  });
}

async function handleRekindleRelationship(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");
  if (!humanId || humanId === user._id) {
    return data(
      {
        intent: "rekindle-relationship" as const,
        error: "Invalid request.",
        humanId,
      },
      { status: 400 },
    );
  }

  const result = await createRelationship(user._id, humanId, user._id);
  if (result.status === "revoked-by-other") {
    return data(
      {
        intent: "rekindle-relationship" as const,
        error: "Only the person who revoked this relationship can reconnect.",
        humanId,
      },
      { status: 403 },
    );
  }

  return data({
    intent: "rekindle-relationship" as const,
    success: true,
    humanId,
  });
}

/**
 * Change another human's role between Admin and Human. Only Admins/Supers
 * may call this at all, a Super's role can never be changed by anyone
 * (including another Super), and an Admin may demote another Admin but
 * never themselves. Promoting to "Super" isn't offered — that role is
 * fixed and never assigned through this flow.
 */
async function handleUpdateRelationshipRole(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");

  if (!isAdminOrSuper(user)) {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "You don't have permission to do that.",
        humanId,
      },
      { status: 403 },
    );
  }
  const role = form.get("role");
  if (role !== "Admin" && role !== "Human") {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "Invalid role.",
        humanId,
      },
      { status: 400 },
    );
  }

  const target = await getHumanById(humanId);
  if (!target) {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "Human not found.",
        humanId,
      },
      { status: 404 },
    );
  }

  if (target.role === "Super") {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "A Super's role can never be changed.",
        humanId,
      },
      { status: 403 },
    );
  }

  if (target._id === user._id && user.role === "Admin" && role !== "Admin") {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "You can't demote yourself.",
        humanId,
      },
      { status: 403 },
    );
  }

  const updated = await updateHumanRole(humanId, role);
  if (!updated) {
    return data(
      {
        intent: "update-relationship-role" as const,
        error: "Failed to update role.",
        humanId,
      },
      { status: 500 },
    );
  }

  return data({
    intent: "update-relationship-role" as const,
    success: true,
    humanId,
    role: updated.role,
  });
}

/**
 * Immediately end every browser session a human currently has open,
 * forcing them to sign back in (email code or passkey) the next time they
 * use Nopal. Same permission shape as `handleUpdateRelationshipRole`: only
 * Admins/Supers may call this, a Super can never be forced out, and an
 * Admin can force out another Admin but never themselves.
 */
async function handleForceLogout(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");

  if (!isAdminOrSuper(user)) {
    return data(
      {
        intent: "force-logout" as const,
        error: "You don't have permission to do that.",
        humanId,
      },
      { status: 403 },
    );
  }

  const target = await getHumanById(humanId);
  if (!target) {
    return data(
      { intent: "force-logout" as const, error: "Human not found.", humanId },
      { status: 404 },
    );
  }

  if (target.role === "Super") {
    return data(
      {
        intent: "force-logout" as const,
        error: "A Super's sessions can never be forced out.",
        humanId,
      },
      { status: 403 },
    );
  }

  if (target._id === user._id) {
    return data(
      {
        intent: "force-logout" as const,
        error: "You can't force yourself out.",
        humanId,
      },
      { status: 403 },
    );
  }

  await forceLogoutHuman(humanId);
  return data({ intent: "force-logout" as const, success: true, humanId });
}

/**
 * Suspends or unsuspends a human's account. Suspending immediately force-
 * logs them out (see `handleForceLogout`) and blocks any future login —
 * email code, passkey, or CLI/API token — until unsuspended. Same
 * permission shape as role changes/force-logout, but only applied when
 * *suspending* — lifting a suspension is never destructive, so it's open
 * to any Admin/Super regardless of the target's role.
 */
async function handleUpdateAccountSuspension(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const humanId = String(form.get("humanId") ?? "");
  const suspended = form.get("suspended") === "true";

  if (!isAdminOrSuper(user)) {
    return data(
      {
        intent: "update-account-suspension" as const,
        error: "You don't have permission to do that.",
        humanId,
      },
      { status: 403 },
    );
  }

  const target = await getHumanById(humanId);
  if (!target) {
    return data(
      {
        intent: "update-account-suspension" as const,
        error: "Human not found.",
        humanId,
      },
      { status: 404 },
    );
  }

  if (suspended) {
    if (target.role === "Super") {
      return data(
        {
          intent: "update-account-suspension" as const,
          error: "A Super's account can never be suspended.",
          humanId,
        },
        { status: 403 },
      );
    }
    if (target._id === user._id) {
      return data(
        {
          intent: "update-account-suspension" as const,
          error: "You can't suspend yourself.",
          humanId,
        },
        { status: 403 },
      );
    }
  }

  const updated = suspended
    ? await suspendHuman(humanId, user._id)
    : await unsuspendHuman(humanId);
  if (!updated) {
    return data(
      {
        intent: "update-account-suspension" as const,
        error: "Failed to update account.",
        humanId,
      },
      { status: 500 },
    );
  }

  return data({
    intent: "update-account-suspension" as const,
    success: true,
    humanId,
    suspended: Boolean(updated.suspendedAt),
  });
}

async function handleDeletePasskey(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const passkeyId = String(form.get("passkeyId") ?? "");
  if (!passkeyId) {
    return data(
      { intent: "delete-passkey" as const, error: "Missing passkey id." },
      { status: 400 },
    );
  }

  const passkey = await getPasskeyById(passkeyId);
  if (!passkey || passkey.humanId !== user._id) {
    return data(
      { intent: "delete-passkey" as const, error: "Passkey not found." },
      { status: 404 },
    );
  }

  await deletePasskey(passkeyId);
  return data({ intent: "delete-passkey" as const, success: true });
}

async function handleRevokeApiToken(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const tokenId = String(form.get("tokenId") ?? "");
  if (!tokenId) {
    return data(
      { intent: "revoke-api-token" as const, error: "Missing token id." },
      { status: 400 },
    );
  }

  // `revokeApiToken` itself checks the token belongs to `user._id` before
  // touching anything — mirrors the passkey/relationship ownership checks.
  const revoked = await revokeApiToken(tokenId, user._id);
  if (!revoked) {
    return data(
      { intent: "revoke-api-token" as const, error: "Token not found." },
      { status: 404 },
    );
  }

  return data({ intent: "revoke-api-token" as const, success: true });
}

async function handleGenerateApiToken(request: Request, form: FormData) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  // The API is for admins and supers (Austin, 2026-09-29).
  if (!isAdminOrSuper(user)) {
    return data(
      { intent: "generate-api-token" as const, error: "The API is for admins." },
      { status: 403 },
    );
  }

  const rawName = String(form.get("name") ?? "").trim();
  if (!rawName) {
    return data(
      { intent: "generate-api-token" as const, error: "Give the token a name." },
      { status: 400 },
    );
  }

  const minted = await createPersonalAccessToken(
    user._id,
    `${rawName} (personal access token)`,
  );
  if (!minted) {
    return data(
      { intent: "generate-api-token" as const, error: "Failed to generate token." },
      { status: 500 },
    );
  }

  // The raw token is returned ONLY in this one response — never stored,
  // never retrievable again after this render.
  return data({ intent: "generate-api-token" as const, success: true, token: minted.token });
}

export async function action({ request }: ActionFunctionArgs) {
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "update-name");

  if (intent === "resend-invite") {
    return handleResendInvite(request, form);
  }
  if (intent === "revoke-relationship") {
    return handleRevokeRelationship(request, form);
  }
  if (intent === "rekindle-relationship") {
    return handleRekindleRelationship(request, form);
  }
  if (intent === "update-relationship-role") {
    return handleUpdateRelationshipRole(request, form);
  }
  if (intent === "force-logout") {
    return handleForceLogout(request, form);
  }
  if (intent === "update-account-suspension") {
    return handleUpdateAccountSuspension(request, form);
  }
  if (intent === "delete-passkey") {
    return handleDeletePasskey(request, form);
  }
  if (intent === "revoke-api-token") {
    return handleRevokeApiToken(request, form);
  }
  if (intent === "generate-api-token") {
    return handleGenerateApiToken(request, form);
  }
  if (intent === "request-email-change") {
    return handleRequestEmailChange(request, form);
  }
  if (intent === "verify-email-change") {
    return handleVerifyEmailChange(request, form);
  }
  if (intent === "cancel-email-change") {
    return handleCancelEmailChange(request);
  }
  if (intent === "remove-alias") {
    return handleRemoveAlias(request, form);
  }
  if (intent === "update-availability") {
    return handleUpdateAvailability(request, form);
  }
  return handleUpdateName(request, form);
}

// ─── Waivers ────────────────────────────────────────────────────────────────

// Deliberately pinned to a fixed "timeZone" (rather than the viewer's
// local one) — `toLocaleDateString` without one resolves to whatever
// timezone the *runtime* is in, which is the server's during SSR and the
// browser's during hydration. Near a midnight boundary those two disagree
// on the calendar day, and React treats that as a real hydration error
// (not just a mismatch warning), tearing down and remounting the whole
// tree — which is what made the page look entirely broken after load.
function formatSignedAt(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function WaiverCard({ doc }: { doc: LegalDocumentRecord }) {
  return (
    <div className={`${surfaceBase} p-3 flex items-center justify-between gap-4`}>
      <div className="text-sm min-w-0">
        <div className="font-bold truncate">Signed workers' comp waiver</div>
        <div className="truncate" style={{ color: "var(--text-subtle)" }}>
          Signed {formatSignedAt(doc.signed_at)}
        </div>
      </div>
      <a
        href={`/api/legal-documents/view/${doc._id}`}
        target="_blank"
        rel="noreferrer"
        className="text-sm font-mono purple-light-text shrink-0"
        style={{ textDecoration: "none" }}
      >
        Download →
      </a>
    </div>
  );
}

// ─── Relationships ──────────────────────────────────────────────────────────

// Mirrors the cooldown in invites.server.ts's `canResendInvite` — used only
// to disable the button client-side; the server re-validates regardless.
const INVITE_RESEND_COOLDOWN_MS = 60 * 1000;

function hasPendingInvite(human: Human): boolean {
  return Boolean(human.inviteToken);
}

function inviteResendReady(human: Human): boolean {
  if (!human.inviteSentAt) return true;
  return (
    Date.now() - new Date(human.inviteSentAt).getTime() >=
    INVITE_RESEND_COOLDOWN_MS
  );
}

function RelationshipCard({
  human,
  viewerId,
  viewerRole,
  revokedBy,
  onImpersonate,
}: {
  human: Human;
  /** The logged-in user's own id — used to tell "you revoked them" apart from "they revoked you". */
  viewerId: string;
  /** The logged-in user's own role — governs whether "Login as user" can target this row (Admins can't view as other Admins/Supers; Supers can view as anyone). */
  viewerRole: Role;
  /** If this pair has a revoked relationship, the id of whoever revoked it. */
  revokedBy?: string;
  /** Present only when the viewer is an Admin/Super — powers the per-row "..." "Login as user" menu. Rejects (rather than navigating away) on failure. */
  onImpersonate?: (human: Human) => Promise<void>;
}) {
  const isAutomatic = isAdminOrSuper(human);
  const revoked = Boolean(revokedBy);
  const revokedByViewer = revokedBy === viewerId;
  const pendingInvite = !isAutomatic && !revoked && hasPendingInvite(human);
  const resendReady = inviteResendReady(human);
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false);

  // Mirrors canImpersonate() server-side: Admins can only log in as regular
  // accounts, never other admins/supers; Supers can log in as anyone.
  const canImpersonateRow =
    Boolean(onImpersonate) && (viewerRole === "Super" || !isAutomatic);

  // Mirrors the server-side checks in handleUpdateRelationshipRole/
  // handleForceLogout/handleUpdateAccountSuspension: Admins/Supers can
  // manage anyone except a Super, whose account is untouchable. (An Admin
  // acting on *themselves* is blocked server-side too, but that case never
  // reaches this row since related-humans lists never include the viewer.)
  const viewerIsAdminOrSuper = viewerRole === "Admin" || viewerRole === "Super";
  const canManageAccountRow = viewerIsAdminOrSuper && human.role !== "Super";
  const nextRole: Role = human.role === "Admin" ? "Human" : "Admin";
  const isSuspended = Boolean(human.suspendedAt);
  const [impersonating, setImpersonating] = useState(false);
  const [impersonateError, setImpersonateError] = useState<string | null>(
    null,
  );

  async function handleLoginAsUser() {
    if (!onImpersonate) return;
    setImpersonateError(null);
    setImpersonating(true);
    try {
      await onImpersonate(human);
    } catch (err) {
      setImpersonateError(
        err instanceof Error
          ? err.message
          : "Something went wrong logging in as that account.",
      );
      setImpersonating(false);
    }
  }

  // A dedicated fetcher (rather than a nested <Form>) — this card can be
  // rendered inside the Relationships section's own outer <Form> (for the
  // "add by email" flow), and nested <form> elements are invalid HTML that
  // browsers silently "fix" by misrouting the submission.
  const resendFetcher = useFetcher<typeof action>();
  const resendData =
    resendFetcher.data?.intent === "resend-invite"
      ? resendFetcher.data
      : undefined;
  const resending = resendFetcher.state !== "idle";

  function submitResend() {
    resendFetcher.submit(
      { intent: "resend-invite", humanId: human._id },
      { method: "post" },
    );
  }

  // A dedicated fetcher (rather than a nested <Form>) so the revoke submit
  // button inside the modal doesn't depend on a native form-submit event
  // bubbling correctly through the modal's own click-handling; it's also
  // scoped to this card, so its result never needs matching up by id.
  const revokeFetcher = useFetcher<typeof action>();
  const revokeData =
    revokeFetcher.data?.intent === "revoke-relationship"
      ? revokeFetcher.data
      : undefined;
  const revoking = revokeFetcher.state !== "idle";
  const { revalidate } = useRevalidator();

  useEffect(() => {
    if (revokeData && "success" in revokeData) {
      setConfirmRevokeOpen(false);
      // Fetcher submissions revalidate loaders automatically in most cases,
      // but force it explicitly so the revoked human reliably disappears
      // from `relatedHumans` without depending on that default behavior.
      revalidate();
    }
  }, [revokeData, revalidate]);

  function submitRevoke() {
    revokeFetcher.submit(
      { intent: "revoke-relationship", humanId: human._id },
      { method: "post" },
    );
  }

  // Lets whoever revoked a relationship reconnect with a single click,
  // right from the row — rather than having to retype the person's email
  // into the "Add relationship" form below.
  const rekindleFetcher = useFetcher<typeof action>();
  const rekindleData =
    rekindleFetcher.data?.intent === "rekindle-relationship"
      ? rekindleFetcher.data
      : undefined;
  const rekindling = rekindleFetcher.state !== "idle";

  useEffect(() => {
    if (rekindleData && "success" in rekindleData) revalidate();
  }, [rekindleData, revalidate]);

  function submitRekindle() {
    rekindleFetcher.submit(
      { intent: "rekindle-relationship", humanId: human._id },
      { method: "post" },
    );
  }

  const roleFetcher = useFetcher<typeof action>();
  const roleData =
    roleFetcher.data?.intent === "update-relationship-role" &&
    roleFetcher.data.humanId === human._id
      ? roleFetcher.data
      : undefined;
  const changingRole = roleFetcher.state !== "idle";
  const [confirmRoleOpen, setConfirmRoleOpen] = useState(false);

  useEffect(() => {
    if (roleData && "success" in roleData) {
      setConfirmRoleOpen(false);
      revalidate();
    }
  }, [roleData, revalidate]);

  function submitRoleChange() {
    roleFetcher.submit(
      { intent: "update-relationship-role", humanId: human._id, role: nextRole },
      { method: "post" },
    );
  }

  const forceLogoutFetcher = useFetcher<typeof action>();
  const forceLogoutData =
    forceLogoutFetcher.data?.intent === "force-logout" &&
    forceLogoutFetcher.data.humanId === human._id
      ? forceLogoutFetcher.data
      : undefined;
  const forcingLogout = forceLogoutFetcher.state !== "idle";
  const [confirmForceLogoutOpen, setConfirmForceLogoutOpen] = useState(false);

  function submitForceLogout() {
    setConfirmForceLogoutOpen(false);
    forceLogoutFetcher.submit(
      { intent: "force-logout", humanId: human._id },
      { method: "post" },
    );
  }

  const suspendFetcher = useFetcher<typeof action>();
  const suspendData =
    suspendFetcher.data?.intent === "update-account-suspension" &&
    suspendFetcher.data.humanId === human._id
      ? suspendFetcher.data
      : undefined;
  const suspending = suspendFetcher.state !== "idle";
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);

  useEffect(() => {
    if (suspendData && "success" in suspendData) {
      setConfirmSuspendOpen(false);
      revalidate();
    }
  }, [suspendData, revalidate]);

  function submitSuspension(suspended: boolean) {
    suspendFetcher.submit(
      {
        intent: "update-account-suspension",
        humanId: human._id,
        suspended: suspended ? "true" : "false",
      },
      { method: "post" },
    );
  }

  return (
    <div className={`${surfaceBase} p-3 flex items-center justify-between gap-4`}>
      <div
        className="text-sm min-w-0"
        style={revoked ? { opacity: 0.5, filter: "grayscale(0.6)" } : undefined}
      >
        <div className="font-bold truncate">{displayName(human)}</div>
        <div className="truncate subtle-text">{human.email}</div>
        {resendData && "error" in resendData && (
          <div className="red-text">{resendData.error}</div>
        )}
        {resendData && "success" in resendData && (
          <div style={{ color: "var(--green)" }}>Invite resent.</div>
        )}
        {rekindleData && "error" in rekindleData && (
          <div className="red-text">{rekindleData.error}</div>
        )}
        {impersonateError && (
          <div className="red-text">{impersonateError}</div>
        )}
        {forceLogoutData && "error" in forceLogoutData && (
          <div className="red-text">{forceLogoutData.error}</div>
        )}
        {forceLogoutData && "success" in forceLogoutData && (
          <div style={{ color: "var(--green)" }}>
            Logged out. They'll need to sign back in.
          </div>
        )}
      </div>
      <div className="flex items-center gap-3 shrink-0">
        {isAutomatic && <Badge>{human.role}</Badge>}

        {isSuspended && (
          <span
            className="shrink-0"
            title={
              human.suspendedAt
                ? `Suspended ${formatSignedAt(human.suspendedAt)}`
                : undefined
            }
          >
            <Badge variant="danger">Suspended</Badge>
          </span>
        )}

        {pendingInvite && (
          <>
            <Badge>Invited</Badge>
            <button
              type="button"
              disabled={!resendReady || resending}
              className="text-sm font-mono purple-light-text"
              style={{
                background: "none",
                border: "none",
                cursor: resendReady && !resending ? "pointer" : "default",
                padding: 0,
                opacity: resendReady && !resending ? 1 : 0.5,
              }}
              title={
                resendReady
                  ? undefined
                  : "Sent a moment ago. Try again in a minute."
              }
              onClick={submitResend}
            >
              {resending ? "Resending…" : "Resend"}
            </button>
          </>
        )}

        {revoked && (
          <>
            <span
              className="shrink-0"
              style={{ opacity: 0.5, filter: "grayscale(0.6)" }}
              title={
                revokedByViewer
                  ? "You revoked this relationship."
                  : `${human.name} revoked this. Only they can reconnect.`
              }
            >
              <Badge variant="danger">
                {revokedByViewer ? "Revoked" : "Revoked by them"}
              </Badge>
            </span>
            {revokedByViewer && (
              <button
                type="button"
                disabled={rekindling}
                className="text-sm font-mono green-text"
                style={{
                  background: "none",
                  border: "none",
                  cursor: rekindling ? "default" : "pointer",
                  padding: 0,
                  opacity: rekindling ? 0.5 : 1,
                }}
                onClick={submitRekindle}
              >
                {rekindling ? "Re-kindling…" : "Re-kindle"}
              </button>
            )}
          </>
        )}

        {!isAutomatic && !revoked && (
          <>
            <button
              type="button"
              className="text-sm font-mono red-text"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 0,
              }}
              onClick={() => setConfirmRevokeOpen(true)}
            >
              Revoke
            </button>

            <Modal
              open={confirmRevokeOpen}
              onClose={() => setConfirmRevokeOpen(false)}
              title="Revoke relationship"
            >
              <div className="flex flex-col gap-4">
                <p className="text-sm">
                  Revoke your relationship with <strong>{human.name}</strong>?
                </p>
                <p className="text-sm">
                  This immediately unshares any vault folders you two have
                  shared with each other. This cannot be undone.
                </p>
                <p className="text-sm">
                  Additionally, neither you nor {human.name} will be able to
                  share folders with each other in the future, and only you will
                  be able to re-kindle the relationship.
                </p>
                {revokeData && "error" in revokeData && (
                  <div className="red-text text-sm">{revokeData.error}</div>
                )}
                <div className="flex items-center justify-end gap-4">
                  <button
                    type="button"
                    className={`${link} ${textSize.sm}`}
                    disabled={revoking}
                    onClick={() => setConfirmRevokeOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={revoking}
                    style={
                      { "--btn-color": "var(--red)" } as React.CSSProperties
                    }
                    onClick={submitRevoke}
                  >
                    {revoking ? "Revoking…" : "Revoke"}
                  </button>
                </div>
              </div>
            </Modal>
          </>
        )}

        {canManageAccountRow && (
          <Modal
            open={confirmRoleOpen}
            onClose={() => setConfirmRoleOpen(false)}
            title={human.role === "Admin" ? "Remove admin access" : "Make admin"}
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm">
                {human.role === "Admin" ? (
                  <>
                    Remove admin access from <strong>{human.name}</strong>?
                    They'll become a regular Human, and will only be able to
                    see humans they have an active relationship with.
                  </>
                ) : (
                  <>
                    Make <strong>{human.name}</strong> an Admin? They'll be
                    able to see and manage every human's account.
                  </>
                )}
              </p>
              {roleData && "error" in roleData && (
                <div className="red-text text-sm">{roleData.error}</div>
              )}
              <div className="flex items-center justify-end gap-4">
                <button
                  type="button"
                  className={`${link} ${textSize.sm}`}
                  disabled={changingRole}
                  onClick={() => setConfirmRoleOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={changingRole}
                  onClick={submitRoleChange}
                >
                  {changingRole
                    ? "Saving…"
                    : human.role === "Admin"
                      ? "Remove admin access"
                      : "Make admin"}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {canManageAccountRow && (
          <Modal
            open={confirmForceLogoutOpen}
            onClose={() => setConfirmForceLogoutOpen(false)}
            title="Force logout"
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm">
                Log <strong>{human.name}</strong> out of every device? They'll sign back in next time.
              </p>
              {forceLogoutData && "error" in forceLogoutData && (
                <div className="red-text text-sm">{forceLogoutData.error}</div>
              )}
              <div className="flex items-center justify-end gap-4">
                <button
                  type="button"
                  className={`${link} ${textSize.sm}`}
                  disabled={forcingLogout}
                  onClick={() => setConfirmForceLogoutOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={forcingLogout}
                  onClick={submitForceLogout}
                >
                  {forcingLogout ? "Logging out…" : "Force logout"}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {canManageAccountRow && (
          <Modal
            open={confirmSuspendOpen}
            onClose={() => setConfirmSuspendOpen(false)}
            title="Suspend account"
          >
            <div className="flex flex-col gap-4">
              <p className="text-sm">
                Suspend <strong>{human.name}</strong>? They're logged out everywhere and can't sign in until you
                unsuspend them.
              </p>
              {suspendData && "error" in suspendData && (
                <div className="red-text text-sm">{suspendData.error}</div>
              )}
              <div className="flex items-center justify-end gap-4">
                <button
                  type="button"
                  className={`${link} ${textSize.sm}`}
                  disabled={suspending}
                  onClick={() => setConfirmSuspendOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={suspending}
                  style={
                    { "--btn-color": "var(--red)" } as React.CSSProperties
                  }
                  onClick={() => submitSuspension(true)}
                >
                  {suspending ? "Suspending…" : "Suspend"}
                </button>
              </div>
            </div>
          </Modal>
        )}

        {(canImpersonateRow || canManageAccountRow) &&
          (impersonating ? (
            <span className="text-sm font-mono subtle-text shrink-0">
              Logging in…
            </span>
          ) : (
            <MoreMenu
              label={`Manage ${human.name}`}
              items={[
                ...(canImpersonateRow
                  ? [{ label: "Login as user", onClick: handleLoginAsUser }]
                  : []),
                ...(canManageAccountRow
                  ? [
                      {
                        label:
                          human.role === "Admin"
                            ? "Remove admin access"
                            : "Make admin",
                        onClick: () => setConfirmRoleOpen(true),
                      },
                      {
                        label: "Force logout",
                        onClick: () => setConfirmForceLogoutOpen(true),
                      },
                      {
                        label: isSuspended
                          ? "Unsuspend account"
                          : "Suspend account",
                        danger: !isSuspended,
                        onClick: () =>
                          isSuspended
                            ? submitSuspension(false)
                            : setConfirmSuspendOpen(true),
                      },
                    ]
                  : []),
              ]}
            />
          ))}
      </div>
    </div>
  );
}

// ─── Passkeys ───────────────────────────────────────────────────────────────

function PasskeyCard({ passkey }: { passkey: Passkey }) {
  return (
    <div className={`${surfaceBase} p-3 flex items-center justify-between gap-4`}>
      <div className="text-sm min-w-0">
        <div className="font-bold truncate">{passkey.name}</div>
        <div className="truncate" style={{ color: "var(--text-subtle)" }}>
          Added {formatSignedAt(passkey.createdAt)}
        </div>
      </div>
      <Form
        method="post"
        onSubmit={(e) => {
          if (
            !window.confirm(
              `Remove "${passkey.name}"? You'll need another way to sign in from that device.`,
            )
          ) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="intent" value="delete-passkey" />
        <input type="hidden" name="passkeyId" value={passkey._id} />
        <button
          type="submit"
          className="text-sm font-mono red-text shrink-0"
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: 0,
          }}
        >
          Remove
        </button>
      </Form>
    </div>
  );
}

// ─── CLI sessions ────────────────────────────────────────────────────────────────

function ApiTokenCard({ token }: { token: ApiToken }) {
  // Null expiry = never expires (sync-scoped tokens) — revocation is the
  // kill switch, so surface the scope instead of an expiry date.
  const neverExpires = !token.expiresAt;
  const expired =
    !neverExpires && new Date(token.expiresAt as string).getTime() < Date.now();

  return (
    <div className={`${surfaceBase} p-3 flex items-center justify-between gap-4`}>
      <div className="text-sm min-w-0">
        <div className="font-bold truncate">{token.name}</div>
        <div className="truncate" style={{ color: "var(--text-subtle)" }}>
          Added {formatSignedAt(token.createdAt)}
          {" · "}
          {token.lastUsedAt
            ? `Last used ${formatSignedAt(token.lastUsedAt)}`
            : "Never used"}
          {" · "}
          <span className={expired ? "red-text" : undefined}>
            {neverExpires
              ? "Never expires (revoke to invalidate)"
              : expired
                ? "Expired"
                : `Expires ${formatSignedAt(token.expiresAt as string)}`}
          </span>
        </div>
      </div>
      <Form
        method="post"
        onSubmit={(e) => {
          if (
            !window.confirm(
              `Revoke "${token.name}"? Any CLI session using it will need to run \`nopal login\` again.`,
            )
          ) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="intent" value="revoke-api-token" />
        <input type="hidden" name="tokenId" value={token._id} />
        <button
          type="submit"
          className="text-sm font-mono red-text shrink-0"
          style={{
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: 0,
          }}
        >
          Revoke
        </button>
      </Form>
    </div>
  );
}

const AVAILABILITY_DAY_LABELS: Record<AvailabilityDay, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};

// A starter list of common IANA zones, not exhaustive — good enough to
// start setting "professor's hours" with; easy to extend later.
const AVAILABILITY_TIMEZONE_OPTIONS: SelectOption[] = [
  { value: "America/New_York", label: "Eastern — New York" },
  { value: "America/Chicago", label: "Central — Chicago" },
  { value: "America/Denver", label: "Mountain — Denver" },
  { value: "America/Phoenix", label: "Mountain, no DST — Phoenix" },
  { value: "America/Los_Angeles", label: "Pacific — Los Angeles" },
  { value: "America/Anchorage", label: "Alaska — Anchorage" },
  { value: "Pacific/Honolulu", label: "Hawaii — Honolulu" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/London", label: "London" },
  { value: "Europe/Paris", label: "Paris / Berlin / Madrid" },
  { value: "Asia/Kolkata", label: "India — Kolkata" },
  { value: "Asia/Shanghai", label: "China — Shanghai" },
  { value: "Asia/Tokyo", label: "Japan — Tokyo" },
  { value: "Australia/Sydney", label: "Sydney" },
];

type AvailabilityDayRow = { day: AvailabilityDay; open: boolean; start: string; end: string };

// NOTE: only ever called from the `loader` (server-side) — `AVAILABILITY_DAYS`
// is a runtime value imported from a `.server.ts` module, so calling this
// from the client-rendered `Profile` component directly would pull a
// server-only module into the client bundle ("Server-only module
// referenced by client" at dev time). `Profile` itself only ever reads
// the already-computed `availabilityRows` the loader returns.
function computeAvailabilityRows(blocks: AvailabilityBlock[] | null | undefined): AvailabilityDayRow[] {
  const byDay = new Map((blocks ?? []).map((b) => [b.day, b]));
  return AVAILABILITY_DAYS.map((day) => {
    const block = byDay.get(day);
    return { day, open: !!block, start: block?.start ?? "09:00", end: block?.end ?? "17:00" };
  });
}

/**
 * "Professor's hours": the weekly windows this Human is generally
 * available for a meeting (`humans.server.ts`'s `availability`/
 * `timezone`) — a future "meeting scheduler" (`/org`'s own Meeting
 * Schedulers section, and the `call-scheduler-test` seed) reads this,
 * alone or combined with others', to offer real bookable times. Nothing
 * computes those yet; this is purely where it's declared.
 */
function AvailabilityEditor({
  initialTimezone,
  initialRows,
}: {
  initialTimezone: string;
  initialRows: AvailabilityDayRow[];
}) {
  const fetcher = useFetcher<typeof action>();
  const [timezone, setTimezone] = useState(initialTimezone);
  const [rows, setRows] = useState(initialRows);
  const pending = fetcher.state !== "idle";
  const result = fetcher.data?.intent === "update-availability" ? fetcher.data : undefined;
  const error = result && "error" in result ? result.error : null;
  const dirty = timezone !== initialTimezone || rows.some((row, i) => {
    const saved = initialRows[i];
    return row.open !== saved.open || (row.open && (row.start !== saved.start || row.end !== saved.end));
  });
  const saved = !dirty && !pending && !!result && "success" in result;

  function updateRow(day: AvailabilityDay, patch: Partial<AvailabilityDayRow>) {
    setRows((rs) => rs.map((r) => (r.day === day ? { ...r, ...patch } : r)));
  }

  return (
    <fetcher.Form method="post" className={sprinkles({ display: "flex", flexDirection: "column", gap: 4 })}>
      <input type="hidden" name="intent" value="update-availability" />
      <p className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
        Set your weekly hours. Schedulers exclude organization holidays, Nopal meetings and busy times from connected calendars.
      </p>
      <div style={{ maxWidth: "280px" }}>
        <Select
          label="Timezone"
          name="timezone"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          options={AVAILABILITY_TIMEZONE_OPTIONS}
        />
      </div>
      <Stack gap={2}>
        {rows.map((row) => (
          <Cluster key={row.day} gap={3}>
            <div style={{ width: "140px", flexShrink: 0 }}>
              <Checkbox
                label={AVAILABILITY_DAY_LABELS[row.day]}
                checked={row.open}
                onChange={(checked) => updateRow(row.day, { open: checked })}
                name={`open-${row.day}`}
              />
            </div>
            {row.open ? (
              <Cluster>
                <Input
                  type="time"
                  label={`${AVAILABILITY_DAY_LABELS[row.day]} starts`}
                  hideLabel
                  name={`start-${row.day}`}
                  value={row.start}
                  onChange={(e) => updateRow(row.day, { start: e.target.value })}
                />
                <span className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
                  to
                </span>
                <Input
                  type="time"
                  label={`${AVAILABILITY_DAY_LABELS[row.day]} ends`}
                  hideLabel
                  name={`end-${row.day}`}
                  value={row.end}
                  onChange={(e) => updateRow(row.day, { end: e.target.value })}
                />
              </Cluster>
            ) : (
              <span className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
                Not available
              </span>
            )}
          </Cluster>
        ))}
      </Stack>
      <Cluster gap={3}>
        <button type="submit" className={button({ variant: "primary" })} disabled={pending}>
          {pending ? "Saving…" : "Save availability"}
        </button>
        <span role="status" className={textSize.sm}>
          {error || (saved ? "Saved." : dirty && !pending ? "Save changes to update your preview." : null)}
        </span>
      </Cluster>
    </fetcher.Form>
  );
}

type ProfileCalendar = { id: string; count: number | null; synced: string | null; status: "pending" | "connected" | "error" | "stale" };

function ConnectHey({ enabled, hasTimezone }: { enabled: boolean; hasTimezone: boolean }) {
  const [consent, setConsent] = useState(false);
  const canConnect = enabled && hasTimezone;
  return (
    <Form method="post" action="/api/calendar/hey" reloadDocument>
      <Stack gap={3}>
        <h3 className={sprinkles({ fontWeight: "bold" })}>Connect HEY Calendar</h3>
        <p>Choose the HEY accounts you want to include. Enable “Your personal calendar” in HEY to include externally shared calendars. Leave Write and Send off.</p>
        <p>Nopal can sync calendars in the background. It starts with all calendars selected in HEY. After connecting, you can choose which calendars block meetings.</p>
        <p>HEY returns full event details. Nopal saves encrypted credentials, your calendar selection and busy times, not event details.</p>
        {!enabled ? <p className={textSize.sm}>New HEY connections are paused. You can still use office hours.</p> :
          !hasTimezone && <p className={textSize.sm}>Save your timezone in Office Hours before connecting HEY.</p>}
        <Checkbox checked={consent} onChange={setConsent} disabled={!canConnect}
          label="I understand HEY read access includes email, even though Nopal only requests calendar data." />
        <Cluster>
          <button type="submit" name="consent" value="read" disabled={!canConnect || !consent} className={button({ variant: "primary" })}>Continue to HEY</button>
        </Cluster>
      </Stack>
    </Form>
  );
}

const heyMessages = new Map([
  ["connected", "HEY synced. Review your selected calendars here, then check My Available Hours."],
  ["pending", "HEY connected. Times are hidden until the first sync succeeds."],
]);

type CalendarChoices = { missing: boolean; calendars: (CalendarChoice & { checked: boolean })[] };

const calendarActionLayout = { display: "grid", gridTemplateColumns: "repeat(2, 1fr)", width: "fit-content" };
const calendarActionClass = sprinkles({ gap: 2 });
const calendarCancelClass = button({ variant: "outline", size: "compact" });
const calendarConfirmClass = sprinkles({ justifyContent: "center" });

function CalendarPicker({ connectionId, saving, onClose, onSave }: {
  connectionId: string; saving: boolean; onClose: () => void; onSave: (ids: string[]) => void;
}) {
  const [choices, setChoices] = useState<CalendarChoices | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/calendar/selection", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connectionId }), signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        setChoices(await response.json());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [connectionId]);

  const groups = new Map<string, CalendarChoices["calendars"]>();
  for (const calendar of choices?.calendars ?? []) {
    const owner = calendar.ownerEmail ?? "Other calendars";
    if (!groups.has(owner)) groups.set(owner, []);
    groups.get(owner)!.push(calendar);
  }
  const ids = choices?.calendars.filter(c => c.checked).map(c => c.id) ?? [];
  return (
    <Modal open onClose={onClose} title="Which calendars block meetings?">
      <Stack gap={3} style={{ maxHeight: "calc(100dvh - 10rem)", overflowY: "auto" }}>
        <p>Only calendars selected in HEY appear here. This changes which events block meetings, not what HEY allows Nopal to read.</p>
        {failed ? <p role="alert" style={{ color: semanticColors.textDanger }}>Could not load calendars. Close this window and try again.</p>
          : (!choices || saving) && <p role="status">Updating…</p>}
        {choices?.missing && <p role="alert">A previously selected calendar is missing. Saving will remove it from your selection.</p>}
        {choices?.calendars.length === 0 && <p>No calendars available. Check your HEY account and calendar settings.</p>}
        {choices && Array.from(groups, ([owner, calendars]) => (
          <fieldset key={owner} style={{ minWidth: 0 }}>
            <legend className={sprinkles({ fontWeight: "bold", mb: 2 })} style={{ overflowWrap: "anywhere" }}>{owner}</legend>
            <Stack gap={2}>
              {calendars.map(c => (
                <Checkbox key={c.id} label={c.name} checked={c.checked} disabled={saving} onChange={checked => setChoices({
                  ...choices, calendars: choices.calendars.map(item => item.id === c.id ? { ...item, checked } : item),
                })} />
              ))}
            </Stack>
          </fieldset>
        ))}
        <div className={calendarActionClass} style={calendarActionLayout}>
          <button type="button" className={calendarCancelClass} disabled={saving} onClick={onClose}>Cancel</button>
          <button type="button" className={`${button({ variant: "primary", size: "compact" })} ${calendarConfirmClass}`} disabled={!ids.length || saving} onClick={() => onSave(ids)}>Save calendars</button>
        </div>
      </Stack>
    </Modal>
  );
}

function CalendarRow({ calendar, enabled, timezone, disconnectOnly, onDisconnect }: {
  calendar: ProfileCalendar; disconnectOnly?: boolean; enabled: boolean; timezone: string; onDisconnect: (revoked: boolean) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const { revalidate } = useRevalidator();
  const status = { connected: "Connected", pending: "Waiting for sync", error: "Sync failed", stale: "Out of date" };

  async function run(operation: "refresh" | "disconnect" | "selection", selection?: string[]) {
    setConfirming(false);
    setPending(true);
    setMessage("");
    try {
      const response = await fetch(`/api/calendar/${operation}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: calendar.id, ids: selection }),
      });
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (operation === "disconnect") {
        if (!result.disconnected) throw new Error();
        onDisconnect(result.revoked);
      }
      if (operation === "selection") {
        setChoosing(false);
        setMessage(result.synced ? "Calendars saved and synced." : "Calendars saved. Times are hidden until the next successful sync.");
      }
      if (operation === "refresh") setMessage(result.synced ? "Synced." : "No new sync yet. Try again in a few minutes.");
    } catch {
      setChoosing(false);
      setMessage("Could not update this calendar. Try syncing again or check HEY access.");
    } finally {
      setPending(false);
      revalidate();
    }
  }

  return (
    <Stack gap={2} className={`${surfaceBase} ${sprinkles({ p: 4 })}`}>
      <Cluster>
        <strong>HEY Calendar</strong>
        <Badge variant={calendar.status === "connected" ? "success" : "warning"}>{status[calendar.status]}</Badge>
      </Cluster>
      <p className={textSize.sm}>
        {calendar.count === null ? "All visible calendars" : `${calendar.count} selected`} · {calendar.synced
          ? `Last synced ${new Date(calendar.synced).toLocaleString("en-US", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" })} (${timezone})`
          : "Waiting for the first sync"}
      </p>
      {!enabled && <p className={textSize.sm}>Calendar sync is paused. Outdated calendars stop new times from being offered.</p>}
      <Cluster>
        {!disconnectOnly && <>
          <button type="button" className={button({ variant: "outline", size: "compact" })} disabled={!enabled || pending} onClick={() => run("refresh")}>Sync now</button>
          <button type="button" className={button({ variant: "outline", size: "compact" })} disabled={!enabled || pending} onClick={() => setChoosing(true)}>Choose calendars</button>
        </>}
        <button type="button" className={button({ variant: "quiet" })} disabled={pending} onClick={() => setConfirming(true)}>Disconnect</button>
      </Cluster>
      <span role="status">{pending && !choosing ? "Updating…" : message}</span>
      {!disconnectOnly && choosing && (
        <CalendarPicker connectionId={calendar.id} saving={pending} onClose={() => setChoosing(false)} onSave={ids => run("selection", ids)} />
      )}
      <Modal open={confirming} onClose={() => setConfirming(false)} title="Disconnect HEY Calendar?">
        <Stack gap={3}>
          <p>Nopal will delete this connection and its saved busy times. Those times may become bookable. {enabled ? "Nopal will also try to revoke access in HEY." : "Revoke access in HEY’s Connected Apps separately."} Existing meetings won’t be canceled.</p>
          <div className={calendarActionClass} style={calendarActionLayout}>
            <button type="button" className={calendarCancelClass} onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className={`${button({ variant: "primary", size: "compact", tint: "danger" })} ${calendarConfirmClass}`} onClick={() => run("disconnect")}>Disconnect</button>
          </div>
        </Stack>
      </Modal>
    </Stack>
  );
}

function AvailabilityPreview() {
  const preview = useFetcher<typeof previewLoader>();
  const { load: loadPreview } = preview;
  useEffect(() => {
    loadPreview("/api/calendar/availability");
  }, [loadPreview]);
  const [minutes, setMinutes] = useState(0);
  const result = preview.data;
  const offer = result && !("message" in result) ? result : null;
  const duration = offer?.durations.find(d => d.minutes === minutes) ?? offer?.durations[0];
  const load = (scheduler?: string | null) => preview.load(`/api/calendar/availability${scheduler ? `?scheduler=${encodeURIComponent(scheduler)}` : ""}`);
  const days = new Map<string, string[]>();
  if (offer && duration) {
    const date = new Intl.DateTimeFormat("en-US", { timeZone: offer.timezone, dateStyle: "full" });
    const time = new Intl.DateTimeFormat("en-US", { timeZone: offer.timezone, hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    for (const start of duration.starts) {
      const instant = new Date(start);
      const day = date.format(instant);
      if (!days.has(day)) days.set(day, []);
      days.get(day)!.push(time.format(instant));
    }
  }
  const loading = !result || preview.state !== "idle";
  return (
    <Stack gap={3}>
      <Cluster align="flex-end" gap={3}>
        {offer && (offer.schedulers.length ? (
          <Select name="scheduler" label="Scheduler" options={offer.schedulers} value={offer.selected ?? ""} disabled={loading} onChange={e => load(e.target.value)} />
        ) : <strong>Personal preview · default scheduling rules</strong>)}
        <Cluster wrap={false} align="stretch" className={textSize.sm} style={{ marginLeft: "auto", whiteSpace: "nowrap" }}>
          {offer && duration && (
            <>
              <span aria-hidden="true" className={sprinkles({ display: "flex", alignItems: "center" })}>Meeting length</span>
              <Select name="minutes" label="Meeting length" hideLabel size="small" value={String(duration.minutes)}
                onChange={e => setMinutes(Number(e.target.value))}
                options={offer.durations.map(d => ({ value: String(d.minutes), label: durationLabel(d.minutes) }))} />
            </>
          )}
          <button type="button" className={button({ variant: "quiet" })} disabled={loading} onClick={() => load(offer?.selected)}>
            {loading ? "Checking…" : "Refresh"}
          </button>
        </Cluster>
      </Cluster>
      {!loading && result && "message" in result && <p role="status">{result.message}</p>}
      {!loading && offer && duration && (
        <>
          <p className={textSize.sm}>{offer.timezone} · Minimum notice: {offer.minNoticeDays}d · Up to {offer.maxDaysAhead}d ahead</p>
          {offer.blocked ? <p>Calendar coverage is out of date or incomplete. Your times are hidden until it’s up to date.</p>
            : !days.size ? <p>No openings for this meeting length in the booking window.</p>
            : Array.from(days, ([day, times]) => (
              <Stack key={day} gap={2}>
                <strong>{day}</strong>
                <Cluster>
                  {times.map(time => <Chip key={time}>{time}</Chip>)}
                </Cluster>
              </Stack>
            ))}
          {duration.more && <p className={textSize.sm}>Showing your next {duration.starts.length} openings.</p>}
        </>
      )}
    </Stack>
  );
}

const AVAILABILITY_TABS = [
  { key: "office-hours", label: "Office Hours", to: "?availability=office-hours#availability" },
  { key: "calendars", label: "Calendars", to: "?availability=calendars#availability" },
  { key: "preview", label: "My Available Hours", to: "?availability=preview#availability" },
];

const PROFILE_SECTIONS = [
  { id: "basic", label: "Basic" },
  { id: "availability", label: "Availability" },
  { id: "payments", label: "Payments" },
  { id: "relationships", label: "Relationships" },
  { id: "security", label: "Security" },
  { id: "waivers", label: "Waivers" },
] as const;

export default function Profile() {
  const {
    user,
    waivers,
    relatedHumans,
    passkeys,
    apiTokens: allApiTokens,
    inviteExpired,
    revokedRelationships,
    organizationName,
    availabilityTimezone,
    availabilityRows,
    canManageAvailability,
    availabilityTab,
    calendars,
    syncEnabled,
    pollingEnabled,
    canConnectHey,
    heyResult,
    heyNeedsRevocation,
    billing,
    plans,
    planLevels,
  } = useLoaderData<typeof loader>();
  // Payments shows only for a Client with a plan or a bill.
  const hasPayments = billing.length > 0 || plans.length > 0;
  const sections = PROFILE_SECTIONS.filter((s) =>
    (s.id !== "payments" || hasPayments) && (s.id !== "availability" || canManageAvailability));
  const actionData = useActionData<typeof action>();
  const { revalidate } = useRevalidator();

  // Personal access tokens (minted from the section below) and CLI login
  // sessions (`nopal login`) are the same underlying `api_tokens` rows —
  // split apart here purely by the name suffix each minting path already
  // gives its own tokens (see `createPersonalAccessToken`/`cli-login.tsx`),
  // so they render as two separate, clearly-labeled lists instead of one
  // ambiguous mixed one.
  const personalAccessTokens = allApiTokens.filter((t) =>
    t.name.endsWith("(personal access token)"),
  );
  const cliSessionTokens = allApiTokens.filter(
    (t) => !t.name.endsWith("(personal access token)"),
  );

  // The list: active relationships, then revoked ones under their own
  // heading. Adding or inviting someone happens on a project's page in the
  // Maker (ADR-026); here you see who you're related to.
  const activeRelatedHumans = relatedHumans.filter((human) => !revokedRelationships[human._id]);
  const revokedRelatedHumans = relatedHumans.filter((human) => revokedRelationships[human._id]);

  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);

  const [cliInstallCopied, setCliInstallCopied] = useState(false);
  async function handleCopyCliInstallCommand() {
    try {
      await navigator.clipboard.writeText(NOPAL_CLI_INSTALL_COMMAND);
      setCliInstallCopied(true);
      setTimeout(() => setCliInstallCopied(false), 2000);
    } catch {
      // Clipboard API can be unavailable (older browser, non-secure context) —
      // the input itself is still readonly + auto-selecting on focus/click, so
      // manual copy always works as a fallback.
    }
  }

  const [newTokenCopied, setNewTokenCopied] = useState(false);
  async function handleCopyNewToken(token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setNewTokenCopied(true);
      setTimeout(() => setNewTokenCopied(false), 2000);
    } catch {
      // Same fallback reasoning as handleCopyCliInstallCommand above — the
      // token field itself is readonly + auto-selecting.
    }
  }

  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [switchEmailInput, setSwitchEmailInput] = useState("");
  const [knownAccounts, setKnownAccounts] = useState<KnownAccount[]>([]);

  // ── Admin/Super "login as user" ──────────────────────────────────────────
  // Lives as a per-row "..." menu on each RelationshipCard below (Admins and
  // Supers already see *every* human there via `getRelatedHumans`), rather
  // than a separate search UI — the Relationships section's own list and
  // email filter double as the account picker.
  const isManager = isAdminOrSuper(user);
  // One project, one word (Austin, 2026-09-29): the nav already knows.
  const home = useHome();

  async function impersonate(target: Human): Promise<void> {
    const res = await fetch("/api/admin/impersonate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ humanId: target._id }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error ?? "Could not log in as that account.");
    }
    // So this account shows up as a one-click option in "Switch account"
    // next time — tagged as impersonation so it switches back via this
    // same endpoint rather than a passkey prompt.
    rememberAccount({
      email: target.email,
      name: target.name,
      via: "impersonation",
    });
    window.location.href = "/";
  }

  // Remember the current account on this device so it shows up as a quick
  // "switch account" option from other accounts later on.
  useEffect(() => {
    rememberAccount({ email: user.email, name: user.name });
    setKnownAccounts(getKnownAccounts());
  }, [user.email, user.name]);

  function closeSwitchModal() {
    setSwitchModalOpen(false);
    setSwitchError(null);
    setSwitchEmailInput("");
  }

  function handleForgetAccount(email: string) {
    forgetAccount(email);
    setKnownAccounts(getKnownAccounts());
  }

  async function handleSwitchAccount(
    targetEmail: string,
    via?: KnownAccount["via"],
  ) {
    const email = targetEmail.trim();
    if (!email) return;

    setSwitchError(null);
    setSwitchBusy(true);
    try {
      // Accounts reached via "Login as user" never had a passkey handed to
      // this admin — switching back to them re-runs the impersonation
      // endpoint instead of a WebAuthn prompt. The server independently
      // re-checks that *this* session is still Admin/Super, so a stale or
      // tampered `via` tag can't grant anything on its own.
      if (via === "impersonation") {
        const res = await fetch("/api/admin/impersonate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json.error ?? "Could not log in as that account.");
        }
        window.location.href = "/";
        return;
      }

      const optionsRes = await fetch("/api/passkeys/login-options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const options = await optionsRes.json();
      if (!optionsRes.ok) {
        throw new Error(options.error ?? "Failed to start passkey login.");
      }

      const authResponse = await startAuthentication({ optionsJSON: options });

      const verifyRes = await fetch("/api/passkeys/login-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: authResponse }),
      });
      const verifyData = await verifyRes.json();
      if (verifyData.suspended) {
        window.location.href = "/login-error";
        return;
      }
      if (!verifyRes.ok || !verifyData.verified) {
        throw new Error(verifyData.error ?? "Could not verify passkey.");
      }

      // Full reload so every part of the app picks up the new session's user.
      window.location.href = "/";
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        // User cancelled the browser's passkey prompt — not a real error.
        return;
      }
      setSwitchError(
        err instanceof Error
          ? err.message
          : "Something went wrong switching accounts.",
      );
    } finally {
      setSwitchBusy(false);
    }
  }

  async function handleCreatePasskey() {
    setPasskeyError(null);
    setPasskeyBusy(true);
    try {
      const optionsRes = await fetch("/api/passkeys/register-options", {
        method: "POST",
      });
      const options = await optionsRes.json();
      if (!optionsRes.ok) {
        throw new Error(
          options.error ?? "Failed to start passkey registration.",
        );
      }

      const registrationResponse = await startRegistration({
        optionsJSON: options,
      });

      const name =
        window.prompt(
          'Name this passkey (e.g. "MacBook" or "iPhone")',
          "Passkey",
        ) || "Passkey";

      const verifyRes = await fetch("/api/passkeys/register-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response: registrationResponse, name }),
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.verified) {
        throw new Error(verifyData.error ?? "Could not verify passkey.");
      }

      revalidate();
    } catch (err) {
      if (err instanceof Error && err.name === "NotAllowedError") {
        // User cancelled the browser's passkey prompt — not a real error.
        return;
      }
      setPasskeyError(
        err instanceof Error
          ? err.message
          : "Something went wrong creating your passkey.",
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  const passkeyDeleteResult =
    actionData?.intent === "delete-passkey" ? actionData : undefined;
  const apiTokenRevokeResult =
    actionData?.intent === "revoke-api-token" ? actionData : undefined;
  const apiTokenGenerateResult =
    actionData?.intent === "generate-api-token" ? actionData : undefined;
  const nameResult =
    actionData?.intent === "update-name" ? actionData : undefined;
  const emailResult =
    actionData &&
    (actionData.intent === "request-email-change" ||
      actionData.intent === "verify-email-change" ||
      actionData.intent === "cancel-email-change" ||
      actionData.intent === "remove-alias")
      ? actionData
      : undefined;

  const displayUser: Human =
    actionData && "human" in actionData && actionData.human
      ? actionData.human
      : user;

  const [editingName, setEditingName] = useState(false);
  const [editingPrimaryEmail, setEditingPrimaryEmail] = useState(false);
  const [addingAlias, setAddingAlias] = useState(false);

  useEffect(() => {
    if (nameResult && "success" in nameResult) setEditingName(false);
  }, [nameResult]);


  const knownOtherAccounts = knownAccounts.filter(
    (account) => account.email.toLowerCase() !== user.email.toLowerCase(),
  );

  const heyError = heyResult && Object.hasOwn(heyConnectionErrors, heyResult)
    ? heyConnectionErrors[heyResult as HeyConnectionError] : null;
  const [disconnectNotice, setDisconnectNotice] = useState("");
  const onCalendarDisconnect = (revoked: boolean) => setDisconnectNotice(revoked ? "HEY disconnected." :
      "Disconnected locally. Revoke Nopal in HEY → Login & Security → Connected Apps to finish.");
  const [activeSection, setActiveSection] =
    useState<(typeof PROFILE_SECTIONS)[number]["id"]>("basic");

  // Scroll-spy: highlight whichever section header is currently nearest the
  // top of the viewport. The shrunk "effective viewport" (via rootMargin)
  // means a section only counts once it's scrolled up near the top, rather
  // than as soon as any sliver of it appears at the bottom.
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveSection(
            visible[0].target.id as (typeof PROFILE_SECTIONS)[number]["id"],
          );
        }
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0 },
    );

    const elements = PROFILE_SECTIONS.map((section) =>
      document.getElementById(section.id),
    ).filter((el): el is HTMLElement => el !== null);
    elements.forEach((el) => observer.observe(el));

    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (heyResult) document.getElementById("availability")?.scrollIntoView();
  }, [heyResult]);

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  return (
    <AppLayout>
      <div
        className="container mx-auto px-4 pt-12 pb-[200px]"
        style={{ maxWidth: "1100px" }}
      >
        <h1 className="font-bold text-2xl mb-1">Personal Profile</h1>
        <p className="text-sm mb-4" style={{ color: "var(--text-subtle)" }}>
          Your name, email and logins.
        </p>

        {/* Switch account / Logout live together in the section nav on md+
            screens; that nav is hidden on small screens so the content can
            use the full width, so they need a fallback here on mobile. */}
        <div className="flex items-center gap-4 mb-6 md:hidden">
          <button
            type="button"
            className={`${link} ${textSize.sm}`}
            onClick={() => setSwitchModalOpen(true)}
          >
            Switch account
          </button>
          <Link to="/logout" className={`${link} ${textSize.sm}`}>
            Logout
          </Link>
        </div>

        <Modal
          open={switchModalOpen}
          onClose={closeSwitchModal}
          title="Switch account"
        >
          <div className="flex flex-col gap-4">
            <div className="text-sm" style={{ color: "var(--text-subtle)" }}>
              You're logged in as <strong>{user.email}</strong>.
            </div>

            {switchError && (
              <div className="red-text text-sm">{switchError}</div>
            )}

            {knownOtherAccounts.length > 0 && (
              <div className="flex flex-col gap-2">
                <div
                  className="text-sm"
                  style={{ color: "var(--text-subtle)" }}
                >
                  Known accounts on this device
                </div>
                {knownOtherAccounts.map((account) => (
                  <div
                    key={account.email}
                    className={`${surfaceBase} p-2 flex items-center justify-between gap-2`}
                  >
                    <button
                      type="button"
                      className="text-left text-sm flex-1"
                      disabled={switchBusy}
                      onClick={() =>
                        handleSwitchAccount(account.email, account.via)
                      }
                    >
                      <div className="font-bold">
                        {account.name}
                        {account.via === "impersonation" && (
                          <span
                            className="font-mono"
                            style={{
                              color: "var(--text-subtle)",
                              fontWeight: 400,
                              marginLeft: "6px",
                            }}
                          >
                            (login as user)
                          </span>
                        )}
                      </div>
                      <div style={{ color: "var(--text-subtle)" }}>
                        {account.email}
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`${link} ${textSize.sm}`}
                      disabled={switchBusy}
                      aria-label={`Remove ${account.email}`}
                      onClick={() => handleForgetAccount(account.email)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                handleSwitchAccount(switchEmailInput);
              }}
            >
              <Input
                label={
                  knownOtherAccounts.length > 0
                    ? "Or switch to a different email"
                    : "Email"
                }
                name="switch-email"
                value={switchEmailInput}
                onChange={(e) => setSwitchEmailInput(e.target.value)}
                placeholder="you@nature.yeah"
                autoFocus={knownOtherAccounts.length === 0}
              />
              <div className="text-right">
                <button
                  className="btn-secondary"
                  type="submit"
                  disabled={switchBusy || !switchEmailInput.trim()}
                >
                  {switchBusy ? "Switching…" : "Continue"}
                </button>
              </div>
            </form>
          </div>
        </Modal>

        {inviteExpired && (
          <div
            className={`${surfaceBase} p-3 text-sm mb-6`}
            style={{ color: "var(--text-subtle)" }}
          >
            That passkey setup link had already expired or been used, so no
            changes were made. You can add a passkey below instead.
          </div>
        )}

        <div className="flex flex-col md:flex-row gap-8 md:items-start">
          <div className="flex-1 min-w-0 flex flex-col gap-10">
            {/* ── Basic ────────────────────────────────────────────────────── */}
            <section id="basic" className="flex flex-col gap-4">
              <h2 className="font-bold text-lg">Basic</h2>

              <div className={`${surfaceBase} p-4 flex flex-col gap-4`}>
                {/* ── Name ─────────────────────────────────────────────── */}
                <div className="flex flex-col gap-2">
                  <label className="purple-text font-bold text-sm">Name</label>
                  {editingName ? (
                    <Form method="post" className="flex items-center gap-2">
                      <input type="hidden" name="intent" value="update-name" />
                      <div className="flex-1">
                        <Input
                          label="Name"
                          hideLabel
                          name="name"
                          defaultValue={displayUser.name}
                          required
                          autoFocus
                        />
                      </div>
                      <button className="btn-secondary" type="submit">
                        Save
                      </button>
                      <button
                        className={link}
                        type="button"
                        onClick={() => setEditingName(false)}
                      >
                        Cancel
                      </button>
                    </Form>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span>{displayUser.name}</span>
                      <button
                        className={`${link} ${textSize.sm}`}
                        type="button"
                        onClick={() => setEditingName(true)}
                      >
                        Edit
                      </button>
                    </div>
                  )}
                  {nameResult && "error" in nameResult && (
                    <div className="red-text text-sm">{nameResult.error}</div>
                  )}
                </div>

                {organizationName && (
                  <>
                    <hr style={{ borderColor: "currentColor", opacity: 0.12 }} />

                    {/* ── Organization (static, not editable here) ───── */}
                    <div className="flex flex-col gap-2">
                      <label className="purple-text font-bold text-sm">
                        {ORG_TERM}
                      </label>
                      <span>{organizationName}</span>
                    </div>
                  </>
                )}

                <hr style={{ borderColor: "currentColor", opacity: 0.12 }} />

                {/* ── Email ────────────────────────────── */}
                {/* ── Email ─────────────────────────────────────────── */}
                <div className="flex flex-col gap-3">
                  <label className="purple-text font-bold text-sm">Email</label>

                  {displayUser.pendingEmail ? (
                    <div className="flex flex-col gap-2">
                      <p
                        className="text-sm"
                        style={{ color: "var(--text-subtle)" }}
                      >
                        We sent a code to{" "}
                        <strong>{displayUser.pendingEmail}</strong>. Enter it
                        below to{" "}
                        {displayUser.pendingEmailType === "primary"
                          ? "make it your primary email"
                          : "add it as a login"}
                        .
                      </p>
                      <Form method="post" className="flex items-center gap-2">
                        <input
                          type="hidden"
                          name="intent"
                          value="verify-email-change"
                        />
                        <div className="flex-1">
                          <Input
                            label="Verification code"
                            hideLabel
                            name="code"
                            required
                            autoFocus
                            placeholder="123456"
                          />
                        </div>
                        <button className="btn-secondary" type="submit">
                          Confirm
                        </button>
                      </Form>
                      <div className="flex items-center gap-4 text-sm">
                        <Form method="post">
                          <input
                            type="hidden"
                            name="intent"
                            value="request-email-change"
                          />
                          <input
                            type="hidden"
                            name="email"
                            value={displayUser.pendingEmail}
                          />
                          <input
                            type="hidden"
                            name="mode"
                            value={displayUser.pendingEmailType}
                          />
                          <button className={link} type="submit">
                            Resend code
                          </button>
                        </Form>
                        <Form method="post">
                          <input
                            type="hidden"
                            name="intent"
                            value="cancel-email-change"
                          />
                          <button className={link} type="submit">
                            Cancel
                          </button>
                        </Form>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span>{displayUser.email}</span>
                        <button
                          className={`${link} ${textSize.sm}`}
                          type="button"
                          onClick={() => setEditingPrimaryEmail((v) => !v)}
                        >
                          Edit
                        </button>
                      </div>
                      {editingPrimaryEmail && (
                        <Form method="post" className="flex items-center gap-2">
                          <input
                            type="hidden"
                            name="intent"
                            value="request-email-change"
                          />
                          <input type="hidden" name="mode" value="primary" />
                          <div className="flex-1">
                            <Input
                              label="New email"
                              hideLabel
                              name="email"
                              required
                              autoFocus
                              placeholder="new@email.com"
                            />
                          </div>
                          <button className="btn-secondary" type="submit">
                            Send code
                          </button>
                          <button
                            className={link}
                            type="button"
                            onClick={() => setEditingPrimaryEmail(false)}
                          >
                            Cancel
                          </button>
                        </Form>
                      )}
                    </>
                  )}

                  {emailResult && "error" in emailResult && (
                    <div className="red-text text-sm">{emailResult.error}</div>
                  )}

                  {!displayUser.pendingEmail &&
                    (displayUser.aliasEmails ?? []).length > 0 && (
                      <div className="flex flex-col gap-2">
                        <div className="text-sm font-bold purple-text">
                          Also signs in with
                        </div>
                        {(displayUser.aliasEmails ?? []).map((aliasEmail) => (
                          <div
                            key={aliasEmail}
                            className={`${surfaceBase} p-2 flex items-center justify-between gap-2 text-sm`}
                          >
                            <span>{aliasEmail}</span>
                            <Form
                              method="post"
                              onSubmit={(e) => {
                                if (
                                  !window.confirm(
                                    `Remove ${aliasEmail}? It will no longer sign in to this account.`,
                                  )
                                ) {
                                  e.preventDefault();
                                }
                              }}
                            >
                              <input
                                type="hidden"
                                name="intent"
                                value="remove-alias"
                              />
                              <input
                                type="hidden"
                                name="aliasEmail"
                                value={aliasEmail}
                              />
                              <button
                                type="submit"
                                className="text-sm font-mono red-text shrink-0"
                                style={{
                                  background: "none",
                                  border: "none",
                                  cursor: "pointer",
                                  padding: 0,
                                }}
                              >
                                Remove
                              </button>
                            </Form>
                          </div>
                        ))}
                      </div>
                    )}

                  {!displayUser.pendingEmail &&
                    (addingAlias ? (
                      <Form method="post" className="flex items-center gap-2">
                        <input
                          type="hidden"
                          name="intent"
                          value="request-email-change"
                        />
                        <input type="hidden" name="mode" value="alias" />
                        <div className="flex-1">
                          <Input
                            label="Alias email"
                            hideLabel
                            name="email"
                            required
                            autoFocus
                            placeholder="alias@email.com"
                          />
                        </div>
                        <button className="btn-secondary" type="submit">
                          Send code
                        </button>
                        <button
                          className={link}
                          type="button"
                          onClick={() => setAddingAlias(false)}
                        >
                          Cancel
                        </button>
                      </Form>
                    ) : (
                      <div>
                        <button
                          className={`${link} ${textSize.sm}`}
                          type="button"
                          onClick={() => setAddingAlias(true)}
                        >
                          + Add alias email
                        </button>
                      </div>
                    ))}
                </div>
              </div>
              {!canManageAvailability && <>
                <span role="status">{disconnectNotice}</span>
                {calendars?.map(calendar => (
                  <CalendarRow key={calendar.id} calendar={calendar} enabled={syncEnabled} timezone={availabilityTimezone}
                    disconnectOnly onDisconnect={onCalendarDisconnect} />
                ))}
              </>}
            </section>

            {canManageAvailability && (
              <section id="availability" className={sprinkles({ display: "flex", flexDirection: "column", gap: 4 })}>
                <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold" })}`}>Availability</h2>
                <CardTabs tabs={AVAILABILITY_TABS} active={availabilityTab} label="Availability">
                  {/* Keep unsaved hours mounted while the Guide checks another tab. */}
                  <div hidden={availabilityTab !== "office-hours"}>
                    <AvailabilityEditor initialTimezone={availabilityTimezone} initialRows={availabilityRows} />
                  </div>
                  {availabilityTab === "calendars" && (
                    <Stack gap={3}>
                      {calendars === null && <p role="alert">Could not load your calendars. Try reloading Profile.</p>}
                      {heyError && !disconnectNotice ? (
                        <Stack role="alert" gap={1} className={sprinkles({ pl: 3, py: 2 })}
                          style={{ color: semanticColors.textDanger, borderLeft: "3px solid currentColor" }}>
                          <strong>Could not connect HEY.</strong>
                          <p className={textSize.sm}>{heyError}</p>
                          {heyNeedsRevocation && <p className={textSize.sm}>{heyConnectionErrors.revoke}</p>}
                          <span className={textSize.sm}>Reference: HEY-{heyResult?.toUpperCase()}</span>
                        </Stack>
                      ) : (
                        <span role="status">{disconnectNotice || heyMessages.get(heyResult ?? "")}</span>
                      )}
                      {!!calendars?.length && syncEnabled && (
                        <p className={textSize.sm}>
                          {pollingEnabled ? `Automatic sync: about every ${CALENDAR_SYNC_MINUTES} minutes` : "Automatic sync is off. Use Sync now to refresh your calendar."}
                        </p>
                      )}
                      {calendars?.map(calendar => (
                        <CalendarRow key={calendar.id} calendar={calendar} enabled={syncEnabled} timezone={availabilityTimezone}
                          onDisconnect={onCalendarDisconnect} />
                      ))}
                      {calendars?.length === 0 && <ConnectHey enabled={canConnectHey} hasTimezone={!!user.timezone} />}
                    </Stack>
                  )}
                  {availabilityTab === "preview" && <AvailabilityPreview />}
                </CardTabs>
              </section>
            )}

            {hasPayments && (
              <section id="payments">
                <ProfilePayments charges={billing} plans={plans} levels={planLevels} />
              </section>
            )}

            {/* ── Relationships ──────────────────────── */}
            <section id="relationships">
              <h2 className="font-bold text-lg mb-1">Relationships</h2>
              <p
                className="text-sm mb-4"
                style={{ color: "var(--text-subtle)" }}
              >
                {isManager ? "Everyone with a Nopal account." : `Other humans on your ${home.plural ? "projects" : "project"}.`}
              </p>

              <div className={`${surfaceBase} flex flex-col`}>
                <div
                  className="collection-well flex flex-col gap-2 overflow-y-auto p-3"
                  style={{ maxHeight: "380px" }}
                  data-relationships
                >
                  {activeRelatedHumans.length === 0 && revokedRelatedHumans.length === 0 ? (
                    <div className={`${surfaceBase} p-3 text-sm`}>
                      Nobody yet.
                    </div>
                  ) : (
                    <>
                      {activeRelatedHumans.map((human) => (
                        <RelationshipCard
                          key={human._id}
                          human={human}
                          viewerId={user._id}
                          viewerRole={user.role}
                          revokedBy={revokedRelationships[human._id]}
                          onImpersonate={isManager ? impersonate : undefined}
                        />
                      ))}

                      {revokedRelatedHumans.length > 0 && (
                        <>
                          <h3 className="font-bold text-sm mt-2">
                            Revoked relationships
                          </h3>
                          {revokedRelatedHumans.map((human) => (
                            <RelationshipCard
                              key={human._id}
                              human={human}
                              viewerId={user._id}
                              viewerRole={user.role}
                              revokedBy={revokedRelationships[human._id]}
                              onImpersonate={
                                isManager ? impersonate : undefined
                              }
                            />
                          ))}
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* ── Security (Passkeys) ─────────────────────────────────── */}
            <section id="security">
              <h2 className="font-bold text-lg mb-1">Security</h2>
              <p
                className="text-sm mb-4"
                style={{ color: "var(--text-subtle)" }}
              >
                Sign in with your fingerprint, face or PIN.
              </p>

              {passkeys.length === 0 ? (
                <div
                  className={`${surfaceBase} p-3 text-sm mb-4`}
                  style={{ color: "var(--text-subtle)" }}
                >
                  No passkeys yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2 mb-4">
                  {passkeys.map((passkey) => (
                    <PasskeyCard key={passkey._id} passkey={passkey} />
                  ))}
                </div>
              )}

              {passkeyError && (
                <div className="red-text text-sm mb-4">{passkeyError}</div>
              )}
              {passkeyDeleteResult && "error" in passkeyDeleteResult && (
                <div className="red-text text-sm mb-4">
                  {passkeyDeleteResult.error}
                </div>
              )}

              <div className="text-right">
                <button
                  className="btn-secondary"
                  type="button"
                  disabled={passkeyBusy}
                  onClick={handleCreatePasskey}
                >
                  {passkeyBusy ? "Creating…" : "+ Create a passkey"}
                </button>
              </div>

              {/* The CLI and the API are for admins and supers (Austin,
                  2026-09-29); the server refuses everyone else a token
                  too (`handleGenerateApiToken`, `cli-login`). */}
              {(isManager || cliSessionTokens.length > 0) && (
                <>
              <h3 className="font-bold mt-6 mb-1">CLI sessions</h3>
              <p
                className="text-sm mb-4"
                style={{ color: "var(--text-subtle)" }}
              >
                Devices signed in with <span className="font-mono">nopal login</span>. They expire after 30
                days.
              </p>

              {isManager && (
              <div className={`${surfaceBase} p-3 text-sm mb-4`}>
                <div className="mb-2">
                  Don't have the CLI yet?{" "}
                  <a
                    href="https://github.com/gwing33/nopal/releases/latest"
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono purple-light-text"
                  >
                    Download nopal cli →
                  </a>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    value={NOPAL_CLI_INSTALL_COMMAND}
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.currentTarget.select()}
                    aria-label="nopal CLI install command"
                    className="font-mono flex-1 min-w-0 code-input"
                    style={{ fontSize: "0.75rem", padding: "6px 8px" }}
                  />
                  <button
                    type="button"
                    onClick={handleCopyCliInstallCommand}
                    className="btn-secondary shrink-0"
                    style={{ padding: "6px 12px", fontSize: "0.75rem" }}
                  >
                    {cliInstallCopied ? "Copied!" : "Copy"}
                  </button>
                </div>
              </div>

              )}
              {cliSessionTokens.length === 0 ? (
                <div
                  className={`${surfaceBase} p-3 text-sm mb-4`}
                  style={{ color: "var(--text-subtle)" }}
                >
                  No CLI sessions yet.
                </div>
              ) : (
                <div className="flex flex-col gap-2 mb-4">
                  {cliSessionTokens.map((token) => (
                    <ApiTokenCard key={token._id} token={token} />
                  ))}
                </div>
              )}

              {apiTokenRevokeResult && "error" in apiTokenRevokeResult && (
                <div className="red-text text-sm mb-4">
                  {apiTokenRevokeResult.error}
                </div>
              )}

                </>
              )}
              {(isManager || personalAccessTokens.length > 0) && (
                <>
              <h3 className="font-bold mt-6 mb-1">Personal access tokens</h3>
              <p
                className="text-sm mb-4"
                style={{ color: "var(--text-subtle)" }}
              >
                For scripts that call the API. They last until you revoke them.
              </p>

              {isManager && (
                <>
              {apiTokenGenerateResult && "token" in apiTokenGenerateResult && (
                <div className={`${surfaceBase} p-3 text-sm mb-4`}>
                  <div className="mb-2 red-text font-bold">
                    Copy this now. It won't be shown again.
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      readOnly
                      value={apiTokenGenerateResult.token}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      aria-label="New personal access token"
                      className="font-mono flex-1 min-w-0 code-input"
                      style={{ fontSize: "0.75rem", padding: "6px 8px" }}
                    />
                    <button
                      type="button"
                      onClick={() => handleCopyNewToken(apiTokenGenerateResult.token)}
                      className="btn-secondary shrink-0"
                      style={{ padding: "6px 12px", fontSize: "0.75rem" }}
                    >
                      {newTokenCopied ? "Copied!" : "Copy"}
                    </button>
                  </div>
                </div>
              )}

              <Form method="post" className="flex items-center gap-2 mb-4">
                <input type="hidden" name="intent" value="generate-api-token" />
                <input
                  type="text"
                  name="name"
                  placeholder='e.g. "Daily-log pull script"'
                  required
                  className="font-mono flex-1 min-w-0 code-input"
                  style={{ fontSize: "0.75rem", padding: "6px 8px" }}
                />
                <button
                  type="submit"
                  className="btn-secondary shrink-0"
                  style={{ padding: "6px 12px", fontSize: "0.75rem" }}
                >
                  + Generate token
                </button>
              </Form>

              {apiTokenGenerateResult && "error" in apiTokenGenerateResult && (
                <div className="red-text text-sm mb-4">
                  {apiTokenGenerateResult.error}
                </div>
              )}

                </>
              )}
              {personalAccessTokens.length > 0 && (
                <div className="flex flex-col gap-2 mb-4">
                  {personalAccessTokens.map((token) => (
                    <ApiTokenCard key={token._id} token={token} />
                  ))}
                </div>
              )}
                </>
              )}
            </section>

            {/* ── Waivers ────────────────────────────────────────── */}
            <section id="waivers">
              <h2 className="font-bold text-lg mb-1">Waivers</h2>
              <p
                className="text-sm mb-4"
                style={{ color: "var(--text-subtle)" }}
              >
                {waivers.length > 0
                  ? "Your signed waiver. You can sign a new one any time."
                  : "No waiver signed yet."}
              </p>

              {waivers.length > 0 && (
                <div className="flex flex-col gap-2 mb-4">
                  {waivers.map((doc) => (
                    <WaiverCard key={doc._id} doc={doc} />
                  ))}
                </div>
              )}

              <Link
                to={`/docs/wc-waiver?name=${encodeURIComponent(
                  displayUser.name,
                )}&email=${encodeURIComponent(displayUser.email)}`}
                className="text-sm font-mono purple-light-text"
              >
                Sign a new waiver →
              </Link>
            </section>
          </div>

          {/* ── Section nav ─────────────────────────────────────────────────
              Hidden below md so the content can use the full width instead
              — Switch account/Logout have a fallback under the title for
              that case. Sticky right-hand column on md+ screens. */}
          <nav
            className="hidden md:flex md:flex-col gap-1 w-40 shrink-0 md:sticky"
            style={{ top: "24px" }}
          >
            {sections.map((section) => (
              <a
                key={section.id}
                href={`#${section.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection(section.id);
                }}
                className="text-sm py-1 whitespace-nowrap"
                style={{
                  textDecoration: "none",
                  fontWeight: activeSection === section.id ? 700 : 400,
                  color:
                    activeSection === section.id
                      ? "var(--purple)"
                      : "var(--text-subtle)",
                }}
              >
                {section.label}
              </a>
            ))}

            <hr
              className="my-2"
              style={{ borderColor: "currentColor", opacity: 0.12 }}
            />

            <button
              type="button"
              className="text-sm py-1 text-left whitespace-nowrap"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "var(--text-subtle)",
              }}
              onClick={() => setSwitchModalOpen(true)}
            >
              Switch account
            </button>
            <Link
              to="/logout"
              className="text-sm py-1 whitespace-nowrap"
              style={{ textDecoration: "none", color: "var(--text-subtle)" }}
            >
              Logout
            </Link>
          </nav>
        </div>
      </div>
    </AppLayout>
  );
}
