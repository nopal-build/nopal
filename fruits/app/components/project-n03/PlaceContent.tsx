import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import OxEditor from "../OxEditor";
import OxRenderer, { OxTreeRenderer } from "../OxRenderer";
import { onboardingSections, type OnboardingUpload } from "../../data/onboardingDocument";
import { link } from "stamps/link.css";
import { NOPAL_DIRECTIVES } from "../../oxmarkdown/nopalDirectives";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { usePlaceWrite } from "./usePlaceWrite";
import "./placeContent.css";

export type CardDocument = {
  id: string;
  /** What the card goes by: it has no title. */
  number: number;
  /** What the card says, without its front matter. */
  body: string;
};

export const CARD_DELETE_ASK = "Delete this card? It goes for good.";

/** The sheet being edited: the place's summary, or one of its cards. */
type Editing = "summary" | { card: string } | null;

/** A key press, as much of it as deciding what it asks for needs. */
type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

/**
 * Whether a key pressed while a sheet is being written on asks to save
 * it: Enter held with Command, or with Control where there is no Command
 * key (Gerald, 2026-12-09). Enter on its own is a new line, and Enter
 * that settles a word still being composed is that word's.
 */
export function savesSheet(press: KeyPress): boolean {
  if (press.key !== "Enter" || press.isComposing || press.altKey || press.shiftKey) return false;
  return press.metaKey || press.ctrlKey;
}

/**
 * What a camp or side-quest holds, under the map: its summary (its
 * `camp.md` or `quest.md`) on a sheet of its own, then its cards in the
 * order they were made, each on a sheet. Someone who writes the project
 * (`canEdit`) can edit a sheet where it is, add a card, and delete one.
 * Every write is a post to the page's own action; the page then reads
 * the project again, so what is shown is what was saved.
 *
 * A card is added from the page's action bar (`ActionBar.tsx`, New):
 * each time it is asked for (`newCardAsk` goes up) there is an empty
 * sheet after the last card, brought into view with the keyboard in it.
 * The card only comes to exist when what was written is saved (Save, or
 * Command+Enter: `savesSheet`), so Cancel leaves nothing behind. Saved, it is the newest card, and so is
 * where it was written: last. A sheet that was already being edited
 * stays open beside it, with its words.
 *
 * Give it the place's id as its `key`: a different place starts fresh.
 */
export function PlaceContent({
  placeId,
  summary,
  firstCard,
  cards,
  canEdit,
  newCardAsk = 0,
  onWriting,
}: {
  onWriting?: (writing: boolean) => void;
  placeId: string;
  /** What the place's `camp.md` or `quest.md` says; empty when it says
   * nothing, or isn't there. */
  summary: string;
  /** The Guide's read-only onboarding card precedes the numbered cards in Camp 0. */
  firstCard?: ReactNode;
  cards: CardDocument[];
  canEdit: boolean;
  /** How many times a new card has been asked for on this page. */
  newCardAsk?: number;
}) {
  const [editing, setEditing] = useState<Editing>(null);
  const [adding, setAdding] = useState(false);
  // Planning replaces this pane; don't discard a sheet still being written.
  useEffect(() => {
    onWriting?.(adding || editing !== null);
    return () => onWriting?.(false);
  }, [adding, editing, onWriting]);
  // Which of the two the last write came from: it is the one to close
  // once the write is done, and the one an error is about.
  const [wrote, setWrote] = useState<"sheet" | "new">("sheet");
  const { post, busy, error } = usePlaceWrite(() => (wrote === "new" ? setAdding(false) : setEditing(null)));
  const editingCard = editing && editing !== "summary" ? editing.card : null;
  const save = (from: "sheet" | "new", fields: Record<string, string>) => {
    setWrote(from);
    post(fields);
  };
  // Asked for since this place came up: not the asks made on another.
  const asked = useRef(newCardAsk);
  useEffect(() => {
    if (newCardAsk === asked.current) return;
    asked.current = newCardAsk;
    if (canEdit) setAdding(true);
  }, [newCardAsk, canEdit]);

  return (
    <Stack gap={4} data-n03-content={placeId}>
      <Sheet
        label="Summary"
        body={summary}
        empty="No summary yet."
        canEdit={canEdit}
        editing={editing === "summary"}
        busy={busy}
        error={wrote === "sheet" && editing === "summary" ? error : null}
        onEdit={() => setEditing("summary")}
        onCancel={() => setEditing(null)}
        onSave={(body) => save("sheet", { intent: "save-summary", place: placeId, body })}
        data-n03-summary
      />

      {firstCard}
      {cards.length === 0 ? (
        !firstCard && !adding && (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`} data-n03-no-cards>
            No cards here yet.
          </p>
        )
      ) : (
        cards.map((card) => (
          <Sheet
            key={card.id}
            label={`Card ${card.number}`}
            body={card.body}
            empty="Nothing written on this card yet."
            canEdit={canEdit}
            editing={editingCard === card.id}
            busy={busy}
            error={wrote === "sheet" && editingCard === card.id ? error : null}
            onEdit={() => setEditing({ card: card.id })}
            onCancel={() => setEditing(null)}
            onSave={(body) => save("sheet", { intent: "save-card", card: card.id, body })}
            onDelete={() => {
              if (window.confirm(CARD_DELETE_ASK)) save("sheet", { intent: "delete-card", card: card.id });
            }}
            data-n03-card={card.id}
          />
        ))
      )}

      {canEdit && adding && (
        <Sheet
          label="New card"
          body=""
          canEdit
          editing
          writeHere={newCardAsk}
          busy={busy}
          error={wrote === "new" ? error : null}
          onCancel={() => setAdding(false)}
          onSave={(body) => save("new", { intent: "add-card", place: placeId, body })}
          data-n03-new-card
        />
      )}
    </Stack>
  );
}

function SheetFrame({
  label,
  actions,
  children,
  ...rest
}: {
  label: string;
  actions?: ReactNode;
  children: ReactNode;
} & Record<`data-${string}`, string | boolean>) {
  return (
    <Surface className="n03-sheet" {...rest}>
      <div className="n03-sheet__head">
        <span className={`${textSize.xs} n03-sheet__quiet`}>{label}</span>
        {actions}
      </div>
      {children}
    </Surface>
  );
}

/** Use the project card layout, keeping client markdown and downloads
 * restricted to the onboarding document and its verified uploads. */
export function OnboardingCard({ description, uploads }: {
  description: string;
  uploads: OnboardingUpload[];
}) {
  return (
    <SheetFrame label="Project onboarding" data-n03-onboarding>
      {!description.trim() && (
        <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`}>No description yet.</p>
      )}
      {onboardingSections(description, uploads).map((section, index) => {
        if ("doc" in section) return (
          <div key={index} className="ox-content ox-tokens" style={{ overflowWrap: "anywhere" }}>
            <div className="ox-dot-grid">
              <OxTreeRenderer doc={section.doc} directives={NOPAL_DIRECTIVES} />
            </div>
          </div>
        );
        const { file, caption } = section;
        const src = `?onboardingFile=${encodeURIComponent(file.id)}&preview=1`;
        const style = { display: "block", maxWidth: "100%", height: "auto" };
        return (
          <figure key={file.id + index} className={sprinkles({ mx: 0, my: 3 })}>
            {file.contentType?.startsWith("video/") ? (
              <video src={src} controls playsInline preload="metadata" aria-label={file.name} style={style} />
            ) : (
              <a href={src} target="_blank" rel="noopener noreferrer">
                <img src={src} alt={file.name} loading="lazy" style={style} />
              </a>
            )}
            {caption && <figcaption className={`n03-sheet__actions ${textSize.sm} ${sprinkles({ mt: 2 })}`} style={{ overflowWrap: "anywhere" }}>{caption}</figcaption>}
          </figure>
        );
      })}
      {uploads.length > 0 && (
        <Stack gap={2} className={`n03-sheet__actions ${textSize.sm} ${sprinkles({ mt: 3 })}`}>
          {uploads.map(file => (
            <a key={file.id} className={link} href={`?onboardingFile=${encodeURIComponent(file.id)}`} style={{ overflowWrap: "anywhere" }}>
              {file.name}
            </a>
          ))}
        </Stack>
      )}
    </SheetFrame>
  );
}

/** One document on a sheet: read as it is rendered, or, while it is being
 * edited, written in the editor with Save and Cancel under it. */
function Sheet({
  label,
  body,
  empty = "",
  canEdit,
  editing,
  writeHere,
  busy,
  error,
  onEdit,
  onCancel,
  onSave,
  onDelete,
  ...rest
}: {
  label: string;
  body: string;
  /** What the sheet says when the document says nothing. */
  empty?: string;
  canEdit: boolean;
  editing: boolean;
  /** For a sheet that was asked for in order to write on it: brings it
   * into view and puts the keyboard in its editor, when it appears and
   * again each time this changes (each time it is asked for). */
  writeHere?: number;
  busy: boolean;
  error: string | null;
  /** Left out for a sheet that is only ever being written on. */
  onEdit?: () => void;
  onCancel: () => void;
  onSave: (body: string) => void;
  onDelete?: () => void;
} & Record<`data-${string}`, string | boolean>) {
  let content: ReactNode;
  if (editing) content = <SheetEditor body={body} writeHere={writeHere} busy={busy} error={error} onSave={onSave} onCancel={onCancel} />;
  else if (body.trim()) content = <OxRenderer markdown={body} directives={NOPAL_DIRECTIVES} />;
  else content = <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`}>{empty}</p>;

  const actions = canEdit && !editing && (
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
  );
  return (
    <SheetFrame label={label} actions={actions} {...rest}>
      {content}
    </SheetFrame>
  );
}

/** The editor for one sheet. It holds the words being written until they
 * are saved, by Save or by Command+Enter from anywhere in it
 * (`savesSheet`); Cancel leaves the document as it was. Mounted only
 * once Edit is pressed, so it always starts from the document's real
 * text. */
function SheetEditor({
  body,
  writeHere,
  busy,
  error,
  onSave,
  onCancel,
}: {
  body: string;
  /** See `Sheet`'s. */
  writeHere?: number;
  busy: boolean;
  error: string | null;
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(body);
  const editor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (writeHere === undefined) return;
    // Mid-window, clear of the action bar and the backpack at its foot.
    editor.current?.scrollIntoView({ block: "center" });
    editor.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus({ preventScroll: true });
  }, [writeHere]);
  // Taken on the way down, before the editor gets it: there Enter is a
  // new line, which would be written under the words just saved.
  const onKeyDownCapture = (event: ReactKeyboardEvent) => {
    if (!savesSheet(event.nativeEvent)) return;
    event.preventDefault();
    event.stopPropagation();
    // Held down it asks once, and not again while a save is on its way.
    if (!busy && !event.repeat) onSave(draft);
  };
  return (
    <Stack gap={3} ref={editor} onKeyDownCapture={onKeyDownCapture}>
      <OxEditor mode="editing" markdown={draft} onChange={setDraft} directives={NOPAL_DIRECTIVES} />
      <Cluster gap={3} align="center" className="n03-sheet__actions">
        <button
          type="button"
          className={button({ variant: "secondary", size: "compact" })}
          onClick={() => onSave(draft)}
          disabled={busy}
          aria-keyshortcuts="Meta+Enter Control+Enter"
        >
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
