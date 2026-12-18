// app/routes/guide-projects.tsx
//
// "All Projects" — every project in the org, Kanban-style
// (garden/3-growing/guide-projects-phases.md). Reached only via the
// landing "Projects" page's (`_index.tsx`) "View all projects →" link.
// The page's UI lives in `GuideProjectsBoard` (`components/
// guide-projects/`) — this file stays loader/action only, since route
// files in this app don't import plain CSS directly (that component
// does — see its own file). The board in it is the shared `KanbanBoard`
// (`components/kanban/`), and its columns are read the shared way
// (`listBoardColumns`): the README's phases, then any column folder the
// README doesn't name. Those columns are set up on the board's setup
// page (`kanban.$boardId.setup.tsx`), linked from beside the page's
// title for someone who may (`canEditBoardColumns`): here an org Guide, or the
// board's owner.
//
// The board is the viewer's own Organization's (`organizationOf`): each
// Organization has one.
//
// Gated on org Guide (or platform Admin/Super) — both to VIEW the page
// at all and to MOVE a card. The real access-control work already lives
// in `canActAsProjectOwner`/`canViewFolderOrgAware`
// (`robustness-core/data/{projectSharing,vault}.server.ts` — see the
// seed's resolved "Access control" open question) — moving a card is
// just a PATCH to the EXISTING generic `/api/vault/:fileId` endpoint,
// which those already gate correctly. No bespoke permission code here;
// this route's own `requireOrgGuide` is purely a page-level 403, same
// shape `maker_.projects.tsx` already uses for its own Guide-only gate.
//
// Each card also carries `lastActivityAt`, for the board's "Last
// activity" filter: when a Daily Log Card was last written to the real
// project -- the same fact the landing page orders by (`lastAddedTo`,
// `dashboard.server.ts`). A project nobody has logged to yet dates from
// its own creation, so a just-started one counts as recent; a card whose
// project no longer resolves dates from the card file itself.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useLoaderData } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { isStaff, getHumansById } from "robustness-core/data/humans.server";
import { getOrganizationMembers, organizationOf } from "robustness-core/data/organizations.server";
import {
  getOrgBoardAnchor,
  listBoardColumns,
  listPhaseCards,
} from "robustness-core/data/guideProjectsBoard.server";
import { listProjectsFor } from "robustness-core/data/projectSharing.server";
import { lastAddedTo } from "robustness-core/data/dashboard.server";
import { isProjectArchived } from "robustness-core/data/projectStatus.server";
import { getFoldersByIds } from "robustness-core/data/vault.server";
import { canEditBoardColumns } from "../data/kanbanBoard.server";
import { navFor } from "../data/nav.server";
import { GuideProjectsBoard } from "../components/guide-projects/GuideProjectsBoard";
import { kanbanSetupPath } from "../components/kanban/kanbanPaths";

export const meta: MetaFunction = () => [{ title: "O.No · All Projects" }];

async function requireOrgGuide(request: Request) {
  const user = await getUser(request);
  if (!user) throw redirect("/login");
  const { organizationId, role } = await organizationOf(user);
  const allowed = isStaff(user) || role === "Guide";
  if (!allowed) throw data("Forbidden — Guides only", { status: 403 });
  return { user, organizationId };
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { user, organizationId } = await requireOrgGuide(request);
  const memberships = await listProjectsFor(user._id);
  const nav = await navFor(user._id, memberships);
  const userOut = { name: user.name ?? null, email: user.email, role: user.role };

  const anchor = await getOrgBoardAnchor(organizationId);
  if (!anchor) {
    return { user: userOut, ...nav, viewerId: user._id, setUp: false as const, phases: [], guides: [], setupTo: null };
  }

  const phases = await listBoardColumns(anchor);
  const cardsByPhase = await Promise.all(phases.map((phase) => listPhaseCards(phase)));

  const projectIds = [
    ...new Set(
      cardsByPhase.flatMap((cards) => cards.map((c) => c.projectFolderId)).filter((id): id is string => id !== null),
    ),
  ];
  const [lastAdded, projectFolders] = await Promise.all([lastAddedTo(projectIds), getFoldersByIds(projectIds)]);
  const projectCreatedAt = new Map(projectFolders.map((f) => [f._id, f.created_at]));
  // A card here is its project, so the archive flag that counts is the
  // project's; a card whose project no longer resolves has only its own.
  const projectArchived = new Map(projectFolders.map((f) => [f._id, isProjectArchived(f)]));

  const members = await getOrganizationMembers(organizationId);
  const guideMembers = members.filter((m) => m.role === "Guide");
  const guideHumans = await getHumansById(guideMembers.map((m) => m.human_id));
  const guideById = new Map(guideHumans.map((h) => [h._id, h]));
  const guideLabel = (humanId: string) => guideById.get(humanId)?.name ?? guideById.get(humanId)?.email ?? humanId;

  return {
    user: userOut,
    ...nav,
    viewerId: user._id,
    setUp: true as const,
    setupTo: (await canEditBoardColumns(user._id, anchor)) ? kanbanSetupPath(anchor._id) : null,
    guides: guideMembers.map((m) => ({ id: m.human_id, name: guideLabel(m.human_id) })),
    phases: phases.map((phase, i) => ({
      name: phase.name,
      type: phase.type,
      folderId: phase.folder._id,
      cards: cardsByPhase[i].map((card) => ({
        fileId: card.file._id,
        title: card.title,
        targetFinish: card.targetFinish,
        guideId: card.guideHumanId,
        guideName: card.guideHumanId ? guideLabel(card.guideHumanId) : null,
        projectFolderId: card.projectFolderId,
        archived: (card.projectFolderId ? projectArchived.get(card.projectFolderId) : undefined) ?? card.archived,
        lastActivityAt:
          (card.projectFolderId &&
            (lastAdded.get(card.projectFolderId) ?? projectCreatedAt.get(card.projectFolderId))) ||
          card.file.created_at,
      })),
    })),
  };
}

export type GuideProjectsLoaderData = Awaited<ReturnType<typeof loader>>;

export default function GuideProjectsRoute() {
  const loaderData = useLoaderData<typeof loader>();
  return <GuideProjectsBoard data={loaderData} />;
}
