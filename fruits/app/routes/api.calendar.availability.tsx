import { isCalendarGuide } from "../data/heyIntegration.server";
import { data, type LoaderFunctionArgs } from "react-router";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { availabilityPreview } from "../data/schedulerBooking.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const headers = { "Cache-Control": "private, no-store" };
  const user = await getUser(request);
  if (!user) return data({ message: "Sign in to preview your hours." }, { status: 401, headers });
  if (await isImpersonating(request) || !await isCalendarGuide(user._id)) return data({ message: "Only Guides can preview their own availability." }, { status: 403, headers });
  try {
    const scheduler = new URL(request.url).searchParams.get("scheduler");
    return data(await availabilityPreview(user._id, scheduler), { headers });
  } catch {
    return data({ message: "Could not load your availability. Please try again." }, { status: 503, headers });
  }
}
