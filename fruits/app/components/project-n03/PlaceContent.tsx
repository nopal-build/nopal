import { useRef, useState, type FormEvent, type ReactNode } from "react";
import OxEditor from "../OxEditor";
import OxRenderer from "../OxRenderer";
import { NOPAL_DIRECTIVES } from "../../oxmarkdown/nopalDirectives";
import { Cluster } from "stamps/Cluster";
import { Input } from "stamps/Input";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";

export type CardDocument = {
  id: string;
  number: number;
  /** What the card is called, when what it says doesn't already open
   * with it (a title in its front matter, or its file name). */
  heading: string | null;
  /** What the card says, without its front matter. */
  body: string;
};


export const CARD_DELETE_ASK = "Delete this card? It goes for good.";

/** The sheet being edited: the place's summary, or one of its cards. */
type Editing = "summary" | { card: string } | null;

/**
 * What a camp or side-quest holds, under the map: its summary (its
 * `camp.md` or `quest.md`) on a sheet of its own, then its cards, newest
 * first, each on a sheet. Someone who writes the project (`canEdit`) can
 * edit a sheet where it is, add a card, and delete one. Every write is a
 * post to the page's own action; the page then reads the project again,
 * so what is shown is what was saved.
 *
 * Give it the place's id as its `key`: a different place starts fresh.
 */
export function PlaceContent({
  placeId,
  summary,
  cards,
  canEdit,
}: {
  placeId: string;
  /** What the place's `camp.md` or `quest.md` says; empty when it says
   * nothing, or isn't there. */
  summary: string;
  cards: CardDocument[];
  canEdit: boolean;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const newCardTitle = useRef<HTMLFormElement>(null);
  // Once a write is done: a saved sheet closes, and a card just added
  // opens to be written on straight away.
  const { post, busy, error } = usePlaceWrite((result) => {
    setEditing(result.cardId ? { card: result.cardId } : null);
    newCardTitle.current?.reset();
  });
  const addCard = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = String(new FormData(event.currentTarget).get("title") ?? "");
    post({ intent: "add-card", place: placeId, title });
  };
  const editingCard = editing && editing !== "summary" ? editing.card : null;

  return (
    <Stack gap={4} data-n03-content={placeId}>
      <Sheet
        label="Summary"
        body={summary}
        empty="No summary yet."
        canEdit={canEdit}
        editing={editing === "summary"}
        busy={busy}
        error={editing === "summary" ? error : null}
        onEdit={() => setEditing("summary")}
        onCancel={() => setEditing(null)}
        onSave={(body) => post({ intent: "save-summary", place: placeId, body })}
        data-n03-summary
      />

      {canEdit && (
        <form ref={newCardTitle} onSubmit={addCard} data-n03-add-card>
          <Cluster gap={2} align="center">
            <div style={{ flex: "1 1 240px" }}>
              <Input label="New card's title" hideLabel name="title" placeholder="A new card's title" required />
            </div>
            <button type="submit" className={button({ variant: "secondary", size: "compact" })} disabled={busy}>
              Add card
            </button>
          </Cluster>
          {editing === null && error && (
            <p className={`${textSize.xs} ${sprinkles({ m: 0, mt: 1 })} n03-sheet__error`} role="alert">
              {error}
            </p>
          )}
        </form>
      )}

      {cards.length === 0 ? (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`} data-n03-no-cards>
          No cards here yet.
        </p>
      ) : (
        cards.map((card) => (
          <Sheet
            key={card.id}
            label={`Card ${card.number}`}
            heading={card.heading}
            body={card.body}
            empty="Nothing written on this card yet."
            canEdit={canEdit}
            editing={editingCard === card.id}
            busy={busy}
            error={editingCard === card.id ? error : null}
            onEdit={() => setEditing({ card: card.id })}
            onCancel={() => setEditing(null)}
            onSave={(body) => post({ intent: "save-card", card: card.id, body })}
            onDelete={() => {
              if (window.confirm(CARD_DELETE_ASK)) post({ intent: "delete-card", card: card.id });
            }}
            data-n03-card={card.id}
          />
        ))
      )}
    </Stack>
  );
}

/** One document on a sheet: read as it is rendered, or, while it is being
 * edited, written in the editor with Save and Cancel under it. */
function Sheet({
  label,
  heading,
  body,
  empty,
  canEdit,
  editing,
  busy,
  error,
  onEdit,
  onCancel,
  onSave,
  onDelete,
  ...rest
}: {
  label: string;
  heading?: string | null;
  body: string;
  /** What the sheet says when the document says nothing. */
  empty: string;
  canEdit: boolean;
  editing: boolean;
  busy: boolean;
  error: string | null;
  onEdit: () => void;
  onCancel: () => void;
  onSave: (body: string) => void;
  onDelete?: () => void;
} & Record<`data-${string}`, string | boolean>) {
  let content: ReactNode;
  if (editing) content = <SheetEditor body={body} busy={busy} error={error} onSave={onSave} onCancel={onCancel} />;
  else if (body.trim()) content = <OxRenderer markdown={body} directives={NOPAL_DIRECTIVES} />;
  else content = <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`}>{empty}</p>;

  return (
    <Surface className="n03-sheet" {...rest}>
      <div className="n03-sheet__head">
        <span className={`${textSize.xs} n03-sheet__quiet`}>{label}</span>
        {canEdit && !editing && (
          <Cluster gap={3}>
            <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onEdit} disabled={busy}>
              Edit
            </button>
            {onDelete && (
              <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onDelete} disabled={busy}>
                Delete
              </button>
            )}
          </Cluster>
        )}
      </div>
      {heading && <h3 className={`${textSize.lg} ${sprinkles({ fontWeight: "bold", m: 0 })} n03-sheet__heading`}>{heading}</h3>}
      {content}
    </Surface>
  );
}

/** The editor for one sheet. It holds the words being written until they
 * are saved; Cancel leaves the document as it was. Mounted only once
 * Edit is pressed, so it always starts from the document's real text. */
function SheetEditor({
  body,
  busy,
  error,
  onSave,
  onCancel,
}: {
  body: string;
  busy: boolean;
  error: string | null;
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(body);
  return (
    <Stack gap={3}>
      <OxEditor mode="editing" markdown={draft} onChange={setDraft} directives={NOPAL_DIRECTIVES} />
      <Cluster gap={3} align="center" className="n03-sheet__actions">
        <button type="button" className={button({ variant: "secondary", size: "compact" })} onClick={() => onSave(draft)} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        {error && (
          <span className={`${textSize.xs} n03-sheet__error`} role="alert">
            {error}
          </span>
        )}
      </Cluster>
    </Stack>
  );
}
