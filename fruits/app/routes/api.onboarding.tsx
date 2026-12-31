import { redirect, type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { clientOnboarding, MAX_UPLOAD, onboardingFileUrl, submitOnboarding } from "../data/projectOnboarding.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const params = new URL(request.url).searchParams;
  const user = await getUser(request);
  const context = user && await clientOnboarding(user, params.get("meeting") ?? "");
  const file = params.get("file");
  const url = context && file && await onboardingFileUrl(context, file, params.has("thumb") ? "thumb" : "preview");
  if (!url) return new Response(null, { status: 404 });
  return redirect(url, { headers: { "Cache-Control": "private, no-store" } });
}

// OxEditor needs the saved file id for each upload. Send only that result,
// without reloading the page and overwriting edits made during the request.
export async function action({ request }: ActionFunctionArgs) {
  const url = new URL(request.url);
  if (request.method !== "POST" || request.headers.get("Origin") !== url.origin) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const user = await getUser(request);
  const context = user && await clientOnboarding(user, url.searchParams.get("meeting") ?? "");
  if (!context) return Response.json({ error: "Sign in and check your booking to continue." }, { status: 404 });
  const size = Number(request.headers.get("content-length"));
  if (!size || size > MAX_UPLOAD + 65536) return Response.json({ error: "Choose a file up to 10 MB." }, { status: 413 });
  try {
    const result = await submitOnboarding(context, await request.formData());
    if (typeof result === "string") return Response.json({ error: result }, { status: 400 });
    return Response.json(result ?? { saved: true });
  } catch {
    return Response.json({ error: "Couldn't save your changes. Please try again." }, { status: 500 });
  }
}
