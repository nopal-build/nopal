// app/routes/api.kanban.$boardId.columns.tsx
// Changing a `kanban-garden` board's columns: add one, rename one, move
// one along the board. One route for every board, called by the board's
// setup page (`kanban.$boardId.setup.tsx`, `components/kanban/
// KanbanSetup.tsx`), so "All Projects" and a project's Kanban Garden are
// set up the same way.
//
// POST, JSON:
//   { intent: "add", name }
//   { intent: "rename", column: <folderId>, name }
//   { intent: "move", column: <folderId>, direction: "earlier" | "later" }
//   { intent: "done", column: <folderId> | null }   which column is the
//                                                    Done column, or none
//   { intent: "preset", preset: <id> }   the board's columns become a
//                                         preset's (`kanbanPresets.ts`);
//                                         only while they hold nothing
//
// A Guide's alone (`canEditBoardColumns`, `data/kanbanBoard.server.ts`).
// Someone who can open the board in the Vault and isn't one is told so
// (403); to anyone else there is no such board (404). What a column is,
// and what each change writes, is `guideProjectsBoard.server.ts`'s.
import type { ActionFunctionArgs } from "react-router";
import { getUserFromRequest } from "../modules/auth/auth.server";
import { canViewFolderOrgAware, getFolderById } from "robustness-core/data/vault.server";
import {
  addBoardColumn,
  applyBoardPreset,
  moveBoardColumn,
  renameBoardColumn,
  setBoardDoneColumn,
  type BoardColumnWrite,
} from "robustness-core/data/guideProjectsBoard.server";
import { canEditBoardColumns, isKanbanBoard } from "../data/kanbanBoard.server";

export async function action({ request, params }: ActionFunctionArgs) {
  const user = await getUserFromRequest(request);
  if (!user) return Response.json({ error: "Not authenticated" }, { status: 401 });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const board = params.boardId ? await getFolderById(params.boardId) : undefined;
  if (!board || !isKanbanBoard(board)) return Response.json({ error: "Not found" }, { status: 404 });
  if (!(await canEditBoardColumns(user._id, board))) {
    return (await canViewFolderOrgAware(user._id, board))
      ? Response.json({ error: "Only a Guide changes a board's columns" }, { status: 403 })
      : Response.json({ error: "Not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as { intent?: unknown; name?: unknown; column?: unknown; direction?: unknown; preset?: unknown } | null;
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  let written: BoardColumnWrite;
  switch (body?.intent) {
    case "add":
      written = await addBoardColumn(board, text(body.name));
      break;
    case "rename":
      written = await renameBoardColumn(board, text(body.column), text(body.name));
      break;
    case "move":
      if (body.direction !== "earlier" && body.direction !== "later") return Response.json({ error: "Bad request" }, { status: 400 });
      written = await moveBoardColumn(board, text(body.column), body.direction);
      break;
    case "done":
      // No column is said with null, and only with null: a column left
      // out by mistake doesn't clear the board's Done column.
      if (body.column !== null && typeof body.column !== "string") return Response.json({ error: "Bad request" }, { status: 400 });
      written = await setBoardDoneColumn(board, body.column);
      break;
    case "preset":
      written = await applyBoardPreset(board, text(body.preset));
      break;
    default:
      return Response.json({ error: "Bad request" }, { status: 400 });
  }
  return written.ok ? Response.json({ ok: true }) : Response.json({ error: written.error }, { status: written.status });
}
