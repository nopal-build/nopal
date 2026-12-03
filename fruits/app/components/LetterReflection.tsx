// Talking a letter through while reading it (Austin, 2026-11-06: "There
// should be an option to talk through the letter while you are viewing
// it"). The reader's own thinking about the letter in front of them,
// typed or spoken, shown to them and nobody else here. Keeping it is a
// click, and that is what puts it on the project's record as theirs
// (`letterReflection.server.ts`). It is not a reply: nothing here is
// addressed to the writer, and the letter stays one letter on its page.
//
// It asks two things, the `reply-pause` seed's (Austin, 2026-10-29): what
// the letter stirred, and what is on your mind about the project that it
// didn't touch, "where they can collide together and become a new, more
// interesting thing".
//
// Once kept, someone who may write letters is offered a way to start one
// from it: the ordinary New letter form, with this as its talk-through.
// A separate, deliberate step, never a box under the letter.
//
// Two pieces, because of where they sit. `ReflectionTwirl` is the one
// line under the letter's header. `LetterReflection` is the box, after
// the letter in a wrapping row: beside it on a wide screen, under it on
// a narrow one. The page owns whether it is open and makes the room; the
// box stays mounted while closed, so folding it loses no words. Both are
// hidden in print.
//
// Who decides what. A person: the words, keeping them, writing a letter.
// Code: who is given the box, the draft's autosave, the Card.
import { useEffect, useRef, useState } from "react";
import type { ReflectionForPage } from "robustness-core/data/letterReflection.server";
import { Stack } from "stamps/Stack";
import { button } from "stamps/button.css";
import { link } from "stamps/link.css";
import { hideInPrint } from "stamps/print.css";
import { textSize } from "stamps/typography.css";
import { semanticColors } from "stamps/tokens";
import { DictatedTextBox } from "./DictateButton";
import { localDateString } from "./TodayLog";

// Words a person reads (Nopal's voice; listed in the round's return leg).
export const REFLECT_LABEL = "Talk it through";
/** What the button on a letter's page says: an invitation, in words
 * anyone would use (Austin, 2026-11-30: "something more enticing ... but
 * more universally obvious to more people"). The box it opens keeps its
 * name, `REFLECT_LABEL`. */
export const REFLECT_INVITE = "What's on your mind after reading this?";
/** Grey, inside the empty box. The two questions that sat above the box
 * are gone (Austin, 2026-11-30): the button that opens it already asks. */
export const REFLECT_PLACEHOLDER = "Write something";
/** Under the button, for someone who may write letters here, until they
 * have kept what they said: that a letter back is possible, and that it
 * starts from their own thoughts (Austin, 2026-11-30: "it should be
 * obvious that you can reply, but you have to give your thoughts in a
 * response first ... it shouldn't be so hidden that that button shows up
 * after you give your thoughts"; two of three founders hadn't found it).
 * Words, not a control: a Reply button is what was cut on 2026-11-05.
 * The way to write back is still "Write a letter from this", after
 * keeping, which is also what puts the two letters in one stack. */
export const REFLECT_THEN_WRITE = "Say what's on your mind first. Then you can write a letter back from it.";
export const REFLECT_KEEP = "Keep it";
export const REFLECT_KEEP_ASK = "Keep this? It goes on the project's record as yours, today.";
export const REFLECT_KEPT = "Kept";
export const REFLECT_KEPT_NOTE = "On the project's record as yours.";
export const REFLECT_KEPT_SUGGESTION = "With a guide as a suggestion from you.";
export const REFLECT_WRITE_BACK = "Write a letter from this";

function longDay(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

import { writeBackPath } from "./letterPaths";

/** The one line under the letter's header. */
export function ReflectionTwirl({ open, keptDate, writesBack = false, onToggle }: { open: boolean; keptDate: string | null; /** The reader may start a letter here (`writeBackIn`). */ writesBack?: boolean; onToggle: () => void }) {
  return (
    <p className={`${hideInPrint} ${textSize.sm}`} style={{ margin: "10px 0 0" }} data-reflection-line>
      {/* A button, not a line of text (Austin, 2026-11-21: the reader
          should see there is something to press), and since 2026-11-30
          Stamps' `callout`: the one round, full-size pill it has, for
          the one thing this page invites ("more obvious/larger/more
          organic"). It was the compact green button. */}
      <button type="button" className={button({ variant: "callout" })} style={{ whiteSpace: "normal", textAlign: "left" }} onClick={onToggle} aria-expanded={open} data-reflection-twirl>
        {REFLECT_INVITE} {open ? "▾" : "▸"}
      </button>
      {keptDate && (
        <span className={textSize.xs} style={{ marginLeft: 8, color: semanticColors.textSubtle }} data-reflection-kept-on>
          {REFLECT_KEPT} {longDay(keptDate)}
        </span>
      )}
      {writesBack && !keptDate && (
        <span className={textSize.xs} style={{ display: "block", marginTop: 6, color: semanticColors.textSubtle }} data-reflection-then-write>
          {REFLECT_THEN_WRITE}
        </span>
      )}
    </p>
  );
}

export function LetterReflection({
  fileId,
  initial,
  writeBackIn,
  open,
  onKept,
}: {
  fileId: string;
  initial: ReflectionForPage;
  /** The project a letter can be started in, for someone who may write
   * letters there; null for everyone else. */
  writeBackIn: string | null;
  open: boolean;
  onKept: (date: string) => void;
}) {
  const [kept, setKept] = useState(initial.kept);
  const [text, setText] = useState(initial.draft ?? "");
  const [saved, setSaved] = useState<"" | "Saving…" | "Saved">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  // On a narrow screen the box is under the letter: opening it brings it
  // into view. Beside the letter it is already there, and nothing moves.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current) panelRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    wasOpen.current = open;
  }, [open]);

  // Kept after a pause in typing, so nothing is lost before the click.
  const onChange = (value: string) => {
    setText(value);
    setSaved("Saving…");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      fetch(`/api/letter/${fileId}/reflection`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ draft: value }) })
        .then((res) => alive.current && setSaved(res.ok ? "Saved" : ""))
        .catch(() => alive.current && setSaved(""));
    }, 1500);
  };

  const keep = async () => {
    if (!window.confirm(REFLECT_KEEP_ASK)) return;
    if (timer.current) clearTimeout(timer.current);
    setBusy(true);
    setError(null);
    try {
      const date = localDateString();
      const res = await fetch(`/api/letter/${fileId}/reflection`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, date }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string; suggestion?: boolean };
      if (!res.ok) {
        setError(data.error ?? "That couldn't be kept. Try again.");
        return;
      }
      setKept({ text: text.trim(), date, suggestion: !!data.suggestion });
      onKept(date);
    } catch {
      setError("That couldn't be kept. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;
  return (
    <section ref={panelRef} aria-label={REFLECT_LABEL} data-letter-reflection data-reflection-state={kept ? "kept" : "open"}>
      <Stack gap={2}>
        {!kept && (
          <>
            {/* Thinking out loud is the point here, so it can be dictated. */}
            <DictatedTextBox target={{ reflectOn: fileId }} value={text} onChange={onChange} name="reflection" label={REFLECT_LABEL} placeholder={REFLECT_PLACEHOLDER} />
            {/* Only whether it has saved, and only once there is something
                to say about that. The line that sat here ("In your own
                words. Only you see this until you keep it.") is gone
                (Austin, 2026-11-30: less to read). */}
            {saved && (
              <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-reflection-saved>
                {saved}
              </p>
            )}
            {error && (
              <p className={textSize.sm} style={{ margin: 0, color: semanticColors.textDanger }} role="alert">
                {error}
              </p>
            )}
            <div>
              <button type="button" className={button({ variant: "primary", size: "compact" })} disabled={busy || !text.trim()} onClick={() => void keep()} data-reflection-keep>
                {REFLECT_KEEP}
              </button>
            </div>
          </>
        )}
        {kept && (
          <>
            <p className={textSize.xs} style={{ margin: 0, color: semanticColors.textSubtle }} data-reflection-kept-note>
              {kept.suggestion ? REFLECT_KEPT_SUGGESTION : REFLECT_KEPT_NOTE}
            </p>
            <p className={textSize.sm} style={{ margin: 0, whiteSpace: "pre-wrap" }} data-reflection-kept>
              {kept.text}
            </p>
            {writeBackIn && (
              <div>
                <a href={writeBackPath(writeBackIn, fileId)} className={`${link} ${textSize.sm}`} data-reflection-write-back>
                  {REFLECT_WRITE_BACK}
                </a>
              </div>
            )}
          </>
        )}
      </Stack>
    </section>
  );
}
