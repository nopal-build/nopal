// The heading of a page that shows a `kanban-garden` board
// (`KanbanBoard.tsx`): the page's title, and at its right, for someone who
// may set the board up, the one link to its setup
// (`routes/kanban.$boardId.setup.tsx`). The link sits with the title, not
// in the board's box: the box holds the board and nothing else (Gerald,
// 2026-12-10). One component, so "All Projects" and a project's Kanban
// Garden head their boards the same way.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import "./kanban.css";

/**
 * `setupTo` is the board's setup page, given for someone who may change
 * its columns (`canEditBoardColumns`) and left out for everyone else. The
 * link is the only way there: a board with no columns shows the same
 * link, and sends nobody.
 */
export function KanbanTitle({ children, setupTo = null }: { children: ReactNode; setupTo?: string | null }) {
  return (
    <div className="kanban-title">
      <h1 className={`${textSize["2xl"]} ${sprinkles({ fontWeight: "bold" })}`}>{children}</h1>
      {setupTo && (
        <Link to={setupTo} className={`${button({ variant: "quiet" })} ${textSize.xs}`} data-kanban-setup-link>
          Kanban setup
        </Link>
      )}
    </div>
  );
}
