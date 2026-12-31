// Regular accounts manage meetings here. Potential clients use /onboarding.
// Both pages submit meeting changes to the same action.
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useLoaderData } from "react-router";
import { isPotentialClient } from "robustness-core/data/humans.server";
import { getUser } from "../modules/auth/auth.server";
import { cancelMeeting } from "../data/meetings.server";
import { loadMeetingPage } from "../data/meetingPage.server";
import { startOnboarding } from "../data/projectOnboarding.server";
import { MeetingsPage } from "../components/MeetingsPage";

export function loader({ request }: LoaderFunctionArgs) {
  return loadMeetingPage(request, "/meetings");
}

type ActionResult = { ok: true } | { ok: false; error: string };

/** Cancels one of their meetings. Whether it is theirs to cancel is
 * `cancelMeeting`'s to say. */
export async function action({ request }: ActionFunctionArgs): Promise<ActionResult> {
  const user = await getUser(request);
  if (!user) throw redirect("/login?redirectTo=/meetings");
  const form = await request.formData();
  if (form.get("intent") === "start-onboarding" && isPotentialClient(user)) {
    if (request.method !== "POST" || request.headers.get("Origin") !== new URL(request.url).origin) {
      return { ok: false, error: "Please reload the page and try again." };
    }
    const id = String(form.get("id") ?? "");
    const error = await startOnboarding(user, id, String(form.get("name") ?? ""));
    if (error) return { ok: false, error };
    throw redirect(`/onboarding?meeting=${encodeURIComponent(id)}`);
  }
  if (form.get("intent") !== "cancel") return { ok: false, error: "Unknown request." };
  const result = await cancelMeeting(String(form.get("id") ?? ""), user, { origin: new URL(request.url).origin }).catch((err) => {
    console.error("[meetings] cancelling a meeting failed:", err);
    return { ok: false as const, error: "Something went wrong and the meeting wasn't cancelled. Please try again." };
  });
  if (result.ok && isPotentialClient(user)) throw redirect("/onboarding");
  return result;
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `Your meetings · ${data.organizationName}` : "Your meetings" }];

export default function Meetings() {
  return <MeetingsPage page={useLoaderData<typeof loader>()} />;
}
