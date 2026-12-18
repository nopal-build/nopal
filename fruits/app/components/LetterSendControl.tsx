// The send on a letter's page (Austin, 2026-10-27): a draft is sent,
// and sent again when it has changed. Three states, read from the
// record (`sentCopyOf`-shaped fields): never sent, sent and unchanged,
// sent and edited since. The server decides who may send
// (`letterSend.server.ts`); the page shows this to the letter's writer. The
// public link is a second switch, on the project's Letters tab.
//
// And where it goes (Austin, 2026-11-05: a letter is delivered to a
// house). That is picked when the letter is started, on the New letter
// form, so here there is one button with where it is going after it
// ("Send to the clients", read as a sentence), and a question that
// names it (`letterSendStateFor`, `houseAtSend`).
// Only a draft with no address (an upload, or one started before the
// form asked) is asked here: two buttons, the clients or the team, no
// default and no list of people.
import { useState } from "react";
import { HOUSE_LABEL, houseLabel, type House, type HouseKey } from "robustness-core/data/letterHouses";
import { textSize } from "stamps/typography.css";

// The page's main action (it sits bottom right of the Preview since
// 2026-12-15): the Markdown pane's own Save button style, so the two
// footers read as a pair (`vault.css`, disabled state included).
const SEND_BUTTON = "vault-website-editor-save-btn";
import { semanticColors } from "stamps/tokens";
import { localDateString } from "./TodayLog";
import { TimeAgo } from "stamps/TimeAgo";
import { ChipPicker } from "./stamps-candidates/ChipPicker";

// The question's two halves, so naming the house in the middle can't
// drift from the words: `sendAsk` puts them together.
export const SEND_ASK_VERB = "Send this letter";
export const SEND_ASK_TAIL = "It goes in their mailbox as it is now. Nothing you change after reaches them until you send again.";
export const SEND_AGAIN_ASK_VERB = "Send the update";
export const SEND_AGAIN_ASK_TAIL = "They see the letter as it is now, marked as updated, and their flag goes up again.";
export const SEND_ASK = `${SEND_ASK_VERB}? ${SEND_ASK_TAIL}`;
export const SEND_FOLLOWUP_MISSED = "Sent. Something that follows a send didn't finish; it's done again the next time you send.";
export const SEND_AGAIN_ASK = `${SEND_AGAIN_ASK_VERB}? ${SEND_AGAIN_ASK_TAIL}`;

/** The question before a send, naming the house when it is known: a
 * side of the project by its own word, any other house by the label the
 * server gave it (`toLabel`). */
export function sendAsk(again: boolean, house: HouseKey | null | undefined, label?: string | null): string {
  const [verb, tail] = again ? [SEND_AGAIN_ASK_VERB, SEND_AGAIN_ASK_TAIL] : [SEND_ASK_VERB, SEND_ASK_TAIL];
  const named = label || houseLabel(house);
  return `${verb}${named ? ` to ${named}` : ""}? ${tail}`;
}

/** `sentDate` is the sender's day (YYYY-MM-DD), null before the first
 * send. `toHouse` is where the letter goes when that is already decided;
 * `asksHouse` when the guide has to say (both absent on a page that
 * hasn't been told, which sends as before and lets the server refuse). */
export type LetterSendState = {
  sentDate: string | null;
  sentCount: number;
  editedSinceSent: boolean;
  toHouse?: HouseKey | null;
  toLabel?: string | null;
  asksHouse?: boolean;
  /** Where the writer may send it (`letterAddressChoices`, 2026-12-15).
   * More than one: a "To:" dropdown, and a send again may go elsewhere. */
  choices?: { key: string; label: string }[];
  /** The instant of the last send, for "3 hours ago". */
  sentAt?: string | null;
};

/** The page reads "edited since" once per load, and a letter's autosave
 * doesn't reload the page (`vault.tsx`), so a save that lands after the
 * load moves the state on here: a sent letter saved over since this load
 * offers "Send again" without a reload. `savedOver` is the load (file id
 * and `updated_at`) the last save landed on; a fresh load has a new key,
 * and its own read wins. */
export function sendStateAfterSaves(state: LetterSendState, loadedKey: string | null, savedOver: string | null): LetterSendState {
  if (!state.sentDate || !loadedKey || savedOver !== loadedKey) return state;
  return { ...state, editedSinceSent: true };
}

/** Which send this is, as the writer reads it: v1, v2, v3… */
export function sendVersion(count: number): string {
  return `v${Math.max(1, count)}`;
}

export function LetterSendControl({ fileId, state, onSent }: { fileId: string; state: LetterSendState; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The "To:" dropdown (2026-12-15): starts where the letter goes now, or
  // on the first choice when that house isn't one of them (a team that's
  // gone, an upload with no address).
  const choices = state.choices ?? [];
  const picks = choices.length > 1;
  const current = choices.find((c) => c.key === state.toHouse)?.key ?? choices[0]?.key ?? "";
  const [picked, setPicked] = useState(current);
  const elsewhere = picks && picked !== state.toHouse;

  // `to` is posted when the writer picks a house here (the dropdown, or a
  // side when `asksHouse`); otherwise the server already knows.
  const send = async (again: boolean, to: string | null) => {
    const label = to ? (choices.find((c) => c.key === to)?.label ?? null) : state.toLabel;
    if (!window.confirm(sendAsk(again, (to ?? state.toHouse) as HouseKey | null, label))) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/letter/${fileId}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date: localDateString(), ...(to ? { to } : {}) }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "The letter didn't get sent.");
        return;
      }
      // Sent. What follows a send (the flags, the record's copy, the
      // PDF) can miss and is done again at the next send; the writer is
      // told, not asked to send again.
      const body = (await res.json().catch(() => ({}))) as { missed?: string[] };
      setError(body.missed?.length ? SEND_FOLLOWUP_MISSED : null);
      onSent();
    } finally {
      setBusy(false);
    }
  };

  const note = { color: semanticColors.textSubtle } as const;
  const toWords = state.toLabel || houseLabel(state.toHouse);
  const sendWord = state.sentDate ? "Send again" : "Send";
  // A sent letter that hasn't changed can still be sent again when it's
  // pointed somewhere else.
  const offersSend = !state.sentDate || state.editedSinceSent || elsewhere;
  // Where it goes, in the sentence: a chip that opens the choices when
  // there are several (`ChipPicker`, 2026-12-15), else plain words.
  const toPart = picks ? (
    <ChipPicker options={choices} value={picked} onPick={setPicked} label="Who this letter is for" placeholder="Pick who it's for" disabled={busy} />
  ) : (
    <span data-sent-to>{toWords}</span>
  );
  return (
    <span className={textSize.sm} style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end", gap: 10 }} data-letter-send data-sent={state.sentDate ? (state.editedSinceSent ? "edited" : "sent") : "never"}>
      {/* "Sent v2 to [Leadership] 3 hours ago" (2026-12-15): which send,
          where it went, when (`TimeAgo`, the exact moment on hover). */}
      {state.sentDate && (
        <span style={{ ...note, display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 5 }} data-sent-line>
          {/* No comma before the time: "Sent v2 to Leadership 3 hours ago". */}
          <span>Sent {sendVersion(state.sentCount)}</span>
          {(picks || state.toHouse) && (
            <>
              <span>to</span>
              {toPart}
            </>
          )}
          <span>
            <TimeAgo date={state.sentAt ?? `${state.sentDate}T00:00:00Z`} />
            {state.editedSinceSent && <span data-edited-since> · edited since</span>}
          </span>
        </span>
      )}
      {!state.sentDate && picks && (
        <span style={{ ...note, display: "inline-flex", alignItems: "center", gap: 5 }} data-send-to-pick>
          <span>To</span>
          {toPart}
        </span>
      )}
      {picks && offersSend && (
        <button type="button" className={SEND_BUTTON} style={{ whiteSpace: "nowrap" }} disabled={busy || !picked} onClick={() => void send(!!state.sentDate, picked)} data-send-button>
          {sendWord}
        </button>
      )}
      {!picks && (!state.sentDate || state.editedSinceSent) &&
        (state.asksHouse ? (
          // The choice of house is the button: nothing is picked for them.
          (["clients", "guides"] as const).map((house) => (
            <button key={house} type="button" className={SEND_BUTTON} style={{ whiteSpace: "nowrap" }} disabled={busy} onClick={() => void send(!!state.sentDate, house)} data-send-button data-send-to={house}>
              {`${sendWord} to ${HOUSE_LABEL[house]}`}
            </button>
          ))
        ) : (
          // The button, then where it is going, so the two read as one
          // sentence: "Send to the clients" (Austin, 2026-11-05). Kept
          // together on one line.
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
            <button type="button" className={SEND_BUTTON} style={{ whiteSpace: "nowrap" }} disabled={busy} onClick={() => void send(!!state.sentDate, null)} data-send-button>
              {sendWord}
            </button>
            {state.toHouse && !state.sentDate && (
              <span style={note} data-send-to-note>
                to {toWords}
              </span>
            )}
          </span>
        ))}
      {error && (
        <span style={{ color: semanticColors.textDanger }} role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
