// app/routes/meetings.tsx
// Someone's own upcoming meetings: the ones they booked through a meeting
// scheduler (`schedule.$schedulerId.tsx`), with who each is with and where
// to join (2026-12-07).
//
// It is for anyone signed in, and it is the whole of the app for a
// potential client (`Human.unverifiedSince`: an account made by booking a
// public scheduler, which nobody has vouched for yet). They land here
// when they sign in and are brought back here from anywhere else
// (`potentialClientBox.ts`). So this page stands on its own, without the
// app's navigation: every tab in it leads somewhere they can't go.
//
// Until a meeting starts, they can cancel it here (`cancelMeeting`, which
// emails the Guide) or change its time: that goes to the scheduler's own
// page, where picking another time moves it (`schedule.$schedulerId.tsx`,
// `?change=`) and brings them back here (`?moved=1`) to be told so.
//
// A meeting that was cancelled, by them or by the Guide, stays on the
// page while its time is still ahead and they haven't booked another,
// with a link to the page it was booked from to pick a new time
// (`myMeetings`).
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useFetcher, useLoaderData } from "react-router";
import { displayName } from "robustness-core/data/humanNames";
import { isPotentialClient } from "robustness-core/data/humans.server";
import { getOrganization, organizationOf } from "robustness-core/data/organizations.server";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import { getImpersonationStatus, getUser } from "../modules/auth/auth.server";
import { cancelMeeting, myMeetings, type MyMeeting } from "../data/meetings.server";
import { AuthShell } from "../components/AuthShell";
import { ViewingAsBanner } from "../components/ViewingAsBanner";
import { button } from "stamps/button.css";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

const subtle = { color: semanticColors.textSubtle };
const plain = sprinkles({ m: 0 });
const link = { color: semanticColors.textBrand };

async function signedIn(request: Request) {
  const user = await getUser(request);
  if (!user) throw redirect(`/login?redirectTo=${encodeURIComponent("/meetings")}`);
  return user;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const user = await signedIn(request);
  const [organization, impersonation, mine] = await Promise.all([
    // Theirs: for a potential client, the one whose scheduler they booked.
    organizationOf(user).then(({ organizationId }) => getOrganization(organizationId)),
    getImpersonationStatus(request),
    myMeetings(user).catch((err) => {
      console.error("[meetings] someone's own meetings couldn't be read:", err);
      return null;
    }),
  ]);

  // The whole of what leaves the server.
  return {
    name: displayName(user),
    email: user.email,
    organizationName: organization?.name ?? "Nopal",
    // Everyone else has the rest of the app, and a way back into it.
    potentialClient: isPotentialClient(user),
    // They have just moved a meeting (`schedule.$schedulerId.tsx` sent them back).
    moved: new URL(request.url).searchParams.has("moved"),
    // An admin looking at the app as this person needs the way back out
    // that the app's navigation would have given them.
    viewedBy: impersonation.impersonating ? (impersonation.adminName ?? impersonation.adminEmail ?? "an admin") : null,
    // `null` when they couldn't be read: the page says so, rather than "none".
    meetings: mine ? mine.upcoming : null,
    // The ones that were cancelled and can be booked again.
    cancelled: mine ? mine.cancelled : [],
  };
}

type ActionResult = { ok: true } | { ok: false; error: string };

/** Cancels one of their meetings. Whether it is theirs to cancel is
 * `cancelMeeting`'s to say. */
export async function action({ request }: ActionFunctionArgs): Promise<ActionResult> {
  const user = await signedIn(request);
  const form = await request.formData();
  if (form.get("intent") !== "cancel") return { ok: false, error: "Unknown request." };
  return cancelMeeting(String(form.get("id") ?? ""), user, { origin: new URL(request.url).origin }).catch((err) => {
    console.error("[meetings] cancelling a meeting failed:", err);
    return { ok: false as const, error: "Something went wrong and the meeting wasn't cancelled. Please try again." };
  });
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `Your meetings · ${data.organizationName}` : "Your meetings" }];

/** A place to join: a link when it is one, the words when it isn't. */
function Where({ location }: { location: string }) {
  if (!/^https?:\/\/\S+$/.test(location)) return <>{location}</>;
  return (
    <a href={location} target="_blank" rel="noreferrer" style={{ ...link, textDecoration: "underline" }}>
      {location}
    </a>
  );
}

/** One meeting, with what can still be done about it. */
function MeetingCard({ meeting }: { meeting: MyMeeting }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  return (
    <Surface className={sprinkles({ p: 5 })}>
      <Stack gap={2}>
        <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>{meeting.when}</h2>
        <p className={`${textSize.sm} ${plain}`}>
          {durationLabel(meeting.minutes)} with {meeting.guideName}
          {meeting.projectName && `, about ${meeting.projectName}`}
        </p>
        <p className={`${textSize.sm} ${plain}`} style={{ overflowWrap: "anywhere" }}>
          {meeting.location ? (
            <>
              Where: <Where location={meeting.location} />
            </>
          ) : (
            <span style={subtle}>Where or how to join hasn't been set yet.</span>
          )}
        </p>
        {(meeting.changeHref || meeting.canCancel) && (
          <Cluster gap={4} align="center" className={sprinkles({ mt: 2 })}>
            {meeting.changeHref && (
              <a href={meeting.changeHref} className={button({ variant: "secondary", size: "compact" })} style={{ textDecoration: "none" }}>
                Change time
              </a>
            )}
            {meeting.canCancel && (
              <fetcher.Form
                method="post"
                onSubmit={(e) => {
                  if (!window.confirm(`Cancel your meeting on ${meeting.when}? ${meeting.guideName} will be emailed.`)) e.preventDefault();
                }}
              >
                <input type="hidden" name="intent" value="cancel" />
                <input type="hidden" name="id" value={meeting.id} />
                {/* The page's link colour: `quiet`'s own is 2.7:1 on a card in dark mode. */}
                <button type="submit" className={`${button({ variant: "quiet" })} ${textSize.sm}`} style={link} disabled={pending}>
                  {pending ? "Cancelling…" : "Cancel meeting"}
                </button>
              </fetcher.Form>
            )}
            {error && !pending && (
              <span className={textSize.sm} style={{ color: semanticColors.textDanger }} role="alert">
                {error}
              </span>
            )}
          </Cluster>
        )}
      </Stack>
    </Surface>
  );
}

export default function Meetings() {
  const { name, email, organizationName, potentialClient, moved, viewedBy, meetings, cancelled } = useLoaderData<typeof loader>();


  return (
    <AuthShell maxWidth="720px">
      <Stack gap={6}>
        {viewedBy && <ViewingAsBanner admin={viewedBy} as={name} />}

        <header>
          <p className={`${textSize.xs} ${plain}`} style={subtle}>
            {organizationName}
          </p>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>Your meetings</h1>
        </header>

        {moved && (
          <p className={`${textSize.sm} ${plain}`} role="status">
            <strong>Your meeting has moved.</strong> We've emailed you the details and a calendar file.
          </p>
        )}

        {meetings === null ? (
          <p className={`${textSize.sm} ${plain}`} style={subtle} role="alert">
            Your meetings couldn't be loaded. Reload the page to try again.
          </p>
        ) : meetings.length === 0 ? (
          <Surface className={sprinkles({ p: 5 })}>
            <p className={`${textSize.sm} ${plain}`} style={subtle}>
              You have no meetings coming up.
            </p>
          </Surface>
        ) : (
          meetings.map((meeting) => <MeetingCard key={meeting.id} meeting={meeting} />)
        )}

        {cancelled.map((meeting) => (
          <Surface key={meeting.id} className={sprinkles({ p: 5 })}>
            <Stack gap={2}>
              <span className={textSize.xs} style={subtle}>
                {meeting.byThem ? "You cancelled this meeting" : "This meeting was cancelled"}
              </span>
              <h2 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })}`} style={{ textDecoration: "line-through" }}>
                {meeting.when}
              </h2>
              <p className={`${textSize.sm} ${plain}`}>
                {durationLabel(meeting.minutes)} with {meeting.guideName}
              </p>
              <div className={sprinkles({ mt: 2 })}>
                <a href={meeting.rebookHref} className={button({ variant: "secondary", size: "compact" })} style={{ textDecoration: "none" }}>
                  Pick another time
                </a>
              </div>
            </Stack>
          </Surface>
        ))}

        <Cluster gap={3} align="baseline" className={textSize.xs} style={{ ...subtle, justifyContent: "space-between" }}>
          <span style={{ overflowWrap: "anywhere" }}>Signed in as {email}</span>
          <Cluster gap={3} align="baseline">
            {/* Everyone else has the app, and their profile in it. */}
            <a href={potentialClient ? "/account" : "/"} style={link}>
              {potentialClient ? "Your profile" : "Back to the app"}
            </a>
            <a href="/logout" style={link}>
              Log out
            </a>
          </Cluster>
        </Cluster>
      </Stack>
    </AuthShell>
  );
}
