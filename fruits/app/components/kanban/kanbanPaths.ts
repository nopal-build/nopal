// Where a `kanban-garden` board's own pages are. Plain functions, safe on
// the client (see `projectPaths.ts`).

// A board's setup page (`routes/kanban.$boardId.setup.tsx`): its columns,
// for its Guide. By the board's folder, as the route that changes them is
// (`/api/kanban/:boardId/columns`), so every board has the one page.
export function kanbanSetupPath(boardId: string): string {
  return `/kanban/${boardId}/setup`;
}
