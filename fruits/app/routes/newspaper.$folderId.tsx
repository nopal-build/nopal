// app/routes/newspaper.$folderId.tsx
// The Project Newspaper — the rolled-up view of one project folder (under
// the `projects` vault root), driven by the manifest front matter on its
// README.md — see `app/data/project.types.ts` for the manifest grammar and
// `app/data/project.server.ts` for how it's resolved. See also the
// `project-newspaper` skill.
//
// Lives at `/newspaper/:folderId` — was previously
// `fruits_.projects.$folderId.tsx` (renamed once this became the project's
// single detail page, rather than living alongside a separate
// OxMarkdown-based prototype at a `.../newspaper` sub-path).
//
// Gated ONLY on the viewer's ACCESS to the folder (`canViewFolder` below) —
// never on whether the README happens to have valid manifest front matter
// yet. `resolveProjectManifest` never fails closed (see its own doc), so
// anyone who can view this folder always sees this route; there's no
// redirect-to-vault fallback to worry about missing here.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link, redirect, useLoaderData, useNavigate, useRevalidator } from "react-router";
import { useCallback, useMemo, useState } from "react";
import { getUser, isImpersonating } from "../modules/auth/auth.server";
import { getFolderById, getReadmeFileForFolder, canViewFolderOrgAware } from "robustness-core/data/vault.server";
import { pageHash } from "robustness-core/data/pageBody.server";
import { listMarksOnPage, pageMarkUnits, readableMark } from "robustness-core/data/graphLogMarks.server";
import { listSuggestions } from "robustness-core/data/suggestions.server";
import { isProjectN03Folder, isWebsiteFolder } from "robustness-core/data/vaultFolderTypes";
import { projectPath } from "../components/projectPaths";
import { resolveProjectManifest } from "robustness-core/data/project.server";
import { getProjectStatus } from "robustness-core/data/projectStatus.server";
import { isIncompleteBannerText, splitFrontmatter } from "robustness-core/data/project.types";
import { getProjectRole, getProjectSharing, isProjectFolder } from "robustness-core/data/projectSharing.server";
import { loadProjectFiles, type ProjectFileRow } from "robustness-core/data/fileFolders.server";
import { FILING_KINDS } from "robustness-core/data/syncFiling.server";
import { pageLogs, projectLogbook } from "robustness-core/data/citedLogs.server";
import { listBudgetChanges } from "robustness-core/data/budget.server";
import { listBudgetLinks } from "robustness-core/data/budgetLinks.server";
import { EARLIEST_DAY, budgetFromChanges, budgetPageFor, budgetSignals, firstDayOf, isCalendarDay, type BudgetPage, type BudgetSignal } from "robustness-core/data/budgetSheet";
import { currentSeedRound, listPacketFiles, listSeedQuestions } from "robustness-core/data/seedPackets.server";
import { SeedPacket, SeedRoundQuiet, type SeedingForPage } from "../components/SeedPacket";
import { BudgetView, type BudgetNames } from "../components/BudgetView";
import { getHumansById, isStaff } from "robustness-core/data/humans.server";
import { getEffortsPrintedAt, printAllowance } from "robustness-core/data/effortsPrint.server";
import { PrintUpdate, type PrintForPage } from "../components/PrintUpdate";
import { firstName } from "robustness-core/data/humanNames";
import {
  PROJECT_TAB_LABELS,
  TAB_FOLDERS,
  resolveProjectTab,
  rowsForReader,
  servedFileIds,
  tabsFor,
} from "robustness-core/data/projectView.server";
import {
  findLoadCellAnalysisFolder,
  loadSensorDataTab,
  type SensorDataTab,
} from "robustness-core/data/loadCellSensorData.server";
import { SensorDataView } from "../components/SensorDataView";
import {
  findBoxHardwareAnalysisFolder,
  loadBoxHardwareDataTab,
  type BoxHardwareDataTab,
} from "robustness-core/data/boxHardwareData.server";
import { BoxHardwareView } from "../components/BoxHardwareView";
import { GROUPS, featuresOf, groupOf } from "robustness-core/data/features";
import { ownLatestReading } from "robustness-core/data/dashboard.server";
import { navFor } from "../data/nav.server";
import { SteepGauge } from "../components/SteepGauge";
import { ProjectMailbox } from "../components/ProjectMailbox";
import { PaymentsTile } from "../components/PaymentsTile";
import { isPayable, listChargesForProject } from "robustness-core/data/billing.server";
import { formatUsd } from "robustness-core/data/billingRules";
import { CLIENT_ROLE } from "robustness-core/data/sharingRoles.server";
import { projectHold } from "robustness-core/data/planHold.server";
import { AppLayout } from "../components/AppLayout";
import { CardTabs } from "../components/stamps-candidates/CardTabs";
import { PinnedCard, PinnedCardWall } from "../components/stamps-candidates/PinnedCard";
import OxRenderer from "../components/OxRenderer";
import { NOPAL_DIRECTIVES } from "../oxmarkdown/nopalDirectives";
import { ProjectFilesView } from "../components/ProjectFilesView";
import { LettersView } from "../components/LettersView";
import { ShareLinkControl } from "../components/ShareLinkControl";
import { canManageLetters, letterViewerOf, listLetters, listLettersAddressedTo, mailboxLines } from "robustness-core/data/letters.server";
import { flaggedAmong } from "robustness-core/data/letterFlags.server";
import { houseLabel, houseOf, mayStartLetter, projectHasClients, projectHouseKey } from "robustness-core/data/letterHouses";
import { houseMembers, houseNames, projectOrgChoices, projectViewerKeys } from "robustness-core/data/letterHouses.server";
import { ownProjectChoices } from "robustness-core/data/letterSend.server";
import { reflectionToStartFrom } from "robustness-core/data/letterReflection.server";
import { letterPdfState } from "robustness-core/data/letterPdf.server";
import { deskForViewer, isOwnLetter } from "robustness-core/data/letterStacks";
import { listLetterLinks } from "robustness-core/data/brief.server";
import { ProjectView } from "../components/ProjectView";
import type { CitedLogsForPen, MoveOptions, OxAnnotations } from "../oxmarkdown/marks";
import { sprinkles } from "stamps/sprinkles.css";
import { button } from "stamps/button.css";
import { CenterContent } from "stamps/CenterContent";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? `O.No · ${data.project.manifest.title ?? data.folder.name}` : "O.No" },
];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");

  const folderId = params.folderId;
  if (!folderId) throw new Response("Not found", { status: 404 });

  const folder = await getFolderById(folderId);
  if (!folder) throw new Response("Not found", { status: 404 });
  // A website is its markdown files, edited in the Vault; it has no
  // Efforts, graph or log (Austin, 2026-09-28).
  if (isWebsiteFolder(folder)) return redirect(projectPath(folder));
  // A `project-n03` project has its own page. Every link to a project
  // that doesn't know its kind comes here (the dashboard, the nav, the
  // Guide Projects board), so this is what sends them on.
  if (isProjectN03Folder(folder) && folder.is_folder_type_root) return redirect(projectPath(folder));

  // What this page shows is the viewer's group's features (`features.ts`).
  // Someone in the cache with no role on the list (a share from before
  // roles) reads as an Observer, as they did; a Client is never in the
  // cache and reaches the page through their features alone. An org
  // Guide with no entry at all resolves to Guide here too (Phase C,
  // garden/3-growing/organizations.md — `getProjectRole`'s own fallback).
  const sharing = await getProjectSharing(folder);
  const role = await getProjectRole(folder, user._id);
  // Work on hold for money 10 days past due: a Client sees only what to
  // pay (Austin, 2026-11-03). The APIs refuse them too (`getProjectRole`).
  const own = sharing.find((e) => e.human === user._id);
  if (own?.role === CLIENT_ROLE) {
    const hold = await projectHold(folder._id);
    if (hold?.kind === "bill") return redirect(`/pay/${hold.chargeId}`);
    if (hold) return redirect(`/pay/plan/${folder._id}`);
  }
  const inCache = await canViewFolderOrgAware(user._id, folder);
  const features = role ? role.features : inCache ? featuresOf("Observer") : [];
  // Sensor Data only ever shows up on a project that actually has a
  // recognized `load-cell` AND/OR `box-hardware-data` sync-api folder
  // (loadCellSensorData.server.ts/boxHardwareData.server.ts, Gerald
  // 2026-10-02: kept deliberately narrow — a different sensor gets its own
  // recognizer, never a generic "any sync-api folder" view) — filtered out
  // of `allowed` entirely rather than shown empty.
  const loadCellFolder = features.includes("sensorData") ? await findLoadCellAnalysisFolder(folder) : null;
  const boxHardwareFolder = features.includes("sensorData") ? await findBoxHardwareAnalysisFolder(folder) : null;
  // The Budget is its own tab (ADR-033): everyone who reads the sheet
  // gets it once a budget has been started; before that only whoever
  // writes it, to start one. The sheet is one query, read here to know
  // whether the tab exists.
  // A read that failed is not "no budget": the tab stays and says so.
  let budgetDown = false;
  const budgetChanges = features.includes("budgetSheet")
    ? await listBudgetChanges(folder._id).catch(() => {
        budgetDown = true;
        return null;
      })
    : null;
  const sheet = budgetChanges ? budgetFromChanges(budgetChanges) : null;
  // `?asOf=2026-07-20` reads the Budget tab as of that day, from the same
  // rows. Anything that is not a calendar day is as it stands.
  const asOfParam = new URL(request.url).searchParams.get("asOf");
  // A day that hasn't happened is no earlier day. The server's own day
  // is let through: a reader ahead of it (their yesterday is the
  // server's today) must be able to go back one day. The page treats
  // any day it is given as an earlier one and offers the way back.
  const budgetAsOf = isCalendarDay(asOfParam) && asOfParam >= EARLIEST_DAY && asOfParam <= new Date().toISOString().slice(0, 10) ? asOfParam : null;
  // Paid running past what a line was expected to cost, for whoever
  // keeps the budget: it goes in their pack. Always from the sheet as it
  // stands, whatever day the tab is showing.
  const budgetSignalList: BudgetSignal[] = sheet && features.includes("budget") ? budgetSignals(sheet) : [];
  const allowed = tabsFor(features, { budgetStarted: !!sheet || budgetDown }).filter((t) => t !== "sensorData" || !!loadCellFolder || !!boxHardwareFolder);
  const tab = resolveProjectTab(new URL(request.url).searchParams.get("tab"), allowed);
  if (!tab) throw new Response("Not found", { status: 404 });
  const base = `/newspaper/${folder._id}`;
  const tabs = allowed.map((key) => ({
    key,
    label: PROJECT_TAB_LABELS[key],
    to: key === allowed[0] ? base : `${base}?tab=${key}`,
  }));

  // Only the open tab's data: the files are about ten queries.
  const tabFolders = TAB_FOLDERS[tab] ?? null;
  const allFiles = tabFolders && folder.folder_type === "project-n02" ? await loadProjectFiles(folder) : null;
  const files: ProjectFileRow[] | null = allFiles ? rowsForReader(allFiles, features) : null;
  const logbook = tab === "logbook" ? await projectLogbook(folder) : null;
  // The Letters tab (`letters.server.ts`): the list for
  // everyone with the tab; upload, replace and the share switch for a
  // Guide on the project or staff. The server refuses the rest anyway.
  const manageLetters = tab === "letters" && canManageLetters(user, role);
  // Who may start a letter here (`mayStartLetter`): a Guide, or a client
  // (Austin, 2026-11-05: both houses write). A client's desk is the same
  // tab with less on it: their own drafts, the letters between the
  // houses, New letter with a title alone (`deskRows`, `LettersView`).
  const viewerHouse = houseOf(role?.role);
  // The viewer's houses beyond their side here (2026-12-14): their side
  // named absolutely (how the Organization addresses the project), and
  // the Organization and its teams, so a letter between any two houses
  // reads by the same rules.
  const viewerKeys = role ? await projectViewerKeys(folder, user._id, viewerHouse) : new Set<string>();
  const letterViewer = { ...letterViewerOf(user._id, role), keys: viewerKeys };
  // Everyone on the project with their house: the desk's filter and
  // whether a new letter asks who it is for both read it.
  const members = await houseMembers(folder);
  const writesLetters = tab === "letters" && mayStartLetter(letterViewer);
  // A Guide on the project may also write to its Organization or a team
  // in it (2026-12-14: "to and from any house"). A client writes the team.
  const letterOtherHouses = writesLetters && letterViewer.guiding ? await projectOrgChoices(folder) : [];
  // "Write a letter from this", from a letter's page (`?from=`, that
  // letter's id): the New letter form opens, told which letter the
  // viewer kept a talk-through of. Only for someone who may start a
  // letter here, as themself, whose kept words are about a letter in
  // this project they may still open (`reflectionToStartFrom`). The
  // route that creates the letter asks all of it again.
  const fromLetterId = writesLetters ? new URL(request.url).searchParams.get("from") : null;
  const startFrom = fromLetterId && !(await isImpersonating(request)) ? await reflectionToStartFrom(folder, fromLetterId, user._id) : null;
  const letterStartFrom = startFrom && fromLetterId ? { letterFileId: fromLetterId, title: startFrom.title, from: startFrom.from } : null;
  // A manager also sees each shared file's PDF state (ready, preparing,
  // failed with the worker's reason): the outcome of a worker job shows
  // on the page that asked for it, not in a log (`letterPdf.server.ts`).
  // Read on every tab: the banner's mailbox is there for everyone on
  // the project, a Client included (they have no tab yet).
  // The project's own letters, and the ones its Organization sent to one
  // of its sides (they live with the Organization, and nobody here writes
  // them: `elsewhere`).
  const ownLetterRows = await listLetters(folder);
  const arrived = (await listLettersAddressedTo([projectHouseKey(folder._id), projectHouseKey(folder._id, "clients"), projectHouseKey(folder._id, "guides")])).filter((a) => a.place.kind !== "project" || a.place.project._id !== folder._id);
  const elsewhere = new Set(arrived.map((a) => a.row.fileId));
  const letterRows = [...ownLetterRows, ...arrived.map((a) => a.row)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // Where each letter went, as a person reads it, for a house beyond this
  // project's two sides (a team's name, the Organization's).
  const letterHouseNames = await houseNames(letterRows.map((r) => r.houses?.toHouse ?? r.toHouse));
  // The mailbox (`mailboxLines`, Austin 2026-11-05): the letters sent to
  // the viewer's house by someone other than them, and every letter from
  // before houses, which goes on showing to everyone. The flags are the
  // viewer's own and nobody else's are read. Someone in the cache with
  // no role is in no house and sees only the houseless ones, as before.
  const mailLines = mailboxLines(letterRows, { humanId: user._id, house: viewerHouse, keys: viewerKeys }, role ? await flaggedAmong(user._id, letterRows.map((r) => r.fileId)) : new Set());
  // Who each letter is from, by first name: the mailbox's lines and the
  // tab's rows both say it.
  const letterFromIds = [...new Set(letterRows.flatMap((r) => (r.houses ? [r.houses.fromHumanId] : [])))];
  const letterFromNames = new Map((letterFromIds.length ? await getHumansById(letterFromIds) : []).map((h) => [h._id, firstName(h)]));
  const mail = mailLines.map(({ fromHumanId, ...line }) => ({ ...line, from: fromHumanId ? (letterFromNames.get(fromHumanId) ?? null) : null }));
  // The tab is the viewer's desk (`deskRows`): what they may write, what
  // their house has sent and received; a client's draft to that client
  // alone, the guides' drafts to the guides' house as before. And the
  // desk as paper (`letterStacks.ts`, Austin 2026-11-30): letters
  // written back to each other are one stack. `deskForViewer` is handed
  // every letter and every link on the project and does the filtering
  // itself, so the desk can only be built from what this viewer is
  // shown; its rows and its desk, by letter id, are all that leave the
  // server. The links never do.
  const viewerDesk = tab === "letters" ? deskForViewer(letterRows, letterViewer, members, await listLetterLinks(folder._id)) : null;
  const letters =
    viewerDesk
      ? await Promise.all(
          viewerDesk.rows.map(async (row) => ({
            ...row,
            // A letter the Organization sent here is read here, written there.
            writes: row.writes && !elsewhere.has(row.fileId),
            toLabel: houseLabel(row.houses?.toHouse ?? row.toHouse, letterHouseNames) || null,
            // The PDF is of the sent copy and exists only while the link is on.
            pdf: manageLetters && row.sharedAt && row.sentHash ? await letterPdfState(row.fileId, row.sentHash) : null,
            from: row.houses ? (letterFromNames.get(row.houses.fromHumanId) ?? null) : null,
            // The viewer wrote it themself: told apart on the desk.
            own: isOwnLetter(row, { humanId: user._id }),
          })),
        )
      : null;
  const letterDesk = viewerDesk?.desk ?? null;
  // A Card names its writer's originals; a reader opens the project's
  // copies, by the same rows the file tabs are built from.
  const logbookFileIds = logbook ? servedFileIds(await loadProjectFiles(folder), features) : null;
  // Seeding (`seedPackets.server.ts`): while a round is open, everyone
  // with a role on the project has their own seed packet here; Guides
  // also get Sow, the round's two ends, and everyone's packets. Someone
  // in the cache with no role has none of it, and neither does anyone
  // once the round is ended.
  let seeding: SeedingForPage | null = null;
  if (role) {
    const round = await currentSeedRound(folder._id);
    const guiding = role.guiding;
    const packetFiles = round || guiding ? await listPacketFiles(folder._id, guiding ? undefined : user._id) : [];
    const row = (f: (typeof packetFiles)[number]) => ({ id: f._id, name: f.name, sown: !!f.sown_at });
    let guide: SeedingForPage["guide"] = null;
    if (guiding) {
      const owners = new Map((await getHumansById([...new Set(packetFiles.map((f) => f.human_id))])).map((h) => [h._id, firstName(h)]));
      const byPerson = new Map<string, ReturnType<typeof row>[]>();
      for (const f of packetFiles) {
        const person = owners.get(f.human_id) ?? "Someone";
        byPerson.set(person, [...(byPerson.get(person) ?? []), row(f)]);
      }
      guide = {
        waiting: packetFiles.filter((f) => !f.sown_at).length,
        questions: (await listSeedQuestions(folder._id, "pending")).length,
        packets: [...byPerson.entries()].map(([person, files]) => ({ person, files })).sort((a, b) => a.person.localeCompare(b.person)),
      };
    }
    if (round || guide) {
      seeding = { open: !!round, mine: round ? packetFiles.filter((f) => f.human_id === user._id).map(row) : null, guide };
    }
  }

  const sensorData: SensorDataTab | null =
    tab === "sensorData" && loadCellFolder
      ? await loadSensorDataTab(loadCellFolder, new URL(request.url).searchParams.get("run"))
      : null;
  const boxHardwareData: BoxHardwareDataTab | null =
    tab === "sensorData" && boxHardwareFolder
      ? await loadBoxHardwareDataTab(boxHardwareFolder, new URL(request.url).searchParams.get("boxRun"))
      : null;

  // The Budget tab's page. A reader without `costs` is sent no cost
  // file row here either: `budgetPageFor` narrows what a linked document
  // says to them.
  const canBudget = features.includes("budget");
  let budget: BudgetPage | null = null;
  const budgetNames: BudgetNames = {};
  const links = sheet && tab === "budget" ? await listBudgetLinks(folder._id).catch(() => null) : [];
  // The sheet without its documents is not the sheet: say it didn't load.
  if (links === null) budgetDown = true;
  if (sheet && links && tab === "budget") {
    // The cost rows are about ten queries: read only when a document is
    // linked, or for the guide's list to pick from.
    const costRows = (links.length > 0 || canBudget) && folder.folder_type === "project-n02" ? await loadProjectFiles(folder) : [];
    const shown = budgetAsOf && budgetChanges ? (budgetFromChanges(budgetChanges, { asOf: budgetAsOf }) ?? sheet) : sheet;
    budget = budgetPageFor({ sheet: shown, links, rows: costRows, features, asOf: budgetAsOf, current: sheet, since: (budgetChanges && firstDayOf(budgetChanges)) ?? undefined });
    // From the page as this reader gets it: no name for a hidden line's history.
    const ids = [...new Set(budget.sheet.groups.flatMap((g) => [...g.ownHistory, ...g.lines.flatMap((l) => l.history)].map((h) => h.authorHumanId)))];
    for (const h of await getHumansById(ids)) budgetNames[h._id] = firstName(h);
  }
  // Only a role on the list marks: /api/graphlog/marks refuses a share
  // from before roles, which reads as an Observer here (same as Steep).
  const canMark = !!role?.features.includes("marks");
  // Everyone on the project sees who else is on it, Clients included
  // (Austin, 2026-09-27). Changing it stays the Guide's.
  const people = await projectPeople(sharing);
  // Moving a passage, filing a file, confirming a cost (`features.ts`).
  const canEdit = features.includes("edit");
  // "Read the full log" in the pen: the Logbook's words, so the Logbook's
  // feature, on the role's own list as /api/graphlog/cited-logs checks it.
  const canReadLog = !!role?.features.includes("logbook");
  // What someone without `feeds` writes waits for a Guide
  // (`suggestions.server.ts`): a Guide sees every one, the writer their own.
  const decides = features.includes("suggestions");
  const suggestionsFor = decides ? ("all" as const) : !features.includes("feeds") ? { authorHumanId: user._id } : undefined;
  const suggestions = tab === "suggestions" ? await listSuggestions(folder._id, decides ? undefined : user._id) : null;

  // Children/README belong to the folder's OWNER, not necessarily the viewer
  // (this folder may only be reachable because it's shared with them).
  const project = await resolveProjectManifest(folder.human_id, folder);

  // The pen. There is one page and no archive (Austin, 2026-09-21): a
  // mark sits beside its words while they are on the page, and an unread
  // one whose passage was rewritten re-anchors and says it is waiting.
  // See `graphLogMarks.server.ts`.
  const readme = await getReadmeFileForFolder(folder.human_id, folder._id);
  const livePageHash = pageHash(readme?.content ?? "");
  // A mark that asked for a move usually names the project it named ("this
  // belongs to Coronado"). Whoever can open that project reads the mark as
  // written; to everyone else the project's existence is not theirs to
  // learn (Austin, 2026-09-21), so they get the same placeholder the
  // graph gets. `moveDestFolderId` never leaves the server.
  const marks = !canMark ? [] : await Promise.all(
    (await listMarksOnPage(folder._id, readme?.content ?? "", suggestionsFor)).map(async (mark) => {
      const dest = mark.moveDestFolderId ? await getFolderById(mark.moveDestFolderId) : null;
      return readableMark(mark, !!dest && (await canViewFolderOrgAware(user._id, dest)));
    }),
  );
  // Where "Read the full log" is offered (the pen, a citation's `*`):
  // only where there is a daily log behind it, as the reader would find it.
  const logs =
    canReadLog && tab === "efforts" ? await pageLogs(folder, pageMarkUnits(readme?.content ?? "")) : { unitKeys: [], fileIds: [] };

  // "Print an update" (ADR-030): the date for everyone who reads the page,
  // the button for a role on the list or staff. The allowance reads the
  // role's own features, never the Observer fallback above: a share from
  // before roles reads the page and doesn't print.
  const print: PrintForPage | null = tab === "efforts"
    ? await (async () => {
        const printedAt = await getEffortsPrintedAt(folder);
        return { printedAt, allowance: printAllowance({ features: role?.features ?? [], isStaff: isStaff(user), printedAt, now: new Date() }) };
      })()
    : null;

  return {
    // Every other route surfaces `user` in its own loader data for
    // `useUser()`/`permissions.isAdmin()` to find via `useMatches()` --
    // there's no shared root layout loader that provides it
    // centrally. Omitting it here was a real, confirmed bug: `AppLayout`'s
    // nav silently hid the Maker link (and anything else gated on
    // `isAdmin`) for an Admin/Super viewing this specific page, since
    // `useUser()` found no ancestor match with a `user` key and fell back
    // to `null`.
    user,
    folder,
    project,
    canMark,
    canEdit,
    canReadLog,
    decides,
    suggestions,
    people,
    // The meter sits top left on the project, with the viewer's own
    // reading only (Austin, 2026-09-25).
    // Only a role on the list taps: /api/steep refuses a share from before
    // roles, which reads as an Observer here.
    steep: role?.features.includes("steepTap") && getProjectStatus(folder) === "active"
      ? { mine: await ownLatestReading(user._id, folder._id) }
      : null,
    // A Client's open bills on this project (payments seed); nobody
    // else sees the tile.
    openBills:
      own?.role === CLIENT_ROLE
        ? (await listChargesForProject(folder._id))
            .filter(isPayable)
            .map((c) => ({ id: c._id, label: c.label, amount: formatUsd(c.amount_cents), failed: c.status === "failed" }))
        : [],
    // A client has no Vault: a photo opens as itself.
    openInVault: inCache,
    ...(await navFor(user._id)),
    livePageHash,
    viewerId: user._id,
    marks,
    logs,
    tab,
    tabs,
    tabFolders,
    files,
    // Server values the files view needs, as data (never imported into
    // the component, which would pull a `.server` module into the bundle).
    fileKinds: FILING_KINDS.filter((k) => k !== "video"),
    logbook,
    logbookFileIds,
    letters,
    letterDesk,
    manageLetters,
    writesLetters,
    lettersAsClient: letterViewer.house === "clients",
    // A new letter asks who it is for when there are clients to send to.
    lettersAskHouse: projectHasClients(members) || letterOtherHouses.length > 0,
    // The project's own houses a new letter may go to (2026-12-15): the
    // whole project, then its clients (when it has some) and its team.
    letterOwnHouses: ownProjectChoices(folder, projectHasClients(members)).map(({ key, label }) => ({ key, label })),
    letterOtherHouses,
    letterStartFrom,
    mail,
    packSignals: budgetSignalList,
    sensorData,
    boxHardwareData,
    seeding,
    budget,
    budgetDown,
    budgetNames,
    print,
    canBudget,
    // Sharing the Efforts page by link: Admin/Super only, on a project
    // (`newspaperShare.server.ts`). Null hides the control.
    share: isStaff(user) && (await isProjectFolder(folder)) ? { sharedAt: folder.newspaper_shared_at ?? null } : null,
  };
}

type SuggestionRow = NonNullable<Awaited<ReturnType<typeof listSuggestions>>>[number];

const SUGGESTION_STATUS_WORDS: Record<SuggestionRow["status"], string> = {
  pending: "waiting for a Guide",
  taken: "taken into the project",
  passed: "passed",
};

/** What someone without `feeds` wrote, waiting for a Guide. A Guide sees
 * every one waiting and takes it (in as written, credited) or passes it;
 * the writer sees their own and where each stands. */
function SuggestionsView({
  projectFolderId,
  suggestions,
  decides,
  onChanged,
}: {
  projectFolderId: string;
  suggestions: SuggestionRow[];
  decides: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = async (s: SuggestionRow, verdict: "take" | "pass") => {
    setBusy(s.id);
    setError(null);
    try {
      const res = await fetch("/api/graphlog/suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectFolderId, kind: s.kind, id: s.id, verdict }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? "That didn't go through. Try again.");
        return;
      }
      onChanged();
    } catch {
      setError("That didn't go through. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  if (suggestions.length === 0) {
    return (
      <p className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
        {decides ? "Nothing waiting." : "Nothing yet. What you write waits here for a Guide."}
      </p>
    );
  }
  return (
    <Stack gap={4}>
      {error && (
        <p className={textSize.sm} style={{ color: semanticColors.textDanger }}>
          {error}
        </p>
      )}
      {suggestions.map((s) => (
        <PinnedCard key={`${s.kind}:${s.id}`} title={s.authorName} label={`${longDate(s.date)} · ${s.kind === "card" ? "Card" : s.kind === "note" ? "Note" : "Question"}`} data-suggestion data-question={s.kind === "question" || undefined}>
          <Stack gap={2}>
            {s.context && (
              <p className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                {s.context}
              </p>
            )}
            {s.kind === "card" ? <OxRenderer markdown={s.text} directives={NOPAL_DIRECTIVES} /> : <p className={textSize.sm}>{s.text}</p>}
            {decides && s.status === "pending" && s.kind === "question" ? (
              // A question from sowing: the sentence above it asks, and
              // each answer says what it does (`seedQuestionMeaning`).
              <Stack gap={1}>
                <Cluster gap={3} align="center">
                  <button type="button" disabled={busy === s.id} className={button({ variant: "secondary", size: "compact" })} onClick={() => decide(s, "take")}>
                    Yes
                  </button>
                  <button type="button" disabled={busy === s.id} className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={() => decide(s, "pass")}>
                    No
                  </button>
                </Cluster>
                {s.answers && (
                  <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                    {s.answers.yes} {s.answers.no}
                  </span>
                )}
              </Stack>
            ) : decides && s.status === "pending" ? (
              <Cluster gap={3} align="center">
                <button type="button" disabled={busy === s.id} className={button({ variant: "secondary", size: "compact" })} onClick={() => decide(s, "take")}>
                  Take it
                </button>
                <button type="button" disabled={busy === s.id} className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={() => decide(s, "pass")}>
                  Pass
                </button>
              </Cluster>
            ) : (
              <span className={textSize.xs} style={{ color: semanticColors.textSubtle }}>
                {SUGGESTION_STATUS_WORDS[s.status]}
              </span>
            )}
          </Stack>
        </PinnedCard>
      ))}
    </Stack>
  );
}

/** The project's people by name, Guides first, then by the features
 * list's order. A role name that isn't a group is nobody here. */
async function projectPeople(sharing: { human: string; role: string }[]) {
  const members = sharing.flatMap((e) => {
    const group = groupOf(e.role);
    return group ? [{ human: e.human, group }] : [];
  });
  const names = new Map(
    (await getHumansById(members.map((m) => m.human))).map((h) => [h._id, firstName(h)]),
  );
  return members
    .map((m) => ({ name: names.get(m.human) ?? "Someone", group: m.group }))
    .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.name.localeCompare(b.name));
}

/** A seed day without its front matter: the sections as the seeder wrote
 * them, headings and all, so a reader sees whose words each group is. */
function seedDayBody(markdown: string): string {
  return splitFrontmatter(markdown).body.trim();
}

function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** The writer's own calendar day, which is what a mark is dated with. */
function localDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The Logbook: what each person wrote about this project, one card per
 * person per day, pinned into a scrapbook. Read-only; each person edits
 * their own on the Daily Log. */
function Logbook({
  cards,
  fileIds,
}: {
  cards: { fileId: string; who: string; date: string; content: string; seeded: boolean }[];
  /** The id each Card attachment loads by (`servedFileIds`,
   * `projectView.server.ts`). */
  fileIds: Record<string, string>;
}) {
  if (cards.length === 0) {
    return (
      <p className={textSize.sm} style={{ color: semanticColors.textSubtle }}>
        No cards yet.
      </p>
    );
  }
  return (
    <PinnedCardWall>
      {cards.map((c) => (
        <PinnedCard key={c.fileId} title={c.who} label={c.seeded ? `${longDate(c.date)} · seeded history` : longDate(c.date)} data-logbook-card data-seeded={c.seeded || undefined}>
          {/* A seed day is the project's own file: it names no one's originals. */}
          {c.seeded ? <OxRenderer markdown={seedDayBody(c.content)} directives={NOPAL_DIRECTIVES} /> : <OxRenderer markdown={c.content} directives={NOPAL_DIRECTIVES} servedFileIds={fileIds} />}
        </PinnedCard>
      ))}
    </PinnedCardWall>
  );
}

export default function NewspaperRoute() {
  const { share, folder, project, canMark, canEdit, canReadLog, decides, suggestions, people, steep, openInVault, home, livePageHash, viewerId, marks, logs, tab, tabs, tabFolders, files, fileKinds, logbook, logbookFileIds, letters, letterDesk, manageLetters, writesLetters, lettersAsClient, lettersAskHouse, letterOwnHouses, letterOtherHouses, letterStartFrom, mail, packSignals, openBills, sensorData, boxHardwareData, seeding, budget, budgetDown, budgetNames, canBudget, print } =
    useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { manifest, body, galleryFolders, loadCellGraphs } = project;
  const revalidator = useRevalidator();

  const onSend = useCallback(
    async (unitKey: string, text: string, markId?: string): Promise<string | null> => {
      try {
        // Rewriting one of your own that no run has read yet, or writing
        // a new one. See `api.graphlog.marks.$markId.tsx`.
        const res = markId
          ? await fetch(`/api/graphlog/marks/${markId}`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text }),
            })
          : await fetch("/api/graphlog/marks", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ projectFolderId: folder._id, pageHash: livePageHash, unitKey, text, date: localDate() }),
            });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          return data.error ?? "That didn't save. Try again.";
        }
        revalidator.revalidate();
        return null;
      } catch {
        return "That didn't save. Check your connection and try again.";
      }
    },
    [folder._id, livePageHash, revalidator],
  );

  const onErase = useCallback(
    async (markId: string): Promise<string | null> => {
      try {
        const res = await fetch(`/api/graphlog/marks/${markId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "delete" }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          return data.error ?? "That didn't come back. Try again.";
        }
        revalidator.revalidate();
        return null;
      } catch {
        return "That didn't come back. Check your connection and try again.";
      }
    },
    [revalidator],
  );

  const loadMoveOptions = useCallback(
    async (unitKey: string): Promise<MoveOptions | string> => {
      try {
        const params = new URLSearchParams({ projectFolderId: folder._id, pageHash: livePageHash, unitKey });
        const res = await fetch(`/api/graphlog/move-options?${params}`);
        const data = (await res.json().catch(() => ({}))) as MoveOptions & { error?: string };
        if (!res.ok) return data.error ?? "Couldn't look that up. Try again.";
        return data;
      } catch {
        return "Couldn't look that up. Check your connection and try again.";
      }
    },
    [folder._id, livePageHash],
  );

  // By passage (the pen) or by the one file a citation names (its `*`).
  const fetchLog = useCallback(
    async (by: { unitKey: string } | { fileId: string }): Promise<CitedLogsForPen | string> => {
      try {
        const params = new URLSearchParams({ projectFolderId: folder._id, pageHash: livePageHash, ...by });
        const res = await fetch(`/api/graphlog/cited-logs?${params}`);
        const data = (await res.json().catch(() => ({}))) as CitedLogsForPen & { error?: string };
        if (!res.ok) return data.error ?? "Couldn't open the log. Try again.";
        return data;
      } catch {
        return "Couldn't open the log. Check your connection and try again.";
      }
    },
    [folder._id, livePageHash],
  );
  const loadLog = useCallback((unitKey: string) => fetchLog({ unitKey }), [fetchLog]);
  const loadRefLog = useCallback((fileId: string) => fetchLog({ fileId }), [fetchLog]);

  const onMove = useCallback(
    async (input: {
      unitKey: string;
      entryFileId: string;
      section: string | null;
      occurrence: number;
      destProjectFolderId: string;
      text: string;
    }): Promise<string | null> => {
      try {
        const res = await fetch("/api/graphlog/moves", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...input, projectFolderId: folder._id, pageHash: livePageHash, date: localDate() }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          return data.error ?? "That didn't file. Try again.";
        }
        revalidator.revalidate();
        return null;
      } catch {
        return "That didn't file. Check your connection and try again.";
      }
    },
    [folder._id, livePageHash, revalidator],
  );

  const onMoveAction = useCallback(
    async (moveId: string, action: "confirm" | "undo"): Promise<string | null> => {
      try {
        const res = await fetch(`/api/graphlog/moves/${moveId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          return data.error ?? "That didn't go through. Try again.";
        }
        revalidator.revalidate();
        return null;
      } catch {
        return "That didn't go through. Check your connection and try again.";
      }
    },
    [revalidator],
  );

  const annotations = useMemo<OxAnnotations>(
    () => ({
      viewerId,
      marks: marks.map((m) => ({
        id: m.id,
        unitKey: m.unitKey,
        authorHumanId: m.authorHumanId,
        authorName: m.authorName,
        date: m.date,
        text: m.text,
        waiting: m.waiting,
        suggestion: m.suggestion,
        moved: m.moved,
        move:
          m.moveId && m.moveStatus
            ? {
                id: m.moveId,
                status: m.moveStatus,
                canConfirm: m.moveAuthorHumanId === viewerId,
                canUndo: m.moveAuthorHumanId === viewerId || m.authorHumanId === viewerId,
              }
            : undefined,
      })),
      canMark,
      onSend: onSend,
      onErase: onErase,
      // No move for someone who marks and doesn't edit (an Observer).
      loadMoveOptions: canEdit ? loadMoveOptions : undefined,
      onMove: canEdit ? onMove : undefined,
      onMoveAction,
      // No log for someone whose group has no Logbook (a Client).
      loadLog: canReadLog ? loadLog : undefined,
      logUnitKeys: logs.unitKeys,
      loadRefLog: canReadLog ? loadRefLog : undefined,
      logFileIds: logs.fileIds,
      skipParagraph: isIncompleteBannerText,
    }),
    [marks, canMark, canEdit, canReadLog, onSend, onErase, loadMoveOptions, onMove, onMoveAction, loadLog, loadRefLog, logs, viewerId],
  );

  return (
    <AppLayout>
      <CenterContent maxWidth={1280}>
        <Stack gap={2} className={sprinkles({ mb: 8 })} data-project-header>
          {home.plural && (
            <Link to="/" className={textSize.xs} style={{ color: semanticColors.textSubtle, textDecoration: "none" }}>
              ← My Projects
            </Link>
          )}
          {/* The banner is always here now: the mailbox is, mail or no mail. */}
          <Cluster gap={6} align="flex-start" style={{ justifyContent: "space-between" }}>
            {steep && <SteepGauge projectFolderId={folder._id} mine={steep.mine} size="compact" />}
            <Stack gap={4} align="flex-end" style={{ flex: 1 }}>
              {/* The seeding tile, only while a round is open. */}
              {seeding?.mine && <SeedPacket projectFolderId={folder._id} files={seeding.mine} seeding={seeding} onChanged={() => revalidator.revalidate()} />}
              {/* The mailbox: always drawn, its flag up while the viewer has unopened mail. */}
              <ProjectMailbox mail={mail} signals={packSignals} budgetPath={`/newspaper/${folder._id}?tab=budget`} />
              {/* A bill the guide sent, only to a Client, only while open. */}
              <PaymentsTile bills={openBills} />
            </Stack>
          </Cluster>
          <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold" })}`}>
            {manifest.title ?? folder.name}
          </h1>
          <Cluster gap={4} align="baseline" style={{ justifyContent: "space-between" }}>
            <p className={textSize.sm} data-project-people>
              {people.map((p, i) => (
                <span key={i}>
                  {i > 0 && " · "}
                  {p.name} <span style={{ color: semanticColors.textSubtle }}>{p.group}</span>
                </span>
              ))}
            </p>
            {/* No status here: a project someone can see is active, and
                status changes from the Maker (Austin, 2026-10-05). For a
                Guide with no round open, the one compact button that opens
                one: the durable spot when no seeding is happening (Austin,
                2026-09-30). */}
            <Cluster gap={4} align="center">
              {share && (
                <ShareLinkControl what="this project's Efforts page" path={`/public/newspaper/${folder._id}`} endpoint={`/api/newspaper/${folder._id}/share`} sharedAt={share.sharedAt} onChanged={() => revalidator.revalidate()} />
              )}
              {seeding?.guide && !seeding.open && <SeedRoundQuiet projectFolderId={folder._id} seeding={seeding} onChanged={() => revalidator.revalidate()} />}
            </Cluster>
          </Cluster>
        </Stack>
        <CardTabs tabs={tabs} active={tab} label="Project">
          {tab === "efforts" && print && (
            <PrintUpdate projectFolderId={folder._id} print={print} onPrinted={() => revalidator.revalidate()} />
          )}
          {tab === "efforts" && (
            <ProjectView body={body} galleryFolders={galleryFolders} loadCellGraphs={loadCellGraphs} annotations={annotations} />
          )}
          {tab === "budget" && (
            <BudgetView projectFolderId={folder._id} budget={budget} down={budgetDown} canStart={canBudget} names={budgetNames} onChanged={() => revalidator.revalidate()} />
          )}
          {files && tabFolders && (
            <ProjectFilesView
              projectFolderId={folder._id}
              rows={files}
              folders={tabFolders}
              kinds={fileKinds}
              onOpen={(row) => (openInVault ? navigate(`/vault?file=${row.serveId}`) : window.open(row.urls.display, "_blank"))}
              onChanged={() => revalidator.revalidate()}
              canFile={canEdit}
              canCaption={canMark}
            />
          )}
          {letters && (
            <LettersView projectFolderId={folder._id} rows={letters} desk={letterDesk} manage={manageLetters} writes={writesLetters} asClient={lettersAsClient} asksHouse={lettersAskHouse} ownHouses={letterOwnHouses} otherHouses={letterOtherHouses} startFrom={letterStartFrom} onChanged={() => revalidator.revalidate()} />
          )}
          {tab === "sensorData" && sensorData && (
            <SensorDataView projectFolderId={folder._id} data={sensorData} />
          )}
          {tab === "sensorData" && boxHardwareData && (
            <BoxHardwareView projectFolderId={folder._id} data={boxHardwareData} />
          )}
          {logbook && <Logbook cards={logbook} fileIds={logbookFileIds ?? {}} />}
          {suggestions && (
            <SuggestionsView
              projectFolderId={folder._id}
              suggestions={suggestions}
              decides={decides}
              onChanged={() => revalidator.revalidate()}
            />
          )}
        </CardTabs>
      </CenterContent>
    </AppLayout>
  );
}
