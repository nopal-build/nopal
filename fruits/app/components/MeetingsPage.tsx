import type { ReactNode } from "react";
import { useFetcher } from "react-router";
import { durationLabel } from "robustness-core/data/schedulerSlots";
import type { MyMeeting } from "../data/meetings.server";
import type { loadMeetingPage } from "../data/meetingPage.server";
import type { action } from "../routes/meetings";
import { AuthShell } from "./AuthShell";
import { ViewingAsBanner } from "./ViewingAsBanner";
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

const isJoinLink = (location: string) => /^https?:\/\/\S+$/.test(location);

/** A place to join: a link when it is one, the words when it isn't. */
function Where({ location, compact }: { location: string; compact: boolean }) {
  if (!isJoinLink(location)) return <>{location}</>;
  return (
    <a href={location} target="_blank" rel="noreferrer" style={{ ...link, textDecoration: "underline" }}>
      {compact ? "Join meeting" : location}
    </a>
  );
}

export type ReviewMeeting = Pick<MyMeeting, "id" | "when" | "minutes" | "location" | "canCancel"> & {
  startsAt: string;
  clientName: string | null;
};

/** One meeting, with what can still be done about it. */
export function MeetingCard({ meeting }: { meeting: MyMeeting | ReviewMeeting }) {
  const fetcher = useFetcher<typeof action>();
  const pending = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  const review = "startsAt" in meeting;
  const compact = review || meeting.canResumeOnboarding;
  const changeHref = review ? null : meeting.changeHref;
  const participant = review ? meeting.clientName : meeting.guideName;
  const joinHref = review && meeting.location && isJoinLink(meeting.location) ? meeting.location : null;
  const controls = (joinHref || changeHref || meeting.canCancel) && (
    <Cluster gap={compact ? 2 : 4} align="center" className={compact ? undefined : sprinkles({ mt: 2 })}>
      {joinHref && (
        <a href={joinHref} target="_blank" rel="noreferrer" className={button({ variant: "secondary", size: "compact" })} style={{ textDecoration: "none" }}>
          Join meeting
        </a>
      )}
      {changeHref && (
        <a href={changeHref} className={button({ variant: "secondary", size: "compact" })} style={{ textDecoration: "none" }}>
          Change time
        </a>
      )}
      {meeting.canCancel && (
        <fetcher.Form
          action="/meetings"
          method="post"
          onSubmit={(e) => {
            const message = review
              ? `Cancel the meeting on ${meeting.when}? This closes the client's access to onboarding.`
              : `Cancel your meeting on ${meeting.when}? ${meeting.guideName} will be emailed.`;
            if (!window.confirm(message)) e.preventDefault();
          }}
        >
          <input type="hidden" name="intent" value="cancel" />
          <input type="hidden" name="id" value={meeting.id} />
          {/* The page's link colour: `quiet`'s own is 2.7:1 on a card in dark mode. */}
          <button type="submit" className={`${button({ variant: "quiet", size: compact ? "compact" : undefined })} ${textSize.sm}`} style={link} disabled={pending}>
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
  );

  if (compact) {
    return (
      <Surface className={sprinkles({ px: 4, py: 3 })}>
        <Cluster gap={2} className={sprinkles({ justifyContent: "space-between" })}>
          <Stack gap={1} className={textSize.sm} style={{ flex: "1 1 18rem", overflowWrap: "anywhere" }}>
            <h2 className={`${textSize.sm} ${sprinkles({ fontWeight: "bold", m: 0 })}`}>
              {review ? <time dateTime={meeting.startsAt} style={{ display: "block", textWrap: "balance" }}>{meeting.when}</time> : meeting.when}
            </h2>
            <span style={subtle}>
              {durationLabel(meeting.minutes)}{participant && ` with ${participant}`}
              {meeting.location && !joinHref && <> · <Where location={meeting.location} compact /></>}
            </span>
          </Stack>
          {controls}
        </Cluster>
      </Surface>
    );
  }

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
              Where: <Where location={meeting.location} compact={false} />
            </>
          ) : (
            <span style={subtle}>Where or how to join hasn't been set yet.</span>
          )}
        </p>
        {controls}
      </Stack>
    </Surface>
  );
}

type PageData = Awaited<ReturnType<typeof loadMeetingPage>>;
export type PageMeeting = NonNullable<PageData["meetings"]>[number];

export function MeetingsPage({ page, project }: { page: PageData; project?: (meeting: PageMeeting) => ReactNode }) {
  const { name, email, organizationName, potentialClient, moved, viewedBy, meetings, cancelled } = page;
  const only = meetings?.length === 1 ? meetings[0] : null;
  const title = only?.canStartOnboarding ? "Set up your project"
    : only?.intake ? only.intake.name
    : meetings?.some(m => m.canStartOnboarding || m.canResumeOnboarding) ? "Your meetings and projects"
    : "Your meetings";

  return (
    <AuthShell maxWidth="720px">
      <Stack gap={6}>
        {viewedBy && <ViewingAsBanner admin={viewedBy} as={name} />}

        <header>
          <p className={`${textSize.xs} ${plain}`} style={subtle}>
            {organizationName}
          </p>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold", m: 0 })}`} style={{ overflowWrap: "anywhere" }}>{title}</h1>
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
        ) : meetings.length === 0 && !cancelled.length ? (
          <Surface className={sprinkles({ p: 5 })}>
            <p className={`${textSize.sm} ${plain}`} style={subtle}>
              You have no meetings coming up.
            </p>
          </Surface>
        ) : (
          meetings.map((meeting) => (
            <Stack gap={4} key={meeting.id}>
              {!only && meeting.intake && (
                <h2 className={`${textSize.lg} ${plain}`} style={{ overflowWrap: "anywhere" }}>{meeting.intake.name}</h2>
              )}
              <MeetingCard meeting={meeting} />
              {project?.(meeting)}
            </Stack>
          ))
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

        <Cluster
          gap={3}
          align="baseline"
          className={potentialClient ? `${textSize.xs} onboarding-footer` : textSize.xs}
          style={{ ...subtle, justifyContent: "space-between" }}
        >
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
