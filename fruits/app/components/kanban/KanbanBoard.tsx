// A `kanban-garden` board as drawn (see the `vault` skill): its columns
// left to right, each with its cards. One component for every page that
// shows a board, so what is added for one is there for the other: the
// Organization's "All Projects" (`guide-projects/GuideProjectsBoard.tsx`)
// and a `project-n03` project's Kanban Garden
// (`routes/project-n03.$folderId_.garden.tsx`). A page reads its board
// (`guideProjectsBoard.server.ts`) and says what each card shows and
// where it leads; around the board it puts what is its own (a heading,
// filters).
//
// The board is for looking at and for moving cards. Nothing on it changes
// the board itself: its columns are set up on a page of their own
// (`KanbanSetup.tsx`), which a Guide reaches by the link over the board
// (`setupTo`) and no other way (Gerald, 2026-12-10).
import { useState } from "react";
import { Link, useRevalidator } from "react-router";
import { Badge } from "stamps/Badge";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import "./kanban.css";

export type KanbanCard = {
  /** The card's file: what moves when the card does. */
  fileId: string;
  title: string;
  /** A quiet line under the title, if the page has one to say. */
  meta?: string | null;
  /** Where the card leads, if anywhere. */
  to?: string | null;
  /** Put away by its archive flag: it says so, where it sits. */
  archived?: boolean;
};

export type KanbanColumnType = "start" | "normal" | "end";

export type KanbanColumn = {
  name: string;
  /** What the board's README says the column is: where things start,
   * where they end, or neither. The `end` column is the board's Done
   * column: what is in it is complete. */
  type: KanbanColumnType;
  /** The column's folder: where a card moved here goes. */
  folderId: string;
  cards: KanbanCard[];
};

const subtle = { color: semanticColors.textSubtle } as const;

/** The badge beside a column's name that says where things start or end;
 * an ordinary column has none. */
export function ColumnTypeBadge({ type }: { type: KanbanColumnType }) {
  if (type === "normal") return null;
  return <Badge variant={type === "start" ? "accent" : "success"}>{type}</Badge>;
}

function CardTile({ card, nextName, onMove, moving }: { card: KanbanCard; nextName: string | null; onMove: () => void; moving: boolean }) {
  const body = (
    <Stack gap={1}>
      <span className="kanban__card-name">{card.title}</span>
      {card.meta && <span className="kanban__card-meta">{card.meta}</span>}
      {card.archived && (
        <span className="kanban__card-archived" data-kanban-card-archived>
          <Badge>archived</Badge>
        </span>
      )}
    </Stack>
  );
  return (
    <div className="kanban__card" data-kanban-card={card.fileId}>
      {card.to ? (
        <Link to={card.to} style={{ color: "inherit", textDecoration: "none" }}>
          {body}
        </Link>
      ) : (
        body
      )}
      {nextName && (
        <button type="button" className={`${button({ variant: "outline", size: "compact" })} kanban__card-move`} onClick={onMove} disabled={moving}>
          {moving ? "Moving…" : `Move to ${nextName} →`}
        </button>
      )}
    </div>
  );
}

/**
 * The board. A card moves one column on, by its button, for someone who
 * may move it (`canMove`): that is the card's file moved into the next
 * column's folder through the Vault's own route, which decides for
 * itself whether this person may, and the page then reads the board
 * again. `noun` is what a card is called in a column's count, one and
 * many.
 *
 * `setupTo` is the board's setup page, given for someone who may change
 * its columns: they get a link to it over the board, and that link is
 * the whole of it. A board with no columns says so and shows the same
 * link; it doesn't send them there.
 */
export function KanbanBoard({
  columns,
  canMove,
  noun = ["card", "cards"],
  setupTo = null,
}: {
  columns: KanbanColumn[];
  canMove: boolean;
  noun?: readonly [one: string, many: string];
  setupTo?: string | null;
}) {
  const revalidator = useRevalidator();
  const [movingFileId, setMovingFileId] = useState<string | null>(null);

  async function moveCard(fileId: string, destFolderId: string) {
    setMovingFileId(fileId);
    try {
      const res = await fetch(`/api/vault/${fileId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder_id: destFolderId }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        window.alert(body?.error ?? `Couldn't move that card (${res.status}).`);
        return;
      }
      revalidator.revalidate();
    } finally {
      setMovingFileId(null);
    }
  }

  return (
    <Stack gap={3}>
      {setupTo && (
        <div className="kanban__setup-link">
          <Link to={setupTo} className={`${button({ variant: "quiet" })} ${textSize.xs}`} data-kanban-setup-link>
            Kanban setup
          </Link>
        </div>
      )}
      {columns.length === 0 ? (
        <p className={textSize.sm} style={subtle} data-kanban-empty>
          This board has no columns yet.
        </p>
      ) : (
        <div className="kanban" data-kanban>
          {columns.map((column, i) => {
            const next = canMove ? (columns[i + 1] ?? null) : null;
            return (
              <div key={column.folderId} className="kanban__column" data-kanban-column={column.folderId}>
                <div className="kanban__column-header">
                  <Cluster gap={2} align="center">
                    <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })}`}>{column.name}</span>
                    <ColumnTypeBadge type={column.type} />
                  </Cluster>
                  <span className={textSize.xs} style={subtle}>
                    {column.cards.length} {column.cards.length === 1 ? noun[0] : noun[1]}
                  </span>
                </div>
                <div className="kanban__column-body">
                  {column.cards.length === 0 ? (
                    <p className={textSize.xs} style={subtle}>
                      Nothing here.
                    </p>
                  ) : (
                    column.cards.map((card) => (
                      <CardTile
                        key={card.fileId}
                        card={card}
                        nextName={next?.name ?? null}
                        moving={movingFileId === card.fileId}
                        onMove={() => next && moveCard(card.fileId, next.folderId)}
                      />
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Stack>
  );
}
