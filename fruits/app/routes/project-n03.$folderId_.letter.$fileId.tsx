// app/routes/project-n03.$folderId_.letter.$fileId.tsx
// Where a letter on a `project-n03` project is written. It is the page
// every project's letters are written on (`LetterDesk`), with what this
// kind of project lacks left out (the brief, the outline, the purpose
// line, photos) and two things of its own: the letter's camp, beside where
// it goes, and, on a letter written back, its writer's thoughts on the one
// they were reading.
//
// Who it opens for is `letterWritingFor`'s to say, as on the older page:
// whoever may write this letter, on this project. Anyone else gets the 404
// of a letter that isn't there.
//
// The address carries the place the person left (`carriedPlace`), so the
// way back is the desk, over that place.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { letterHasGoneOut, letterWritingFor } from "robustness-core/data/letterDesk.server";
import { letterTitle, sentCopyOf } from "robustness-core/data/letters.server";
import { loadProjectN03 } from "robustness-core/data/projectN03.server";
import { thoughtsBeside, toWords } from "robustness-core/data/projectN03Letters.server";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { navFor } from "../data/nav.server";
import { carriedPlace, openProjectN03 } from "../data/projectN03Page.server";
import { LetterDesk } from "../components/LetterDesk";
import { letterPublicPath } from "../components/letterPaths";
import { LETTERS_BACK } from "../components/letterWords";
import { LetterCamp } from "../components/project-n03/LetterCamp";
import { ThoughtsBeside } from "../components/project-n03/LetterThoughts";
import { withQuery } from "../components/project-n03/backpackTools";
import { projectN03Path } from "../components/projectPaths";

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `O.No · ${data.letter.title}` : "O.No" }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { folder } = await openProjectN03(params.folderId, user._id);
  const writing = await letterWritingFor(folder, params.fileId, user);
  if (!writing) throw data("Not found", { status: 404 });
  const { file, send } = writing;
  const { project: map } = await loadProjectN03(folder);
  return {
    user: { name: user.name ?? null, email: user.email, role: user.role },
    project: { id: folder._id, name: folder.name },
    carry: carriedPlace(map, new URL(request.url).searchParams).query,
    letter: {
      _id: file._id,
      folder_id: file.folder_id ?? null,
      updated_at: file.updated_at ?? null,
      content: file.content ?? "",
      title: letterTitle(file),
      goneOut: letterHasGoneOut(file),
      sent: !!sentCopyOf(file),
      campId: map.camps.find((camp) => camp.id === file.letter_camp_id)?.id ?? null,
    },
    camps: map.camps.map(({ id, title }) => ({ id, title })),
    // The project's own houses by the words its desk uses; any other by
    // its name.
    send: {
      ...send,
      toLabel: toWords(send.toHouse, folder._id) || send.toLabel,
      choices: send.choices.map(({ key, label }) => ({ key, label: toWords(key, folder._id) || label })),
    },
    writer: writing.writer,
    // Nobody looking as someone is handed what that person thinks.
    thoughts: (await isImpersonating(request)) ? null : await thoughtsBeside(file._id, user._id),
    ...(await navFor(user._id)),
  };
}

export default function ProjectLetter() {
  const { project, carry, letter, camps, send, writer, thoughts } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const base = projectN03Path(project.id);
  // The project's name goes to the place left, and the desk over it.
  const place = carry.replace(/&?of=[^&]*/, "");
  return (
    <LetterDesk
      place={{
        title: project.name,
        href: withQuery(base, place),
        deskHref: withQuery(base, carry, "tool=letters"),
        projectFolderId: null,
        camps: {
          deskName: LETTERS_BACK,
          seeHref: withQuery(letterPublicPath(letter._id), `desk=${project.id}`, carry),
          papers: thoughts ? (slipsInto) => <ThoughtsBeside thoughts={thoughts} slipsInto={slipsInto} /> : undefined,
          camp: <LetterCamp key={`${letter._id}-${letter.campId}`} fileId={letter._id} campId={letter.campId} camps={camps} sent={letter.sent} />,
        },
      }}
      letter={letter}
      brief={null}
      send={send}
      writer={writer}
      onSent={() => revalidator.revalidate()}
      onDeleted={(desk) => navigate(desk)}
    />
  );
}
