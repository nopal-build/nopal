// app/routes/org_.letter.$fileId.tsx
// The Organization's desk with one letter on it (2026-12-14): the same
// writing page a project's letter has (`LetterDesk`), for a letter that
// lives with the viewer's own Organization (`letterPlace`). Its way back
// is the Org page, where the Organization's Letters section is. `_` after
// `org` keeps it outside the Org page's own route.
//
// Who it opens for is `letterWritingFor`'s to say: the Guide who started
// the letter (`mayWriteOrgLetter`), the letter in this Organization.
// Anyone else gets the 404 of a letter that isn't there.
//
// The pile holds the brief (written from what the Organization holds,
// `orgBrief.server.ts`) and Photos; no talk-through and no outline, which
// land on a project's record.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { navFor } from "../data/nav.server";
import { letterHasGoneOut, letterWritingFor } from "robustness-core/data/letterDesk.server";
import { letterTitle } from "robustness-core/data/letters.server";
import { getOrganization, organizationOf } from "robustness-core/data/organizations.server";
import { LetterDesk } from "../components/LetterDesk";
import { ORG_DESK_PATH } from "../components/letterPaths";
import { ORG_TERM } from "../data/orgBranding";

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `O.No · ${data.letter.title}` : "O.No" }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { organizationId } = await organizationOf(user);
  // The gate, before anything of the letter is read for the page.
  const writing = await letterWritingFor({ orgId: organizationId }, params.fileId, user);
  if (!writing) throw new Response("Not found", { status: 404 });
  const { file } = writing;
  const organization = await getOrganization(organizationId);
  return {
    // `AppLayout` reads the viewer from the nearest loader that has one.
    user,
    orgTitle: `${organization?.name ?? ""} ${ORG_TERM}`.trim(),
    letter: {
      _id: file._id,
      folder_id: file.folder_id ?? null,
      updated_at: file.updated_at ?? null,
      content: file.content ?? "",
      purpose: file.purpose ?? null,
      shared_at: file.shared_at ?? null,
      title: letterTitle(file),
      goneOut: letterHasGoneOut(file),
    },
    brief: writing.brief,
    send: writing.send,
    writer: writing.writer,
    ...(await navFor(user._id)),
  };
}

export default function OrgLetterDeskRoute() {
  const { orgTitle, letter, brief, send, writer } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  return (
    <LetterDesk
      place={{ title: orgTitle, href: ORG_DESK_PATH, deskHref: ORG_DESK_PATH, projectFolderId: null, withTalk: false }}
      letter={letter}
      brief={brief}
      send={send}
      writer={writer}
      onSent={() => revalidator.revalidate()}
      onDeleted={(desk) => navigate(desk)}
    />
  );
}
