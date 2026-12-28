import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import OxEditor from "../OxEditor";
import OxRenderer from "../OxRenderer";
import { NOPAL_DIRECTIVES } from "../../oxmarkdown/nopalDirectives";
import { CHECKS, type CheckKey } from "robustness-core/data/projectN03";
import { Chip } from "stamps/Chip";
import { Cluster } from "stamps/Cluster";
import { Stack } from "stamps/Stack";
import { Surface } from "stamps/Surface";
import { button } from "stamps/button.css";
import { semanticColors } from "stamps/tokens";
import { sprinkles } from "stamps/sprinkles.css";
import { textSize } from "stamps/typography.css";
import { filedAfter, useFilingQueue, type FilingQueue } from "./useFilingQueue";
import { usePlaceWrite } from "./usePlaceWrite";

export { filedAfter, type Filing } from "./useFilingQueue";
import "./placeContent.css";

export type CardDocument = {
  id: string;
  /** What the card goes by: it has no title. */
  number: number;
  /** What the card says, without its front matter. */
  body: string;
  /** Who added it, as written on it then; a card from before that was
   * written down has none. */
  author?: string | null;
  /** The checks it is filed under, in the checks' order. */
  filed?: CheckKey[];
  /** The side-quest it is kept in, when it is shown among its camp's
   * cards (looking at one check). */
  where?: string | null;
};

export const CARD_DELETE_ASK = "Delete this card? It goes for good.";

/** The sheet being edited: the place's summary, or one of its cards. */
type Editing = "summary" | { card: string } | null;

/** A key press, as much of it as deciding what it asks for needs. */
type KeyPress = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "isComposing">;

/** What a key pressed on the page asks of the cards: to move to the next
 * card or the one before, to file the current card under a check or take
 * it out (`check`), or to take it out from under all of them (`none`). */
export type CardKey = { move: 1 | -1 } | { check: CheckKey } | { none: true };

/**
 * What a key pressed on the page asks of the cards, if anything: the
 * right arrow (or `j`) is the next card and the left arrow (or `k`) the
 * one before; `1` to `5` are the five checks in their order, and `0` is
 * none of them. Held with Command, Control or Alt it is the browser's or
 * the system's, and an arrow held with Shift is selecting text. No key
 * edits or deletes.
 */
export function cardKeyFor(
  press: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "defaultPrevented"> & { shiftKey?: boolean },
): CardKey | null {
  if (press.defaultPrevented || press.metaKey || press.ctrlKey || press.altKey) return null;
  if (press.key === "ArrowRight" || press.key === "ArrowLeft") return press.shiftKey ? null : { move: press.key === "ArrowRight" ? 1 : -1 };
  if (press.key.toLowerCase() === "j") return { move: 1 };
  if (press.key.toLowerCase() === "k") return { move: -1 };
  if (press.key === "0") return { none: true };
  const check = /^[1-9]$/.test(press.key) ? CHECKS[Number(press.key) - 1] : undefined;
  return check ? { check: check.key } : null;
}

/** Whether the keyboard is somewhere a key is text to type: a field, or
 * an editor. A digit pressed there is a digit, and files nothing. A
 * player counts too: its arrows are its own. `actsOnCards` is the whole
 * rule for the cards' keys; the action bar has one of its own for `n`
 * (`ActionBar.tsx`). */
export function isTyping(target: unknown): boolean {
  const at = target as { isContentEditable?: boolean; tagName?: string } | null;
  return !!at && (at.isContentEditable === true || ["INPUT", "TEXTAREA", "SELECT", "VIDEO", "AUDIO"].includes(at.tagName ?? ""));
}

/**
 * Whether a key pressed at `target` is the cards' to act on. Not where a
 * key is text (`isTyping`), not in a sheet being written on (with the
 * keyboard on its Save or Cancel an arrow would move to another card,
 * and from the summary's or a new card's a digit would file one), and
 * not in the backpack, which is a tool of its own. From anywhere else,
 * the map and the body of the page included, it is; a press with no
 * target to ask is taken as the page's.
 */
export function actsOnCards(target: unknown): boolean {
  if (isTyping(target)) return false;
  const at = target as { closest?: (selector: string) => unknown } | null;
  return !at?.closest?.("[data-n03-writing], [data-n03-backpack]");
}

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
 * `camp.md` or `quest.md`) as the place's own words, with no sheet; a
 * camp's checks (`strip`); then its cards in the order they were made,
 * each once, each on a sheet. Someone who writes the project (`canEdit`)
 * can edit the summary and a card where it is, add a card, and delete
 * one. Every write is a post to the page's own action; the page then
 * reads the project again, so what is shown is what was saved.
 *
 * One card is the current one: the one last pressed, or reached with
 * the left and right arrows (or `j` and `k`). Filing a card under a
 * check is done to a card that is already there, never while one is
 * written, and to the current card only: for someone who can file, its
 * foot holds the five checks side by side, each in one word with its
 * key, the ones it is under pressed in (`FilingKeys`). Pressing one
 * files the card under it or takes it out, and so does its key, `1` to
 * `5`; `0` takes the card out from under all, with no question asked
 * (`cardKeyFor`). Every other card, and every card for a reader, says
 * what it is filed under in plain words at its foot. So the page is as
 * quiet as its cards until one is chosen, `1` to `5` are said where they
 * are used,
 * and a phone has something to press. `0` is said there too, as "Clear
 * 0", while there is something to clear. The arrows are said nowhere:
 * they are there to be found by someone with a keyboard, and without
 * one a card is pressed either way (Austin, 2026-12-28). A card can hold the keyboard: Tab reaches
 * it, Enter or Space there makes it the current one, and an arrow takes
 * the keyboard along to the card it moves to. Holding the keyboard and
 * being current are two things, drawn as two: the ring, and the left
 * edge. What a filing asks for is said to a screen reader as it is
 * asked. Edit and Delete are
 * plain words on every card's head, Delete in red; there is no menu
 * (Austin, 2026-12-28).
 *
 * The keys do nothing where a key is text, in a sheet being written on,
 * in the backpack (`actsOnCards`) or while a dialog is open; the
 * digits do nothing for someone who can't file, or on a card whose words
 * are being edited (the arrows still move for everyone). The page's
 * action bar stays for what is always there to do (New): a card's
 * actions were tried in it on 2026-12-27 and were too many, and a line
 * saying the keys over the cards (2026-12-28) said nothing of which key
 * is which.
 *
 * While one check is being looked at (`looking`) the cards given are the
 * ones filed under it, which is the route's doing; here it changes only
 * the words of an empty list. Whenever the current card is no longer
 * among the cards (taken out from under the check looked at, deleted)
 * the card that took its place is current, so filing goes on down the
 * list (a card the person didn't press: the price of filing down a list
 * without reaching for the mouse). Going to another check, or back to
 * all the cards, leaves no card current, and so does a filing that
 * fails: the next key then files nothing. A card written
 * while a check is looked at is filed under nothing and so isn't among
 * those cards: `onAdded` is for the route to go back to all of them.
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
  cards,
  canEdit,
  newCardAsk = 0,
  onWriting,
  looking = null,
  onAdded,
  strip,
  filing,
  children,
}: {
  /** The page's filings (`useFilingQueue`), so that the ones still
   * waiting are sent when another place is looked at. Left out, the
   * place holds its own. */
  filing?: FilingQueue;
  /** Called once a new card has been saved. */
  onAdded?: () => void;
  /** A camp's checks, between its summary and its cards. */
  strip?: ReactNode;
  /** The check being looked at, if one is: `cards` are then the ones
   * filed under it. */
  looking?: CheckKey | null;
  /** What stands right over the cards: the line of the check looked at. */
  children?: ReactNode;
  onWriting?: (writing: boolean) => void;
  placeId: string;
  /** What the place's `camp.md` or `quest.md` says; empty when it says
   * nothing, or isn't there. */
  summary: string;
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
  const write = usePlaceWrite(() => {
    if (wrote !== "new") return setEditing(null);
    setAdding(false);
    onAdded?.();
  });
  const { post, error, busy } = write;
  // Deleting a card has a write of its own: it closes no sheet that is
  // being written on. `removed` is the card it was last asked of; if
  // that didn't work it is said on that card, once it has been answered
  // and until another delete is asked for.
  const removing = usePlaceWrite();
  const [removed, setRemoved] = useState<string | null>(null);
  const editingCard = editing && editing !== "summary" ? editing.card : null;
  const save = (from: "sheet" | "new", fields: Record<string, string>) => {
    setWrote(from);
    post(fields);
  };

  // A card being edited that is no longer among the cards has no sheet
  // to save or cancel from: it is not being edited.
  useEffect(() => {
    if (editingCard && !cards.some((card) => card.id === editingCard)) setEditing(null);
  }, [cards, editingCard]);

  // Filing has a write of its own too, so saving it closes no sheet. Its
  // queue is the page's (`useFilingQueue`), not this place's: the route
  // gives it, and it goes on sending when another place is looked at.
  // `own` is only for a place drawn with none given (the tests).
  const own = useFilingQueue(placeId);
  const queue = filing ?? own;
  const fileError = queue.error;
  // An ask for the card whose words are being edited waits there until
  // the sheet is closed.
  useEffect(() => {
    queue.hold(editingCard);
    return () => queue.hold(null);
  }, [editingCard]); // eslint-disable-line react-hooks/exhaustive-deps
  // An error left from another place's card is not this place's to show.
  useEffect(() => queue.dismiss(), []); // eslint-disable-line react-hooks/exhaustive-deps
  // A filing of one of these cards that didn't work leaves no card
  // current: the next key files nothing until a card is chosen again.
  const failed = useRef(queue.failed);
  useEffect(() => {
    if (failed.current === queue.failed) return;
    failed.current = queue.failed;
    if (latest.current.cards.some((card) => card.id === queue.error?.card)) setCurrent(null);
  }, [queue.failed]); // eslint-disable-line react-hooks/exhaustive-deps
  // What a filing asks for, said as it is asked to someone who can't see
  // the keys change. One that then doesn't work is said by its error.
  const [said, setSaid] = useState("");
  // Under `check`, or out from under it, whichever it isn't (`filedAfter`);
  // with no check, out from under all. Not a card whose words are being
  // edited.
  const toggle = (cardId: string, check: CheckKey | null) => {
    const { cards, asks, editingCard } = latest.current;
    const card = cards.find((c) => c.id === cardId);
    if (!card || editingCard === cardId) return;
    if (check === null) {
      // Under nothing already: nothing to ask.
      if (!CHECKS.some((each) => filedAfter(card.filed ?? [], asks, cardId, each.key))) return;
      setSaid(`Card ${card.number}: out from under all checks`);
      return queue.ask({ card: cardId, check: null, filed: false });
    }
    const filed = filedAfter(card.filed ?? [], asks, cardId, check);
    const name = CHECKS.find((each) => each.key === check)!.name;
    setSaid(filed ? `Card ${card.number}: out from under ${name}` : `Card ${card.number}: filed under ${name}`);
    queue.ask({ card: cardId, check, filed: !filed });
  };
  // To the next card (1) or the one before (-1); from no card, to the
  // first or the last. The keyboard goes with it, so a screen reader says
  // the card and Tab goes on from there.
  const move = (by: 1 | -1): boolean => {
    const { cards, current } = latest.current;
    const index = cards.findIndex((card) => card.id === current);
    const to = cards[index < 0 ? (by > 0 ? 0 : cards.length - 1) : index + by];
    if (!to) return false;
    setCurrent(to.id);
    const sheet = document.querySelector<HTMLElement>(`[data-n03-card="${to.id}"]`);
    sheet?.focus({ preventScroll: true });
    sheet?.scrollIntoView({ block: "nearest" });
    return true;
  };

  // The current card: by id, and where it stood among the cards, so that
  // when it leaves (taken out from under the check looked at, deleted)
  // the card that takes its place is current.
  const [current, setCurrent] = useState<string | null>(null);
  const stood = useRef(0);
  // Another check, or all the cards: a different list, and no card of it
  // has been chosen. One effect, so the two never answer each other.
  const looked = useRef(looking);
  useEffect(() => {
    if (looked.current !== looking) {
      looked.current = looking;
      setCurrent(null);
      return;
    }
    if (current === null) return;
    const index = cards.findIndex((card) => card.id === current);
    if (index >= 0) stood.current = index;
    else {
      // The keyboard, if it was in the card that left and so is nowhere
      // now, goes to the one that takes its place.
      tookPlace.current = true;
      setCurrent(cards[Math.min(stood.current, cards.length - 1)]?.id ?? null);
    }
  }, [cards, current, looking]);
  const tookPlace = useRef(false);
  useEffect(() => {
    if (!tookPlace.current) return;
    tookPlace.current = false;
    if (current && document.activeElement === document.body) document.querySelector<HTMLElement>(`[data-n03-card="${current}"]`)?.focus({ preventScroll: true });
  }, [current]);
  const latest = useRef({ cards, current, canEdit, asks: queue.asks, editingCard });
  latest.current = { cards, current, canEdit, asks: queue.asks, editingCard };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const asks = cardKeyFor(event);
      if (!asks || !actsOnCards(event.target) || document.querySelector('[aria-modal="true"]')) return;
      if ("move" in asks) {
        if (move(asks.move)) event.preventDefault();
        return;
      }
      const { cards, current, canEdit } = latest.current;
      const index = cards.findIndex((card) => card.id === current);
      // Held down it asks once: a second ask would take it out again.
      if (!canEdit || index < 0 || event.repeat) return;
      event.preventDefault();
      toggle(cards[index].id, "none" in asks ? null : asks.check);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Asked for since this place came up: not the asks made on another.
  const asked = useRef(newCardAsk);
  useEffect(() => {
    if (newCardAsk === asked.current) return;
    asked.current = newCardAsk;
    if (canEdit) setAdding(true);
  }, [newCardAsk, canEdit]);

  // What the current card will be filed under once the asks not yet shown
  // on the page have landed: its keys answer a press at once.
  const filedSoon = (card: CardDocument) => CHECKS.filter((check) => filedAfter(card.filed ?? [], queue.asks, card.id, check.key)).map((check) => check.key);

  return (
    <Stack gap={4} data-n03-content={placeId}>
      <p role="status" style={{ position: "absolute", width: 1, height: 1, margin: -1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>
        {said}
      </p>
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
        plain
        data-n03-summary
      />

      {strip}
      {children}

      {/* A filing that failed on a card no longer among these. */}
      {fileError && !cards.some((card) => card.id === fileError.card) && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0 })} n03-sheet__error`} role="alert">
          {fileError.error}
        </p>
      )}

      {cards.length === 0 ? (
        !adding && (
          <p className={`${textSize.sm} ${sprinkles({ m: 0 })} n03-sheet__quiet`} data-n03-no-cards>
            {looking ? "No cards filed under this yet." : "No cards here yet."}
          </p>
        )
      ) : (
        cards.map((card) => {
          const filed = card.filed ?? [];
          const filingError = fileError?.card === card.id ? fileError.error : null;
          const removeError = removed === card.id && !removing.busy ? removing.error : null;
          return (
            <Sheet
              key={card.id}
              label={`Card ${card.number}${card.author ? ` · ${card.author}` : ""}${card.where ? ` · in ${card.where}` : ""}`}
              body={card.body}
              empty="Nothing written on this card yet."
              canEdit={canEdit}
              editing={editingCard === card.id}
              busy={busy}
              locked={removing.busy}
              // Being edited, only its own save's; otherwise a delete's or a filing's.
              error={editingCard === card.id ? (wrote === "sheet" ? error : null) : (removeError ?? filingError)}
              onEdit={() => setEditing({ card: card.id })}
              onCancel={() => setEditing(null)}
              onSave={(body) => save("sheet", { intent: "save-card", card: card.id, body })}
              onDelete={() => {
                if (!window.confirm(CARD_DELETE_ASK)) return;
                setRemoved(card.id);
                queue.forget(card.id);
                removing.post({ intent: "delete-card", card: card.id });
              }}
              current={current === card.id}
              onCurrent={() => setCurrent(card.id)}
              filed={current === card.id ? filedSoon(card) : filed}
              onFile={(check) => toggle(card.id, check)}
              data-n03-card={card.id}
            />
          );
        })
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

/** One document: the place's summary (`plain`, which has no sheet and
 * none of a card's parts), a card, or a card being written. Read as it is rendered, or, while it is being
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
  plain = false,
  current = false,
  onCurrent,
  filed,
  onFile,
  locked = false,
  ...rest
}: {
  /** The place's own words, not a card: no sheet under it and no name
   * over it. */
  plain?: boolean;
  /** The current card: the one the filing keys act on. */
  current?: boolean;
  onCurrent?: () => void;
  /** A card's: the checks it is filed under, said at its foot. For the
   * current card it is what it will be under once the asks not yet shown
   * have landed. */
  filed?: CheckKey[];
  /** A card's, for someone who can file it: under `check` or out from
   * under it, whichever it isn't; with null, out from under all. */
  onFile?: (check: CheckKey | null) => void;
  /** A delete is on its way: Edit and Delete wait for it. A sheet being
   * written on doesn't. */
  locked?: boolean;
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

  if (plain) {
    return (
      <div {...rest}>
        {editing ? (
          content
        ) : (
          <div className={sprinkles({ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 4 })}>
            <div style={{ minWidth: 0, flex: 1 }}>{content}</div>
            {canEdit && (
              <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onEdit} disabled={busy} aria-label={`Edit ${label}`}>
                Edit
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  const files = canEdit && !!onFile && current && !editing;

  // The margins keep a card reached by key clear of the action bar when
  // it is brought into view.
  return (
    <Surface
      className="n03-sheet"
      {...rest}
      onClick={onCurrent}
      // A card can hold the keyboard: Enter or Space on the card itself
      // (not on something in it) makes it the current one, as a press
      // does. Holding the keyboard doesn't: Tab passes through.
      {...(onCurrent
        ? {
            tabIndex: 0,
            role: "group",
            "aria-label": label,
            onKeyDown: (event: ReactKeyboardEvent) => {
              if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              onCurrent();
            },
          }
        : {})}
      aria-current={current ? "true" : undefined}
      style={{ scrollMarginTop: 16, scrollMarginBottom: 120, boxShadow: current ? `inset 3px 0 0 ${semanticColors.textPrimary}` : undefined }}
    >
      {/* Plain words, so they don't compete with the filing keys. */}
      <div className="n03-sheet__head">
        <span className={`${textSize.xs} n03-sheet__quiet`}>{label}</span>
        {canEdit && !editing && onEdit && (
          <Cluster gap={3}>
            <button type="button" className={`${button({ variant: "quiet" })} ${textSize.xs}`} onClick={onEdit} disabled={busy || locked} aria-label={`Edit ${label}`}>
              Edit
            </button>
            {onDelete && (
              <button
                type="button"
                className={`${button({ variant: "quiet" })} ${textSize.xs}`}
                style={{ color: semanticColors.textDanger }}
                onClick={onDelete}
                disabled={busy || locked}
                aria-label={`Delete ${label}`}
              >
                Delete
              </button>
            )}
          </Cluster>
        )}
      </div>
      {content}
      {files && <FilingKeys filed={filed ?? []} onFile={onFile} />}
      {!files && !!filed?.length && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0, mt: 2 })} n03-sheet__quiet`} data-n03-filed>
          {CHECKS.filter((check) => filed.includes(check.key))
            .map((check) => check.name)
            .join(" · ")}
        </p>
      )}
      {!editing && error && (
        <p className={`${textSize.xs} ${sprinkles({ m: 0, mt: 2 })} n03-sheet__error`} role="alert">
          {error}
        </p>
      )}
    </Surface>
  );
}

/**
 * The five checks at the foot of the current card, for someone who can
 * file it: each in one word (`short`) with its key, in the checks' order,
 * which is the order of the camp's strip. One the card is filed under is
 * pressed in. Pressing one files the card under it or takes it out; the
 * key does the same and is listened for by the page (`cardKeyFor`).
 */
export function FilingKeys({ filed, onFile }: { filed: readonly CheckKey[]; onFile: (check: CheckKey | null) => void }) {
  const plain = `${button({ variant: "quiet" })} ${textSize.xs}`;
  return (
    <div className={sprinkles({ mt: 2 })} style={{ padding: "0 var(--ox-grid, 41px)" }} role="group" aria-label="File under" data-n03-filing>
      <Cluster gap={2} align="center">
        {CHECKS.map((check, index) => (
          <Chip key={check.key} active={filed.includes(check.key)} onClick={() => onFile(check.key)}>
            {check.short} <span style={{ opacity: 0.75 }}>{index + 1}</span>
          </Chip>
        ))}
        {/* 0, said where it is used, in plain words so it stays behind
            the five, while there is something to clear. */}
        {filed.length > 0 && (
          <button type="button" className={plain} onClick={() => onFile(null)} aria-keyshortcuts="0" data-n03-clear>
            Clear 0
          </button>
        )}
      </Cluster>
    </div>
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
    <Stack gap={3} ref={editor} onKeyDownCapture={onKeyDownCapture} data-n03-writing>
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
