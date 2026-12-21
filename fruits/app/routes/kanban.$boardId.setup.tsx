// app/routes/kanban.$boardId.setup.tsx
// A `kanban-garden` board's setup: its columns, to add to, rename and put
// in order, its Done column, and a preset to start it from
// (`components/kanban/KanbanSetup.tsx`). A page of its own, apart
// from the page the board is shown on, so that one has nothing on it that
// changes the board (Gerald, 2026-12-10). One page for every board, by
// the board's folder: the Organization's "All Projects" and a
// `project-n03` project's Kanban Garden both link here.
//
// A Guide's alone (`canEditBoardColumns`): the link to it is only drawn
// for one (`KanbanTitle`'s `setupTo`), and it is the only way here; a
// board with no columns doesn't send anyone. Someone who can open the
// board in the Vault and isn't its Guide is told so (403); to anyone
// else there is no such page (404). The changes themselves go to
// `api.kanban.$boardId.columns.tsx`, which asks again.
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Link, data, redirect, useLoaderData } from "react-router";
import { getUser } from "../modules/auth/auth.server";
import { canViewFolderOrgAware, getFolderById } from "robustness-core/data/vault.server";
import { columnsHoldNothing, listBoardColumns } from "robustness-core/data/guideProjectsBoard.server";
import { boardPage, canEditBoardColumns, isKanbanBoard } from "../data/kanbanBoard.server";
import { navFor } from "../data/nav.server";
import { AppLayout } from "../components/AppLayout";
import { KanbanSetup } from "../components/kanban/KanbanSetup";
import { CenterContent } from "stamps/CenterContent";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";

export const meta: MetaFunction = () => [{ title: "O.No · Kanban setup" }];

export async function loader({ request, params }: LoaderFunctionArgs) {
  const user = await getUser(request);
  if (!user) return redirect("/login");
  const board = params.boardId ? await getFolderById(params.boardId) : undefined;
  if (!board || !isKanbanBoard(board)) throw data("Not found", { status: 404 });
  if (!(await canEditBoardColumns(user._id, board))) {
    throw (await canViewFolderOrgAware(user._id, board)) ? data("Forbidden — Guides only", { status: 403 }) : data("Not found", { status: 404 });
  }

  const [columns, back] = await Promise.all([listBoardColumns(board), boardPage(board)]);
  return {
    // A preset is for a board with nothing on it: the route asks again.
    canUsePreset: await columnsHoldNothing(columns.map((column) => column.folder)),
    user: { name: user.name ?? null, email: user.email, role: user.role },
    boardId: board._id,
    back,
    columns: columns.map((column) => ({ name: column.name, type: column.type, folderId: column.folder._id })),
    ...(await navFor(user._id)),
  };
}

export default function KanbanSetupRoute() {
  const { boardId, back, columns, canUsePreset } = useLoaderData<typeof loader>();
  return (
    <AppLayout>
      <CenterContent maxWidth={720}>
        <Stack gap={6}>
          <header>
            <Stack gap={1}>
              <Link to={back.to} className={textSize.sm} style={{ color: "inherit" }} data-kanban-setup-back>
                ← {back.label}
              </Link>
              <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold" })}`}>Kanban setup</h1>
            </Stack>
          </header>
          <Surface className={sprinkles({ p: 4 })}>
            <KanbanSetup boardId={boardId} columns={columns} canUsePreset={canUsePreset} />
          </Surface>
        </Stack>
      </CenterContent>
    </AppLayout>
  );
}
