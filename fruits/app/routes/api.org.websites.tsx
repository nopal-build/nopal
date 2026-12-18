import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { isStaff } from "robustness-core/data/humans.server";
import { organizationOf } from "robustness-core/data/organizations.server";
import { createOrganizationWebsite } from "robustness-core/data/website.server";

/**
 * POST /api/org/websites   { name }
 *
 * Starts a `website` project for the viewer's own Organization, from the
 * Org page's Websites section. Reaches the same people the Org page does
 * (staff, or a Guide of that Organization); `createOrganizationWebsite`
 * then holds it to the website type's own rule (only a Super creates one).
 * Answers with the new folder's id so the page can open it in the Vault.
 */
export async function action({ request }: ActionFunctionArgs) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const { organizationId, role } = await organizationOf(user);
  if (!isStaff(user) && role !== "Guide") return Response.json({ error: "Only a Guide of this Organization can do that." }, { status: 403 });

  const form = await request.formData();
  const name = typeof form.get("name") === "string" ? String(form.get("name")) : "";
  const made = await createOrganizationWebsite(user, organizationId, name);
  if (!made.ok) return Response.json({ error: made.error }, { status: 400 });
  return Response.json({ folderId: made.folder._id }, { status: 201 });
}
