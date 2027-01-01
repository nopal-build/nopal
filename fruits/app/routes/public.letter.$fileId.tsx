// app/routes/public.letter.$fileId.tsx
// A letter as it was sent (`sentCopyOf`). Four doors, in order: the
// link on, anyone with the URL, no login; the worker printing a sent
// letter under a render pass (`letterRenderPass.server.ts`); someone on
// the project (a Client included) logged in, once the letter is sent; the
// letter's writer logged in (`resolveLetterForWriter`), the
// draft as a preview. 404 for anyone else, the same as a file
// that doesn't exist. Rendered the way the website renders a page
// (`WebsitePageContent` + the website directive registry), with no Vault
// chrome: a contractor sees the finished page and nothing else.
//
// Read only by construction: this module exports a loader and meta and
// no action, the renderer gets no `annotations` (no pen) and no
// `interactive`. The loader returns a fixed set of fields
// (`letterPage`); file URLs point at the letter's own routes,
// and `servedFileIds={{}}` makes a `::file{}` directive draw without its
// picture rather than through a login-only URL (as the shared Efforts
// page does). A `::video{fileId="..."}` directive isn't a literal file
// URL `servedFileIds` can intercept (its `<video src>` is built at render
// time, `OxRenderer.tsx`'s `VideoDirectiveStatic`) -- `videoViewUrl`
// points it at the letter's own route instead, and `letterFileIds`
// (`letters.server.ts`) separately allows the id through server-side.
//
// Around the letter (Austin, 2026-11-05; `letterReading.server.ts`): who
// it is from, for every reader; and for someone on the project who is
// shown it, the house it went to. One letter at a time: no thread, no
// quoted text, nothing under the open letter. And no Reply: writing back
// is a new letter started at the desk, never a button here ("that feels
// like an email").
//
// What a reader does get (Austin, 2026-11-06; `LetterReflection`): their
// own talk-through of the letter, one line until they open it, then
// beside the letter on a wide screen. Theirs alone on this page: the
// loader hands over the viewer's own and nobody else's, and none at all
// to a visitor off the project, the worker's render, a preview, or an
// admin looking as someone. Its writes go to their own route
// (`api.letter.$fileId.reflection.tsx`); this module still has no action.
//
// A letter on a `project-n03` project's desk (2027-01-01) is read here
// too, by the same doors, and reads differently for someone with a place
// on that project (`camps`): the way back is that project's desk over the
// place they left, which the address carries (`?desk=`, `carriedPlace`);
// their thoughts are on a sheet beside the letter (`ThoughtsSheet`); and
// the PDF and the source are not offered. Nothing here leads to an older
// project page from one.
//
// Opening this page is what lowers the reader's own mailbox flag for the
// letter, and nothing else does (the mailbox's list doesn't). It is a
// write in a loader, on purpose: there is no action here, and the write
// is the reader's alone. It happens above the doors, since the link-on
// door answers before anyone is asked who they are; never under a render
// pass, for a preview, on a prefetch, or for an admin viewing as someone.
//
// The PDF is this page, printed by the worker (`letterPdf.server.ts`);
// the download links take Stamps' `hideInPrint` so the file carries no
// button to itself, and `oxmarkdown.css` sets the type for paper.
import { useEffect, useRef, useState } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { useLoaderData, useParams, useRevalidator } from "react-router";
import { resolveLetterPage, resolveLetterForWriter, resolveSentLetter, resolveSentLetterForReader, resolveSharedLetter, type FoundLetter, type LetterPage } from "robustness-core/data/letters.server";
import { readLetter, readOrgLetter, type LetterReading } from "robustness-core/data/letterReading.server";
import { houseLabel, parseHouseKey, type HouseKey } from "robustness-core/data/letterHouses";
import { houseNames, organizationGuideIds } from "robustness-core/data/letterHouses.server";
import { readdressChoices } from "robustness-core/data/letterSend.server";
import { LetterReaddress } from "../components/LetterReaddress";
import { requestHasRenderPass } from "robustness-core/data/letterRenderPass.server";
import type { Human } from "robustness-core/data/humans.server";
import { getFolderById } from "robustness-core/data/vault.server";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { AuthShell } from "../components/AuthShell";
import OxRenderer from "../components/OxRenderer";
import { LetterReflection, ReflectionTwirl } from "../components/LetterReflection";
import { deskPath, letterDeskPath, ORG_DESK_PATH, orgLetterDeskPath } from "../components/letterPaths";
import { DESK_BACK, LETTERS_BACK } from "../components/letterWords";
import { ThoughtsJump, ThoughtsSheet } from "../components/project-n03/LetterThoughts";
import { withQuery } from "../components/project-n03/backpackTools";
import { projectN03LetterPath, projectN03Path } from "../components/projectPaths";
import { carriedPlace } from "../data/projectN03Page.server";
import { loadProjectN03 } from "robustness-core/data/projectN03.server";
import { deskProjectOf, thoughtsOn, toWords } from "robustness-core/data/projectN03Letters.server";
import { isProjectN03Folder } from "robustness-core/data/vaultFolderTypes";
import type { VaultFolder } from "robustness-core/data/vault.types";
import { getProjectRole } from "robustness-core/data/projectSharing.server";
import { link } from "stamps/link.css";
import { buildNopalDirectiveRegistry } from "../oxmarkdown/nopalDirectives";
import { WebsitePageContent } from "stamps/WebsitePageContent";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { hideInPrint } from "stamps/print.css";

const NO_READING: LetterReading = { from: null, toHouse: null, reflection: null, writeBackIn: null };

/** The page with what goes around the letter for this reader
 * (`readLetter`). `person` is the signed-in reader when this request is
 * their own opening of the letter, which lowers their flag for it.
 * `asThemself` is the signed-in reader with nobody looking as them: the
 * only reader handed their talk-through of it. */
async function opened(found: FoundLetter, page: LetterPage, viewer: Human | null, person: boolean, asThemself: boolean, asked: URLSearchParams) {
  const desk = viewer ? await deskProjectOf(found, viewer._id) : null;
  if (viewer && desk) {
    const { project, role } = desk;
    const reading = found.project ? await readLetter(found.file, project, viewer, { lowers: person, reflects: false, role }) : await readOrgLetter(found.file, viewer, { lowers: person });
    const carried = await carriedTo(project, asked);
    const mayWrite = asThemself && !!(await resolveLetterForWriter(found.file._id, viewer));
    const fromOrg = !carried && (await onOrgDesk(found, viewer));
    return {
      ...page,
      ...reading,
      toLabel: reading.toHouse ? toWords(reading.toHouse, project._id, await houseNames([reading.toHouse])) || null : null,
      readdress: asThemself ? await readdressFor(found, viewer) : null,
      writeAt: !mayWrite ? null : found.project ? withQuery(projectN03LetterPath(project._id, found.file._id), carried?.query ?? "") : orgLetterDeskPath(found.file._id),
      deskAt: fromOrg ? ORG_DESK_PATH : withQuery(projectN03Path(project._id), carried?.query ?? "", "tool=letters"),
      camps: {
        backName: fromOrg ? DESK_BACK : LETTERS_BACK,
        projectId: project._id,
        campId: carried?.campId ?? null,
        carry: carried?.query ?? "",
        // Only for someone the letter is shown to, whose words will save
        // (`letterForReader`); a public link lets others read it.
        thoughts: asThemself && (await resolveSentLetterForReader(found.file._id, viewer._id)) ? await thoughtsOn(found.file._id, viewer._id) : null,
      } as CampsReading | null,
    };
  }
  // `writeAt` is the writer's own way to the desk: "Keep writing" on a
  // preview, "Edit" on a sent letter (2026-12-15: the author revises from
  // the page they're reading), null for everyone else.
  // `deskAt` is the way back to the desk (Austin, 2026-11-30: "there
  // should always be a clear path back to the desk"), for a reader who
  // has the desk: on the project, with the Letters tab. Nobody arriving
  // by the public link is offered it, and neither is a client whose
  // project is on hold, who keeps the role and has no tabs to go back
  // to. Their place on the project is read once and handed on.
  if (!found.project) {
    // A letter that lives with an Organization (2026-12-14): its desk is
    // the Org page for its Guides; a project's reader it was sent to goes
    // back to that project's desk.
    const reading = await readOrgLetter(found.file, viewer, { lowers: person });
    return { ...page, ...reading, toLabel: await labelOf(reading.toHouse), readdress: asThemself ? await readdressFor(found, viewer) : null, writeAt: asThemself ? await editAtFor(found, viewer) : null, deskAt: viewer ? await orgLetterDeskFor(found, reading.toHouse, viewer) : null, camps: null as CampsReading | null };
  }
  const role = viewer ? await getProjectRole(found.project, viewer._id) : null;
  const reading = await readLetter(found.file, found.project, viewer, { lowers: person, reflects: asThemself, role });
  return { ...page, ...reading, toLabel: await labelOf(reading.toHouse), readdress: asThemself ? await readdressFor(found, viewer) : null, writeAt: asThemself ? await editAtFor(found, viewer) : null, deskAt: role?.features.includes("letters") ? deskPath(found.project._id) : null, camps: null as CampsReading | null };
}

/** What the page has of a `project-n03` project, for someone with a place
 * on it. `thoughts` is the viewer's own; null gives them no sheet. */
type CampsReading = { backName: string; projectId: string; campId: string | null; carry: string; thoughts: string | null };

/** The place this address carries, when it was written by that project's
 * own desk. */
async function carriedTo(project: VaultFolder, asked: URLSearchParams): Promise<ReturnType<typeof carriedPlace> | null> {
  return asked.get("desk") === project._id ? carriedPlace((await loadProjectN03(project)).project, asked) : null;
}

/** Whether this letter is one the Org page lists for this person: then
 * that is where an address with no desk in it came from. */
async function onOrgDesk(found: FoundLetter, viewer: Human): Promise<boolean> {
  const to = parseHouseKey(found.file.to_house);
  if (found.project && to?.kind !== "org" && to?.kind !== "team") return false;
  return (await organizationGuideIds(found.place.orgId)).includes(viewer._id);
}

/** Where its sender (or an admin) may point a letter whose house is gone
 * (`readdressChoices`); null for anyone else and for any other letter. */
async function readdressFor(found: FoundLetter, viewer: Human | null): Promise<{ key: string; label: string }[] | null> {
  return viewer ? readdressChoices(viewer, found.file) : null;
}

/** Where a house reads in "From Gerald, to …": a side of the project by
 * its own word, a team or an Organization by its name. */
async function labelOf(house: HouseKey | null): Promise<string | null> {
  return house ? houseLabel(house, await houseNames([house])) || null : null;
}

/** The way back for a reader of an Organization's letter: the Org page
 * for one of its Guides; the project's desk for a reader on the project
 * it was sent to; nothing for anyone else. */
async function orgLetterDeskFor(found: FoundLetter, toHouse: HouseKey | null, viewer: Human): Promise<string | null> {
  if ((await organizationGuideIds(found.place.orgId)).includes(viewer._id)) return ORG_DESK_PATH;
  const address = parseHouseKey(toHouse);
  if (address?.kind !== "project") return null;
  const project = await getFolderById(address.projectId);
  const role = project ? await getProjectRole(project, viewer._id) : null;
  return role?.features.includes("letters") ? deskPath(address.projectId) : null;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { origin, searchParams: asked } = new URL(request.url);
  const shared = params.fileId ? await resolveSharedLetter(params.fileId) : null;
  const rendering = !!params.fileId && (await requestHasRenderPass(request, params.fileId));
  // A person's own opening: signed in, a plain GET, not the worker's
  // render, not a prefetch, and not an admin viewing as them.
  const user = rendering ? null : await getUser(request);
  const asThemself = !!user && !(await isImpersonating(request));
  const person = asThemself && request.method === "GET" && !/prefetch/i.test(request.headers.get("Sec-Purpose") ?? request.headers.get("Purpose") ?? "");
  // The whole of what leaves the server (`letterPage`, resolved via
  // `resolveLetterPage` so a `::LoadCellGraph{fileId="..."}` directive in
  // the body renders for real instead of showing as an unknown block).
  // The link on: anyone, no login. Someone on the project who opens it
  // this way has still opened it.
  if (shared) return opened(shared, await resolveLetterPage(shared.file, origin), user, person, asThemself, asked);
  // Link off, sent: the worker printing it, with no session.
  const printing = params.fileId && rendering ? await resolveSentLetter(params.fileId) : null;
  if (printing) return opened(printing, await resolveLetterPage(printing.file, origin), null, false, false, asked);
  // Link off, sent: someone on the project reads the sent copy logged
  // in, the pictures served by the letter's own routes with the session.
  // A letter the guides sent the guides is not there for a Client
  // (`resolveSentLetterForHouse`).
  const sent = user && params.fileId ? await resolveSentLetterForReader(params.fileId, user._id) : null;
  if (sent) return opened(sent, await resolveLetterPage(sent.file, origin), user, person, asThemself, asked);
  // Not sent: the letter's writer (`resolveLetterForWriter`)
  // sees the page as its readers will (the tab's title always opens
  // this), the draft's files served by the letter's own routes to its
  // writer (`letterDraftFile`), and no downloads. Anyone else: not
  // found, as before.
  const mine = user && params.fileId ? await resolveLetterForWriter(params.fileId, user) : null;
  if (!mine) throw new Response("Not Found", { status: 404 });
  // The way back to where it is being written, for whoever is looking at
  // their own draft: the desk in its project.
  // An Organization's letter is written at the Org page's desk.
  const onCamps = mine.project && isProjectN03Folder(mine.project) ? mine.project : null;
  const carry = onCamps ? ((await carriedTo(onCamps, asked))?.query ?? "") : "";
  const writeAt = onCamps ? withQuery(projectN03LetterPath(onCamps._id, mine.file._id), carry) : mine.project ? letterDeskPath(mine.project._id, mine.file._id) : orgLetterDeskPath(mine.file._id);
  const deskAt = onCamps ? withQuery(projectN03Path(onCamps._id), carry, "tool=letters") : mine.project ? deskPath(mine.project._id) : ORG_DESK_PATH;
  return { ...(await resolveLetterPage(mine.file, origin, true, user!._id)), ...NO_READING, toLabel: null as string | null, readdress: null as { key: string; label: string }[] | null, writeAt: writeAt as string | null, deskAt: deskAt as string | null, camps: (onCamps ? { backName: LETTERS_BACK, projectId: onCamps._id, campId: null, carry, thoughts: null } : null) as CampsReading | null };
}

/** Where the letter is written, for someone who may write it, signed in
 * as themself (`resolveLetterForWriter`: its writer; an Organization's
 * letter, its starter). Null for every other reader. Editing doesn't
 * change what readers have: they see the sent copy until it's sent again. */
async function editAtFor(found: FoundLetter, viewer: Human | null): Promise<string | null> {
  if (!viewer || !(await resolveLetterForWriter(found.file._id, viewer))) return null;
  return found.project ? letterDeskPath(found.project._id, found.file._id) : orgLetterDeskPath(found.file._id);
}

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  if (!data) return [{ title: "Not found" }];
  const description = data.preview ? `Updated ${data.updated}` : `Sent ${data.updated}`;
  return [
    { title: data.title },
    { name: "description", content: description },
    { property: "og:site_name", content: "Nopal" },
    { property: "og:type", content: "article" },
    { property: "og:title", content: data.title },
    { property: "og:description", content: description },
    { property: "og:url", content: data.url },
  ];
};

export default function PublicLetterPage() {
  const { title, showTitle, updated, resent, body, downloadUrl, pdfUrl, preview, loadCellGraphs, videoViewUrlBase, from, toHouse, toLabel, readdress, reflection, writeBackIn, writeAt, deskAt, camps } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const { fileId } = useParams();
  // The reader's own talk-through: one line until they open it, open
  // already when they left words half said. Open, it sits beside the
  // letter, so the page widens to hold both.
  const [reflecting, setReflecting] = useState(!!reflection?.draft);
  const [keptOn, setKeptOn] = useState(reflection?.kept?.date ?? null);
  const thoughts = fileId && camps?.thoughts != null ? { fileId, ...camps, text: camps.thoughts } : null;
  const beside = (!!reflection && reflecting) || !!thoughts;
  // The sheet wraps under the letter where there is no room beside it, and
  // then a button at the top goes to it.
  const letterRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const [sheetUnder, setSheetUnder] = useState(false);
  useEffect(() => {
    const look = () => setSheetUnder(!!letterRef.current && !!sheetRef.current && sheetRef.current.offsetTop >= letterRef.current.offsetTop + letterRef.current.offsetHeight);
    look();
    window.addEventListener("resize", look);
    return () => window.removeEventListener("resize", look);
  }, []);
  // The letter's own `/api/letter/:fileId/download` route already encodes
  // its fileId (`downloadUrl` above) -- a `::LoadCellGraph{...}`'s raw/
  // cleaned CSV downloads from the SAME route family, just one path
  // segment deeper (`.../download/:id`, `api.letter.$fileId.download.$id.tsx`),
  // so no separate fileId needs threading through here -- EXCEPT in
  // `preview` (the writer looking at an unsent draft): that letter-scoped
  // download can't admit an unsent draft (`letterAttachmentFile`'s own
  // `resolveReadableLetter` has no writer door; the pictures have one,
  // `letterDraftFile`, since 2026-11-06, a graph's CSV does not).
  // Omitting `downloadUrl` entirely here (rather than passing `null`)
  // falls through to `LoadCellGraphCard`'s own default, the SAME ordinary
  // authenticated `/api/vault/download/:fileId` route the Sensor Data tab
  // uses -- works for a guide's preview because the Guide already has
  // real vault access to their own project's files; a client's letter
  // holds no graph.
  const directives = buildNopalDirectiveRegistry({
    loadCellGraphs,
    loadCellDownloadUrl: preview ? undefined : (id) => `${downloadUrl}/${id}`,
  });
  return (
    <AuthShell maxWidth={beside ? "1240px" : "820px"}>
      {/* The letter in its reading column, and the reader's box after it
          in a wrapping row: beside the column when there is room, under
          it when there isn't. The row is outside the column, which is
          capped at the reading width and has no room in it. The box's
          wrapper is always here, so folding it keeps its words. */}
      <div className={sprinkles({ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 6 })}>
      <div ref={letterRef} style={{ flex: "999 1 480px", minWidth: 0 }}>
      {/* One column for everything: who it is from and the letter share
          the letter's own inset, so the lines above start where the
          words do. */}
      <WebsitePageContent>
      {/* The file's own `# ` heading is the title when it has one; the
          header repeats nothing. */}
      <header className={sprinkles({ mb: 8 })}>
        {deskAt && (
          <p className={`${hideInPrint} ${textSize.sm}`} style={{ margin: "0 0 12px" }}>
            <a href={deskAt} className={link} data-desk-back>
              ← {camps?.backName ?? DESK_BACK}
            </a>
          </p>
        )}
        {showTitle && <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold" })}`}>{title}</h1>}
        {/* Who wrote it, for every reader; where it went, for someone on
            the project it is shown to. */}
        {from && (
          <p className={textSize.sm} data-letter-from>
            From {from}
            {toHouse && `, to ${toLabel ?? houseLabel(toHouse)}`}
          </p>
        )}
        <p className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
          {preview ? `Updated ${updated}` : `Sent ${updated}`}
          {resent && <span data-resent>{" · "}updated</span>}
          {preview && <span data-preview-note>{" · "}Only you can see this until it's sent.</span>}
          {preview && writeAt && (
            <span className={hideInPrint}>
              {" · "}
              <a href={writeAt} data-keep-writing>
                Keep writing
              </a>
            </span>
          )}
          {!preview && writeAt && (
            <span className={hideInPrint}>
              {" · "}
              <a href={writeAt} data-edit-letter>
                Edit
              </a>
            </span>
          )}
          {!preview && !camps && (
            /* The PDF is the download; the source is the quieter second
               option. Offered on any sent copy: the worker prints a
               link-off letter under a render pass, and both routes admit
               someone on the project. */
            <span className={hideInPrint}>
              {" · "}
              <a href={pdfUrl}>Download PDF</a>
              {" · "}
              <a href={downloadUrl} style={{ color: semanticColors.textSubtle }}>
                markdown source
              </a>
            </span>
          )}
        </p>
        {readdress && fileId && (
          <div className={`${hideInPrint} ${sprinkles({ mt: 3 })}`}>
            <LetterReaddress fileId={fileId} choices={readdress} onDone={() => revalidator.revalidate()} />
          </div>
        )}
        {reflection && <ReflectionTwirl open={reflecting} keptDate={keptOn} writesBack={!!writeBackIn} onToggle={() => setReflecting((o) => !o)} />}
        {thoughts && sheetUnder && (
          <div className={hideInPrint} style={{ marginTop: 10 }}>
            <ThoughtsJump onJump={() => sheetRef.current?.scrollIntoView({ block: "start", behavior: "smooth" })} />
          </div>
        )}
      </header>
        <OxRenderer
          markdown={body}
          directives={directives}
          servedFileIds={{}}
          videoViewUrl={videoViewUrlBase ? (id) => `${videoViewUrlBase}/${id}` : undefined}
          className="ox-no-dots ox-no-heading-marks website-page-ox"
        />
      </WebsitePageContent>
      </div>
      {reflection && fileId && (
        <div className={`${hideInPrint} ${sprinkles({ px: 6 })}`} style={beside ? { flex: "1 1 340px", minWidth: 0, position: "sticky", top: 12 } : { display: "none" }} data-reflection-column>
          <LetterReflection fileId={fileId} initial={reflection} writeBackIn={writeBackIn} open={reflecting} onKept={setKeptOn} />
        </div>
      )}
      {thoughts && (
        <div ref={sheetRef} className={`${hideInPrint} ${sprinkles({ px: 6 })}`} style={{ flex: "1 1 300px", minWidth: 0, maxWidth: 480, position: "sticky", top: 12 }}>
          <ThoughtsSheet key={thoughts.fileId} fileId={thoughts.fileId} initial={thoughts.text} projectId={thoughts.projectId} campId={thoughts.campId} carry={thoughts.carry} />
        </div>
      )}
      </div>
    </AuthShell>
  );
}

export function ErrorBoundary() {
  return (
    <AuthShell maxWidth="600px">
      <div style={{ textAlign: "center" }}>
        <h1 className="font-bold text-xl" style={{ color: semanticColors.textBrand }}>
          Not found
        </h1>
        <p className="text-sm font-mono" style={{ color: semanticColors.textSubtle }}>
          This page doesn't exist, or hasn't been sent.
        </p>
      </div>
    </AuthShell>
  );
}
