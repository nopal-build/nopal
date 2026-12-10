// A `kanban-garden` board as drawn (see the `vault` skill): its columns
// left to right, each with its cards. One component for every page that
// shows a board, so what is added for one is there for the other: the
// Organization's "All Projects" (`guide-projects/GuideProjectsBoard.tsx`)
// and a `project-n03` project's Kanban Garden
// (`routes/project-n03.$folderId_.garden.tsx`). A page reads its board
// (`guideProjectsBoard.server.ts`) and says what each card shows and
// where it leads; around the board it puts what is its own (a heading,
// filters).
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
};

export type KanbanColumn = {
  name: string;
  /** What the board's README says the column is: where things start,
   * where they end, or neither. */
  type: "start" | "normal" | "end";
  /** The column's folder: where a card moved here goes. */
  folderId: string;
  cards: KanbanCard[];
};

const subtle = { color: semanticColors.textSubtle } as const;

function typeBadgeVariant(type: KanbanColumn["type"]): "accent" | "success" | undefined {
  if (type === "start") return "accent";
  if (type === "end") return "success";
  return undefined;
}

function CardTile({ card, nextName, onMove, moving }: { card: KanbanCard; nextName: string | null; onMove: () => void; moving: boolean }) {
  const body = (
    <Stack gap={1}>
      <span className="kanban__card-name">{card.title}</span>
      {card.meta && <span className="kanban__card-meta">{card.meta}</span>}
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
 */
export function KanbanBoard({
  columns,
  canMove,
  noun = ["card", "cards"],
}: {
  columns: KanbanColumn[];
  canMove: boolean;
  noun?: readonly [one: string, many: string];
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

  if (columns.length === 0) {
    return (
      <p className={textSize.sm} style={subtle} data-kanban-empty>
        This board has no columns yet.
      </p>
    );
  }

  return (
    <div className="kanban" data-kanban>
      {columns.map((column, i) => {
        const next = canMove ? (columns[i + 1] ?? null) : null;
        return (
          <div key={column.folderId} className="kanban__column" data-kanban-column={column.folderId}>
            <div className="kanban__column-header">
              <Cluster gap={2} align="center">
                <span className={`${textSize.sm} ${sprinkles({ fontWeight: "bold" })}`}>{column.name}</span>
                {column.type !== "normal" && <Badge variant={typeBadgeVariant(column.type)}>{column.type}</Badge>}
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
  );
}
