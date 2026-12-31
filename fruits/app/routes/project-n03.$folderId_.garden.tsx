// app/routes/project-n03.$folderId_.garden.tsx
// A `project-n03` project's Kanban Garden: its one board
// (`addKanbanGarden`), reached from the backpack on the project's page.
// The board is the shared `KanbanBoard` (`components/kanban/`), the same
// one "All Projects" is drawn with (`guide-projects.tsx`), and it is read
// the same way (`guideProjectsBoard.server.ts`): a column per subfolder,
// a card per markdown file in one.
//
// Whoever opens the project's page opens this one (`openProjectN03`), a
// Client among them: the board is read here, not through the Vault. A
// project with no board has no such page.
//
// A card moves one column on for someone who writes the project
// (`role.isOwner`: a Guide or a Crafter). That is offered here and
// decided by the Vault's own route, which the move is a call to. A card
// leads to its file in the Vault, for someone who can open that.
//
// The way back is to the place the person left: the backpack's link
// carries it (`?camp=` or `?quest=`, and a camp's pressed `?check=`, as
// the project's page names them), and the link back here names it and
// returns there (Austin,
// 2026-12-31: "any tool put back into the pack should take you back to
// what was in progress"). Reached with no place, or with one the project
// no longer has, it goes to the project, which opens where it opens.
//
// Nothing here changes the board itself. Its columns are a Guide's to
// set up (`canEditBoardColumns`) on the board's setup page
// (`kanban.$boardId.setup.tsx`), which a Guide reaches by the link at
// the right of the page's title (`KanbanTitle`) and no other way: a board with no columns says so, and sends
// nobody there.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link, data, redirect, useLoaderData } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { canViewFolderOrgAware } from "robustness-core/data/vault.server";
import { loadProjectN03 } from "robustness-core/data/projectN03.server";
import { findPlace, isCheckKey } from "robustness-core/data/projectN03";
import { listBoardColumns, listPhaseCards } from "robustness-core/data/guideProjectsBoard.server";
import { canEditBoardColumns } from "../data/kanbanBoard.server";
import { navFor } from "../data/nav.server";
import { openProjectN03 } from "../data/projectN03Page.server";
import { AppLayout } from "../components/AppLayout";
import { KanbanBoard } from "../components/kanban/KanbanBoard";
import { KanbanTitle } from "../components/kanban/KanbanTitle";
import { kanbanSetupPath } from "../components/kanban/kanbanPaths";
import { projectN03Path } from "../components/projectPaths";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";

export const meta: MetaFunction<typeof loader> = ({ data }) => [{ title: data ? `O.No · ${data.project.name} · Kanban Garden` : "O.No" }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const { folder, role } = await openProjectN03(params.folderId, user._id);
  // The whole project is read, where the board alone used to be, for the
  // name of the place to go back to.
  const { project: map, kanbanGarden: board } = await loadProjectN03(folder);
  if (!board) throw data("Not found", { status: 404 });
  // The place that was left, if the address names one the project has.
  const asked = new URL(request.url).searchParams;
  const quest = asked.get("quest");
  const left = findPlace(map, quest ?? asked.get("camp") ?? "");
  const check = asked.get("check") ?? "";
  const back = left
    ? { title: (left.sideQuest ?? left.camp).title, query: left.sideQuest ? `quest=${left.sideQuest.id}` : `camp=${left.camp.id}${isCheckKey(check) ? `&check=${check}` : ""}` }
    : null;

  const columns = await listBoardColumns(board);
  const [cardsByColumn, opensVault, canEditColumns] = await Promise.all([
    Promise.all(columns.map((column) => listPhaseCards(column))),
    canViewFolderOrgAware(user._id, board),
    canEditBoardColumns(user._id, board),
  ]);

  return {
    user: { name: user.name ?? null, email: user.email, role: user.role },
    project: { id: folder._id, name: folder.name },
    back,
    columns: columns.map((column, i) => ({
      name: column.name,
      type: column.type,
      folderId: column.folder._id,
      cards: cardsByColumn[i].map((card) => ({
        fileId: card.file._id,
        title: card.title,
        to: opensVault ? `/vault?file=${card.file._id}` : null,
        archived: card.archived,
      })),
    })),
    canMove: role.isOwner,
    setupTo: canEditColumns ? kanbanSetupPath(board._id) : null,
    ...(await navFor(user._id)),
  };
}

export default function ProjectKanbanGarden() {
  const { project, back, columns, canMove, setupTo } = useLoaderData<typeof loader>();
  return (
    <AppLayout>
      <CenterContent maxWidth={1100}>
        <Stack gap={6}>
          <header>
            <Stack gap={1}>
              <Link to={back ? `${projectN03Path(project.id)}?${back.query}` : projectN03Path(project.id)} className={textSize.sm} style={{ color: "inherit" }} data-n03-garden-back>
                ← {back?.title || project.name}
              </Link>
              <KanbanTitle setupTo={setupTo}>Kanban Garden</KanbanTitle>
            </Stack>
          </header>
          <Surface className={sprinkles({ p: 4 })}>
            <KanbanBoard columns={columns} canMove={canMove} />
          </Surface>
        </Stack>
      </CenterContent>
    </AppLayout>
  );
}
