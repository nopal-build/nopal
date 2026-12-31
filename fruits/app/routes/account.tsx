// app/routes/account.tsx
// A potential client's profile (2026-12-07): their name, the address they
// sign in with, their passkeys, and the way out. A potential client is an
// account made by booking a public meeting scheduler, which nobody has
// vouched for yet (`Human.unverifiedSince`); this and their onboarding page
// (`onboarding.tsx`) are the whole of the app for them
// (`potentialClientBox.ts`).
//
// It is a page of its own rather than the Profile page (`profile.tsx`)
// cut down. That page lists every admin, changes an account's email, and
// carries a dozen other things each of which would have to be closed to
// them one at a time; this one starts with nothing and has only what is
// written here. Everyone else is sent to the real Profile.
//
// What isn't here, on purpose: changing the email. It sends mail to any
// address typed and says whether an address has an account.
//
// An admin looking at the app as them ("Login as user") can read this
// page, and it offers them nothing to change: a passkey added that way
// would be the admin's own way into someone else's account. (The two
// passkey calls themselves don't ask who is really signed in, here or on
// the Profile page; this page only doesn't offer them.)
import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useFetcher, useLoaderData, useRevalidator } from "react-router";
import { startRegistration } from "@simplewebauthn/browser";
import { displayName } from "robustness-core/data/humanNames";
import { isPotentialClient, updateHumanName } from "robustness-core/data/humans.server";
import { getOrganization, organizationOf } from "robustness-core/data/organizations.server";
import { deletePasskey, getPasskeyById, getPasskeysByHuman } from "robustness-core/data/passkeys.server";
import { getImpersonationStatus, getUser } from "../modules/auth/auth.server";
import { AuthShell } from "../components/AuthShell";
import { ViewingAsBanner } from "../components/ViewingAsBanner";
import { button } from "stamps/button.css";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

const subtle = { color: semanticColors.textSubtle };
const plain = sprinkles({ m: 0 });
const link = { color: semanticColors.textBrand };
const heading = `${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`;
// The same limit a name has when it is typed on a scheduler's page.
const NAME_MAX = 120;

/** The potential client whose page this is, and the admin viewing as them, if one is. */
async function potentialClient(request: Request) {
  const user = await getUser(request);
  if (!user) throw redirect(`/login?redirectTo=${encodeURIComponent("/account")}`);
  if (!isPotentialClient(user)) throw redirect("/profile");
  const impersonation = await getImpersonationStatus(request);
  return { user, viewedBy: impersonation.impersonating ? (impersonation.adminName ?? impersonation.adminEmail ?? "An admin") : null };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { user, viewedBy } = await potentialClient(request);
  const [organization, passkeys] = await Promise.all([
    // The one whose scheduler they booked their way in through.
    organizationOf(user).then(({ organizationId }) => getOrganization(organizationId)),
    getPasskeysByHuman(user._id),
  ]);

  // The whole of what leaves the server: of a passkey, its name and age, never its key.
  return {
    name: displayName(user),
    email: user.email,
    emailVerified: !!user.emailVerifiedAt,
    organizationName: organization?.name ?? "Nopal",
    viewedBy,
    passkeys: passkeys.map((p) => ({
      id: p._id,
      name: p.name,
      added: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" }).format(new Date(p.createdAt)),
    })),
  };
}

type ActionResult = { ok: true; intent: string } | { ok: false; intent: string; error: string };

export async function action({ request }: ActionFunctionArgs): Promise<ActionResult> {
  const { user, viewedBy } = await potentialClient(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (viewedBy) return { ok: false, intent, error: "You are viewing this account, so nothing on it can be changed from here." };

  if (intent === "update-name") {
    const name = String(form.get("name") ?? "").trim();
    if (!name) return { ok: false, intent, error: "Add your name." };
    if (name.length > NAME_MAX) return { ok: false, intent, error: `Your name has to be ${NAME_MAX} characters or fewer.` };
    // Every request reads the account afresh (`getUser`), so the session needs no rewriting.
    return (await updateHumanName(user._id, name)) ? { ok: true, intent } : { ok: false, intent, error: "Your name wasn't saved. Please try again." };
  }

  if (intent === "delete-passkey") {
    const passkey = await getPasskeyById(String(form.get("passkeyId") ?? ""));
    if (!passkey || passkey.humanId !== user._id) return { ok: false, intent, error: "That passkey isn't on your account." };
    await deletePasskey(passkey._id);
    return { ok: true, intent };
  }

  return { ok: false, intent, error: "Unknown request." };
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `Your profile · ${data.organizationName}` : "Your profile" }];

function NameForm({ name, locked }: { name: string; locked: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const [value, setValue] = useState(name);
  const result = fetcher.data?.intent === "update-name" ? fetcher.data : null;
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="intent" value="update-name" />
      <Cluster gap={3} align="flex-end">
        <div style={{ flex: "1 1 14rem" }}>
          <Input label="Your name" name="name" value={value} onChange={(e) => setValue(e.target.value)} required />
        </div>
        <button type="submit" className={button({ variant: "secondary" })} disabled={locked || pending || value.trim() === name || !value.trim()}>
          {pending ? "Saving…" : "Save name"}
        </button>
      </Cluster>
      {result && !pending && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0, mt: 2 })}`} style={result.ok ? subtle : { color: semanticColors.textDanger }} role={result.ok ? "status" : "alert"}>
          {result.ok ? "Saved." : result.error}
        </p>
      )}
    </fetcher.Form>
  );
}

function PasskeyRow({ passkey, locked }: { passkey: { id: string; name: string; added: string }; locked: boolean }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  return (
    <Stack gap={1}>
      <Cluster gap={3} align="baseline" wrap={false} style={{ justifyContent: "space-between" }}>
        <span className={textSize.sm} style={{ minWidth: 0, overflowWrap: "anywhere" }}>
          <strong>{passkey.name}</strong> <span style={subtle}>added {passkey.added}</span>
        </span>
        {!locked && (
          <fetcher.Form
            method="post"
            onSubmit={(e) => {
              if (!window.confirm(`Remove "${passkey.name}"? You'll need another way to sign in from that device.`)) e.preventDefault();
            }}
          >
            <input type="hidden" name="intent" value="delete-passkey" />
            <input type="hidden" name="passkeyId" value={passkey.id} />
            {/* The page's link colour: `quiet`'s own is 2.7:1 on a card in dark mode. */}
            <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.xs}`} style={link} disabled={pending}>
              {pending ? "Removing…" : "Remove"}
            </button>
          </fetcher.Form>
        )}
      </Cluster>
      {error && !pending && (
        <span className={textSize.xs} style={{ color: semanticColors.textDanger }} role="alert">
          {error}
        </span>
      )}
    </Stack>
  );
}

export default function Account() {
  const { name, email, emailVerified, organizationName, viewedBy, passkeys } = useLoaderData<typeof loader>();
  const { revalidate } = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const locked = !!viewedBy;

  // The same ceremony as the Profile page's "Create a passkey" (`profile.tsx`).
  const createPasskey = async () => {
    setPasskeyError(null);
    setBusy(true);
    try {
      const optionsRes = await fetch("/api/passkeys/register-options", { method: "POST" });
      const options = await optionsRes.json();
      if (!optionsRes.ok) throw new Error(options.error ?? "Failed to start passkey registration.");
      const response = await startRegistration({ optionsJSON: options });
      const passkeyName = window.prompt('Name this passkey (e.g. "MacBook" or "iPhone")', "Passkey") || "Passkey";
      const verifyRes = await fetch("/api/passkeys/register-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ response, name: passkeyName }),
      });
      const verified = await verifyRes.json();
      if (!verifyRes.ok || !verified.verified) throw new Error(verified.error ?? "Could not verify passkey.");
      revalidate();
    } catch (err) {
      // Closing the browser's own passkey prompt isn't an error.
      if (err instanceof Error && err.name === "NotAllowedError") return;
      setPasskeyError(err instanceof Error ? err.message : "Something went wrong creating your passkey.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell maxWidth="720px">
      <Stack gap={6}>
        {viewedBy && <ViewingAsBanner admin={viewedBy} as={name} />}

        <header>
          <p className={`${textSize.xs} ${plain}`} style={subtle}>
            {organizationName}
          </p>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Your profile</h1>
        </header>

        <Surface className={sprinkles({ p: 5 })}>
          <Stack gap={4}>
            <NameForm name={name} locked={locked} />
            <Stack gap={1}>
              <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })}`}>Your email</span>
              <span className={textSize.sm} style={{ overflowWrap: "anywhere" }}>
                {email}
              </span>
              <span className={textSize.xs} style={subtle}>
                {emailVerified ? "Confirmed. " : ""}This is where you sign in and where we write to you about your meetings.
              </span>
            </Stack>
          </Stack>
        </Surface>

        <Surface className={sprinkles({ p: 5 })}>
          <Stack gap={3}>
            <h2 className={heading}>Passkeys</h2>
            <p className={`${textSize.sm} ${plain}`} style={subtle}>
              A passkey signs you in from this device without waiting for an emailed code. The emailed code always still works.
            </p>
            {passkeys.length === 0 ? (
              <p className={`${textSize.sm} ${plain}`} style={subtle}>
                None yet.
              </p>
            ) : (
              passkeys.map((passkey) => <PasskeyRow key={passkey.id} passkey={passkey} locked={locked} />)
            )}
            {!locked && (
              <Cluster gap={3} align="center">
                <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={createPasskey} disabled={busy}>
                  {busy ? "Waiting for your device…" : "Create a passkey"}
                </button>
                {passkeyError && (
                  <span className={textSize.sm} style={{ color: semanticColors.textDanger }} role="alert">
                    {passkeyError}
                  </span>
                )}
              </Cluster>
            )}
          </Stack>
        </Surface>

        <Cluster gap={3} align="baseline" className={textSize.xs} style={{ ...subtle, justifyContent: "space-between" }}>
          <a href="/onboarding" style={link}>
            Back to onboarding
          </a>
          <a href="/logout" style={link}>
            Log out
          </a>
        </Cluster>
      </Stack>
    </AuthShell>
  );
}
